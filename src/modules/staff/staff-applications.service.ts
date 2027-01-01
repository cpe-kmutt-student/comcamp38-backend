import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { ApplicationResult, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { UpdateInfoDto } from '../application/application.dto';
import {
  fileFields,
  requiredInfo,
  toInfoData,
  toInfoResponse,
} from '../application/application.service';
import type {
  DecideFixRequestDto,
  FixRequestDto,
  ListApplicationsDto,
  ReviewDto,
} from './staff.dto';

// ฝ่ายวิชาการยืนยันแล้ว: เวลาแก้ทั้งหมดรวม fixDays วันแรกด้วย ไม่เกิน 7 วันนับจากวันแจ้ง
const FIX_MAX_TOTAL_DAYS = 7;
const DAY_MS = 86_400_000;

// ปิดเรื่องที่แจ้งให้แก้ ไฟล์กลับไปล็อกเหมือนเดิม
const noFix = {
  fixMessage: null,
  fixRequestedAt: null,
  fixSentAt: null,
  fixDeadlineAt: null,
  fixEditAllowed: false,
  infoEditAllowed: false,
  files: {
    updateMany: { where: {}, data: { needsFix: false, fixedAt: null } },
  },
} satisfies Prisma.ApplicationUncheckedUpdateInput;

const staffName = { select: { id: true, name: true } } as const;

@Injectable()
export class StaffApplicationsService {
  constructor(private readonly prisma: PrismaService) {}

  async stats() {
    const { application, applicantInfo, user } = this.prisma.client;
    const [users, statuses, reviews, grades] = await Promise.all([
      user.count({ where: { role: 'user' } }),
      application.groupBy({ by: ['status'], _count: true }),
      application.groupBy({
        by: ['reviewStatus'],
        where: { status: 'submitted' },
        _count: true,
      }),
      applicantInfo.groupBy({
        by: ['grade'],
        where: { application: { status: 'submitted' } },
        _count: true,
        orderBy: { grade: 'asc' },
      }),
    ]);
    const status = new Map(statuses.map((s) => [s.status, s._count]));
    const review = new Map(reviews.map((r) => [r.reviewStatus, r._count]));
    return {
      users,
      draft: status.get('draft') ?? 0,
      submitted: status.get('submitted') ?? 0,
      review: {
        pending: review.get('pending') ?? 0,
        approved: review.get('approved') ?? 0,
        needs_fix: review.get('needs_fix') ?? 0,
        fixed: review.get('fixed') ?? 0,
      },
      submittedByGrade: grades.map((g) => ({
        grade: g.grade,
        count: g._count,
      })),
    };
  }

  async list(query: ListApplicationsDto) {
    const { search, status, reviewStatus, result, page, pageSize } = query;
    const where: Prisma.ApplicationWhereInput = {
      status,
      reviewStatus,
      result,
      // ทุกคำที่พิมพ์ต้องเจอ จึงค้นชื่อพร้อมนามสกุลได้
      ...(search && {
        AND: search.split(/\s+/).map((word) => {
          const match = {
            contains: escapeLike(word),
            mode: 'insensitive' as const,
          };
          return {
            OR: [
              { user: { email: match } },
              ...(
                [
                  'firstNameTh',
                  'lastNameTh',
                  'firstNameEn',
                  'lastNameEn',
                  'nickname',
                  'phone',
                  'school',
                ] as const
              ).map((field) => ({ info: { [field]: match } })),
            ],
          };
        }),
      }),
    };
    const [total, items] = await this.prisma.client.$transaction([
      this.prisma.client.application.count({ where }),
      this.prisma.client.application.findMany({
        where,
        select: {
          id: true,
          status: true,
          submittedAt: true,
          reviewStatus: true,
          result: true,
          user: { select: { email: true } },
          info: {
            select: {
              firstNameTh: true,
              lastNameTh: true,
              nickname: true,
              school: true,
              grade: true,
              phone: true,
            },
          },
        },
        orderBy: [
          { submittedAt: { sort: 'desc', nulls: 'last' } },
          { id: 'asc' },
        ],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return { total, page, pageSize, items };
  }

  async get(id: string) {
    const application = await this.prisma.client.application.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        submittedAt: true,
        result: true,
        reviewStatus: true,
        reviewNote: true,
        reviewedAt: true,
        reviewedBy: staffName,
        updatedBy: staffName,
        updatedAt: true,
        user: { select: { email: true, name: true } },
        info: true,
        fixMessage: true,
        fixRequestedAt: true,
        fixSentAt: true,
        fixDeadlineAt: true,
        fixEditAllowed: true,
        infoEditAllowed: true,
        files: {
          select: { ...fileFields.select, needsFix: true, fixedAt: true },
        },
        fixRequests: {
          select: {
            id: true,
            type: true,
            reason: true,
            status: true,
            createdAt: true,
            decidedAt: true,
            decidedBy: staffName,
          },
          orderBy: { createdAt: 'desc' },
        },
      },
    });
    if (!application) throw new NotFoundException('ไม่พบใบสมัคร');
    return {
      ...application,
      info: application.info && toInfoResponse(application.info),
    };
  }

  async updateInfo(staffId: string, id: string, dto: UpdateInfoDto) {
    const cleared = requiredInfo.filter((field) => dto[field] === null);
    if (cleared.length) {
      throw new BadRequestException(`ล้างช่องบังคับไม่ได้: ${cleared.join(', ')}`);
    }
    return this.updateSubmitted(id, async (tx) => {
      await tx.application.update({
        where: { id },
        data: {
          updatedById: staffId,
          info: { update: toInfoData(dto) as Prisma.ApplicantInfoUpdateInput },
        },
      });
    });
  }

  review(staffId: string, id: string, { status, note }: ReviewDto) {
    return this.updateSubmitted(id, async (tx) => {
      if (status === 'fixed') {
        const current = await tx.application.findUniqueOrThrow({
          where: { id },
          select: { reviewStatus: true },
        });
        // แก้โน้ตระหว่างรอตรวจใหม่ได้ แต่ตั้งแทนน้องไม่ได้
        if (current.reviewStatus !== 'fixed') {
          throw new BadRequestException('สถานะนี้ตั้งเองไม่ได้');
        }
      }
      await tx.application.update({
        where: { id },
        data: {
          ...((status === 'approved' || status === 'pending') && noFix),
          reviewStatus: status,
          reviewNote: note || null,
          reviewedAt: new Date(),
          reviewedById: staffId,
        },
      });
    });
  }

  // แจ้งซ้ำคือแทนเรื่องเดิม นับกำหนดเวลาใหม่จากวันที่แจ้งครั้งล่าสุด
  requestFix(staffId: string, id: string, { files, message }: FixRequestDto) {
    return this.updateSubmitted(id, async (tx) => {
      const now = new Date();
      const settings = await tx.campSettings.findUnique({ where: { id: 1 } });
      const fixDays = Math.max(1, settings?.fixDays ?? 3);
      const { userId } = await tx.application.update({
        where: { id },
        data: {
          ...noFix,
          fixMessage: message,
          fixRequestedAt: now,
          // รวมแล้วไม่เกิน FIX_MAX_TOTAL_DAYS วันนับจากวันแจ้ง ค่า fixDays เกินกว่านั้นให้ครอบลง
          fixDeadlineAt: new Date(
            now.getTime() + Math.min(fixDays, FIX_MAX_TOTAL_DAYS) * DAY_MS,
          ),
          reviewStatus: 'needs_fix',
          reviewedAt: now,
          reviewedById: staffId,
        },
      });
      const { count } = await tx.applicationFile.updateMany({
        where: { applicationId: id, type: { in: files } },
        data: { needsFix: true },
      });
      if (count !== files.length) {
        throw new BadRequestException('มีเอกสารที่น้องไม่ได้แนบไว้');
      }
      // เนื้อเมลเหมือนกันทุกฉบับ ถ้ายังมีฉบับที่รอส่งอยู่ไม่ต้องเพิ่ม
      const job = { userId, type: 'fix_requested' } as const;
      const waiting = await tx.emailJob.count({
        where: { ...job, status: 'pending' },
      });
      if (!waiting) await tx.emailJob.create({ data: job });
    });
  }

  // พิจารณาคำขอยืดเวลา / ขอเปิดสิทธิ์แก้เอกสาร / ขอแก้ไขข้อมูลของน้อง
  decideFixRequest(
    staffId: string,
    id: string,
    rid: string,
    { approve }: DecideFixRequestDto,
  ) {
    return this.updateSubmitted(id, async (tx) => {
      const now = new Date();
      const application = await tx.application.findUniqueOrThrow({
        where: { id },
        select: { fixRequestedAt: true, fixDeadlineAt: true },
      });
      const request = await tx.fixRequest.findUnique({ where: { id: rid } });
      if (!request || request.applicationId !== id) {
        throw new NotFoundException('ไม่พบคำขอ');
      }
      if (request.status !== 'pending') {
        throw new ConflictException('คำขอนี้ได้รับการพิจารณาแล้ว');
      }
      if (!approve) {
        await tx.fixRequest.update({
          where: { id: rid },
          data: { status: 'denied', decidedAt: now, decidedById: staffId },
        });
        return;
      }
      if (!application.fixRequestedAt) {
        throw new ConflictException('ไม่มีคำขอแก้เอกสารที่เปิดอยู่');
      }
      const settings = await tx.campSettings.findUnique({ where: { id: 1 } });
      const fixDays = Math.max(1, settings?.fixDays ?? 3);
      // ต่อจากกำหนดเดิมถ้ายังไม่เลย ไม่งั้นนับจากตอนนี้ แต่รวมแล้วไม่เกิน 7 วันนับจากวันแจ้ง
      const base =
        application.fixDeadlineAt && application.fixDeadlineAt > now
          ? application.fixDeadlineAt
          : now;
      // อนุมัติต้องให้เวลาล่วงหน้าเสมอ ไม่สั้นกว่า base (ซึ่งไม่ต่ำกว่า now และกำหนดเดิม)
      const deadline = new Date(
        Math.max(
          base.getTime(),
          Math.min(
            base.getTime() + fixDays * DAY_MS,
            application.fixRequestedAt.getTime() + FIX_MAX_TOTAL_DAYS * DAY_MS,
          ),
        ),
      );
      await tx.application.update({
        where: { id },
        data: {
          fixDeadlineAt: deadline,
          // อนุมัติ type fix = แก้ไฟล์ได้ทุกชนิดในรอบนี้, type data = แก้ข้อมูลได้ในรอบนี้
          ...(request.type === 'fix' && { fixEditAllowed: true }),
          ...(request.type === 'data' && { infoEditAllowed: true }),
        },
      });
      await tx.fixRequest.update({
        where: { id: rid },
        data: { status: 'approved', decidedAt: now, decidedById: staffId },
      });
    });
  }

  setResult(staffId: string, id: string, result: ApplicationResult) {
    return this.updateSubmitted(id, async (tx) => {
      await tx.application.update({
        where: { id },
        data: { result, updatedById: staffId },
      });
    });
  }

  // ฉบับร่างเป็นของน้อง staff แก้ได้หลังน้องกดส่งแล้วเท่านั้น
  // ล็อกใบสมัครไว้ กันชนกับน้องที่กำลังอัปไฟล์แก้
  private async updateSubmitted(
    id: string,
    run: (tx: Prisma.TransactionClient) => Promise<void>,
  ) {
    await this.prisma.client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM application WHERE id = ${id} FOR UPDATE`;
      const current = await tx.application.findUnique({
        where: { id },
        select: { status: true },
      });
      if (!current) throw new NotFoundException('ไม่พบใบสมัคร');
      if (current.status !== 'submitted') {
        throw new ConflictException('น้องยังไม่ได้ส่งใบสมัคร');
      }
      await run(tx);
    });
    return this.get(id);
  }
}

// กัน % และ _ ที่พิมพ์ค้นหาไปทำงานเป็น wildcard
function escapeLike(text: string) {
  return text.replace(/[\\%_]/g, '\\$&');
}
