import { ServiceUnavailableException } from '@nestjs/common';
import nodemailer from 'nodemailer';
import { MailService } from './mail.service';

jest.mock('nodemailer', () => ({
  __esModule: true,
  default: {
    createTransport: jest.fn(),
  },
}));

describe('MailService', () => {
  const createTransportMock = nodemailer.createTransport as jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('throws ServiceUnavailableException when SMTP is not configured', async () => {
    const configService = { get: jest.fn().mockReturnValue(undefined) } as any;
    const service = new MailService(configService);

    await expect(
      service.sendPasswordResetOtpEmail({
        to: 'user@worexa.com',
        name: 'Aarav',
        companyName: 'Worexa',
        otp: '123456',
        expiresMinutes: 10,
      }),
    ).rejects.toThrow(ServiceUnavailableException);
  });

  it('sends OTP email via Nodemailer SMTP when configured', async () => {
    const sendMailMock = jest.fn().mockResolvedValue({ messageId: '<msg-1@worexa>' });
    createTransportMock.mockReturnValue({
      verify: jest.fn().mockResolvedValue(true),
      sendMail: sendMailMock,
    });

    const env: Record<string, string> = {
      SMTP_HOST: 'smtp.gmail.com',
      SMTP_PORT: '587',
      SMTP_SECURE: 'false',
      SMTP_USER: 'hr@worexa.com',
      SMTP_PASS: 'app-password',
      SMTP_FROM: 'hr@worexa.com',
    };
    const configService = { get: jest.fn((k: string) => env[k]) } as any;
    const service = new MailService(configService);

    const res = await service.sendPasswordResetOtpEmail({
      to: 'employee@worexa.com',
      name: 'Aarav',
      companyName: 'Worexa',
      otp: '482910',
      expiresMinutes: 10,
    });

    expect(createTransportMock).toHaveBeenCalledWith({
      host: 'smtp.gmail.com',
      port: 587,
      secure: false,
      auth: { user: 'hr@worexa.com', pass: 'app-password' },
    });
    expect(sendMailMock).toHaveBeenCalledWith(
      expect.objectContaining({
        from: '"Worexa HRMS" <hr@worexa.com>',
        to: 'employee@worexa.com',
        subject: '482910 is your Worexa HRMS password reset code',
      }),
    );
    expect(res).toEqual({
      queued: true,
      mode: 'smtp',
      messageId: '<msg-1@worexa>',
    });
  });

  it('closes SMTP transporter on module destroy during graceful shutdown', async () => {
    const closeMock = jest.fn();
    createTransportMock.mockReturnValue({
      verify: jest.fn().mockResolvedValue(true),
      sendMail: jest.fn().mockResolvedValue({ messageId: '<msg-2@worexa>' }),
      close: closeMock,
    });

    const configService = {
      get: jest.fn((k: string) => (k === 'SMTP_HOST' ? 'smtp.example.com' : undefined)),
    } as any;
    const service = new MailService(configService);
    service.onModuleInit();

    service.onModuleDestroy();
    expect(closeMock).toHaveBeenCalledTimes(1);
  });
});
