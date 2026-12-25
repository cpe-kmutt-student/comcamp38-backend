import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { InMemoryMailTransport, MailTransport } from '@nestjs/mail';
import { Test } from '@nestjs/testing';
import type { Prisma, UserRole } from '@prisma/client';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { prisma } from '../src/prisma/prisma.client';
import { PrismaService } from '../src/prisma/prisma.service';

export type Agent = ReturnType<typeof request.agent>;

// client: ใช้แทน database จริงของทั้งแอป ยกเว้นระบบ login
export async function startApp(client?: Prisma.TransactionClient) {
  const mail = new InMemoryMailTransport();
  const builder = Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(MailTransport)
    .useValue(mail);
  if (client) builder.overrideProvider(PrismaService).useValue({ client });
  const module = await builder.compile();
  const app = module.createNestApplication<INestApplication<App>>({
    bodyParser: false,
  });
  setupApp(app);
  await app.init();

  const run = randomUUID();
  const users = { email: { endsWith: `@${run}.test` } };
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

  async function stop() {
    await prisma.user.deleteMany({ where: users });
    await app.close();
    await prisma.$disconnect();
  }

  return {
    app,
    mail,
    users,
    email,
    login,
    stop,
    anonymous: () => request.agent(app.getHttpServer()),
  };
}

// เปิด transaction ค้างไว้ให้ทั้งชุดเทสใช้ แล้ว rollback ตอนจบ
// แถวที่มีผลกับทั้งระบบ (วันรับสมัคร ชุดคำถาม) จึงไม่หลุดไปกวนชุดอื่น
// ยิง request ทีละตัวเท่านั้น เพราะทุก request ใช้ connection เดียวกัน
export async function openSandbox() {
  let rollback = () => {};
  let done: Promise<unknown> = Promise.resolve();
  const tx = await new Promise<Prisma.TransactionClient>((resolve, reject) => {
    done = prisma
      .$transaction(
        async (client) => {
          const stopped = new Promise<void>((_, stop) => {
            rollback = () => stop(new Error('rollback'));
          });
          resolve(client);
          await stopped;
        },
        { maxWait: 10_000, timeout: 120_000 },
      )
      .catch(reject);
  });

  // transaction ซ้อนใช้ savepoint แทน พังแล้วย้อนกลับเหมือนของจริง
  async function nested(work: unknown) {
    if (Array.isArray(work)) return Promise.all(work);
    await tx.$executeRawUnsafe('SAVEPOINT nested');
    try {
      const result: unknown = await (
        work as (client: Prisma.TransactionClient) => Promise<unknown>
      )(tx);
      await tx.$executeRawUnsafe('RELEASE SAVEPOINT nested');
      return result;
    } catch (error) {
      await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT nested');
      throw error;
    }
  }

  // ล็อกจะค้างจนจบชุดแล้วไปขวางชุดอื่น ที่นี่ยิงทีละตัวจึงไม่ต้องล็อก
  const executeRaw = (sql: TemplateStringsArray, ...values: unknown[]) =>
    sql.join('').includes('pg_advisory')
      ? Promise.resolve(0)
      : tx.$executeRaw(sql, ...values);

  const client = new Proxy(tx, {
    get: (target, key) => {
      if (key === '$transaction') return nested;
      if (key === '$executeRaw') return executeRaw;
      return Reflect.get(target, key) as unknown;
    },
  });
  return {
    client,
    close: async () => {
      rollback();
      await done;
    },
  };
}
