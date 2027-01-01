import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  Mailer,
  MailConnectionError,
  MailMessageError,
  MailRecipientsRejectedError,
  MailSmtpError,
} from '@nestjs/mail';
import { Interval } from '@nestjs/schedule';
import type { EmailJob, Prisma } from '@prisma/client';
import { isMailEnabled, mailDailyLimit } from '../../mail.config';
import { PrismaService } from '../../prisma/prisma.service';
import { ApplicationReceivedMail } from './application-received.mail';
import { FixRequestedMail } from './fix-requested.mail';
import { HelpRepliedMail } from './help-replied.mail';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

// รอก่อนลองครั้งถัดไป ครบทุกช่วงแล้วยังไม่ได้คือ failed รวมประมาณสองวัน
const RETRY_DELAYS = [1, 5, 30, 120, 360, 720, 1440].map((m) => m * MINUTE);

// ระหว่างส่งจองงานไว้เท่านี้ ถ้าโปรแกรมดับกลางทาง ครบเวลาแล้วจะส่งใหม่เอง
const LEASE = 10 * MINUTE;

@Injectable()
export class EmailQueueService {
  private readonly logger = new Logger(EmailQueueService.name);
  private isRunning = false;
  private pausedUntil = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: Mailer,
  ) {}

  @Interval(10_000)
  async tick() {
    // e2e สั่ง sendDue เอง ไม่ให้แต่ละชุดแย่งเมลกัน
    if (!isMailEnabled() || process.env.NODE_ENV === 'test') return;
    try {
      await this.sendDue();
    } catch (error) {
      this.logger.error(`คิวเมลมีปัญหา: ${describe(error)}`);
    }
  }

  // ส่งทีละฉบับจนหมดคิว ครบโควตา หรือ mail server มีปัญหา
  async sendDue(where: Prisma.EmailJobWhereInput = {}) {
    if (this.isRunning) return;
    this.isRunning = true;
    try {
      while (Date.now() >= this.pausedUntil) {
        if ((await this.sentLastDay()) >= mailDailyLimit()) return;
        const job = await this.prisma.client.emailJob.findFirst({
          where: {
            AND: [
              where,
              { status: 'pending', nextAttemptAt: { lte: new Date() } },
            ],
          },
          orderBy: [{ nextAttemptAt: 'asc' }, { createdAt: 'asc' }],
        });
        if (!job) return;
        if (await this.claim(job)) await this.attempt(job);
      }
    } finally {
      this.isRunning = false;
    }
  }

  async overview() {
    const { emailJob } = this.prisma.client;
    const [sentLast24h, pending, failedCount, failed] = await Promise.all([
      this.sentLastDay(),
      emailJob.count({ where: { status: 'pending' } }),
      emailJob.count({ where: { status: 'failed' } }),
      emailJob.findMany({
        where: { status: 'failed' },
        select: {
          id: true,
          type: true,
          attempts: true,
          lastError: true,
          createdAt: true,
          user: { select: { email: true } },
        },
        orderBy: { createdAt: 'asc' },
        take: 100,
      }),
    ]);
    return {
      enabled: isMailEnabled(),
      dailyLimit: mailDailyLimit(),
      sentLast24h,
      pending,
      failedCount,
      failed,
    };
  }

  async retry(id: string) {
    const { count } = await this.prisma.client.emailJob.updateMany({
      where: { id, status: 'failed' },
      data: { status: 'pending', attempts: 0, nextAttemptAt: new Date() },
    });
    if (count) return this.overview();
    const exists = await this.prisma.client.emailJob.count({ where: { id } });
    if (!exists) throw new NotFoundException('ไม่พบอีเมลนี้ในคิว');
    throw new ConflictException('ส่งใหม่ได้เฉพาะอีเมลที่ส่งไม่สำเร็จ');
  }

  // Gmail นับย้อนหลัง 24 ชั่วโมง ไม่ได้เริ่มนับใหม่ตอนเที่ยงคืน
  private sentLastDay() {
    return this.prisma.client.emailJob.count({
      where: { sentAt: { gt: new Date(Date.now() - DAY) } },
    });
  }

  private async claim({ id, nextAttemptAt }: EmailJob) {
    const { count } = await this.prisma.client.emailJob.updateMany({
      where: { id, status: 'pending', nextAttemptAt },
      data: {
        attempts: { increment: 1 },
        nextAttemptAt: new Date(Date.now() + LEASE),
      },
    });
    return count === 1;
  }

  private async attempt(job: EmailJob) {
    let data: Prisma.EmailJobUpdateInput;
    try {
      await this.send(job);
      data = { status: 'sent', sentAt: new Date(), lastError: null };
    } catch (error) {
      data = this.onError(job, error);
    }
    await this.prisma.client.emailJob.update({ where: { id: job.id }, data });
  }

  private async send({ id, type, userId }: EmailJob) {
    const { email, application } =
      await this.prisma.client.user.findUniqueOrThrow({
        where: { id: userId },
        select: {
          email: true,
          application: {
            select: {
              submittedAt: true,
              info: { select: { nickname: true } },
            },
          },
        },
      });
    const delivery = {
      to: { address: email },
      retry: false, // คิวลองซ้ำเองแล้ว
      idempotencyKey: id, // ส่งซ้ำได้ Message-ID เดิม ปลายทางจึงรู้ว่าเป็นฉบับเดียวกัน
    } as const;
    switch (type) {
      case 'application_received':
        await this.mailer.send(ApplicationReceivedMail, {
          ...delivery,
          data: {
            nickname: application?.info?.nickname ?? '',
            submittedAt: application?.submittedAt ?? new Date(),
          },
        });
        break;
      case 'help_replied':
        await this.mailer.send(HelpRepliedMail, delivery);
        break;
      case 'fix_requested':
        await this.mailer.send(FixRequestedMail, delivery);
    }
  }

  private onError(job: EmailJob, error: unknown): Prisma.EmailJobUpdateInput {
    const lastError = describe(error).slice(0, 500);
    const log = `ส่งเมลไม่สำเร็จ id=${job.id}: ${lastError}`;

    // รหัสผ่านผิดหรือเต็มโควตาไม่ใช่ความผิดของเมลฉบับนี้ หยุดทั้งคิวและไม่นับครั้ง
    if (isAccountProblem(error)) {
      this.pause(60 * MINUTE);
      this.logger.error(`${log} หยุดส่งทั้งคิว 1 ชั่วโมง`);
      return {
        attempts: job.attempts,
        nextAttemptAt: new Date(this.pausedUntil),
        lastError,
      };
    }
    if (error instanceof MailConnectionError) this.pause(MINUTE);

    const delay = RETRY_DELAYS[job.attempts];
    const isHopeless =
      error instanceof MailMessageError ||
      (error instanceof MailRecipientsRejectedError && error.permanent);
    if (isHopeless || delay === undefined) {
      this.logger.error(`${log} เลิกลองแล้ว`);
      return { status: 'failed', lastError };
    }
    this.logger.warn(log);
    return { nextAttemptAt: new Date(Date.now() + delay), lastError };
  }

  private pause(ms: number) {
    this.pausedUntil = Date.now() + ms;
  }
}

function isAccountProblem(error: unknown) {
  if (error instanceof MailRecipientsRejectedError) {
    return error.rejected.some((r) => r.enhancedCode === '5.4.5');
  }
  return (
    error instanceof MailSmtpError &&
    (error.enhancedCode === '5.4.5' || // Gmail: ส่งเกินจำนวนต่อวัน
      ['AUTH', 'MAIL FROM'].includes(error.command))
  );
}

function describe(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
