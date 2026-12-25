import { randomUUID } from 'node:crypto';
import type { Prisma, QuestionSection } from '@prisma/client';
import { openSandbox, startApp, type Agent } from './helpers';

const url = '/api/staff/applications/export';

// อ่าน CSV ที่ทุกช่องมีเครื่องหมายคำพูดครอบ
function parse(csv: string) {
  const rows: string[][] = [[]];
  for (const [, cell, end] of csv.matchAll(/"((?:[^"]|"")*)"(,|\r\n)/g)) {
    rows.at(-1)!.push(cell.replace(/""/g, '"'));
    if (end !== ',') rows.push([]);
  }
  rows.pop();
  const [header, ...lines] = rows;
  return lines.map((line) =>
    Object.fromEntries(header.map((name, i) => [name, line[i]])),
  );
}

// ทั้งชุดอยู่ใน transaction ที่ rollback ตอนจบ คำถามและใบสมัครจึงไม่ไปโผล่ในชุดอื่น
describe('Export (e2e)', () => {
  let t: Awaited<ReturnType<typeof startApp>>;
  let db: Awaited<ReturnType<typeof openSandbox>>;
  const as = {} as Record<
    'admin' | 'regis' | 'academic' | 'staff' | 'user',
    Agent
  >;
  const graders: string[] = [];
  const questions = {} as Record<QuestionSection, string[]>;

  async function newApplication(
    info: Prisma.ApplicantInfoCreateWithoutApplicationInput,
    data: Partial<Prisma.ApplicationUncheckedCreateInput> = {},
  ) {
    const id = randomUUID();
    await db.client.user.create({
      data: { id, name: 'e2e', email: t.email(id) },
    });
    const application = await db.client.application.create({
      data: {
        userId: id,
        status: 'submitted',
        submittedAt: new Date('2026-12-24T18:30:00Z'),
        ...data,
        info: { create: info },
      },
    });
    return application.id;
  }

  const answer = (
    applicationId: string,
    questionId: string,
    scores: number[],
  ) =>
    db.client.answer.create({
      data: {
        applicationId,
        questionId,
        content: 'เนื้อคำตอบลับ',
        scores: {
          create: scores.map((score, i) => ({ score, graderId: graders[i] })),
        },
      },
    });

  const download = () => as.regis.get(url).expect(200);
  const rowOf = async (id: string) =>
    parse((await download()).text).find((row) => row['รหัสใบสมัคร'] === id);

  beforeAll(async () => {
    db = await openSandbox();
    t = await startApp(db.client);
    as.user = (await t.login('user')).agent;
    for (const role of ['admin', 'regis', 'academic', 'staff'] as const) {
      const { agent, id } = await t.login(role, role);
      as[role] = agent;
      graders.push(id);
    }
    for (const section of ['regis', 'academic'] as const) {
      questions[section] = [];
      const first = 1_000_000 + Math.floor(Math.random() * 1_000_000);
      for (const order of [first, first + 1]) {
        const { id } = await db.client.question.create({
          data: { section, order, prompt: 'e2e', maxScore: 10 },
        });
        questions[section].push(id);
      }
    }
  });

  afterAll(async () => {
    await db.close();
    await t.stop();
  });

  it('ดาวน์โหลดได้เฉพาะ regis กับ admin', async () => {
    await t.anonymous().get(url).expect(401);
    for (const role of ['user', 'staff', 'academic'] as const) {
      await as[role].get(url).expect(403);
    }
    for (const role of ['regis', 'admin'] as const) {
      const { headers } = await as[role].get(url).expect(200);
      expect(headers['content-type']).toBe('text/csv; charset=utf-8');
      expect(headers['content-disposition']).toContain('.csv"');
      expect(headers['cache-control']).toBe('private, no-store');
    }
  });

  it('ขึ้นต้นด้วย UTF-8 BOM ให้ Excel อ่านไทยออก', async () => {
    const { body } = await as.regis
      .get(url)
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      })
      .expect(200);
    const bytes = body as Buffer;
    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(bytes.subarray(3).toString('utf8')).toMatch(/^"รหัสใบสมัคร",/);
  });

  it('กันสูตร Excel เครื่องหมายคำพูด และเลข 0 ตัวหน้าของเบอร์', async () => {
    const id = await newApplication(
      {
        firstNameTh: 'สมหญิง',
        nickname: '=HYPERLINK("http://x.test","กด")',
        school: 'โรงเรียน "ทดสอบ", กรุงเทพ\nบรรทัดสอง',
        studyPlan: '@SUM(1)',
        guardianName: '+1',
        shirtSize: '-1',
        phone: '0812345678',
        guardianPhone: '0898765432',
        gpax: '3.5',
      },
      { reviewStatus: 'approved', result: 'reserved' },
    );
    const { text } = await download();
    expect(text).toContain(`"'=HYPERLINK(""http://x.test"",""กด"")"`);
    expect(await rowOf(id)).toMatchObject({
      ส่งเมื่อ: '2026-12-25 01:30',
      ชื่อ: 'สมหญิง',
      ชื่อเล่น: `'=HYPERLINK("http://x.test","กด")`,
      โรงเรียน: 'โรงเรียน "ทดสอบ", กรุงเทพ\nบรรทัดสอง',
      แผนการเรียน: "'@SUM(1)",
      ผู้ปกครอง: "'+1",
      ไซซ์เสื้อ: "'-1",
      เบอร์โทร: '081-234-5678',
      เบอร์ผู้ปกครอง: '089-876-5432',
      เกรดเฉลี่ย: '3.50',
      ผลตรวจข้อมูล: 'ข้อมูลถูกต้อง',
      ผลคัดเลือก: 'สำรอง',
    });
  });

  it('ไม่มีเลขบัตร ข้อมูลสุขภาพ และคำตอบ', async () => {
    const id = await newApplication({
      nationalId: '1234567890121',
      chronicDisease: 'โรคลับ',
      drugAllergy: 'แพ้ยาลับ',
      foodAllergy: 'แพ้อาหารลับ',
    });
    await answer(id, questions.regis[0], []);
    const { text } = await download();
    expect(text).toContain(id);
    expect(text).not.toContain('1234567890121');
    expect(text).not.toContain('ลับ');
  });

  it('ไม่มีใบสมัครที่ยังเป็นร่าง', async () => {
    const id = await newApplication({}, { status: 'draft', submittedAt: null });
    expect((await download()).text).not.toContain(id);
  });

  it('คะแนนเฉลี่ยต่อข้อแล้วรวม ตรวจไม่ครบเว้นว่าง', async () => {
    const id = await newApplication({});
    await answer(id, questions.regis[0], [4, 7]);
    await answer(id, questions.regis[1], [1, 2, 2]);
    await answer(id, questions.academic[0], [9]);
    const pending = await answer(id, questions.academic[1], []);
    expect(await rowOf(id)).toMatchObject({
      คะแนนลงทะเบียน: '7.17', // 5.5 + 1.666...
      คะแนนวิชาการ: '',
    });

    await db.client.answerScore.create({
      data: { answerId: pending.id, graderId: graders[0], score: 0 },
    });
    expect((await rowOf(id))?.['คะแนนวิชาการ']).toBe('9.00');
  });

  it('เกินหนึ่งรอบอ่านก็ได้ครบ ไม่ซ้ำ', async () => {
    const ids = Array.from({ length: 401 }, () => randomUUID());
    await db.client.user.createMany({
      data: ids.map((id) => ({ id, name: 'e2e', email: t.email(id) })),
    });
    await db.client.application.createMany({
      data: ids.map((id) => ({ id, userId: id, status: 'submitted' as const })),
    });
    const rows = parse((await download()).text).map((r) => r['รหัสใบสมัคร']);
    expect(new Set(rows).size).toBe(rows.length);
    expect(rows).toEqual(expect.arrayContaining(ids));
  });
});
