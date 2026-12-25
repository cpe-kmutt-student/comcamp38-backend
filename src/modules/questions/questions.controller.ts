import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import { CurrentUser } from '../../auth/current-user.decorator';
import { AllowRoles } from '../../auth/roles.guard';
import type { StaffUser } from '../staff/grading.service';
import { CreateQuestionDto, QuestionDto } from './questions.dto';
import { QuestionsService } from './questions.service';

@Controller('staff/questions')
@AllowRoles('regis', 'academic')
export class QuestionsController {
  constructor(private readonly questions: QuestionsService) {}

  @Get()
  list() {
    return this.questions.list();
  }

  @Post()
  create(@CurrentUser() user: StaffUser, @Body() dto: CreateQuestionDto) {
    return this.questions.create(user, dto);
  }

  @Put(':id')
  update(
    @CurrentUser() user: StaffUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: QuestionDto,
  ) {
    return this.questions.update(user, id, dto);
  }

  @Delete(':id')
  remove(
    @CurrentUser() user: StaffUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.questions.remove(user, id);
  }
}
