import { randomUUID } from 'node:crypto';
import { QuestionsService } from '../src/modules/questions/questions.service';
import { openSandbox, startApp, type Agent } from './helpers';

const url = '/api/staff/questions';

interface Question {
  id: string;
  section: string;
  order: number;
  prompt: string;
  maxScore: number;
}

// ทั้งชุดอยู่ใน transaction ที่ rollback ตอนจบ คำถามจึงไม่ไปโผล่ในชุดอื่น
describe('Questions (e2e)', () => {
  let t: Awaited<ReturnType<typeof startApp>>;
  let db: Awaited<ReturnType<typeof openSandbox>>;
  let userId: string;
  const as = {} as Record<
    'admin' | 'regis' | 'academic' | 'staff' | 'user',
    Agent
  >;

  const add = (agent: Agent, body: object = {}) =>
    agent
      .post(url)
      .send({ section: 'regis', prompt: 'ข้อใหม่', maxScore: 5, ...body });
  const edit = (agent: Agent, id: string, body: object = {}) =>
    agent.put(`${url}/${id}`).send({ prompt: 'แก้', maxScore: 5, ...body });
  const remove = (agent: Agent, id: string) => agent.delete(`${url}/${id}`);
  const list = async () =>
    (await as.regis.get(url).expect(200)).body as {
      questions: Question[];
      isLocked: boolean;
    };
  const inSection = (questions: Question[], section: string) =>
    questions.filter((q) => q.section === section);

  async function newQuestion(section: 'regis' | 'academic' = 'regis') {
    const { body } = await add(as.admin, { section }).expect(201);
    return inSection(body.questions as Question[], section).at(-1)!;
  }

  beforeAll(async () => {
    db = await openSandbox();
    t = await startApp(db.client);
    as.admin = (await t.login('admin', 'admin')).agent;
    as.regis = (await t.login('regis', 'regis')).agent;
    as.academic = (await t.login('academic', 'academic')).agent;
    as.staff = (await t.login('staff', 'staff')).agent;
    ({ agent: as.user, id: userId } = await t.login('user'));
  });

  beforeEach(async () => {
    await db.client.application.deleteMany({ where: { userId } });
    // ชุดอื่นมีใบสมัครที่ส่งแล้วอยู่ด้วย จึงนับเฉพาะของเรา
    jest
      .spyOn(t.app.get(QuestionsService) as never, 'countSubmitted')
      .mockImplementation((() =>
        db.client.application.count({
          where: { status: 'submitted', userId },
        })) as never);
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    await db.close();
    await t.stop();
  });

  it('ดูได้เฉพาะ regis academic และ admin', async () => {
    const guest = t.anonymous();
    await guest.get(url).expect(401);
    await add(guest).expect(401);
    for (const agent of [as.user, as.staff]) {
      await agent.get(url).expect(403);
      await add(agent).expect(403);
      await edit(agent, randomUUID()).expect(403);
      await remove(agent, randomUUID()).expect(403);
    }
    for (const agent of [as.regis, as.academic, as.admin]) {
      await agent.get(url).expect(200);
    }
  });

  it('แต่ละฝ่ายแก้ได้เฉพาะคำถามของตัวเอง', async () => {
    const own = {
      regis: await newQuestion('regis'),
      academic: await newQuestion('academic'),
    };
    for (const [mine, other] of [
      ['regis', 'academic'],
      ['academic', 'regis'],
    ] as const) {
      await add(as[mine], { section: other }).expect(403);
      await edit(as[mine], own[other].id).expect(403);
      await remove(as[mine], own[other].id).expect(403);
      await add(as[mine], { section: mine }).expect(201);
      await edit(as[mine], own[mine].id).expect(200);
    }
    await remove(as.regis, own.regis.id).expect(200);
    await remove(as.academic, own.academic.id).expect(200);
  });

  it('เพิ่มต่อท้าย แก้ และลบ น้องเห็นตามทันที', async () => {
    const before = inSection((await list()).questions, 'regis');
    const created = await newQuestion();
    expect(created).toMatchObject({
      prompt: 'ข้อใหม่',
      maxScore: 5,
      order: (before.at(-1)?.order ?? 0) + 1,
    });

    const updated = { prompt: 'แก้แล้ว', maxScore: 10 };
    const { body } = await edit(as.regis, created.id, {
      ...updated,
      prompt: '  แก้แล้ว ',
    }).expect(200);
    expect(body).toMatchObject({ isLocked: false });
    const seen = await as.user.get('/api/application/questions').expect(200);
    expect(seen.body).toContainEqual({ ...created, ...updated });

    await remove(as.regis, created.id).expect(200);
    expect(inSection((await list()).questions, 'regis')).toEqual(before);
    await remove(as.regis, created.id).expect(404);
    await edit(as.regis, created.id).expect(404);
    await edit(as.regis, 'x').expect(400);
  });

  it.each([
    { prompt: ' ' },
    { prompt: 'x'.repeat(2001) },
    { maxScore: 0 },
    { maxScore: 1.5 },
    { maxScore: 1001 },
    { maxScore: '5' },
    { section: 'other' },
    { order: 1 },
  ])('ไม่รับคำถามที่ผิด %#', async (bad) => {
    await add(as.admin, bad).expect(400);
  });

  it('ลบข้อที่มีน้องตอบแล้วไม่ได้ แต่ยังแก้ได้', async () => {
    const { id } = await newQuestion();
    await as.user
      .put('/api/application/answers')
      .send({ answers: [{ questionId: id, content: 'ร่าง' }] })
      .expect(200);
    await remove(as.regis, id).expect(409);
    await edit(as.regis, id, { maxScore: 7 }).expect(200);
  });

  it('มีคนส่งใบสมัครแล้ว แก้ได้เฉพาะข้อความ', async () => {
    const { id, order } = await newQuestion();
    const application = { userId, status: 'draft' } as const;
    await db.client.application.create({ data: application });
    expect((await list()).isLocked).toBe(false);

    await db.client.application.update({
      where: { userId },
      data: { status: 'submitted' },
    });
    jest.restoreAllMocks(); // ตรงนี้นับจริงได้ เพราะมีของเราแล้วแน่ๆ
    expect((await list()).isLocked).toBe(true);
    await add(as.admin).expect(403);
    await remove(as.regis, id).expect(403);
    await edit(as.regis, id, { maxScore: 6 }).expect(403);
    await edit(as.regis, id, { prompt: 'แก้คำผิด' }).expect(200);
    expect((await list()).questions).toContainEqual({
      id,
      section: 'regis',
      order,
      prompt: 'แก้คำผิด',
      maxScore: 5,
    });
  });
});
