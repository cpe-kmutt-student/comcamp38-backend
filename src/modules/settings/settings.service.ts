import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { UpdateSettingsDto } from './settings.dto';

const ID = 1; // ทั้งระบบมีแถวเดียว

@Injectable()
export class SettingsService {
  constructor(private readonly prisma: PrismaService) {}

  // ยังไม่ตั้งวัน = เปิดรับตลอด และยังไม่ประกาศผล
  async get(db: Prisma.TransactionClient = this.prisma.client) {
    const row = await db.campSettings.findUnique({ where: { id: ID } });
    const openAt = row?.openAt ?? null;
    const closeAt = row?.closeAt ?? null;
    const announceAt = row?.announceAt ?? null;
    const now = new Date();
    return {
      openAt,
      closeAt,
      announceAt,
      isOpen: (!openAt || openAt <= now) && (!closeAt || now < closeAt),
      isAnnounced: !!announceAt && announceAt <= now,
    };
  }

  async assertOpen(db: Prisma.TransactionClient) {
    const { isOpen } = await this.get(db);
    if (!isOpen) throw new ForbiddenException('ตอนนี้ไม่ได้เปิดรับสมัคร');
  }

  async getForAdmin() {
    const [settings, row, withoutResult] = await Promise.all([
      this.get(),
      this.prisma.client.campSettings.findUnique({ where: { id: ID } }),
      this.prisma.client.application.count({
        where: { status: 'submitted', result: 'pending' },
      }),
    ]);
    return { ...settings, fixDays: row?.fixDays ?? 3, withoutResult };
  }

  async update(staffId: string, dto: UpdateSettingsDto) {
    const [openAt, closeAt, announceAt] = [
      dto.openAt,
      dto.closeAt,
      dto.announceAt,
    ].map((value) => (value ? new Date(value) : null));
    if (openAt && closeAt && openAt >= closeAt) {
      throw new BadRequestException('วันปิดรับต้องอยู่หลังวันเปิดรับ');
    }
    if (announceAt && (!closeAt || announceAt < closeAt)) {
      throw new BadRequestException('ต้องปิดรับสมัครก่อนประกาศผล');
    }
    const data = {
      openAt,
      closeAt,
      announceAt,
      // ไม่ส่ง = ใช้ค่าเดิม
      ...(dto.fixDays !== undefined && { fixDays: dto.fixDays }),
      updatedById: staffId,
    };
    await this.prisma.client.campSettings.upsert({
      where: { id: ID },
      create: { id: ID, ...data },
      update: data,
    });
    return this.getForAdmin();
  }
}
