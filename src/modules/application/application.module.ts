import { Module } from '@nestjs/common';
import { ApplicationController } from './application.controller';
import { ApplicationReceivedMail } from './application-received.mail';
import { ApplicationService } from './application.service';

@Module({
  controllers: [ApplicationController],
  providers: [ApplicationService, ApplicationReceivedMail],
  exports: [ApplicationService],
})
export class ApplicationModule {}
