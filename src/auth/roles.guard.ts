import {
  applyDecorators,
  Injectable,
  SetMetadata,
  UseGuards,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { UserRole } from '@prisma/client';
import { AuthGuard } from './auth.guard';

const ROLES = 'roles';

@Injectable()
class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext) {
    const allowed = this.reflector.getAllAndOverride<UserRole[]>(ROLES, [
      context.getHandler(),
      context.getClass(),
    ]);
    const { user } = context
      .switchToHttp()
      .getRequest<{ user: { role: UserRole } }>();
    return user.role === 'admin' || allowed.includes(user.role);
  }
}

// ต้อง login และมี role ที่ระบุ ส่วน admin เข้าได้ทุกที่
export const AllowRoles = (...roles: UserRole[]) =>
  applyDecorators(SetMetadata(ROLES, roles), UseGuards(AuthGuard, RolesGuard));
