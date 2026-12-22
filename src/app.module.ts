import { Module } from '@nestjs/common';
import { PrismaModule } from './prisma/prisma.module';
import { UsersModule } from './modules/users/users.module';
import { ApplicationModule } from './modules/application/application.module';
import { HealthController } from './health/health.controller';

@Module({
  imports: [PrismaModule, UsersModule, ApplicationModule],
  controllers: [HealthController],
})
export class AppModule { }