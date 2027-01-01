import { Module } from '@nestjs/common';
import { ApplicationReceivedMail } from './application-received.mail';
import { EmailQueueService } from './email-queue.service';
import { EmailController } from './email.controller';
import { FixRequestedMail } from './fix-requested.mail';
import { HelpRepliedMail } from './help-replied.mail';

@Module({
  controllers: [EmailController],
  providers: [
    EmailQueueService,
    ApplicationReceivedMail,
    HelpRepliedMail,
    FixRequestedMail,
  ],
})
export class EmailModule {}
