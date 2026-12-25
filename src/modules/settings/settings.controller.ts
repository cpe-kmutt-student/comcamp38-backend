import { Body, Controller, Get, Put } from '@nestjs/common';
import { CurrentUser } from '../../auth/current-user.decorator';
import { AllowRoles } from '../../auth/roles.guard';
import { UpdateSettingsDto } from './settings.dto';
import { SettingsService } from './settings.service';

@Controller('staff/settings')
@AllowRoles('admin')
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get()
  get() {
    return this.settings.getForAdmin();
  }

  @Put()
  update(@CurrentUser() user: { id: string }, @Body() dto: UpdateSettingsDto) {
    return this.settings.update(user.id, dto);
  }
}
