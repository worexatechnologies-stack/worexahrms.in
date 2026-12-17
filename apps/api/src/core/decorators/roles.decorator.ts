import { SetMetadata } from '@nestjs/common';
import type { ApiUserRole } from './current-user.decorator';

export const ROLES_KEY = 'roles';
export const Roles = (...roles: ApiUserRole[]) => SetMetadata(ROLES_KEY, roles);
