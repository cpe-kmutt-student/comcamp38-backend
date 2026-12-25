import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import {
  InMemoryMailTransport,
  MailConnectionError,
  MailRecipientsRejectedError,
  MailSmtpError,
  MailTransport,
} from '@nestjs/mail';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { EmailQueueService } from '../src/modules/email/email-queue.service';
import { prisma } from '../src/prisma/prisma.client';

// ปิด backend ตัวอื่นที่ใช้ database เดียวกันก่อน ไม่งั้นมันจะแย่งส่งเมลในคิว
describe('Email queue (e2e)', () => {
  const run = randomUUID();
  const where = { user: { email: { endsWith: `@${run}.test` } } };
  const mail = new InMemoryMailTransport();
  let app: INestApplication<App>;
  let queue: EmailQueueService;

  async function newJobs(count: number) {
    const ids: string[] = [];
    for (let i = 0; i < count; i++) {
      const { id } = await prisma.emailJob.create({
        data: {
          type: 'application_received',
          user: {
            create: {
              id: randomUUID(),
              name: 'e2e',
              email: `${randomUUID()}@${run}.test`,
              application: {
                create: {
                  status: 'submitted',
                  submittedAt: new Date(),
                  info: { create: { nickname: `น้อง${i}` } },
                },
              },
            },
          },
        },
      });
      ids.push(id);
    }
    return ids;
  }

  const job = (id: string) =>
    prisma.emailJob.findUniqueOrThrow({ where: { id } });
  const makeDue = () =>
    prisma.emailJob.updateMany({
      where: { ...where, status: 'pending' },
      data: { nextAttemptAt: new Date(0) },
    });
  const minutesLeft = (date: Date) =>
    Math.round((date.getTime() - Date.now()) / 60_000);
  const failWith = (error: Error) =>
    jest.spyOn(mail, 'send').mockRejectedValue(error);

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MailTransport)
      .useValue(mail)
      .compile();
    app = module.createNestApplication({ bodyParser: false });
    setupApp(app);
    await app.init();
    queue = app.get(EmailQueueService);
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    delete process.env.MAIL_DAILY_LIMIT;
    mail.clear();
    queue['pausedUntil'] = 0;
    await prisma.application.deleteMany({ where });
    await prisma.user.deleteMany({ where: where.user });
  });

  afterAll(() => app.close());

  it('ส่งครั้งเดียว แม้สั่งพร้อมกันหรือสั่งซ้ำ', async () => {
    const [id] = await newJobs(1);
    await Promise.all([queue.sendDue(where), queue.sendDue(where)]);
    await queue.sendDue(where);
    expect(mail.mails).toHaveLength(1);
    expect(mail.mails[0].html).toContain('น้อง0');
    expect(await job(id)).toMatchObject({ status: 'sent', attempts: 1 });
  });

  it('ครบโควตาแล้วหยุด พอพ้น 24 ชั่วโมงส่งต่อเอง', async () => {
    await newJobs(3);
    const already = await prisma.emailJob.count({
      where: { sentAt: { gt: new Date(Date.now() - 86_400_000) } },
    });
    process.env.MAIL_DAILY_LIMIT = String(already + 2);
    await queue.sendDue(where);
    await queue.sendDue(where);
    expect(mail.mails).toHaveLength(2);

    await prisma.emailJob.updateMany({
      where: { ...where, status: 'sent' },
      data: { sentAt: new Date(Date.now() - 25 * 3_600_000) },
    });
    await queue.sendDue(where);
    expect(mail.mails).toHaveLength(3);
  });

  it('ล้มชั่วคราวแล้วลองใหม่ เว้นช่วงนานขึ้น จนเลิกและสั่งส่งใหม่ได้', async () => {
    const [id] = await newJobs(1);
    const spy = failWith(
      new MailSmtpError('DATA', { code: 451, text: 'try later' }),
    );
    const waits: number[] = [];
    for (let i = 0; i < 7; i++) {
      await queue.sendDue(where);
      waits.push(minutesLeft((await job(id)).nextAttemptAt));
      await makeDue();
    }
    expect(waits).toEqual([1, 5, 30, 120, 360, 720, 1440]);
    await queue.sendDue(where);
    expect(await job(id)).toMatchObject({ status: 'failed', attempts: 8 });
    expect((await job(id)).lastError).toContain('try later');

    spy.mockRestore();
    await queue.retry(id);
    await queue.sendDue(where);
    expect(await job(id)).toMatchObject({ status: 'sent', lastError: null });
  });

  it('ที่อยู่ไม่มีจริงเลิกทันที ฉบับอื่นยังส่งต่อ', async () => {
    const [bad, good] = await newJobs(2);
    jest
      .spyOn(mail, 'send')
      .mockRejectedValueOnce(
        new MailRecipientsRejectedError([
          {
            address: 'x',
            code: 550,
            enhancedCode: '5.1.1',
            response: 'no user',
          },
        ]),
      );
    await queue.sendDue(where);
    expect((await job(bad)).status).toBe('failed');
    expect((await job(good)).status).toBe('sent');
  });

  it.each([
    new MailSmtpError('AUTH', { code: 535, text: 'bad password' }),
    new MailSmtpError('DATA', {
      code: 550,
      enhancedCode: '5.4.5',
      text: 'Daily user sending limit exceeded',
    }),
  ])('ปัญหาที่บัญชีหยุดทั้งคิวโดยไม่นับครั้ง: %s', async (error) => {
    const ids = await newJobs(2);
    const spy = failWith(error);
    await queue.sendDue(where);
    await makeDue();
    await queue.sendDue(where);
    expect(spy).toHaveBeenCalledTimes(1);
    for (const id of ids) {
      expect(await job(id)).toMatchObject({ status: 'pending', attempts: 0 });
    }
  });

  it('ต่อ mail server ไม่ได้ พักก่อน ไม่ไล่ยิงทั้งคิว', async () => {
    await newJobs(3);
    const spy = failWith(new MailConnectionError('down', { permanent: false }));
    await queue.sendDue(where);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('โปรแกรมดับระหว่างส่ง ไม่ส่งซ้ำทันที แต่กลับมาส่งเองภายหลัง', async () => {
    const [id] = await newJobs(1);
    jest
      .spyOn(queue as never, 'attempt')
      .mockResolvedValueOnce(undefined as never);
    await queue.sendDue(where);
    expect(mail.mails).toHaveLength(0);
    expect(minutesLeft((await job(id)).nextAttemptAt)).toBe(10);
    await makeDue();
    await queue.sendDue(where);
    expect((await job(id)).status).toBe('sent');
  });

  it('หน้าคิวเป็นของ admin เท่านั้น', async () => {
    const [failed] = await newJobs(1);
    await prisma.emailJob.update({
      where: { id: failed },
      data: { status: 'failed', lastError: 'no user' },
    });
    const as = async (role: 'admin' | 'regis') => {
      const agent = request.agent(app.getHttpServer());
      const { body } = await agent
        .post('/api/auth/sign-up/email')
        .set('Origin', process.env.FRONTEND_URL ?? 'http://localhost:3000')
        .send({
          name: role,
          email: `${role}@${run}.test`,
          password: randomUUID(),
        })
        .expect(200);
      await prisma.user.update({ where: { id: body.user.id }, data: { role } });
      return agent;
    };
    await request(app.getHttpServer()).get('/api/staff/emails').expect(401);
    const regis = await as('regis');
    await regis.get('/api/staff/emails').expect(403);
    await regis.post(`/api/staff/emails/${failed}/retry`).expect(403);

    const admin = await as('admin');
    const { body } = await admin.get('/api/staff/emails').expect(200);
    expect(body).toMatchObject({ enabled: true, dailyLimit: 400 });
    expect(body.failed).toContainEqual(
      expect.objectContaining({ id: failed, lastError: 'no user' }),
    );
    await admin.post(`/api/staff/emails/${failed}/retry`).expect(200);
    await admin.post(`/api/staff/emails/${failed}/retry`).expect(409);
    await admin.post(`/api/staff/emails/${randomUUID()}/retry`).expect(404);
  });
});
