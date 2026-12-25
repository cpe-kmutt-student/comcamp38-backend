import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { assertSection, type StaffUser } from '../staff/grading.service';
import type { CreateQuestionDto, QuestionDto } from './questions.dto';

// มีคนส่งใบสมัครแล้ว ชุดคำถามและคะแนนเต็มต้องคงเดิม ไม่งั้นแต่ละคนได้ข้อสอบไม่เท่ากัน
@Injectable()
export class QuestionsService {
  constructor(private readonly prisma: PrismaService) {}

  async list() {
    const [questions, submitted] = await Promise.all([
      this.prisma.client.question.findMany({
        select: {
          id: true,
          section: true,
          order: true,
          prompt: true,
          maxScore: true,
        },
        orderBy: [{ section: 'asc' }, { order: 'asc' }],
      }),
      this.countSubmitted(this.prisma.client),
    ]);
    return { questions, isLocked: submitted > 0 };
  }

  async create(
    user: StaffUser,
    { section, prompt, maxScore }: CreateQuestionDto,
  ) {
    assertSection(user, section);
    await this.change(async (tx) => {
      await this.assertUnlocked(tx);
      const { _max } = await tx.question.aggregate({
        where: { section },
        _max: { order: true },
      });
      await tx.question.create({
        data: { section, prompt, maxScore, order: (_max.order ?? 0) + 1 },
      });
    });
    return this.list();
  }

  async update(user: StaffUser, id: string, dto: QuestionDto) {
    await this.change(async (tx) => {
      const question = await this.find(tx, user, id);
      if (question.maxScore !== dto.maxScore) await this.assertUnlocked(tx);
      await tx.question.update({ where: { id }, data: dto });
    });
    return this.list();
  }

  async remove(user: StaffUser, id: string) {
    await this.change(async (tx) => {
      await this.find(tx, user, id);
      await this.assertUnlocked(tx);
      if (await tx.answer.count({ where: { questionId: id } })) {
        throw new ConflictException('มีน้องตอบข้อนี้แล้ว ลบไม่ได้');
      }
      await tx.question.delete({ where: { id } });
    });
    return this.list();
  }

  // ให้แก้ทีละคน เลขข้อจะได้ไม่ชนกัน
  private async change(run: (tx: Prisma.TransactionClient) => Promise<void>) {
    await this.prisma.client.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(38)`;
      await run(tx);
    });
  }

  private async find(
    tx: Prisma.TransactionClient,
    user: StaffUser,
    id: string,
  ) {
    const question = await tx.question.findUnique({ where: { id } });
    if (!question) throw new NotFoundException('ไม่พบคำถาม');
    assertSection(user, question.section);
    return question;
  }

  private countSubmitted(db: Prisma.TransactionClient) {
    return db.application.count({ where: { status: 'submitted' } });
  }

  private async assertUnlocked(tx: Prisma.TransactionClient) {
    if (await this.countSubmitted(tx)) {
      throw new ForbiddenException('มีคนส่งใบสมัครแล้ว แก้ได้เฉพาะข้อความคำถาม');
    }
  }
}
