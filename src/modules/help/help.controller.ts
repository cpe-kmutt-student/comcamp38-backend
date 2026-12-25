import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../../auth/auth.guard';
import { CurrentUser } from '../../auth/current-user.decorator';
import { AllowRoles } from '../../auth/roles.guard';
import { HelpTextDto, ListHelpDto } from './help.dto';
import { HelpService } from './help.service';

@Controller()
export class HelpController {
  constructor(private readonly help: HelpService) {}

  @Get('help-requests')
  @UseGuards(AuthGuard)
  listMine(@CurrentUser() user: { id: string }) {
    return this.help.listMine(user.id);
  }

  @Post('help-requests')
  @UseGuards(AuthGuard)
  create(@CurrentUser() user: { id: string }, @Body() dto: HelpTextDto) {
    return this.help.create(user.id, dto.message);
  }

  @Get('staff/help-requests')
  @AllowRoles('regis')
  list(@Query() query: ListHelpDto) {
    return this.help.list(query);
  }

  @Put('staff/help-requests/:id/reply')
  @AllowRoles('regis')
  reply(
    @CurrentUser() user: { id: string },
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: HelpTextDto,
  ) {
    return this.help.reply(user.id, id, dto.message);
  }
}
