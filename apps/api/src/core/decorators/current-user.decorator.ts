import { createParamDecorator, ExecutionContext } from '@nestjs/common';

export type ApiUserRole = 'hr' | 'ceo' | 'employee';

export function isManagementRole(role?: string | null): boolean {
  return role === 'hr' || role === 'ceo';
}

export interface AuthenticatedUser {
  id: string;
  legacyMongoId?: string | null;
  name: string;
  email: string;
  role: ApiUserRole;
  companyId: string;
  companyName: string;
  companySlug: string;
  companyDb: string;
  branch?: string | null;
  department?: string | null;
  profileImage?: string | null;
  soundEnabled: boolean;
  voiceEnabled: boolean;
  voiceVolume: number;
  selectedVoice: string;
}

export const CurrentUser = createParamDecorator(
  (data: keyof AuthenticatedUser | undefined, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest();
    const user = request.user as AuthenticatedUser | undefined;
    if (!user) return undefined;
    return data ? user[data] : user;
  },
);
