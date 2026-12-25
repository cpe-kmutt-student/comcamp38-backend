import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { prisma } from '../prisma/prisma.client';

const googleClientId = process.env.GOOGLE_CLIENT_ID;
const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET;

export const auth = betterAuth({
    database: prismaAdapter(prisma, {
        provider: 'postgresql',
    }),
    emailAndPassword: {
        enabled: process.env.ENABLE_TEST_LOGIN === 'true',
    },
    ...(googleClientId && googleClientSecret
        ? {
            socialProviders: {
                google: {
                    clientId: googleClientId,
                    clientSecret: googleClientSecret,
                },
            },
        }
        : {}),
    user: {
        additionalFields: {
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