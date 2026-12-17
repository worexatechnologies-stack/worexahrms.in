import { BadRequestException, ConflictException, HttpException } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { PasswordResetService } from '../application/services/password-reset.service';

describe('PasswordResetService', () => {
  let service: PasswordResetService;
  let prisma: any;
  let configService: any;
  let mailService: any;
  let audit: any;

  beforeEach(() => {
    prisma = {
      company: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'comp-1', name: 'Worexa', active: true },
        ]),
      },
      user: {
        findFirst: jest.fn().mockResolvedValue(null),
        update: jest.fn().mockResolvedValue({ name: 'Ananya' }),
      },
      employee: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'emp-1',
          name: 'Aarav',
          email: 'aarav@worexa.com',
          status: 'active',
        }),
        update: jest.fn().mockResolvedValue({ name: 'Aarav' }),
      },
      passwordResetOtp: {
        count: jest.fn().mockResolvedValue(0),
        findFirst: jest.fn().mockResolvedValue(null),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        create: jest.fn().mockResolvedValue({ id: 'otp-row-1' }),
        update: jest.fn().mockResolvedValue({ id: 'otp-row-1' }),
      },
      refreshToken: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      $transaction: jest.fn(async (cb: any) => cb(prisma)),
    };
    configService = {
      get: jest.fn((key: string) =>
        key === 'JWT_ACCESS_SECRET' ? 'unit-test-hmac-secret' : undefined,
      ),
    };
    mailService = {
      sendPasswordResetOtpEmail: jest.fn().mockResolvedValue({ queued: true, mode: 'dev-log' }),
      sendPasswordResetConfirmationEmail: jest.fn().mockResolvedValue(undefined),
    };
    audit = { log: jest.fn().mockResolvedValue(undefined) };

    service = new PasswordResetService(prisma, configService, mailService, audit);
  });

  it('generates a 6-digit OTP, stores its HMAC hash, and dispatches email for active accounts', async () => {
    const res = await service.requestOtp('Aarav@worexa.com', '127.0.0.1');

    expect(res).toEqual({
      sent: true,
      expires_in_seconds: 600,
      resend_after_seconds: 45,
    });
    expect(prisma.passwordResetOtp.create).toHaveBeenCalledTimes(1);
    const createdData = prisma.passwordResetOtp.create.mock.calls[0][0].data;
    expect(createdData.email).toBe('aarav@worexa.com');
    expect(createdData.otpHash).toMatch(/^[a-f0-9]{64}$/);
    expect(mailService.sendPasswordResetOtpEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'aarav@worexa.com',
        otp: expect.stringMatching(/^\d{6}$/),
      }),
    );
  });

  it('returns uniform response without sending mail when email is not registered and enforces identical cooldown', async () => {
    prisma.employee.findFirst.mockResolvedValue(null);

    const res = await service.requestOtp('missing@worexa.com', '127.0.0.1');

    expect(res.sent).toBe(true);
    expect(mailService.sendPasswordResetOtpEmail).not.toHaveBeenCalled();
    expect(prisma.passwordResetOtp.create).not.toHaveBeenCalled();

    // Immediate second call for a non-existent email must also hit cooldown so it cannot act as an oracle
    await expect(service.requestOtp('missing@worexa.com', '127.0.0.1')).rejects.toThrow(
      HttpException,
    );
  });

  it('enforces resend cooldown when requested too soon', async () => {
    prisma.passwordResetOtp.findFirst.mockResolvedValue({
      createdAt: new Date(Date.now() - 10_000),
    });

    await expect(service.requestOtp('aarav@worexa.com', '127.0.0.1')).rejects.toThrow(
      HttpException,
    );
  });

  it('verifies a matching OTP, issues a reset_token, and resets password while revoking refresh tokens', async () => {
    await service.requestOtp('aarav@worexa.com', '127.0.0.1');
    const sentOtp = mailService.sendPasswordResetOtpEmail.mock.calls[0][0].otp;
    const storedOtpHash = prisma.passwordResetOtp.create.mock.calls[0][0].data.otpHash;

    prisma.passwordResetOtp.findFirst.mockResolvedValueOnce({
      id: 'otp-row-1',
      companyId: 'comp-1',
      subjectId: 'emp-1',
      role: 'employee',
      email: 'aarav@worexa.com',
      otpHash: storedOtpHash,
      attempts: 0,
      expiresAt: new Date(Date.now() + 300_000),
      verifiedAt: null,
      usedAt: null,
    });

    prisma.passwordResetOtp.updateMany.mockResolvedValue({ count: 1 });
    const verifyRes = await service.verifyOtp('aarav@worexa.com', sentOtp);
    expect(verifyRes.verified).toBe(true);
    expect(verifyRes.reset_token).toMatch(/^[a-f0-9]{64}$/);

    const verifyClaimCall = prisma.passwordResetOtp.updateMany.mock.calls.find(
      (call: any[]) => call[0]?.data?.resetTokenHash,
    );
    const storedResetHash = verifyClaimCall[0].data.resetTokenHash;

    prisma.passwordResetOtp.findFirst.mockResolvedValueOnce({
      id: 'otp-row-1',
      companyId: 'comp-1',
      subjectId: 'emp-1',
      role: 'employee',
      email: 'aarav@worexa.com',
      resetTokenHash: storedResetHash,
      verifiedAt: new Date(),
      usedAt: null,
      expiresAt: new Date(Date.now() + 300_000),
      company: { name: 'Worexa' },
    });

    const resetRes = await service.resetPassword({
      email: 'aarav@worexa.com',
      resetToken: verifyRes.reset_token,
      newPassword: 'NewStrongPassword!9',
      clientIp: '127.0.0.1',
    });

    expect(resetRes).toEqual({ reset: true });
    const updatedHash = prisma.employee.update.mock.calls[0][0].data.passwordHash;
    expect(await bcrypt.compare('NewStrongPassword!9', updatedHash)).toBe(true);
    expect(prisma.refreshToken.updateMany).toHaveBeenCalledTimes(1);
    expect(mailService.sendPasswordResetConfirmationEmail).toHaveBeenCalledTimes(1);
  });

  it('rejects wrong OTP and atomically increments attempt counter', async () => {
    prisma.passwordResetOtp.findFirst.mockResolvedValueOnce({
      id: 'otp-row-1',
      email: 'aarav@worexa.com',
      otpHash: '0'.repeat(64),
      attempts: 1,
      expiresAt: new Date(Date.now() + 300_000),
      verifiedAt: null,
      usedAt: null,
    });
    prisma.passwordResetOtp.updateMany.mockResolvedValueOnce({ count: 1 });

    await expect(service.verifyOtp('aarav@worexa.com', '123456')).rejects.toThrow(
      BadRequestException,
    );
    expect(prisma.passwordResetOtp.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { attempts: { increment: 1 } },
      }),
    );
  });

  it('prevents concurrent replay of resetPassword and rejects whitespace-only passwords', async () => {
    prisma.passwordResetOtp.findFirst.mockResolvedValue({
      id: 'otp-row-2',
      companyId: 'comp-1',
      subjectId: 'emp-1',
      role: 'employee',
      email: 'aarav@worexa.com',
      resetTokenHash: 'any',
      verifiedAt: new Date(),
      usedAt: null,
      expiresAt: new Date(Date.now() + 300_000),
      company: { name: 'Worexa' },
    });

    await expect(
      service.resetPassword({
        email: 'aarav@worexa.com',
        resetToken: 'a'.repeat(64),
        newPassword: '        ',
        clientIp: '127.0.0.1',
      }),
    ).rejects.toThrow(BadRequestException);

    prisma.passwordResetOtp.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(
      service.resetPassword({
        email: 'aarav@worexa.com',
        resetToken: 'a'.repeat(64),
        newPassword: 'ValidPassword123',
        clientIp: '127.0.0.1',
      }),
    ).rejects.toThrow(ConflictException);
    expect(prisma.employee.update).not.toHaveBeenCalled();
  });

  it('refuses to silently pick oldest company when email matches multiple active companies without company_slug', async () => {
    prisma.company.findMany.mockResolvedValue([
      { id: 'comp-1', name: 'Worexa', slug: 'worexa', active: true },
      { id: 'comp-2', name: 'Viyana', slug: 'viyana', active: true },
    ]);
    prisma.employee.findFirst
      .mockResolvedValueOnce({ id: 'emp-1', name: 'Aarav', email: 'aarav@gmail.com', status: 'active' })
      .mockResolvedValueOnce({ id: 'emp-2', name: 'Aarav', email: 'aarav@gmail.com', status: 'active' });

    const res = await service.requestOtp('aarav@gmail.com', '127.0.0.1');
    expect(res.sent).toBe(true);
    expect(mailService.sendPasswordResetOtpEmail).not.toHaveBeenCalled();

    prisma.company.findMany.mockResolvedValueOnce([
      { id: 'comp-2', name: 'Viyana', slug: 'viyana', active: true },
    ]);
    prisma.employee.findFirst.mockResolvedValueOnce({
      id: 'emp-2',
      name: 'Aarav',
      email: 'aarav@gmail.com',
      status: 'active',
    });

    await service.requestOtp('aarav@gmail.com', '127.0.0.1', 'viyana');
    expect(prisma.passwordResetOtp.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ companyId: 'comp-2', subjectId: 'emp-2' }),
      }),
    );
  });
});
