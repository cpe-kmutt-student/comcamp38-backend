import 'dotenv/config';
import { randomBytes, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { InMemoryMailTransport, MailTransport } from '@nestjs/mail';
import { StorageDisk } from '@nestjs/storage';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import sharp from 'sharp';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { prisma } from '../src/prisma/prisma.client';

const pdf = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n');

// ใช้ที่เก็บไฟล์ตาม .env: RustFS หรือ var/storage
describe('Files (e2e)', () => {
  const run = randomUUID();
  let app: INestApplication<App>;
  let disk: StorageDisk;
  let jpeg: Buffer;

  async function newUser(role: 'user' | 'regis' = 'user') {
    const agent = request.agent(app.getHttpServer());
    const { body } = await agent
      .post('/api/auth/sign-up/email')
      .set('Origin', process.env.FRONTEND_URL ?? 'http://localhost:3000')
      .send({
        name: 'e2e',
        email: `${randomUUID()}@${run}.test`,
        password: randomUUID(),
      })
      .expect(200);
    const userId = body.user.id as string;
    await prisma.user.update({ where: { id: userId }, data: { role } });
    const put = (type: string, bytes: Buffer, name = 'a.jpg') =>
      agent.put(`/api/application/files/${type}`).attach('file', bytes, name);
    const stored = () =>
      prisma.applicationFile.findMany({
        where: { application: { userId } },
      });
    return { agent, userId, put, stored };
  }

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MailTransport)
      .useValue(new InMemoryMailTransport())
      .compile();
    app = module.createNestApplication({ bodyParser: false });
    setupApp(app);
    await app.init();
    disk = app.get(StorageDisk);
    // แนวนอนในไฟล์ แต่ EXIF บอกให้หมุนเป็นแนวตั้ง พร้อมข้อมูลแฝง
    jpeg = await sharp({
      create: { width: 3000, height: 1500, channels: 3, background: 'red' },
    })
      .jpeg()
      .withExif({ IFD0: { Copyright: 'secret-exif' } })
      .withMetadata({ orientation: 6 })
      .toBuffer();
  });

  afterAll(async () => {
    const user = { email: { endsWith: `@${run}.test` } };
    const files = await prisma.applicationFile.findMany({
      where: { application: { user } },
    });
    if (files.length) await disk.delete(files.map((f) => f.storageKey));
    await prisma.application.deleteMany({ where: { user } });
    await prisma.user.deleteMany({ where: user });
    await app.close();
  });

  it('ต้อง login', async () => {
    const http = request(app.getHttpServer());
    const url = '/api/application/files/photo';
    await http.get(url).expect(401);
    await http.put(url).expect(401);
    await http.delete(url).expect(401);
  });

  it('รูปถูกแปลงเป็น WebP หมุนให้ตรง ย่อ และตัด EXIF', async () => {
    const { agent, put } = await newUser();
    const { body, text } = await put('photo', jpeg, 'รูปของฉัน.jpg').expect(200);
    expect(body.files).toEqual([
      {
        type: 'photo',
        originalName: 'รูปของฉัน.jpg',
        mimeType: 'image/webp',
        sizeBytes: expect.any(Number),
        updatedAt: expect.any(String),
      },
    ]);
    expect(text).not.toContain('storageKey');

    const res = await agent
      .get('/api/application/files/photo')
      .buffer(true)
      .parse((r, done) => {
        const chunks: Buffer[] = [];
        r.on('data', (chunk: Buffer) => chunks.push(chunk));
        r.on('end', () => done(null, Buffer.concat(chunks)));
      })
      .expect(200)
      .expect('Content-Type', 'image/webp')
      .expect('Cache-Control', 'private, no-store')
      .expect('X-Content-Type-Options', 'nosniff');
    const meta = await sharp(res.body).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual([
      'webp',
      1200,
      2400,
    ]);
    expect(meta.exif).toBeUndefined();
  });

  it('PDF เก็บตามเดิม แต่รูปถ่ายใช้ PDF ไม่ได้', async () => {
    const { agent, put } = await newUser();
    await put('transcript', pdf, 'grade.pdf').expect(200);
    await agent
      .get('/api/application/files/transcript')
      .expect(200)
      .expect('Content-Type', 'application/pdf')
      .expect('Content-Length', String(pdf.length));
    await put('photo', pdf, 'photo.jpg').expect(415);
  });

  it('ไม่รับไฟล์ผิด และไม่เก็บอะไรไว้', async () => {
    const { agent, put, stored } = await newUser();
    const html = Buffer.from('<script>alert(1)</script>');
    await put('national_id', html, 'fake.jpg').expect(415);
    await put('national_id', jpeg.subarray(0, 200)).expect(400);
    await put('national_id', Buffer.alloc(0)).expect(415);
    await put('other', jpeg).expect(400);
    await agent.put('/api/application/files/photo').expect(400);
    const big = Buffer.concat([pdf, randomBytes(10 * 1024 * 1024)]);
    await put('national_id', big, 'big.pdf').expect(413);
    expect(await stored()).toEqual([]);
  });

  it('อัปซ้ำแทนไฟล์เดิม ลบได้ และไม่มีไฟล์ค้าง', async () => {
    const { agent, put, stored } = await newUser();
    await put('photo', jpeg).expect(200);
    const [first] = await stored();
    await put('photo', jpeg).expect(200);
    const [second, ...rest] = await stored();
    expect(rest).toEqual([]);
    expect(await disk.exists(first.storageKey)).toBe(false);
    expect(await disk.exists(second.storageKey)).toBe(true);

    const { body } = await agent
      .delete('/api/application/files/photo')
      .expect(200);
    expect(body.files).toEqual([]);
    expect(await disk.exists(second.storageKey)).toBe(false);
    await agent.get('/api/application/files/photo').expect(404);
    await agent.delete('/api/application/files/photo').expect(200);
  });

  it('อัปชนิดเดียวกันพร้อมกันเหลือไฟล์เดียว', async () => {
    const { put, stored } = await newUser();
    const deleted = jest.spyOn(disk, 'delete');
    const results = await Promise.all(
      [1, 2, 3].map(() => put('transcript', pdf, 'a.pdf')),
    );
    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(await stored()).toHaveLength(1);
    expect(deleted).toHaveBeenCalledTimes(2);
    deleted.mockRestore();
  });

  it('คนอื่นเปิดไม่ได้ ฝ่ายทะเบียนเปิดได้', async () => {
    const owner = await newUser();
    const other = await newUser();
    const regis = await newUser('regis');
    await owner.put('national_id', pdf, 'id.pdf').expect(200);
    const { id } = await prisma.application.findUniqueOrThrow({
      where: { userId: owner.userId },
    });

    await other.agent.get('/api/application/files/national_id').expect(404);
    const url = `/api/staff/applications/${id}/files/national_id`;
    await other.agent.get(url).expect(403);
    await owner.agent.get(url).expect(403);
    await regis.agent.get(url).expect(200);
    const { body } = await regis.agent
      .get(`/api/staff/applications/${id}`)
      .expect(200);
    expect(body.files[0]).toMatchObject({ type: 'national_id' });
    expect(body.files[0]).not.toHaveProperty('storageKey');
  });

  it('ส่งใบสมัครแล้วแก้เอกสารไม่ได้ แม้กดส่งระหว่างอัปโหลด', async () => {
    const { agent, userId, put, stored } = await newUser();
    await put('photo', jpeg).expect(200);
    const [before] = await stored();
    const submit = () =>
      prisma.application.update({
        where: { userId },
        data: { status: 'submitted' },
      });

    const realPut = disk.put.bind(disk);
    let key = '';
    const spy = jest.spyOn(disk, 'put').mockImplementation(async (...args) => {
      key = args[0];
      const result = await realPut(...args);
      await submit();
      return result;
    });
    await put('photo', jpeg).expect(409);
    spy.mockRestore();
    expect(await disk.exists(key)).toBe(false);

    await put('photo', jpeg).expect(409);
    await agent.delete('/api/application/files/photo').expect(409);
    expect(await stored()).toEqual([before]);
    expect(await disk.exists(before.storageKey)).toBe(true);
  });

  it('ที่เก็บไฟล์ล่ม ไฟล์เดิมยังอยู่ครบ', async () => {
    const { put, stored } = await newUser();
    await put('photo', jpeg).expect(200);
    const before = await stored();
    const spy = jest.spyOn(disk, 'put').mockRejectedValue(new Error('down'));
    await put('photo', jpeg).expect(500);
    spy.mockRestore();
    expect(await stored()).toEqual(before);
  });
});
