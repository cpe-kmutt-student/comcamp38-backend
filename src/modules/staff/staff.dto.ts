import {
  ApplicationResult,
  ApplicationStatus,
  FileType,
  ReviewStatus,
  UserRole,
} from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export const Trim = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );

export class PageDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100_000)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 20;
}

export class ListApplicationsDto extends PageDto {
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsEnum(ApplicationStatus)
  status?: ApplicationStatus;

  @IsOptional()
  @IsEnum(ReviewStatus)
  reviewStatus?: ReviewStatus;

  @IsOptional()
  @IsEnum(ApplicationResult)
  result?: ApplicationResult;
}

export class ReviewDto {
  @IsEnum(ReviewStatus)
  status: ReviewStatus;

  // ไม่ส่งมา = ล้างโน้ตเดิม
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(2000)
  note?: string | null;
}

export class FixRequestDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsEnum(FileType, { each: true })
  files: FileType[];

  // น้องเห็นข้อความนี้
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  message: string;
}

export class ResultDto {
  @IsEnum(ApplicationResult)
  result: ApplicationResult;
}

export class DecideFixRequestDto {
  // true = อนุมัติ ได้กำหนดเวลาแก้ใหม่, false = ไม่อนุมัติ
  @IsBoolean()
  approve: boolean;
}

export class ScoreDto {
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  score: number;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(2000)
  comment?: string | null;
}

export class SetRoleDto {
  @Trim()
  @IsEmail()
  email: string;

  @IsEnum(UserRole)
  role: UserRole;
}
