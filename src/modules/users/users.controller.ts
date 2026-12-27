import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Put,
  UseGuards,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { IsEnum } from 'class-validator';
import { AuthGuard } from '../../auth/auth.guard';
import { CurrentUser } from '../../auth/current-user.decorator';
import { PrismaService } from '../../prisma/prisma.service';

class SwitchRoleDto {
  @IsEnum(UserRole)
  role: UserRole;
}

// เว็บทดสอบเท่านั้น: ใครที่ login ก็ตั้ง role ให้ตัวเองได้ รวมถึง admin
// โดเมนที่เปิดรับสมัครจริงปิดเสมอ เผื่อลืมเอาค่าออกจาก .env
const canSwitchRole = () =>
  process.env.ENABLE_ROLE_SWITCH === 'true' &&
  !/^https?:\/\/38\.comcamp\.io(?=[:/]|$)/i.test(
    process.env.FRONTEND_URL ?? '',
  );

@Controller('users')
@UseGuards(AuthGuard)
export class UsersController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('me')
  getMe(
    @CurrentUser()
    user: {
      id: string;
      name: string;
      email: string;
      image?: string | null;
      role?: UserRole;
    },
  ) {
    return user;
  }

  @Get('role-switch')
  roleSwitch() {
    return { enabled: canSwitchRole() };
  }

  @Put('me/role')
  switchRole(
    @CurrentUser() user: { id: string },
    @Body() { role }: SwitchRoleDto,
  ) {
    if (!canSwitchRole()) throw new NotFoundException();
    return this.prisma.client.user.update({
      where: { id: user.id },
      data: { role },
      select: { id: true, role: true },
    });
  }
}
