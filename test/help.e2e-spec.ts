import { randomUUID } from 'node:crypto';
import { EmailQueueService } from '../src/modules/email/email-queue.service';
import { prisma } from '../src/prisma/prisma.client';
import { startApp, type Agent } from './helpers';

interface Item {
  id: string;
  status: string;
  message: string;
  reply: string | null;
}

describe('Help requests (e2e)', () => {
  let t: Awaited<ReturnType<typeof startApp>>;
  let regis: Agent;
  let admin: Agent;

  const ask = (agent: Agent, message: unknown = 'คำถาม') =>
    agent.post('/api/help-requests').send({ message });
  const reply = (agent: Agent, id: string, message: unknown = 'คำตอบ') =>
    agent.put(`/api/staff/help-requests/${id}/reply`).send({ message });

  async function newRequest(message = 'คำถาม') {
    const user = await t.login(randomUUID());
    const { body } = await ask(user.agent, message).expect(201);
    return { ...user, requestId: (body as Item[])[0].id };
  }

  // อาจมีคำถามของคนอื่นอยู่ก่อน จึงไล่หาทุกหน้า
  async function findInList(agent: Agent, id: string, status?: string) {
    for (let page = 1; ; page++) {
      const { body } = await agent
        .get('/api/staff/help-requests')
        .query({ page, pageSize: 100, ...(status && { status }) })
        .expect(200);
      const items = body.items as Item[];
      const found = items.find((item) => item.id === id);
      if (found || !items.length) return found;
    }
  }

  beforeAll(async () => {
    t = await startApp();
    regis = (await t.login('regis', 'regis')).agent;
    admin = (await t.login('admin', 'admin')).agent;
  });

  afterAll(async () => {
    await prisma.application.deleteMany({ where: { user: t.users } });
    await t.stop();
  });

  it('น้องเห็นเฉพาะคำถามของตัวเอง', async () => {
    const a = await newRequest('ของ a');
    const b = await newRequest('ของ b');
    const { body } = await a.agent.get('/api/help-requests').expect(200);
    expect(body).toEqual([
      {
        id: a.requestId,
        status: 'open',
        message: 'ของ a',
        reply: null,
        repliedAt: null,
        createdAt: expect.any(String),
      },
    ]);
    expect(b.requestId).not.toBe(a.requestId);
  });

  it('ถามค้างได้ 3 เรื่อง ตอบแล้วถามใหม่ได้', async () => {
    const { agent, requestId } = await newRequest();
    await ask(agent).expect(201);
    await ask(agent).expect(201);
    await ask(agent).expect(409);
    await reply(regis, requestId).expect(200);
    await ask(agent).expect(201);
    await ask(agent).expect(409);
  });

  it('กดส่งพร้อมกันก็ไม่เกิน 3 เรื่อง', async () => {
    const { agent, id } = await t.login(randomUUID());
    const results = await Promise.all(
      Array.from({ length: 6 }, () => ask(agent)),
    );
    expect(results.map((r) => r.status).sort((x, y) => x - y)).toEqual([
      201, 201, 201, 409, 409, 409,
    ]);
    expect(await prisma.helpRequest.count({ where: { userId: id } })).toBe(3);
  });

  it('ไม่รับข้อความว่างหรือยาวเกิน ทั้งคำถามและคำตอบ', async () => {
    const { agent, requestId } = await newRequest();
    for (const bad of ['', '  \n ', 'ก'.repeat(1001), 5, null, ['x']]) {
      await ask(agent, bad).expect(400);
      await reply(regis, requestId, bad).expect(400);
    }
    await agent.post('/api/help-requests').send({}).expect(400);
    const { body } = await ask(agent, ` ${'ก'.repeat(1000)} `).expect(201);
    expect((body as Item[])[0].message).toBe('ก'.repeat(1000));
  });

  it('regis กับ admin ดูและตอบได้ role อื่นไม่ได้', async () => {
    const { requestId, id, agent } = await newRequest('ถามพี่');
    await prisma.application.create({
      data: {
        userId: id,
        info: {
          create: {
            nickname: 'เทส',
            phone: '0800000000',
            nationalId: '1234567890121',
          },
        },
      },
    });
    for (const role of ['staff', 'academic'] as const) {
      const other = (await t.login(role, role)).agent;
      await other.get('/api/staff/help-requests').expect(403);
      await reply(other, requestId).expect(403);
    }
    await agent.get('/api/staff/help-requests').expect(403);
    await reply(agent, requestId).expect(403);

    for (const staff of [regis, admin]) {
      const item = await findInList(staff, requestId);
      expect(item).toMatchObject({
        message: 'ถามพี่',
        repliedBy: null,
        user: {
          application: { info: { nickname: 'เทส', phone: '0800000000' } },
        },
      });
      expect(JSON.stringify(item)).not.toContain('1234567890121');
    }
    await reply(admin, requestId, 'ตอบแล้ว').expect(200);
    expect(await findInList(regis, requestId)).toBeUndefined();
    expect(await findInList(regis, requestId, 'answered')).toMatchObject({
      reply: 'ตอบแล้ว',
      repliedBy: { name: 'admin' },
    });
    await regis.get('/api/staff/help-requests?status=x').expect(400);
  });

  it('ไม่ login เข้าไม่ได้', async () => {
    const guest = t.anonymous();
    await guest.get('/api/help-requests').expect(401);
    await ask(guest).expect(401);
    await guest.get('/api/staff/help-requests').expect(401);
    await reply(guest, randomUUID()).expect(401);
  });

  it('ตอบซ้ำไม่ได้ และน้องไม่เห็นว่าใครตอบ', async () => {
    const { agent, requestId } = await newRequest();
    const staff = await t.login('secret', 'regis');
    await reply(staff.agent, requestId, 'คำตอบแรก').expect(200);
    await reply(regis, requestId, 'คำตอบสอง').expect(409);
    await reply(regis, randomUUID()).expect(404);
    await reply(regis, 'x').expect(400);

    const { body, text } = await agent.get('/api/help-requests').expect(200);
    expect(body).toMatchObject([{ status: 'answered', reply: 'คำตอบแรก' }]);
    expect(text).not.toContain('repliedBy');
    expect(text).not.toContain(staff.id);
    expect(text).not.toContain('secret');
  });

  it('ตอบพร้อมกันสำเร็จคนเดียว และเข้าคิวเมลฉบับเดียว', async () => {
    const { id, requestId } = await newRequest();
    const texts = ['จาก regis', 'จาก admin'];
    const results = await Promise.all([
      reply(regis, requestId, texts[0]),
      reply(admin, requestId, texts[1]),
    ]);
    const statuses = results.map((r) => r.status);
    expect([...statuses].sort((x, y) => x - y)).toEqual([200, 409]);
    const saved = await prisma.helpRequest.findUniqueOrThrow({
      where: { id: requestId },
    });
    expect(saved.reply).toBe(texts[statuses.indexOf(200)]);
    expect(
      await prisma.emailJob.findMany({
        where: { userId: id },
        select: { type: true, status: true },
      }),
    ).toEqual([{ type: 'help_replied', status: 'pending' }]);
  });

  it('เมลแจ้งว่าตอบแล้ว ไม่มีคำถามและคำตอบอยู่ในเมล', async () => {
    const { id, requestId } = await newRequest('ความลับของน้อง');
    await reply(regis, requestId, 'ความลับของพี่').expect(200);
    t.mail.clear();
    const queue = t.app.get(EmailQueueService);
    await queue.sendDue({ userId: id });
    await queue.sendDue({ userId: id });

    expect(t.mail.mails).toHaveLength(1);
    const [sent] = t.mail.mails;
    const { email } = await prisma.user.findUniqueOrThrow({ where: { id } });
    expect(sent.to[0].address).toBe(email);
    expect(sent.subject).toContain('ComCamp 38');
    expect(sent.html).toContain('/application/help"');
    expect(JSON.stringify(sent)).not.toContain('ความลับ');
    expect(
      await prisma.emailJob.findFirst({ where: { userId: id } }),
    ).toMatchObject({ status: 'sent' });
  });
});
