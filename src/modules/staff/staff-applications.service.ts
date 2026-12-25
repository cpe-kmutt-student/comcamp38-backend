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
import type { ListApplicationsDto, ReviewDto } from './staff.dto';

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
        files: fileFields,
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
    return this.updateSubmitted(id, {
      updatedById: staffId,
      info: { update: toInfoData(dto) as Prisma.ApplicantInfoUpdateInput },
    });
  }

  review(staffId: string, id: string, { status, note }: ReviewDto) {
    return this.updateSubmitted(id, {
      reviewStatus: status,
      reviewNote: note || null,
      reviewedAt: new Date(),
      reviewedById: staffId,
    });
  }

  setResult(staffId: string, id: string, result: ApplicationResult) {
    return this.updateSubmitted(id, { result, updatedById: staffId });
  }

  // ฉบับร่างเป็นของน้อง staff แก้ได้หลังน้องกดส่งแล้วเท่านั้น
  // ส่งแล้วไม่มีทางกลับเป็นร่าง จึงเช็กก่อนแก้ได้โดยไม่ต้องล็อก
  private async updateSubmitted(
    id: string,
    data: Prisma.ApplicationUncheckedUpdateInput,
  ) {
    const current = await this.prisma.client.application.findUnique({
      where: { id },
      select: { status: true },
    });
    if (!current) throw new NotFoundException('ไม่พบใบสมัคร');
    if (current.status !== 'submitted') {
      throw new ConflictException('น้องยังไม่ได้ส่งใบสมัคร');
    }
    await this.prisma.client.application.update({ where: { id }, data });
    return this.get(id);
  }
}

// กัน % และ _ ที่พิมพ์ค้นหาไปทำงานเป็น wildcard
function escapeLike(text: string) {
  return text.replace(/[\\%_]/g, '\\$&');
}
