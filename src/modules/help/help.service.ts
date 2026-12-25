import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import type { ListHelpDto } from './help.dto';

const MAX_OPEN = 3;

const helpFields = {
  id: true,
  status: true,
  message: true,
  reply: true,
  repliedAt: true,
  createdAt: true,
} as const;

@Injectable()
export class HelpService {
  constructor(private readonly prisma: PrismaService) {}

  listMine(userId: string) {
    return this.prisma.client.helpRequest.findMany({
      where: { userId },
      select: helpFields, // ไม่บอกว่าพี่คนไหนตอบ
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async create(userId: string, message: string) {
    await this.prisma.client.$transaction(async (tx) => {
      // ล็อกไว้กันกดส่งรัวแล้วเกินจำนวน
      await tx.$queryRaw`SELECT id FROM "user" WHERE id = ${userId} FOR UPDATE`;
      const open = await tx.helpRequest.count({
        where: { userId, status: 'open' },
      });
      if (open >= MAX_OPEN) {
        throw new ConflictException(`ถามค้างไว้ได้ไม่เกิน ${MAX_OPEN} เรื่อง`);
      }
      await tx.helpRequest.create({ data: { userId, message } });
    });
    return this.listMine(userId);
  }

  async list({ status, page, pageSize }: ListHelpDto) {
    const where = { status };
    const [total, items] = await this.prisma.client.$transaction([
      this.prisma.client.helpRequest.count({ where }),
      this.prisma.client.helpRequest.findMany({
        where,
        select: {
          ...helpFields,
          repliedBy: { select: { id: true, name: true } },
          user: {
            select: {
              name: true,
              email: true,
              application: {
                select: {
                  id: true,
                  info: { select: { nickname: true, phone: true } },
                },
              },
            },
          },
        },
        // ยังไม่ตอบ: คนรอนานสุดขึ้นก่อน
        orderBy:
          status === 'open' ? { createdAt: 'asc' } : { repliedAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return { total, page, pageSize, items };
  }

  async reply(staffId: string, id: string, reply: string) {
    await this.prisma.client.$transaction(async (tx) => {
      // เช็กกับแก้ในคำสั่งเดียว สองคนตอบพร้อมกันจะไม่ทับกัน
      const { count } = await tx.helpRequest.updateMany({
        where: { id, status: 'open' },
        data: {
          status: 'answered',
          reply,
          repliedById: staffId,
          repliedAt: new Date(),
        },
      });
      const request = await tx.helpRequest.findUnique({ where: { id } });
      if (!request) throw new NotFoundException('ไม่พบคำถามนี้');
      if (!count) throw new ConflictException('มีคนตอบแล้ว');
      await tx.emailJob.create({
        data: { userId: request.userId, type: 'help_replied' },
      });
    });
    return { id };
  }
}
