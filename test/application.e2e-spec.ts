import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { InMemoryMailTransport, MailTransport } from '@nestjs/mail';
import { StorageDisk } from '@nestjs/storage';
import { Test } from '@nestjs/testing';
import { FileType } from '@prisma/client';
import sharp from 'sharp';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { EmailQueueService } from '../src/modules/email/email-queue.service';
import { prisma } from '../src/prisma/prisma.client';
import { PrismaService } from '../src/prisma/prisma.service';

const fullInfo = {
  prefixTh: 'นาย',
  firstNameTh: 'ทดสอบ',
  lastNameTh: 'ใจดี',
  firstNameEn: 'Test',
  lastNameEn: 'Jaidee',
  nickname: 'เทส',
  nationalId: '1234567890121',
  birthDate: '2010-05-01',
  phone: '0800000000',
  school: 'โรงเรียนทดสอบ',
  grade: 'ม.5',
  studyPlan: 'วิทย์-คณิต',
  gpax: '3.5',
  guardianName: 'ผู้ปกครอง ทดสอบ',
  guardianRelation: 'แม่',
  guardianPhone: '0800000001',
  shirtSize: 'M',
};

describe('Application (e2e)', () => {
  const run = randomUUID();
  let app: INestApplication<App>;
  let questionId: string;
  const mail = new InMemoryMailTransport();

  // สมัครผู้ใช้ใหม่ แล้วคืนตัวยิง request ที่ login แล้ว
  async function newUser() {
    const agent = request.agent(app.getHttpServer());
    await agent
      .post('/api/auth/sign-up/email')
      .set('Origin', process.env.FRONTEND_URL ?? 'http://localhost:3000')
      .send({
        name: 'e2e',
        email: `${randomUUID()}@${run}.test`,
        password: randomUUID(),
      })
      .expect(200);
    return agent;
  }

  // ไม่เห็นคำถามชั่วคราวของชุดอื่น ไม่งั้นชุดนั้นลบไม่ได้ หรือเราส่งใบสมัครไม่ผ่าน
  const client = prisma.$extends({
    query: {
      question: {
        findMany: ({ args, query }) =>
          query({
            ...args,
            where: {
              OR: [
                { prompt: { not: { startsWith: 'e2e ' } } },
                { prompt: `e2e ${run}` },
              ],
            },
          }),
      },
    },
  });

  const sendMails = () =>
    app
      .get(EmailQueueService)
      .sendDue({ user: { email: { endsWith: `@${run}.test` } } });

  async function answerAll(agent: Awaited<ReturnType<typeof newUser>>) {
    const { body } = await agent.get('/api/application/questions').expect(200);
    await agent
      .put('/api/application/answers')
      .send({
        answers: body.map((q: { id: string }) => ({
          questionId: q.id,
          content: 'คำตอบ',
        })),
      })
      .expect(200);
  }

  async function uploadAll(agent: Awaited<ReturnType<typeof newUser>>) {
    const png = await sharp({
      create: { width: 8, height: 8, channels: 3, background: 'red' },
    })
      .png()
      .toBuffer();
    for (const type of Object.values(FileType)) {
      await agent
        .put(`/api/application/files/${type}`)
        .attach('file', png, 'a.png')
        .expect(200);
    }
  }

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(MailTransport)
      .useValue(mail)
      .overrideProvider(PrismaService)
      .useValue({ client })
      .compile();
    app = module.createNestApplication({ bodyParser: false });
    setupApp(app);
    await app.init();
    const question = await prisma.question.create({
      data: {
        section: 'regis',
        order: 1_000_000 + Math.floor(Math.random() * 1_000_000),
        prompt: `e2e ${run}`,
        maxScore: 1,
      },
    });
    questionId = question.id;
  });

  afterAll(async () => {
    const user = { email: { endsWith: `@${run}.test` } };
    const files = await prisma.applicationFile.findMany({
      where: { application: { user } },
    });
    if (files.length) {
      await app.get(StorageDisk).delete(files.map((f) => f.storageKey));
    }
    await prisma.application.deleteMany({ where: { user } });
    await prisma.user.deleteMany({ where: user });
    await prisma.question.deleteMany({ where: { id: questionId } });
    await app.close();
    await prisma.$disconnect();
  });

  it('ต้อง login ทุก endpoint', async () => {
    const http = request(app.getHttpServer());
    await http.get('/api/application').expect(401);
    await http.get('/api/application/questions').expect(401);
    await http.patch('/api/application/info').send({}).expect(401);
    await http.put('/api/application/answers').send({}).expect(401);
    await http.post('/api/application/submit').expect(401);
  });

  it('บันทึกร่างทีละส่วน ไม่ทับช่องที่ไม่ได้ส่ง และล้างค่าได้', async () => {
    const agent = await newUser();
    const empty = await agent.get('/api/application').expect(200);
    expect(empty.body).toEqual({
      status: 'draft',
      submittedAt: null,
      fix: null,
      fixRequests: [],
      info: null,
      answers: [],
      files: [],
      period: { openAt: null, closeAt: null, announceAt: null, isOpen: true },
      result: null,
    });

    await agent
      .patch('/api/application/info')
      .send({ nickname: ' เทส ', nationalId: fullInfo.nationalId })
      .expect(200);
    const { body } = await agent
      .patch('/api/application/info')
      .send({ gpax: '4', birthDate: '2010-05-01', nickname: '' })
      .expect(200);
    expect(body.info).toMatchObject({
      nickname: null,
      nationalIdLast4: '0121',
      gpax: '4.00',
      birthDate: '2010-05-01',
    });
  });

  it('ไม่ส่งเลขบัตรเต็มและผลคัดเลือกออกไป', async () => {
    const agent = await newUser();
    await agent.patch('/api/application/info').send(fullInfo).expect(200);
    await prisma.application.updateMany({
      where: { user: { email: { endsWith: `@${run}.test` } } },
      data: { result: 'passed' },
    });
    const { body, text } = await agent.get('/api/application').expect(200);
    expect(text).not.toContain(fullInfo.nationalId);
    expect(body.result).toBeNull();
    expect(text).not.toContain('passed');
  });

  it.each([
    { nationalId: '1234567890122' },
    { birthDate: '2010-02-31' },
    { birthDate: '2999-01-01' },
    { phone: '080-000-0000' },
    { gpax: '4.01' },
    { firstNameTh: 'Test' },
    { firstNameEn: 'ทดสอบ' },
    { nickname: 5 },
    { nickname: 'x'.repeat(201) },
    { status: 'submitted' },
    { applicationId: 'other' },
  ])('ไม่รับข้อมูลผิด %j', async (info) => {
    const agent = await newUser();
    await agent.patch('/api/application/info').send(info).expect(400);
  });

  it('คำตอบแก้ซ้ำได้ และไม่รับคำตอบที่ผิด', async () => {
    const agent = await newUser();
    const save = (answers: unknown) =>
      agent.put('/api/application/answers').send({ answers });

    await save([{ questionId, content: 'แรก' }]).expect(200);
    const { body } = await save([{ questionId, content: 'แก้' }]).expect(200);
    expect(body.answers).toEqual([{ questionId, content: 'แก้' }]);

    await save([{ questionId: randomUUID(), content: 'x' }]).expect(400);
    await save([{ questionId, content: 'x'.repeat(2001) }]).expect(400);
    await save([
      { questionId, content: 'a' },
      { questionId, content: 'b' },
    ]).expect(400);
    await save([null]).expect(400);
    await save(undefined).expect(400);
  });

  it('แต่ละคนเห็นเฉพาะใบสมัครของตัวเอง', async () => {
    const [a, b] = [await newUser(), await newUser()];
    await a.patch('/api/application/info').send(fullInfo).expect(200);
    const { body } = await b.get('/api/application').expect(200);
    expect(body.info).toBeNull();
  });

  it('ส่งไม่ได้ถ้ายังไม่ครบ และบอกว่าขาดอะไร', async () => {
    const agent = await newUser();
    const { phone: _phone, ...info } = fullInfo;
    await agent.patch('/api/application/info').send(info).expect(200);
    await agent
      .put('/api/application/answers')
      .send({ answers: [{ questionId, content: '  ' }] })
      .expect(200);
    const { body } = await agent.post('/api/application/submit').expect(400);
    expect(body.missing.info).toEqual(['phone']);
    expect(body.missing.files).toEqual(Object.values(FileType));
    expect(body.missing.questions).toContain(questionId);
  });

  it('ส่งแล้วแก้ไม่ได้ และกดส่งพร้อมกันสำเร็จครั้งเดียว', async () => {
    const agent = await newUser();
    await agent.patch('/api/application/info').send(fullInfo).expect(200);
    await answerAll(agent);
    await uploadAll(agent);

    const results = await Promise.all(
      [1, 2, 3].map(() => agent.post('/api/application/submit')),
    );
    expect(results.map((r) => r.status).sort((x, y) => x - y)).toEqual([
      200, 409, 409,
    ]);

    const { body } = await agent.get('/api/application').expect(200);
    expect(body.status).toBe('submitted');
    expect(body.submittedAt).not.toBeNull();
    await agent
      .patch('/api/application/info')
      .send({ nickname: 'x' })
      .expect(409);
    await agent
      .put('/api/application/answers')
      .send({ answers: [{ questionId, content: 'x' }] })
      .expect(409);
  });

  it('กดส่งระหว่างที่พี่กำลังแก้ชุดคำถาม ต้องรอให้แก้เสร็จก่อน', async () => {
    const agent = await newUser();
    let isDone = false;
    let submitting: Promise<{ status: number }> | undefined;
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(38)`; // ล็อกของ QuestionsService
      submitting = agent.post('/api/application/submit').then((response) => {
        isDone = true;
        return response;
      });
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(isDone).toBe(false);
    });
    expect((await submitting)?.status).toBe(400); // ยังกรอกไม่ครบ
  });

  it('ส่งใบสมัครแล้วได้เมลยืนยันฉบับเดียว ไม่มีข้อมูลอ่อนไหว', async () => {
    const agent = await newUser();
    await agent
      .patch('/api/application/info')
      .send({ ...fullInfo, nickname: '<b>เทส</b>' })
      .expect(200);
    await answerAll(agent);
    await uploadAll(agent);
    await Promise.all([1, 2].map(() => agent.post('/api/application/submit')));
    await sendMails();
    await sendMails();
    // เทสก่อนหน้าก็เข้าคิวไว้ จึงหาจากชื่อเล่นของคนนี้
    const received = mail.mails.filter((m) => m.html?.includes('&lt;b&gt;เทส'));
    expect(received).toHaveLength(1);
    const { to, subject, html } = received[0];
    expect(to[0].address).toContain(`@${run}.test`);
    expect(subject).toContain('ComCamp 38');
    expect(html).not.toContain(fullInfo.nationalId);
    expect(html).not.toContain(fullInfo.phone);
  });
});
