import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { InMemoryMailTransport, MailTransport } from '@nestjs/mail';
import { Test } from '@nestjs/testing';
import type { UserRole } from '@prisma/client';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { prisma } from '../src/prisma/prisma.client';

type Agent = ReturnType<typeof request.agent>;

describe('Staff (e2e)', () => {
  const run = randomUUID();
  const phone = `0${String(Date.now()).slice(-9)}`;
  let app: INestApplication<App>;
  let submittedId: string;
  let draftId: string;
  let applicantId: string;
  const questionIds: string[] = [];
  const answerIds: Record<string, string> = {};
  const as = {} as Record<UserRole | 'regis2', Agent>;

  const email = (name: string) => `${name}@${run}.test`;

  async function login(name: string, role: UserRole = 'user') {
    const agent = request.agent(app.getHttpServer());
    const { body } = await agent
      .post('/api/auth/sign-up/email')
      .set('Origin', process.env.FRONTEND_URL ?? 'http://localhost:3000')
      .send({ name, email: email(name), password: randomUUID() })
      .expect(200);
    await prisma.user.update({ where: { id: body.user.id }, data: { role } });
    return { agent, id: body.user.id as string };
  }

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MailTransport)
      .useValue(new InMemoryMailTransport())
      .compile();
    app = module.createNestApplication({ bodyParser: false });
    setupApp(app);
    await app.init();

    const user = await login('user');
    as.user = user.agent;
    applicantId = user.id;
    for (const role of ['admin', 'staff', 'academic', 'regis'] as const) {
      as[role] = (await login(role, role)).agent;
    }
    as.regis2 = (await login('regis2', 'regis')).agent;
    const drafter = await login('drafter');

    const application = await prisma.application.create({
      data: {
        userId: user.id,
        status: 'submitted',
        submittedAt: new Date(),
        info: {
          create: {
            firstNameTh: 'สมหญิง',
            lastNameTh: `ใจ${run.slice(0, 6)}`,
            nationalId: '1234567890121',
            phone,
          },
        },
      },
    });
    submittedId = application.id;
    draftId = (
      await prisma.application.create({ data: { userId: drafter.id } })
    ).id;
    for (const section of ['regis', 'academic'] as const) {
      const question = await prisma.question.create({
        data: {
          section,
          order: 1_000_000 + Math.floor(Math.random() * 1_000_000),
          prompt: `e2e ${run}`,
          maxScore: 5,
          answers: {
            create: { applicationId: submittedId, content: 'คำตอบ' },
          },
        },
        include: { answers: true },
      });
      questionIds.push(question.id);
      answerIds[section] = question.answers[0].id;
    }
  });

  afterAll(async () => {
    const user = { email: { endsWith: `@${run}.test` } };
    await prisma.application.deleteMany({ where: { user } });
    await prisma.question.deleteMany({ where: { id: { in: questionIds } } });
    await prisma.user.deleteMany({ where: user });
    await app.close();
  });

  it('แต่ละ role เข้าได้เฉพาะที่กำหนด', async () => {
    const id = submittedId;
    const rules: [string, string, UserRole[]][] = [
      ['get', '/stats', ['admin', 'staff', 'academic', 'regis']],
      ['get', '/applications', ['admin', 'regis']],
      ['get', `/applications/${id}`, ['admin', 'regis']],
      ['get', `/applications/${id}/files/photo`, ['admin', 'regis']],
      ['patch', `/applications/${id}/info`, ['admin', 'regis']],
      ['put', `/applications/${id}/review`, ['admin', 'regis']],
      ['post', `/applications/${id}/fix-request`, ['admin', 'regis']],
      ['put', `/applications/${id}/result`, ['admin', 'regis']],
      ['get', '/grading/regis', ['admin', 'regis']],
      ['get', `/grading/regis/${id}`, ['admin', 'regis']],
      ['get', '/grading/academic', ['admin', 'academic']],
      ['get', `/grading/academic/${id}`, ['admin', 'academic']],
      ['get', '/accounts', ['admin']],
      ['put', '/accounts/role', ['admin']],
    ];
    const roles = ['user', 'staff', 'academic', 'regis', 'admin'] as const;
    for (const [method, path, allowed] of rules) {
      const url = `/api/staff${path}`;
      const send = (agent: Agent) =>
        method === 'get'
          ? agent.get(url)
          : method === 'put'
            ? agent.put(url).send({})
            : method === 'post'
              ? agent.post(url).send({})
              : agent.patch(url).send({});
      const anonymous = await send(request.agent(app.getHttpServer()));
      expect([url, 'anonymous', anonymous.status]).toEqual([
        url,
        'anonymous',
        401,
      ]);
      for (const role of roles) {
        const { status } = await send(as[role]);
        // body ว่างทำให้ได้ 400 ได้ แปลว่าผ่านด่านสิทธิ์แล้ว
        expect([url, role, status === 403]).toEqual([
          url,
          role,
          !allowed.includes(role),
        ]);
      }
    }
  });

  it('ถอนสิทธิ์แล้วมีผลทันที', async () => {
    const { agent } = await login('temp', 'regis');
    await agent.get('/api/staff/applications').expect(200);
    await as.admin
      .put('/api/staff/accounts/role')
      .send({ email: email('temp'), role: 'user' })
      .expect(200);
    await agent.get('/api/staff/applications').expect(403);
  });

  it('admin เปลี่ยน role ตัวเองไม่ได้ และตั้งให้คนที่ไม่เคย login ไม่ได้', async () => {
    const set = (name: string) =>
      as.admin
        .put('/api/staff/accounts/role')
        .send({ email: email(name), role: 'staff' });
    await set('admin').expect(400);
    await set('nobody').expect(404);
  });

  it('ค้นหา กรอง และแบ่งหน้า', async () => {
    const list = async (query: object) =>
      (await as.regis.get('/api/staff/applications').query(query).expect(200))
        .body as { total: number; items: { id: string }[] };

    const found = await list({ search: `สมหญิง ใจ${run.slice(0, 6)}` });
    expect(found.items.map((item) => item.id)).toEqual([submittedId]);
    expect((await list({ search: phone })).total).toBe(1);
    expect((await list({ search: email('user') })).total).toBe(1);
    expect((await list({ search: `${run}%` })).total).toBe(0);
    expect((await list({ search: run, status: 'draft' })).items).toMatchObject([
      { id: draftId },
    ]);
    const page = await list({ search: run, page: 2, pageSize: 1 });
    expect(page).toMatchObject({ total: 2, items: [{ id: draftId }] });
    await as.regis.get('/api/staff/applications?pageSize=1000').expect(400);
    await as.regis.get('/api/staff/applications?status=x').expect(400);
  });

  it('แก้ข้อมูลให้น้องได้ แต่ล้างช่องบังคับไม่ได้ และไม่เห็นเลขบัตรเต็ม', async () => {
    const url = `/api/staff/applications/${submittedId}/info`;
    const { body, text } = await as.regis
      .patch(url)
      .send({ nickname: 'ใหม่', gpax: '3.5' })
      .expect(200);
    expect(body).toMatchObject({
      info: { nickname: 'ใหม่', gpax: '3.50', nationalIdLast4: '0121', phone },
      updatedBy: { name: 'regis' },
    });
    expect(text).not.toContain('1234567890121');
    await as.regis.patch(url).send({ phone: '' }).expect(400);
    await as.regis.patch(url).send({ phone: '123' }).expect(400);
  });

  it('ใบสมัครที่ยังเป็นร่าง staff แก้ ตรวจ หรือให้ผลไม่ได้', async () => {
    const url = `/api/staff/applications/${draftId}`;
    await as.regis.patch(`${url}/info`).send({ nickname: 'x' }).expect(409);
    await as.regis
      .put(`${url}/review`)
      .send({ status: 'approved' })
      .expect(409);
    await as.regis.put(`${url}/result`).send({ result: 'passed' }).expect(409);
    await as.regis.get(`/api/staff/applications/${randomUUID()}`).expect(404);
    await as.regis.get('/api/staff/applications/x').expect(400);
  });

  it('โน้ตตรวจและผลคัดเลือกไม่หลุดไปถึงน้อง', async () => {
    const url = `/api/staff/applications/${submittedId}`;
    const { body } = await as.regis
      .put(`${url}/review`)
      .send({ status: 'needs_fix', note: 'รูปไม่ชัด' })
      .expect(200);
    expect(body).toMatchObject({
      reviewStatus: 'needs_fix',
      reviewNote: 'รูปไม่ชัด',
      reviewedBy: { name: 'regis' },
    });
    await as.regis.put(`${url}/result`).send({ result: 'passed' }).expect(200);

    const { text } = await as.user.get('/api/application').expect(200);
    expect(text).not.toContain('รูปไม่ชัด');
    expect(text).not.toContain('passed');
  });

  it('คนตรวจข้อสอบไม่เห็นว่าเป็นคำตอบของใคร', async () => {
    const { body, text } = await as.academic
      .get(`/api/staff/grading/academic/${submittedId}`)
      .expect(200);
    expect(body.answers).toHaveLength(1);
    for (const secret of ['สมหญิง', phone, email('user'), applicantId]) {
      expect(text).not.toContain(secret);
    }
    await as.academic.get(`/api/staff/grading/academic/${draftId}`).expect(404);
  });

  it('คนละหนึ่งคะแนน แก้ของตัวเองได้ ไม่เกินคะแนนเต็ม และข้ามฝ่ายไม่ได้', async () => {
    const score = (agent: Agent, value: unknown, section = 'regis') =>
      agent
        .put(`/api/staff/answers/${answerIds[section]}/score`)
        .send({ score: value });

    await score(as.regis, 3).expect(200);
    await score(as.regis, 4.5).expect(200);
    await score(as.regis2, 2).expect(200);
    await score(as.regis, 5.5).expect(400);
    await score(as.regis, -1).expect(400);
    await score(as.regis, '3').expect(400);
    await score(as.regis, 3, 'academic').expect(403);
    await score(as.academic, 3).expect(403);
    await score(as.staff, 3).expect(403);

    const { body } = await as.regis
      .get(`/api/staff/grading/regis/${submittedId}`)
      .expect(200);
    expect(
      body.answers[0].scores.map((s: { score: number }) => s.score),
    ).toEqual([4.5, 2]);
  });
});
