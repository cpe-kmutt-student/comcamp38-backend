import { Controller, Get, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../../auth/auth.guard';
import { CurrentUser } from '../../auth/current-user.decorator';

type UserRole = 'user' | 'admin' | 'staff' | 'academic' | 'regis';

@Controller('users')
export class UsersController {
    @UseGuards(AuthGuard)
    @Get('me')
    getMe(
        @CurrentUser()
        user: {
            id: string;
            name: string;
            email: string;
            image?: string | null;
            role?: UserRole;
        },
    ) {
        return user;
    }
}