import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { prisma } from '../prisma/prisma.client';

const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } = process.env;

export const auth = betterAuth({
    database: prismaAdapter(prisma, {
        provider: 'postgresql',
    }),
    // ใช้กับผู้ใช้จำลองและ e2e เท่านั้น ถ้าไม่ตั้งค่าจะปิดไว้ เข้าได้ทาง Google อย่างเดียว
    emailAndPassword: {
        enabled: process.env.ENABLE_TEST_LOGIN === 'true',
    },
    rateLimit: {
        // ค่าเริ่มต้น 3 ครั้งต่อ 10 วินาทีน้อยไป ทั้งโรงเรียนอาจใช้ IP เดียวกัน
        customRules: { '/sign-in/social': { window: 10, max: 30 } },
    },
    advanced: {
        // server เข้าได้ทาง Cloudflare Tunnel อย่างเดียว header นี้จึงปลอมจากข้างนอกไม่ได้
        ipAddress: { ipAddressHeaders: ['cf-connecting-ip'] },
    },
    socialProviders:
        GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET
            ? {
                  google: {
                      clientId: GOOGLE_CLIENT_ID,
                      clientSecret: GOOGLE_CLIENT_SECRET,
                  },
              }
            : {},
    user: {
        additionalFields: {
            // input: false = ผู้ใช้ตั้ง role ให้ตัวเองตอนสมัครไม่ได้
            role: {
                type: ['user', 'admin', 'staff', 'academic', 'regis'],
                required: false,
                defaultValue: 'user',
                input: false,
            },
        },
    },
    trustedOrigins: [process.env.FRONTEND_URL ?? 'http://localhost:3000'],
    secret: process.env.BETTER_AUTH_SECRET,
    baseURL: process.env.BETTER_AUTH_URL ?? 'http://localhost:3001',
});
