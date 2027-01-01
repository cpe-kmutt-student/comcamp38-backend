import { StorageDisk } from '@nestjs/storage';
import type { FileType } from '@prisma/client';
import { EmailQueueService } from '../src/modules/email/email-queue.service';
import { SettingsService } from '../src/modules/settings/settings.service';
import { prisma } from '../src/prisma/prisma.client';
import { type Agent, startApp } from './helpers';

const pdf = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n');

describe('Fix request (e2e)', () => {
  let ctx: Awaited<ReturnType<typeof startApp>>;
  let regis: Agent;
  let count = 0;

  beforeAll(async () => {
    ctx = await startApp();
    regis = (await ctx.login('regis', 'regis')).agent;
  });

  afterAll(async () => {
    const files = await prisma.applicationFile.findMany({
      where: { application: { user: ctx.users } },
    });
    if (files.length) {
      await ctx.app.get(StorageDisk).delete(files.map((f) => f.storageKey));
    }
    await prisma.application.deleteMany({ where: { user: ctx.users } });
    await ctx.stop();
  });

  // น้องที่ส่งใบสมัครแล้ว มีผลการเรียนกับบัตรประชาชน
  async function applicant(status: 'draft' | 'submitted' = 'submitted') {
    const { agent, id: userId } = await ctx.login(`user${count++}`);
    const upload = (type: FileType) =>
      agent.put(`/api/application/files/${type}`).attach('file', pdf, 'a.pdf');
    await upload('transcript').expect(200);
    await upload('national_id').expect(200);
    const { id } = await prisma.application.update({
      where: { userId },
      data: { status, submittedAt: new Date() },
    });
    const url = `/api/staff/applications/${id}`;
    const ask = (body: object) => regis.post(`${url}/fix-request`).send(body);
    const mine = async () => (await agent.get('/api/application')).body;
    const send = () => agent.post('/api/application/fix/submit');
    const jobs = () => prisma.emailJob.findMany({ where: { userId } });
    return { agent, userId, url, upload, ask, mine, send, jobs };
  }

  const request = { files: ['transcript'], message: 'ผลการเรียนไม่ชัด' };

  it('แจ้ง แก้ ส่งกลับ แล้วผ่าน', async () => {
    const user = await applicant();
    expect((await user.mine()).fix).toBeNull();

    const asked = await user.ask(request).expect(200);
    expect(asked.body).toMatchObject({
      reviewStatus: 'needs_fix',
      fixMessage: request.message,
      fixSentAt: null,
    });
    expect((await user.mine()).fix).toEqual({
      message: request.message,
      requestedAt: expect.any(String),
      sentAt: null,
      files: [{ type: 'transcript', isFixed: false }],
    });

    await user.send().expect(400);
    await user.upload('national_id').expect(409);
    await user.agent.delete('/api/application/files/transcript').expect(409);
    await user.upload('transcript').expect(200);
    await user.upload('transcript').expect(200); // เลือกไฟล์ผิด อัปใหม่ได้
    const { body } = await user.send().expect(200);
    expect(body.fix).toMatchObject({
      sentAt: expect.any(String),
      files: [{ type: 'transcript', isFixed: true }],
    });
    await user.upload('transcript').expect(409);
    await user.send().expect(409);

    const review = (status: string) =>
      regis.put(`${user.url}/review`).send({ status, note: 'x' });
    await review('fixed').expect(200);
    const done = await review('approved').expect(200);
    expect(done.body).toMatchObject({
      reviewStatus: 'approved',
      fixMessage: null,
      fixRequestedAt: null,
      fixSentAt: null,
    });
    expect((await user.mine()).fix).toBeNull();
    await review('fixed').expect(400);
  });

  it('เมลเข้าคิวฉบับเดียวระหว่างรอส่ง และไม่บอกรายละเอียด', async () => {
    const user = await applicant();
    await user.ask(request).expect(200);
    await user.ask({ ...request, files: ['national_id'] }).expect(200);
    expect((await user.mine()).fix.files).toEqual([
      { type: 'national_id', isFixed: false },
    ]);
    expect(await user.jobs()).toHaveLength(1);

    ctx.mail.clear();
    const where = { userId: user.userId };
    await ctx.app.get(EmailQueueService).sendDue(where);
    expect(ctx.mail.mails).toHaveLength(1);
    expect(ctx.mail.mails[0].html).toContain('/application/files');
    expect(ctx.mail.mails[0].html).not.toContain(request.message);

    await user.ask(request).expect(200);
    expect(await user.jobs()).toHaveLength(2);
  });

  it('คำขอผิดไม่เปลี่ยนอะไร', async () => {
    const user = await applicant();
    await user.ask({ files: [], message: 'x' }).expect(400);
    await user.ask({ files: ['other'], message: 'x' }).expect(400);
    await user.ask({ files: ['transcript'], message: ' ' }).expect(400);
    await user
      .ask({ files: ['transcript', 'photo'], message: 'x' })
      .expect(400);
    expect((await user.mine()).fix).toBeNull();
    expect(await user.jobs()).toEqual([]);

    const draft = await applicant('draft');
    await draft.ask(request).expect(409);
    await draft.send().expect(409);
    await draft.upload('transcript').expect(200);
  });

  it('ยกเลิกเรื่องระหว่างน้องอัปไฟล์ ไฟล์เดิมยังอยู่', async () => {
    const user = await applicant();
    await user.ask(request).expect(200);
    const file = () =>
      prisma.applicationFile.findFirstOrThrow({
        where: { type: 'transcript', application: { userId: user.userId } },
      });
    const before = await file();
    const disk = ctx.app.get(StorageDisk);
    const put = disk.put.bind(disk);
    const spy = jest.spyOn(disk, 'put').mockImplementation(async (...args) => {
      const result = await put(...args);
      await regis.put(`${user.url}/review`).send({ status: 'approved' });
      return result;
    });
    await user.upload('transcript').expect(409);
    spy.mockRestore();
    expect((await file()).storageKey).toBe(before.storageKey);
  });

  it('ปิดรับสมัครแล้วยังแก้ได้', async () => {
    const user = await applicant();
    await user.ask(request).expect(200);
    const closed = jest
      .spyOn(ctx.app.get(SettingsService), 'assertOpen')
      .mockRejectedValue(new Error('closed'));
    await user.upload('transcript').expect(200);
    await user.send().expect(200);
    closed.mockRestore();
  });
});
