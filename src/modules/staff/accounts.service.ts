import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import type { SetRoleDto } from './staff.dto';

const account = { id: true, name: true, email: true, role: true } as const;

@Injectable()
export class AccountsService {
  constructor(private readonly prisma: PrismaService) {}

  list() {
    return this.prisma.client.user.findMany({
      where: { role: { not: 'user' } },
      select: account,
      orderBy: [{ role: 'asc' }, { name: 'asc' }],
    });
  }

  // เจ้าตัวต้อง login ด้วย Google มาก่อนหนึ่งครั้ง ตั้งเป็น user คือถอนสิทธิ์
  async setRole(adminId: string, { email, role }: SetRoleDto) {
    const user = await this.prisma.client.user.findFirst({
      where: { email: email.toLowerCase() },
      select: { id: true },
    });
    if (!user) {
      throw new NotFoundException('ไม่พบอีเมลนี้ ให้เจ้าตัว login ก่อนหนึ่งครั้ง');
    }
    if (user.id === adminId) {
      throw new BadRequestException('เปลี่ยน role ของตัวเองไม่ได้');
    }
    return this.prisma.client.user.update({
      where: { id: user.id },
      data: { role },
      select: account,
    });
  }
}
