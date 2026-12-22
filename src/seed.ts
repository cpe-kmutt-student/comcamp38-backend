// สร้างผู้ใช้จำลองและคำถามตัวอย่างสำหรับทดสอบ รันด้วย: npm run seed:test-users
import 'dotenv/config';
import { QuestionSection, UserRole } from '@prisma/client';
import { auth } from './auth/auth';
import { prisma } from './prisma/prisma.client';

async function main() {
  const password = process.env.TEST_USER_PASSWORD;
  if (process.env.NODE_ENV === 'production' || !password) {
    throw new Error('ใช้ได้เฉพาะตอน dev และต้องตั้ง TEST_USER_PASSWORD ใน .env');
  }

  for (const role of Object.values(UserRole)) {
    const email = `${role}@test.local`;
    const existing = await prisma.user.findUnique({ where: { email } });
    if (!existing) {
      await auth.api.signUpEmail({
        body: { name: `ทดสอบ ${role}`, email, password },
      });
    }
    await prisma.user.update({ where: { email }, data: { role } });
    console.log(email);
  }

  if ((await prisma.question.count()) === 0) {
    await prisma.question.createMany({
      data: Object.values(QuestionSection).flatMap((section) =>
        [1, 2, 3].map((order) => ({
          section,
          order,
          prompt: `คำถามตัวอย่าง ${order} (รอคำถามจริง)`,
          maxScore: 10,
        })),
      ),
    });
    console.log('คำถามตัวอย่าง 6 ข้อ');
  }
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
