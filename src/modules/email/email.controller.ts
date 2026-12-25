import {
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { AllowRoles } from '../../auth/roles.guard';
import { EmailQueueService } from './email-queue.service';

@Controller('staff/emails')
@AllowRoles('admin')
export class EmailController {
  constructor(private readonly queue: EmailQueueService) {}

  @Get()
  overview() {
    return this.queue.overview();
  }

  @Post(':id/retry')
  @HttpCode(200)
  retry(@Param('id', ParseUUIDPipe) id: string) {
    return this.queue.retry(id);
  }
}
