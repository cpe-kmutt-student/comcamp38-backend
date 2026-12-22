import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { PrismaModule } from './prisma/prisma.module';
import { UsersModule } from './modules/users/users.module';
import { ApplicationModule } from './modules/application/application.module';
import { HealthController } from './health/health.controller';

@Module({
  imports: [
    // ต่อ IP ต่อนาที เผื่อไว้เยอะเพราะทั้งโรงเรียนอาจใช้ IP เดียวกัน
    // ไม่ครอบ /api/auth ซึ่ง Better Auth จำกัดเอง
    ThrottlerModule.forRoot({
      throttlers: [{ ttl: 60_000, limit: 300 }],
      getTracker: (req) => req.headers['cf-connecting-ip'] ?? req.ip,
    }),
    PrismaModule,
    UsersModule,
    ApplicationModule,
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule { }