import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { MailModule } from '@nestjs/mail';
import { ScheduleModule } from '@nestjs/schedule';
import { StorageModule } from '@nestjs/storage';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { PrismaModule } from './prisma/prisma.module';
import { UsersModule } from './modules/users/users.module';
import { ApplicationModule } from './modules/application/application.module';
import { FilesModule } from './modules/files/files.module';
import { EmailModule } from './modules/email/email.module';
import { HelpModule } from './modules/help/help.module';
import { QuestionsModule } from './modules/questions/questions.module';
import { SettingsModule } from './modules/settings/settings.module';
import { StaffModule } from './modules/staff/staff.module';
import { mailOptions } from './mail.config';
import { storageOptions } from './storage.config';
import { HealthController } from './health/health.controller';

@Module({
  imports: [
    // ต่อ IP ต่อนาที เผื่อไว้เยอะเพราะทั้งโรงเรียนอาจใช้ IP เดียวกัน
    // ไม่ครอบ /api/auth ซึ่ง Better Auth จำกัดเอง
    ThrottlerModule.forRoot({
      throttlers: [{ ttl: 60_000, limit: 300 }],
      getTracker: (req) => req.headers['cf-connecting-ip'] ?? req.ip,
    }),
    ScheduleModule.forRoot(),
    MailModule.forRootAsync({ useFactory: mailOptions }),
    StorageModule.forRootAsync({ useFactory: storageOptions }),
    PrismaModule,
    UsersModule,
    ApplicationModule,
    FilesModule,
    EmailModule,
    StaffModule,
    HelpModule,
    QuestionsModule,
    SettingsModule,
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule { }