import { Controller, Get, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../../auth/auth.guard';
import { CurrentUser } from '../../auth/current-user.decorator';

@Controller('users')
export class UsersController {
    @UseGuards(AuthGuard)
    @Get('me')
    getMe(@CurrentUser() user: { id: string; email: string; name: string }) {
        return user;
    }
}