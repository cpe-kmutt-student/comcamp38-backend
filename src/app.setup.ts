import { INestApplication, ValidationPipe } from '@nestjs/common';
import { toNodeHandler } from 'better-auth/node';
import * as express from 'express';
import { auth } from './auth/auth';

// ใช้ร่วมกันระหว่าง main.ts กับ e2e test ต้องสร้าง app ด้วย { bodyParser: false }
export function setupApp(app: INestApplication) {
  app.enableCors({
    origin: process.env.FRONTEND_URL ?? 'http://localhost:3000',
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  });

  const expressApp = app.getHttpAdapter().getInstance();

  // Mount Better Auth before JSON body parsing so raw stream stays intact
  expressApp.all('/api/auth/*splat', toNodeHandler(auth));

  // คำตอบภาษาไทยยาวเกินค่าเริ่มต้น 100kb ได้
  expressApp.use(
    express.json({
      limit: '1mb',
      // PostgreSQL เก็บอักขระ NUL ไม่ได้ ตัดทิ้งก่อน ไม่งั้นได้ 500
      reviver: (_key: string, value: unknown) =>
        typeof value === 'string' ? value.replaceAll('\0', '') : value,
    }),
  );
  expressApp.use(express.urlencoded({ extended: true }));

  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
}
