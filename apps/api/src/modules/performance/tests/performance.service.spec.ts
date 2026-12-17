import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { PerformanceService } from '../application/services/performance.service';
import type { AuthenticatedUser } from '../../../core/decorators/current-user.decorator';

const makeUser = (overrides: Partial<AuthenticatedUser> = {}): AuthenticatedUser => ({
  id: 'emp-1',
  name: 'Employee One',
  email: 'emp1@worexa.com',
  role: 'employee',
  companyId: 'comp-1',
  companyDb: 'worexa',
  companyName: 'Worexa',
  companySlug: 'worexa',
  soundEnabled: false,
  voiceEnabled: false,
  voiceVolume: 1,
  selectedVoice: 'default',
  ...overrides,
});

describe('PerformanceService authorization', () => {
  let prisma: any;
  let service: PerformanceService;

  beforeEach(() => {
    prisma = {
      employee: { findFirst: jest.fn() },
      goal: { create: jest.fn(), findMany: jest.fn(), findFirst: jest.fn(), update: jest.fn(), delete: jest.fn() },
      performanceReview: { findFirst: jest.fn(), findMany: jest.fn(), count: jest.fn(), update: jest.fn() },
    };
    service = new PerformanceService(prisma);
  });

  it('blocks an employee from submitting another colleague’s review', async () => {
    prisma.performanceReview.findFirst.mockResolvedValue({
      id: 'rev-1',
      companyId: 'comp-1',
      employeeId: 'emp-2',
      reviewerId: 'hr-1',
      type: 'quarterly',
    });

    await expect(
      service.submitReview(makeUser({ id: 'emp-1' }), {
        review_id: 'rev-1',
        overall_rating: 1,
      }),
    ).rejects.toThrow(ForbiddenException);
    expect(prisma.performanceReview.update).not.toHaveBeenCalled();
  });

  it('blocks an employee from tampering with their own manager/quarterly review', async () => {
    prisma.performanceReview.findFirst.mockResolvedValue({
      id: 'rev-2',
      companyId: 'comp-1',
      employeeId: 'emp-1',
      reviewerId: 'hr-1',
      type: 'quarterly',
    });

    await expect(
      service.submitReview(makeUser({ id: 'emp-1' }), {
        review_id: 'rev-2',
        overall_rating: 5,
      }),
    ).rejects.toThrow(ForbiddenException);
    expect(prisma.performanceReview.update).not.toHaveBeenCalled();
  });

  it('allows the assigned reviewer, self-review owner, or HR/CEO to submit a review', async () => {
    prisma.performanceReview.findFirst.mockResolvedValueOnce({
      id: 'rev-3',
      companyId: 'comp-1',
      employeeId: 'emp-2',
      reviewerId: 'emp-1',
      type: 'peer',
    });
    await service.submitReview(makeUser({ id: 'emp-1' }), {
      review_id: 'rev-3',
      overall_rating: 4.5,
    });
    expect(prisma.performanceReview.update).toHaveBeenCalledTimes(1);

    prisma.performanceReview.findFirst.mockResolvedValueOnce({
      id: 'rev-4',
      companyId: 'comp-1',
      employeeId: 'emp-1',
      reviewerId: 'hr-1',
      type: 'self',
    });
    await service.submitReview(makeUser({ id: 'emp-1' }), {
      review_id: 'rev-4',
      comments: 'Self evaluation',
    });
    expect(prisma.performanceReview.update).toHaveBeenCalledTimes(2);

    prisma.performanceReview.findFirst.mockResolvedValueOnce({
      id: 'rev-5',
      companyId: 'comp-1',
      employeeId: 'emp-2',
      reviewerId: 'hr-1',
      type: 'quarterly',
    });
    await service.submitReview(makeUser({ id: 'ceo-1', role: 'ceo' }), {
      review_id: 'rev-5',
      overall_rating: 5,
    });
    expect(prisma.performanceReview.update).toHaveBeenCalledTimes(3);
  });

  it('prevents an employee from creating goals assigned to another colleague', async () => {
    await expect(
      service.createGoal(makeUser({ id: 'emp-1' }), {
        title: 'Cross-user goal',
        employee_id: 'emp-2',
      }),
    ).rejects.toThrow(ForbiddenException);
    expect(prisma.goal.create).not.toHaveBeenCalled();
  });

  it('validates target employee belongs to company when HR assigns a goal', async () => {
    prisma.employee.findFirst.mockResolvedValue(null);
    await expect(
      service.createGoal(makeUser({ id: 'hr-1', role: 'hr' }), {
        title: 'Unknown emp goal',
        employee_id: 'foreign-emp',
      }),
    ).rejects.toThrow(NotFoundException);
    expect(prisma.goal.create).not.toHaveBeenCalled();
  });

  it('prevents employees from deleting or rewriting title of HR-assigned goals while allowing progress updates', async () => {
    prisma.goal.findFirst.mockResolvedValue({
      id: 'goal-hr-1',
      companyId: 'comp-1',
      assignedTo: 'emp-1',
      assignedToId: 'emp-1',
      createdBy: 'hr-1',
    });

    await expect(
      service.deleteGoal(makeUser({ id: 'emp-1' }), 'goal-hr-1'),
    ).rejects.toThrow(ForbiddenException);
    expect(prisma.goal.delete).not.toHaveBeenCalled();

    await expect(
      service.updateGoal(makeUser({ id: 'emp-1' }), 'goal-hr-1', {
        title: 'Rewritten easy goal',
      }),
    ).rejects.toThrow(ForbiddenException);
    expect(prisma.goal.update).not.toHaveBeenCalled();

    await service.updateGoal(makeUser({ id: 'emp-1' }), 'goal-hr-1', {
      progress: 80,
      status: 'on_track',
    });
    expect(prisma.goal.update).toHaveBeenCalledWith({
      where: { id: 'goal-hr-1' },
      data: { progress: 80, status: 'on_track' },
    });
  });
});
