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
    const apply = (body: object) =>
      agent.post('/api/application/fix/request').send(body);
    const decide = (rid: string, approve: boolean) =>
      regis.post(`${url}/fix-requests/${rid}/decide`).send({ approve });
    const setDeadline = (fixDeadlineAt: Date | null) =>
      prisma.application.update({ where: { userId }, data: { fixDeadlineAt } });
    const jobs = () => prisma.emailJob.findMany({ where: { userId } });
    return {
      agent,
      userId,
      url,
      upload,
      ask,
      mine,
      send,
      apply,
      decide,
      setDeadline,
      jobs,
    };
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
      deadline: expect.any(String),
      sentAt: null,
      fixEditAllowed: false,
      infoEditAllowed: false,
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

  // fixDays จากค่าใน database จริง เพราะ admin ตั้งได้
  async function fixDays() {
    const settings = await prisma.campSettings.findUnique({ where: { id: 1 } });
    return Math.max(1, settings?.fixDays ?? 3);
  }

  it('แจ้งแก้ได้กำหนดเวลา และเลยกำหนดแล้วอัปไม่ได้แต่ส่งงานที่แก้เสร็จแล้วได้', async () => {
    const user = await applicant();
    await user.ask(request).expect(200);
    const deadline = new Date((await user.mine()).fix.deadline);
    const span = Math.abs(
      deadline.getTime() - (Date.now() + (await fixDays()) * 86_400_000),
    );
    expect(span).toBeLessThan(120_000);
    expect((await user.mine()).fixRequests).toEqual([]);

    await user.upload('transcript').expect(200); // แก้เสร็จก่อนหมดเวลา
    await user.setDeadline(new Date(Date.now() - 60_000));
    await user.upload('transcript').expect(409); // เลยเวลาแล้วปิดสิทธิ์แก้
    await user.send().expect(200); // ส่งงานที่แก้เสร็จแล้วได้เสมอ
    await user.apply({ type: 'extend', reason: 'ขอก่อน' }).expect(409);
  });

  it('ยื่นคำขอ อนุมัติได้กำหนดใหม่ ขอซ้ำประเภทเดิมไม่ได้ แต่ขอเปิดสิทธิ์แก้ได้', async () => {
    const user = await applicant();
    await user.ask(request).expect(200);
    await user.setDeadline(new Date(Date.now() - 60_000));
    await user.upload('transcript').expect(409);

    const apply = (type: string) => user.apply({ type, reason: 'ขอก่อน' });
    await apply('extend').expect(200);
    expect((await user.mine()).fixRequests).toEqual([
      {
        id: expect.any(String),
        type: 'extend',
        reason: 'ขอก่อน',
        status: 'pending',
        createdAt: expect.any(String),
        decidedAt: null,
      },
    ]);
    await apply('extend').expect(409); // ค้างรออยู่แล้ว ยื่นอีกไม่ได้
    await apply('fix').expect(409); // คนละประเภทก็ไม่ได้

    await user.upload('transcript').expect(409); // ยังไม่ตัดสิน ยังล็อกอยู่
    const asked = await user.mine();
    const { body: afterApprove } = await user
      .decide(asked.fixRequests[0].id, true)
      .expect(200);
    expect(afterApprove.fixRequests[0]).toMatchObject({
      status: 'approved',
      decidedAt: expect.any(String),
      decidedBy: { name: expect.any(String) },
    });
    expect(new Date(afterApprove.fixDeadlineAt).getTime()).toBeGreaterThan(
      Date.now(),
    );
    await user.upload('transcript').expect(200); // กลับมาแก้ได้แล้ว

    await apply('extend').expect(409); // ประเภทเดียวกันอนุมัติแล้วรอบนี้ ขออีกไม่ได้
    const { body: second } = await apply('fix').expect(200); // ขอเปิดสิทธิ์แก้ได้
    await user.decide(second.fixRequests[0].id, false).expect(200);
    await apply('fix').expect(200); // ปฏิเสธแล้วยื่นใหม่ได้
  });

  it('อนุมัติคำขอ data แล้วแก้ข้อมูลได้หลังส่ง แม้ปิดรับสมัคร แต่ไฟล์ยังล็อก', async () => {
    const user = await applicant();
    const info = (body: object) =>
      user.agent.patch('/api/application/info').send(body);

    await info({ nickname: 'ยังไม่อนุมัติ' }).expect(409);
    await user.ask(request).expect(200);
    await user.apply({ type: 'data', reason: 'ขอแก้ชื่อเล่น' }).expect(200);
    await info({ nickname: 'ยังไม่อนุมัติ' }).expect(409); // รอพิจารณาอยู่

    const rid = (await user.mine()).fixRequests[0].id;
    const { body: approved } = await user.decide(rid, true).expect(200);
    expect(approved.fixEditAllowed).toBe(false);
    expect(approved.infoEditAllowed).toBe(true);

    const closed = jest
      .spyOn(ctx.app.get(SettingsService), 'assertOpen')
      .mockRejectedValue(new Error('closed'));
    const updated = await Promise.resolve(
      info({ nickname: 'ชื่อใหม่' }).expect(200),
    ).finally(() => closed.mockRestore());
    expect(updated.body.fix).toMatchObject({
      fixEditAllowed: false,
      infoEditAllowed: true,
    });
    expect(updated.body.info.nickname).toBe('ชื่อใหม่');

    // อนุมัติคำขอ data ไม่ได้เปิดสิทธิ์แก้ไฟล์ที่ไม่ได้ถูกแจ้ง
    await user.upload('national_id').expect(409);
  });

  it('อนุมัติคำขอ fix แล้วอัปไฟล์ที่ผ่านแล้วได้ แต่ยังแก้ข้อมูลไม่ได้', async () => {
    const user = await applicant();
    const passed = () => user.upload('national_id');
    const file = () =>
      prisma.applicationFile.findFirstOrThrow({
        where: { type: 'national_id', application: { userId: user.userId } },
      });

    await user.ask(request).expect(200);
    await passed().expect(409); // ยังไม่อนุมัติ ไฟล์ที่ผ่านแล้วล็อกอยู่
    const before = await file();
    await user.setDeadline(new Date(Date.now() - 60_000));
    await user.apply({ type: 'fix', reason: 'ขอแก้ไฟล์ที่ผ่านแล้ว' }).expect(200);
    await passed().expect(409); // ยื่นคำขอแล้วแต่ยังไม่ตัดสิน

    const rid = (await user.mine()).fixRequests[0].id;
    const { body: approved } = await user.decide(rid, true).expect(200);
    expect(approved.fixEditAllowed).toBe(true);
    expect(approved.infoEditAllowed).toBe(false);

    const { body: mine } = await passed().expect(200);
    expect(mine.fix).toMatchObject({
      fixEditAllowed: true,
      infoEditAllowed: false,
    });
    const after = await file();
    expect(after.needsFix).toBe(false);
    expect(after.storageKey).not.toBe(before.storageKey);

    // อนุมัติคำขอ fix ไม่ได้เปิดสิทธิ์แก้ข้อมูล
    await user.agent
      .patch('/api/application/info')
      .send({ nickname: 'ยังแก้ไม่ได้' })
      .expect(409);
  });

  it('ขยายเวลาได้ไม่เกิน 7 วันนับจากวันที่ทะเบียนแจ้ง', async () => {
    const user = await applicant();
    await user.ask(request).expect(200);
    const requestedAt = new Date(Date.now() - 6.9 * 86_400_000);
    await prisma.application.update({
      where: { userId: user.userId },
      data: {
        fixRequestedAt: requestedAt,
        fixDeadlineAt: new Date(Date.now() - 60_000),
      },
    });
    await user.apply({ type: 'fix', reason: 'ขอก่อน' }).expect(200);
    const rid = (await user.mine()).fixRequests[0].id;
    const { body } = await user.decide(rid, true).expect(200);
    const cap = requestedAt.getTime() + 7 * 86_400_000;
    expect(Math.abs(new Date(body.fixDeadlineAt).getTime() - cap)).toBeLessThan(
      2_000,
    );
  });

  it('ตัดสินแล้วตัดสินซ้ำไม่ได้ และคำขอของคนอื่นแตะไม่ได้', async () => {
    const user = await applicant();
    const other = await applicant();
    await user.ask(request).expect(200);
    await other.ask(request).expect(200);
    await user.setDeadline(new Date(Date.now() - 60_000));
    await user.apply({ type: 'extend', reason: 'ขอก่อน' }).expect(200);
    const rid = (await user.mine()).fixRequests[0].id;
    await user.decide(rid, true).expect(200);
    await user.decide(rid, false).expect(409);
    // คำขอของ user แต่ส่งไปกับใบสมัครของ other
    const { body } = await regis.get(other.url).expect(200);
    await regis
      .post(`${user.url}/fix-requests/${rid}/decide`)
      .send({ approve: false })
      .expect(409);
    expect(body).toBeDefined();
  });
});
