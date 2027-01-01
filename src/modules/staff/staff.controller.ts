import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { QuestionSection } from '@prisma/client';
import { CurrentUser } from '../../auth/current-user.decorator';
import { AllowRoles } from '../../auth/roles.guard';
import { UpdateInfoDto } from '../application/application.dto';
import { AccountsService } from './accounts.service';
import { ExportService } from './export.service';
import { GradingService, type StaffUser } from './grading.service';
import { StaffApplicationsService } from './staff-applications.service';
import {
  DecideFixRequestDto,
  FixRequestDto,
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
    private readonly exporter: ExportService,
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

  // ต้องอยู่ก่อน applications/:id
  @Get('applications/export')
  @AllowRoles('regis')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="comcamp38.csv"')
  @Header('Cache-Control', 'private, no-store')
  exportApplications() {
    return this.exporter.csv();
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

  @Post('applications/:id/fix-request')
  @HttpCode(200)
  @AllowRoles('regis')
  requestFix(
    @CurrentUser() user: StaffUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: FixRequestDto,
  ) {
    return this.applications.requestFix(user.id, id, dto);
  }

  @Post('applications/:id/fix-requests/:rid/decide')
  @HttpCode(200)
  @AllowRoles('regis')
  decideFixRequest(
    @CurrentUser() user: StaffUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('rid', ParseUUIDPipe) rid: string,
    @Body() dto: DecideFixRequestDto,
  ) {
    return this.applications.decideFixRequest(user.id, id, rid, dto);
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
