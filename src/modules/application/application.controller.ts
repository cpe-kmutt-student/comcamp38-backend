import {
  Body,
  Controller,
  Get,
  HttpCode,
  Patch,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../../auth/auth.guard';
import { CurrentUser } from '../../auth/current-user.decorator';
import {
  CreateFixRequestDto,
  SaveAnswersDto,
  UpdateInfoDto,
} from './application.dto';
import { ApplicationService } from './application.service';

// ทุก endpoint ใช้ใบสมัครของคนที่ login อยู่ ไม่รับ id จากภายนอก
@UseGuards(AuthGuard)
@Controller('application')
export class ApplicationController {
  constructor(private readonly applications: ApplicationService) {}

  @Get()
  get(@CurrentUser() user: { id: string }) {
    return this.applications.get(user.id);
  }

  @Get('questions')
  getQuestions() {
    return this.applications.getQuestions();
  }

  @Patch('info')
  updateInfo(@CurrentUser() user: { id: string }, @Body() dto: UpdateInfoDto) {
    return this.applications.updateInfo(user.id, dto);
  }

  @Put('answers')
  saveAnswers(
    @CurrentUser() user: { id: string },
    @Body() dto: SaveAnswersDto,
  ) {
    return this.applications.saveAnswers(user.id, dto);
  }

  @Post('fix/submit')
  @HttpCode(200)
  submitFix(@CurrentUser() user: { id: string }) {
    return this.applications.submitFix(user.id);
  }

  @Post('fix/request')
  @HttpCode(200)
  requestFix(
    @CurrentUser() user: { id: string },
    @Body() dto: CreateFixRequestDto,
  ) {
    return this.applications.requestFix(user.id, dto);
  }

  @Post('submit')
  @HttpCode(200)
  submit(@CurrentUser() user: { id: string }) {
    return this.applications.submit(user.id);
  }
}
