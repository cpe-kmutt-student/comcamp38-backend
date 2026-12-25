import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { Mailer } from '@nestjs/mail';
import { FileType, type ApplicantInfo, type Prisma } from '@prisma/client';
import { isMailEnabled } from '../../mail.config';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ApplicationReceivedMail,
  type ApplicationReceived,
} from './application-received.mail';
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
  private readonly logger = new Logger(ApplicationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: Mailer,
  ) {}

  async get(userId: string) {
    const application = await this.prisma.client.application.findUnique({
      where: { userId },
      select: {
        status: true,
        submittedAt: true,
        info: true,
        answers: { select: { questionId: true, content: true } },
        files: fileFields,
      },
    });

    // ไม่ส่ง result ออกไป เพราะน้องจะเห็นผลก่อนวันประกาศ
    return {
      status: application?.status ?? 'draft',
      submittedAt: application?.submittedAt ?? null,
      info: application?.info ? toInfoResponse(application.info) : null,
      answers: application?.answers ?? [],
      files: application?.files ?? [],
    };
  }

  getQuestions() {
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
    const submittedAt = new Date();
    let nickname = '';
    await this.withDraft(userId, async (tx, applicationId) => {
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
        data: { status: 'submitted', submittedAt },
      });
      nickname = info?.nickname ?? '';
    });

    // ส่งหลังบันทึกเสร็จและไม่รอผล เมลมีปัญหาใบสมัครก็ยังสำเร็จ
    void this.sendReceivedMail(userId, { nickname, submittedAt });
    return this.get(userId);
  }

  private async sendReceivedMail(userId: string, data: ApplicationReceived) {
    if (!isMailEnabled()) return;
    try {
      const { email } = await this.prisma.client.user.findUniqueOrThrow({
        where: { id: userId },
        select: { email: true },
      });
      await this.mailer.send(ApplicationReceivedMail, {
        to: { address: email },
        data,
      });
    } catch (error) {
      this.logger.error(
        `ส่งเมลยืนยันใบสมัครไม่สำเร็จ userId=${userId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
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
