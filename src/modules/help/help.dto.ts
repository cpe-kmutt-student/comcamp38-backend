import { HelpStatus } from '@prisma/client';
import { IsEnum, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { PageDto, Trim } from '../staff/staff.dto';

export class HelpTextDto {
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  message: string;
}

export class ListHelpDto extends PageDto {
  @IsEnum(HelpStatus)
  status: HelpStatus = 'open';
}
