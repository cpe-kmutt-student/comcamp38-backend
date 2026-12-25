import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { QuestionSection, UserRole } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { PageDto, ScoreDto } from './staff.dto';

export interface StaffUser {
  id: string;
  role: UserRole;
}

// คนตรวจเห็นแค่ id ใบสมัครกับคำตอบ ไม่เห็นชื่อหรือโรงเรียนของน้อง
@Injectable()
export class GradingService {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    user: StaffUser,
    section: QuestionSection,
    { page, pageSize }: PageDto,
  ) {
    assertSection(user, section);
    const where = { status: 'submitted' } as const;
    const [total, questions, applications] = await Promise.all([
      this.prisma.client.application.count({ where }),
      this.prisma.client.question.count({ where: { section } }),
      this.prisma.client.application.findMany({
        where,
        select: {
          id: true,
          answers: {
            where: { question: { section } },
            select: { scores: { select: { graderId: true } } },
          },
        },
        orderBy: [{ submittedAt: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return {
      total,
      page,
      pageSize,
      questions,
      items: applications.map(({ id, answers }) => ({
        applicationId: id,
        graded: answers.filter((a) => a.scores.length > 0).length,
        gradedByMe: answers.filter((a) =>
          a.scores.some((s) => s.graderId === user.id),
        ).length,
      })),
    };
  }

  async get(user: StaffUser, section: QuestionSection, applicationId: string) {
    assertSection(user, section);
    const application = await this.prisma.client.application.findFirst({
      where: { id: applicationId, status: 'submitted' },
      select: {
        id: true,
        answers: {
          where: { question: { section } },
          orderBy: { question: { order: 'asc' } },
          select: {
            id: true,
            content: true,
            question: {
              select: { id: true, order: true, prompt: true, maxScore: true },
            },
            scores: {
              orderBy: { createdAt: 'asc' },
              select: {
                score: true,
                comment: true,
                updatedAt: true,
                grader: { select: { id: true, name: true } },
              },
            },
          },
        },
      },
    });
    if (!application) throw new NotFoundException('ไม่พบใบสมัครที่ส่งแล้ว');
    return { applicationId: application.id, answers: application.answers };
  }

  // หนึ่งคนให้ได้หนึ่งคะแนนต่อข้อ ส่งซ้ำคือแก้คะแนนของตัวเอง
  async score(user: StaffUser, answerId: string, { score, comment }: ScoreDto) {
    const answer = await this.prisma.client.answer.findFirst({
      where: { id: answerId, application: { status: 'submitted' } },
      select: { question: { select: { section: true, maxScore: true } } },
    });
    if (!answer) throw new NotFoundException('ไม่พบคำตอบ');
    const { section, maxScore } = answer.question;
    assertSection(user, section);
    if (score > maxScore) {
      throw new BadRequestException(`คะแนนเต็มข้อนี้คือ ${maxScore}`);
    }
    const data = { score, comment: comment || null };
    return this.prisma.client.answerScore.upsert({
      where: { answerId_graderId: { answerId, graderId: user.id } },
      create: { answerId, graderId: user.id, ...data },
      update: data,
      select: { answerId: true, score: true, comment: true, updatedAt: true },
    });
  }
}

// ชื่อ section ตรงกับชื่อ role ของฝ่ายที่ตรวจ
export function assertSection(user: StaffUser, section: QuestionSection) {
  if (user.role !== 'admin' && user.role !== section) {
    throw new ForbiddenException('ตรวจได้เฉพาะคำถามของฝ่ายตัวเอง');
  }
}
