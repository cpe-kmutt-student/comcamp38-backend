import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { FileType, type ApplicantInfo, type Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import type { SaveAnswersDto, UpdateInfoDto } from './application.dto';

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
        status: true,
        submittedAt: true,
        result: true,
        info: true,
        answers: { select: { questionId: true, content: true } },
        files: fileFields,
      },
    });

    const { isAnnounced, ...period } = await this.settings.get();
    return {
      status: application?.status ?? 'draft',
      submittedAt: application?.submittedAt ?? null,
      info: application?.info ? toInfoResponse(application.info) : null,
      answers: application?.answers ?? [],
      files: application?.files ?? [],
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

    await this.withDraft(userId, async (tx, applicationId) => {
      await tx.applicantInfo.upsert({
        where: { applicationId },
        create: {
          ...(data as Prisma.ApplicantInfoUncheckedCreateInput),
          applicationId,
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
