import {
  Body,
  Controller,
  Get,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Patch,
  Put,
  Query,
} from '@nestjs/common';
import { QuestionSection } from '@prisma/client';
import { CurrentUser } from '../../auth/current-user.decorator';
import { AllowRoles } from '../../auth/roles.guard';
import { UpdateInfoDto } from '../application/application.dto';
import { AccountsService } from './accounts.service';
import { GradingService, type StaffUser } from './grading.service';
import { StaffApplicationsService } from './staff-applications.service';
import {
  ListApplicationsDto,
  PageDto,
  ResultDto,
  ReviewDto,
  ScoreDto,
  SetRoleDto,
} from './staff.dto';

@Controller('staff')
export class StaffController {
  constructor(
    private readonly applications: StaffApplicationsService,
    private readonly grading: GradingService,
    private readonly accounts: AccountsService,
  ) {}

  @Get('stats')
  @AllowRoles('staff', 'regis', 'academic')
  stats() {
    return this.applications.stats();
  }

  @Get('applications')
  @AllowRoles('regis')
  listApplications(@Query() query: ListApplicationsDto) {
    return this.applications.list(query);
  }

  @Get('applications/:id')
  @AllowRoles('regis')
  getApplication(@Param('id', ParseUUIDPipe) id: string) {
    return this.applications.get(id);
  }

  @Patch('applications/:id/info')
  @AllowRoles('regis')
  updateInfo(
    @CurrentUser() user: StaffUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateInfoDto,
  ) {
    return this.applications.updateInfo(user.id, id, dto);
  }

  @Put('applications/:id/review')
  @AllowRoles('regis')
  review(
    @CurrentUser() user: StaffUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewDto,
  ) {
    return this.applications.review(user.id, id, dto);
  }

  @Put('applications/:id/result')
  @AllowRoles('regis')
  setResult(
    @CurrentUser() user: StaffUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { result }: ResultDto,
  ) {
    return this.applications.setResult(user.id, id, result);
  }

  @Get('grading/:section')
  @AllowRoles('regis', 'academic')
  listGrading(
    @CurrentUser() user: StaffUser,
    @Param('section', new ParseEnumPipe(QuestionSection))
    section: QuestionSection,
    @Query() query: PageDto,
  ) {
    return this.grading.list(user, section, query);
  }

  @Get('grading/:section/:applicationId')
  @AllowRoles('regis', 'academic')
  getAnswers(
    @CurrentUser() user: StaffUser,
    @Param('section', new ParseEnumPipe(QuestionSection))
    section: QuestionSection,
    @Param('applicationId', ParseUUIDPipe) applicationId: string,
  ) {
    return this.grading.get(user, section, applicationId);
  }

  @Put('answers/:id/score')
  @AllowRoles('regis', 'academic')
  score(
    @CurrentUser() user: StaffUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ScoreDto,
  ) {
    return this.grading.score(user, id, dto);
  }

  @Get('accounts')
  @AllowRoles('admin')
  listAccounts() {
    return this.accounts.list();
  }

  @Put('accounts/role')
  @AllowRoles('admin')
  setRole(@CurrentUser() user: StaffUser, @Body() dto: SetRoleDto) {
    return this.accounts.setRole(user.id, dto);
  }
}
