import { Module } from '@nestjs/common';
import { ApplicationReceivedMail } from './application-received.mail';
import { EmailQueueService } from './email-queue.service';
import { EmailController } from './email.controller';

@Module({
  controllers: [EmailController],
  providers: [EmailQueueService, ApplicationReceivedMail],
})
export class EmailModule {}
