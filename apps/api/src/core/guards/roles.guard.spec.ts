import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from './roles.guard';

describe('RolesGuard', () => {
  let guard: RolesGuard;
  let reflector: Reflector;

  beforeEach(() => {
    reflector = new Reflector();
    guard = new RolesGuard(reflector);
  });

  const makeCtx = (user: any, requiredRoles?: Array<'hr' | 'employee'>): ExecutionContext => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(requiredRoles as any);
    return {
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => ({ user }),
      }),
    } as unknown as ExecutionContext;
  };

  it('allows access when no @Roles() metadata is set', () => {
    expect(guard.canActivate(makeCtx({ role: 'employee' }, undefined))).toBe(true);
  });

  it('allows access when user role matches required role', () => {
    expect(guard.canActivate(makeCtx({ role: 'hr' }, ['hr']))).toBe(true);
  });

  it('allows CEO access on HR-protected endpoints', () => {
    expect(guard.canActivate(makeCtx({ role: 'ceo' }, ['hr']))).toBe(true);
  });

  it('throws ForbiddenException when employee hits HR-only endpoint', () => {
    expect(() => guard.canActivate(makeCtx({ role: 'employee' }, ['hr']))).toThrow(
      ForbiddenException,
    );
  });
});
