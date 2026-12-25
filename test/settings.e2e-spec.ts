import { FileType, type ApplicationStatus } from '@prisma/client';
import sharp from 'sharp';
import { openSandbox, startApp, type Agent } from './helpers';

const url = '/api/staff/settings';
const day = (offset: number) =>
  new Date(Date.now() + offset * 86_400_000).toISOString();
const none = { openAt: null, closeAt: null, announceAt: null };

// ทั้งชุดอยู่ใน transaction ที่ rollback ตอนจบ แถว camp_settings จริงไม่ถูกแตะ
describe('Settings (e2e)', () => {
  let t: Awaited<ReturnType<typeof startApp>>;
  let db: Awaited<ReturnType<typeof openSandbox>>;
  let admin: Agent;
  let user: Agent;
  let userId: string;
  let questionId: string;

  const save = (dates: object) => admin.put(url).send({ ...none, ...dates });
  const read = async () =>
    (await user.get('/api/application').expect(200)).body as {
      period: { isOpen: boolean };
      result: string | null;
    };
  const setStatus = (status: ApplicationStatus) =>
    db.client.application.upsert({
      where: { userId },
      create: { userId, status, result: 'passed' },
      update: { status, result: 'passed' },
    });

  beforeAll(async () => {
    db = await openSandbox();
    t = await startApp(db.client);
    admin = (await t.login('admin', 'admin')).agent;
    ({ agent: user, id: userId } = await t.login('user'));
    const question = await db.client.question.create({
      data: {
        section: 'regis',
        order: 1_000_000 + Math.floor(Math.random() * 1_000_000),
        prompt: 'e2e',
        maxScore: 1,
      },
    });
    questionId = question.id;
  });

  beforeEach(async () => {
    await db.client.application.deleteMany({ where: { userId } });
    await save({}).expect(200);
  });

  afterAll(async () => {
    await db.close();
    await t.stop();
  });

  it('ตั้งค่าได้เฉพาะ admin', async () => {
    const guest = t.anonymous();
    await guest.get(url).expect(401);
    await guest.put(url).send(none).expect(401);
    for (const role of ['regis', 'academic', 'staff'] as const) {
      const { agent } = await t.login(role, role);
      await agent.get(url).expect(403);
      await agent.put(url).send(none).expect(403);
    }
    await user.get(url).expect(403);
    await user.put(url).send(none).expect(403);
    await admin.get(url).expect(200);
  });

  it('บันทึก อ่านกลับ และส่ง null เพื่อล้างค่า', async () => {
    const dates = { openAt: day(-3), closeAt: day(-2), announceAt: day(-1) };
    const expected = { ...dates, isOpen: false, isAnnounced: true };
    expect((await save(dates).expect(200)).body).toMatchObject(expected);
    expect((await admin.get(url).expect(200)).body).toMatchObject(expected);
    expect((await save({}).expect(200)).body).toMatchObject({
      ...none,
      isOpen: true,
      isAnnounced: false,
    });
  });

  it('วันต้องเรียงถูก เปิด ปิด แล้วจึงประกาศ', async () => {
    const same = day(1);
    await save({ openAt: day(2), closeAt: day(1) }).expect(400);
    await save({ openAt: same, closeAt: same }).expect(400);
    await save({ announceAt: day(1) }).expect(400);
    await save({ closeAt: day(2), announceAt: day(1) }).expect(400);
    await save({ closeAt: same, announceAt: same }).expect(200);
    // เทียบเวลาจริง ไม่ใช่ตัวอักษร
    await save({
      openAt: '2027-01-01T06:00:00+07:00',
      closeAt: '2027-01-01T00:00:00Z',
    }).expect(200);
    await save({
      openAt: '2027-01-01T07:00:00+07:00',
      closeAt: '2027-01-01T00:00:00Z',
    }).expect(400);
  });

  it.each([
    '',
    'พรุ่งนี้',
    0,
    true,
    '2027-02-31T00:00:00Z',
    '2027-13-01T00:00:00Z',
    // ถูกตาม ISO แต่ Date อ่านไม่ได้
    '2027-W01-1',
    '20270101',
    '2027-01-01T10Z',
    // ไม่มีเขตเวลา แต่ละเครื่องอ่านได้คนละเวลา
    '2027-01-01',
    '2027-01-01T10:00',
  ])('ไม่รับวันที่ผิด %j', async (value) => {
    await save({ openAt: value }).expect(400);
  });

  it('ต้องส่งครบทุกช่อง และไม่รับช่องแปลก', async () => {
    const { announceAt: _announceAt, ...missing } = none;
    await admin.put(url).send(missing).expect(400);
    await save({ id: 2 }).expect(400);
  });

  it.each([
    ['ยังไม่เปิดรับ', { openAt: day(1) }],
    ['ปิดรับแล้ว', { openAt: day(-2), closeAt: day(-1) }],
  ])('%s: อ่านได้ แต่บันทึกและส่งไม่ได้', async (_name, dates) => {
    await user
      .patch('/api/application/info')
      .send({ nickname: 'เดิม' })
      .expect(200);
    await save(dates).expect(200);

    const png = await sharp({
      create: { width: 8, height: 8, channels: 3, background: 'red' },
    })
      .png()
      .toBuffer();
    await user
      .patch('/api/application/info')
      .send({ nickname: 'ใหม่' })
      .expect(403);
    await user
      .put('/api/application/answers')
      .send({ answers: [{ questionId, content: 'x' }] })
      .expect(403);
    await user
      .put(`/api/application/files/${FileType.photo}`)
      .attach('file', png, 'a.png')
      .expect(403);
    await user.delete(`/api/application/files/${FileType.photo}`).expect(403);
    await user.post('/api/application/submit').expect(403);

    expect(await read()).toMatchObject({
      period: { ...dates, isOpen: false },
      info: { nickname: 'เดิม' },
      answers: [],
      files: [],
    });
    await user.get('/api/application/questions').expect(200);
  });

  it('ก่อนวันเปิดรับยังไม่เห็นคำถาม', async () => {
    const list = async () =>
      (await user.get('/api/application/questions').expect(200)).body as {
        id: string;
      }[];
    await save({ openAt: day(1) }).expect(200);
    expect(await list()).toEqual([]);
    await save({ openAt: day(-1) }).expect(200);
    expect((await list()).some((q) => q.id === questionId)).toBe(true);
  });

  it('ตัดอักขระ NUL ทิ้ง ไม่ล้มเป็น 500', async () => {
    const { body } = await user
      .patch('/api/application/info')
      .send({ nickname: 'มะ\0ลิ' })
      .expect(200);
    expect(body.info.nickname).toBe('มะลิ');
  });

  it('อยู่ในช่วงรับสมัคร บันทึกได้', async () => {
    await save({ openAt: day(-1), closeAt: day(1) }).expect(200);
    await user
      .put('/api/application/answers')
      .send({ answers: [{ questionId, content: 'x' }] })
      .expect(200);
    // ผ่านด่านวันแล้ว ติดแค่กรอกไม่ครบ
    await user.post('/api/application/submit').expect(400);
    expect((await read()).period.isOpen).toBe(true);
  });

  it('เห็นผลหลังวันประกาศเท่านั้น และใบสมัครร่างไม่เห็นผล', async () => {
    const closed = { openAt: day(-3), closeAt: day(-2) };
    await setStatus('submitted');
    expect((await read()).result).toBeNull();

    await save({ ...closed, announceAt: day(1) }).expect(200);
    const before = await user.get('/api/application').expect(200);
    expect(before.body.result).toBeNull();
    expect(before.text).not.toContain('passed');

    await save({ ...closed, announceAt: day(-1) }).expect(200);
    expect((await read()).result).toBe('passed');

    await setStatus('draft');
    expect((await read()).result).toBeNull();
  });

  it('บอก admin ว่ายังไม่ได้ให้ผลกี่คน', async () => {
    const count = async () =>
      (await admin.get(url).expect(200)).body.withoutResult as number;
    // ชุดอื่นอาจส่งใบสมัครระหว่างนี้ จึงนับเฉพาะของเรา
    jest
      .spyOn(db.client.application, 'count')
      .mockImplementation(((args: { where: object }) =>
        db.client.application
          .findMany({ where: { ...args.where, userId } })
          .then((rows) => rows.length)) as never);
    await setStatus('submitted');
    expect(await count()).toBe(0);
    await db.client.application.update({
      where: { userId },
      data: { result: 'pending' },
    });
    expect(await count()).toBe(1);
    jest.restoreAllMocks();
  });
});
