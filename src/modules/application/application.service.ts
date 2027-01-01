import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import {
  FileType,
  type ApplicantInfo,
  type ApplicationStatus,
  type Prisma,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import type {
  CreateFixRequestDto,
  SaveAnswersDto,
  UpdateInfoDto,
} from './application.dto';

export const requiredInfo = [
  'prefixTh',
  'firstNameTh',
  'lastNameTh',
  'firstNameEn',
  'lastNameEn',
  'nickname',
  'nationalId',
  'birthDate',
  'phone',
  'school',
  'grade',
  'studyPlan',
  'gpax',
  'guardianName',
  'guardianRelation',
  'guardianPhone',
  'shirtSize',
] as const satisfies readonly (keyof ApplicantInfo)[];

// ร่าง: ต้องครบทุกชนิด รอรายการจริงจากฝ่ายทะเบียน
const requiredFiles = Object.values(FileType);

// ไม่ส่ง storageKey ออกไป
export const fileFields = {
  select: {
    type: true,
    originalName: true,
    mimeType: true,
    sizeBytes: true,
    updatedAt: true,
  },
} as const;

@Injectable()
export class ApplicationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  async get(userId: string) {
    const application = await this.prisma.client.application.findUnique({
      where: { userId },
      select: {
        id: true,
        status: true,
        submittedAt: true,
        result: true,
        info: true,
        answers: { select: { questionId: true, content: true } },
        fixMessage: true,
        fixRequestedAt: true,
        fixSentAt: true,
        fixDeadlineAt: true,
        fixEditAllowed: true,
        infoEditAllowed: true,
        files: {
          select: { ...fileFields.select, needsFix: true, fixedAt: true },
        },
      },
    });

    // รอบ = ตั้งแต่ทะเบียนแจ้งให้แก้ล่าสุด คำขอของรอบก่อนไม่โผล่มาบังรอบใหม่
    const fixRequests = application?.fixRequestedAt
      ? await this.prisma.client.fixRequest.findMany({
          where: {
            applicationId: application.id,
            createdAt: { gte: application.fixRequestedAt },
          },
          select: {
            id: true,
            type: true,
            reason: true,
            status: true,
            createdAt: true,
            decidedAt: true,
          },
          orderBy: { createdAt: 'desc' },
        })
      : [];

    const { isAnnounced, ...period } = await this.settings.get();
    return {
      status: application?.status ?? 'draft',
      submittedAt: application?.submittedAt ?? null,
      info: application?.info ? toInfoResponse(application.info) : null,
      answers: application?.answers ?? [],
      files: (application?.files ?? []).map(
        ({ needsFix: _needsFix, fixedAt: _fixedAt, ...file }) => file,
      ),
      fix: application?.fixRequestedAt
        ? {
            message: application.fixMessage ?? '',
            requestedAt: application.fixRequestedAt,
            deadline: application.fixDeadlineAt ?? null,
            sentAt: application.fixSentAt,
            fixEditAllowed: application.fixEditAllowed,
            infoEditAllowed: application.infoEditAllowed,
            files: application.files
              .filter((file) => file.needsFix)
              .map((file) => ({
                type: file.type,
                isFixed: file.fixedAt !== null,
              })),
          }
        : null,
      fixRequests,
      period,
      // ก่อนวันประกาศเป็น null เสมอ ห้ามส่งผลจริงออกไปก่อน
      result:
        isAnnounced && application?.status === 'submitted'
          ? application.result
          : null,
    };
  }

  // ก่อนวันเปิดรับยังไม่ให้เห็นคำถาม
  async getQuestions() {
    const { openAt } = await this.settings.get();
    if (openAt && openAt > new Date()) return [];
    return this.prisma.client.question.findMany({
      select: {
        id: true,
        section: true,
        order: true,
        prompt: true,
        maxScore: true,
      },
      orderBy: [{ section: 'asc' }, { order: 'asc' }],
    });
  }

  async updateInfo(userId: string, dto: UpdateInfoDto) {
    const data = toInfoData(dto);

    // ล็อกใบสมัครก่อนตัดสินว่ายังแก้ได้ไหม กันชนกับ staff ที่กำลังแจ้งแก้/อนุมัติ
    await this.prisma.client.$transaction(async (tx) => {
      await tx.application.createMany({
        data: { userId },
        skipDuplicates: true,
      });
      await tx.$queryRaw`SELECT id FROM application WHERE "userId" = ${userId} FOR UPDATE`;
      const application = await tx.application.findUniqueOrThrow({
        where: { userId },
      });
      // ร่างแก้ได้เฉพาะช่วงรับสมัครเหมือนเดิม
      if (application.status === 'draft') {
        await this.settings.assertOpen(tx);
      } else if (
        application.status !== 'submitted' ||
        !application.infoEditAllowed ||
        !this.isFixRoundOpen(application)
      ) {
        throw new ConflictException('ส่งใบสมัครแล้ว แก้ไขไม่ได้');
      }
      await tx.applicantInfo.upsert({
        where: { applicationId: application.id },
        create: {
          ...(data as Prisma.ApplicantInfoUncheckedCreateInput),
          applicationId: application.id,
        },
        update: data,
      });
    });
    return this.get(userId);
  }

  async saveAnswers(userId: string, { answers }: SaveAnswersDto) {
    await this.withDraft(userId, async (tx, applicationId) => {
      const known = await tx.question.count({
        where: { id: { in: answers.map((answer) => answer.questionId) } },
      });
      if (known !== answers.length) {
        throw new BadRequestException('มีคำถามที่ไม่อยู่ในระบบ');
      }

      for (const { questionId, content } of answers) {
        await tx.answer.upsert({
          where: {
            applicationId_questionId: { applicationId, questionId },
          },
          create: { applicationId, questionId, content },
          update: { content },
        });
      }
    });
    return this.get(userId);
  }

  async submit(userId: string) {
    await this.withDraft(userId, async (tx, applicationId) => {
      // รอให้การแก้ชุดคำถามเสร็จก่อน (ล็อกเดียวกับ QuestionsService) คนส่งพร้อมกันไม่ต้องรอกันเอง
      await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(38)`;
      const [info, answers, questions, files] = await Promise.all([
        tx.applicantInfo.findUnique({ where: { applicationId } }),
        tx.answer.findMany({ where: { applicationId } }),
        tx.question.findMany({ select: { id: true } }),
        tx.applicationFile.findMany({
          where: { applicationId },
          select: { type: true },
        }),
      ]);

      const answered = new Set(
        answers.filter((a) => a.content.trim()).map((a) => a.questionId),
      );
      const missing = {
        info: requiredInfo.filter((field) => info?.[field] == null),
        questions: questions.map((q) => q.id).filter((id) => !answered.has(id)),
        files: requiredFiles.filter(
          (type) => !files.some((file) => file.type === type),
        ),
      };
      if (Object.values(missing).some((list) => list.length)) {
        throw new BadRequestException({
          statusCode: 400,
          error: 'Bad Request',
          message: 'ใบสมัครยังไม่ครบ',
          missing,
        });
      }

      await tx.application.update({
        where: { id: applicationId },
        data: { status: 'submitted', submittedAt: new Date() },
      });
      // เข้าคิวพร้อมการส่งใบสมัคร เมลจึงไม่หายและไม่ทำให้การส่งล้ม
      await tx.emailJob.create({
        data: { userId, type: 'application_received' },
      });
    });
    return this.get(userId);
  }

  // น้องแก้เอกสารครบแล้ว ส่งกลับให้ทะเบียนตรวจใหม่ ทำได้แม้ปิดรับสมัครแล้ว
  async submitFix(userId: string) {
    await this.prisma.client.$transaction(async (tx) => {
      const application = await this.lock(tx, userId);
      if (!application?.fixRequestedAt || application.fixSentAt) {
        throw new ConflictException('ไม่มีเอกสารที่ต้องแก้');
      }
      const left = await tx.applicationFile.count({
        where: { applicationId: application.id, needsFix: true, fixedAt: null },
      });
      if (left) throw new BadRequestException('ยังแก้เอกสารไม่ครบ');
      await tx.application.update({
        where: { id: application.id },
        data: { fixSentAt: new Date(), reviewStatus: 'fixed' },
      });
    });
    return this.get(userId);
  }

  // น้องยื่นคำขอขอยืดเวลา / ขอเปิดสิทธิ์แก้เอกสาร / ขอแก้ไขข้อมูล
  // TODO(Naphat): เงื่อนไข "เลยกำหนดเวลาแล้ว" ยังไม่ได้บังคับใช้ (ตอนนี้ยื่นได้แม้ยังไม่เลยกำหนด) รอคำตอบจากฝ่ายวิชาการ
  async requestFix(userId: string, dto: CreateFixRequestDto) {
    await this.prisma.client.$transaction(async (tx) => {
      const application = await this.lock(tx, userId);
      if (!application?.fixRequestedAt || application.fixSentAt) {
        throw new ConflictException('ไม่มีคำขอแก้เอกสารที่เปิดอยู่');
      }
      // รอบ = ตั้งแต่ทะเบียนแจ้งให้แก้ล่าสุด คำขอรอบก่อนไม่นับ
      const round = {
        applicationId: application.id,
        createdAt: { gte: application.fixRequestedAt },
      };
      const pending = await tx.fixRequest.count({
        where: { ...round, status: 'pending' },
      });
      if (pending) {
        throw new ConflictException('มีคำขอที่รอพิจารณาอยู่แล้ว');
      }
      const approved = await tx.fixRequest.count({
        where: { ...round, type: dto.type, status: 'approved' },
      });
      if (approved) {
        const already = {
          extend: 'รอบนี้ขอยืดเวลาไปแล้ว ยื่นได้รอบละครั้ง',
          fix: 'รอบนี้ขอเปิดสิทธิ์แก้เอกสารไปแล้ว ยื่นได้รอบละครั้ง',
          data: 'รอบนี้ขอแก้ไขข้อมูลไปแล้ว ยื่นได้รอบละครั้ง',
        } as const;
        throw new ConflictException(already[dto.type]);
      }
      await tx.fixRequest.create({
        data: {
          applicationId: application.id,
          type: dto.type,
          reason: dto.reason,
        },
      });
    });
    return this.get(userId);
  }

  // อัปไฟล์ได้ตอนเป็นฉบับร่าง หรือเฉพาะไฟล์ที่ทะเบียนแจ้งให้แก้
  async withEditableFile(
    userId: string,
    type: FileType,
    run: (
      tx: Prisma.TransactionClient,
      applicationId: string,
      isFix: boolean,
    ) => Promise<void>,
  ) {
    const isFix = await this.prisma.client.$transaction(async (tx) => {
      const application = await this.lock(tx, userId);
      if (application?.status !== 'submitted') return false;
      this.assertDeadline(application);
      if (!(await this.canFix(userId, type, tx))) {
        throw new ConflictException('ส่งใบสมัครแล้ว แก้ไขไม่ได้');
      }
      await run(tx, application.id, true);
      return true;
    });
    if (!isFix) {
      await this.withDraft(userId, (tx, id) => run(tx, id, false));
    }
  }

  // เลยกำหนดเวลาแล้วปิดสิทธิ์แก้ บอกน้องให้ไปยื่นคำขอ
  private assertDeadline(application: { fixDeadlineAt: Date | null }) {
    if (application.fixDeadlineAt && application.fixDeadlineAt <= new Date()) {
      throw new ConflictException(
        'เกินกำหนดเวลาแก้เอกสารแล้ว ยื่นคำขอขอยืดเวลาได้ที่หน้าใบสมัคร',
      );
    }
  }

  async canFix(
    userId: string,
    type: FileType,
    db: Prisma.TransactionClient = this.prisma.client,
  ) {
    const application = await db.application.findUnique({
      where: { userId },
      select: {
        id: true,
        status: true,
        fixRequestedAt: true,
        fixSentAt: true,
        fixDeadlineAt: true,
        fixEditAllowed: true,
      },
    });
    if (!application || !this.isFixRoundOpen(application)) return false;
    // อนุมัติคำขอ type fix แล้ว แก้ได้ทุกชนิดในรอบนี้ แม้ไฟล์นั้นจะไม่ถูกแจ้งให้แก้
    if (application.fixEditAllowed) return true;
    const count = await db.applicationFile.count({
      where: {
        type,
        needsFix: true,
        applicationId: application.id,
      },
    });
    return count > 0;
  }

  // รอบแก้ไขเปิดอยู่ = ส่งแล้ว ทะเบียนแจ้งแก้ ยังไม่ส่งตรวจใหม่ และยังไม่เลยกำหนด
  private isFixRoundOpen(
    application: {
      status: ApplicationStatus;
      fixRequestedAt: Date | null;
      fixSentAt: Date | null;
      fixDeadlineAt: Date | null;
    } | null,
  ) {
    return (
      application?.status === 'submitted' &&
      application.fixRequestedAt !== null &&
      application.fixSentAt === null &&
      application.fixDeadlineAt !== null &&
      application.fixDeadlineAt > new Date()
    );
  }

  private async lock(tx: Prisma.TransactionClient, userId: string) {
    await tx.$queryRaw`SELECT id FROM application WHERE "userId" = ${userId} FOR UPDATE`;
    return tx.application.findUnique({ where: { userId } });
  }

  // ล็อกใบสมัครไว้ทั้ง transaction กันการแก้ข้อมูลชนกับการกดส่ง
  async withDraft(
    userId: string,
    run: (tx: Prisma.TransactionClient, applicationId: string) => Promise<void>,
  ) {
    await this.prisma.client.$transaction(async (tx) => {
      await tx.application.createMany({
        data: { userId },
        skipDuplicates: true,
      });
      await tx.$queryRaw`SELECT id FROM application WHERE "userId" = ${userId} FOR UPDATE`;
      const { id, status } = await tx.application.findUniqueOrThrow({
        where: { userId },
      });
      if (status !== 'draft') {
        throw new ConflictException('ส่งใบสมัครแล้ว แก้ไขไม่ได้');
      }
      await this.settings.assertOpen(tx);
      await run(tx, id);
    });
  }
}

export function toInfoData({ birthDate, ...rest }: UpdateInfoDto) {
  return {
    ...rest,
    ...(birthDate !== undefined && {
      birthDate: birthDate && new Date(birthDate),
    }),
  } as Prisma.ApplicantInfoUncheckedUpdateInput;
}

// เลขบัตรส่งกลับแค่ 4 ตัวท้าย
export function toInfoResponse(info: ApplicantInfo) {
  const {
    applicationId: _applicationId,
    createdAt: _createdAt,
    updatedAt: _updatedAt,
    nationalId,
    birthDate,
    gpax,
    ...rest
  } = info;
  return {
    ...rest,
    nationalIdLast4: nationalId?.slice(-4) ?? null,
    birthDate: birthDate?.toISOString().slice(0, 10) ?? null,
    gpax: gpax?.toFixed(2) ?? null,
  };
}
