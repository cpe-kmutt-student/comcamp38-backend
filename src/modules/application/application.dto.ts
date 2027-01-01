import { applyDecorators } from '@nestjs/common';
import { FixRequestType } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Validate,
  ValidateNested,
  ValidatorConstraint,
  type ValidatorConstraintInterface,
} from 'class-validator';
import { NationalIdConstraint } from './national-id.validator';

export const MAX_ANSWER_LENGTH = 2000;

// ไม่ส่งมา = ไม่แก้, ส่ง "" หรือ null = ล้างค่า
const DraftText = () =>
  applyDecorators(
    Transform(({ value }: { value: unknown }) =>
      typeof value === 'string' ? value.trim() || null : value,
    ),
    IsOptional(),
    IsString(),
    MaxLength(200),
  );

const ThaiName = () =>
  applyDecorators(
    DraftText(),
    Matches(
      /^[\u0E01-\u0E3A\u0E40-\u0E4E]+( [\u0E01-\u0E3A\u0E40-\u0E4E]+)*$/,
      {
        message: '$property ต้องเป็นตัวอักษรไทย',
      },
    ),
  );

const EnglishName = () =>
  applyDecorators(
    DraftText(),
    Matches(/^[A-Za-z]+([ '-][A-Za-z]+)*$/, {
      message: '$property ต้องเป็นตัวอักษรอังกฤษ',
    }),
  );

const Phone = () =>
  applyDecorators(
    DraftText(),
    Matches(/^0\d{9}$/, {
      message: '$property ต้องเป็นตัวเลข 10 หลัก ขึ้นต้นด้วย 0',
    }),
  );

@ValidatorConstraint({ name: 'pastDate' })
class PastDateConstraint implements ValidatorConstraintInterface {
  validate(value: unknown) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return false;
    }
    const date = new Date(value);
    // เทียบกลับเพื่อกันวันที่ไม่มีจริง เช่น 2010-02-31
    return (
      !Number.isNaN(date.getTime()) &&
      date.toISOString().startsWith(value) &&
      date.getTime() < Date.now()
    );
  }

  defaultMessage() {
    return '$property ต้องเป็นวันที่ในอดีต รูปแบบ YYYY-MM-DD';
  }
}

// ตัวเลือกของ prefixTh, grade, shirtSize ยังไม่ล็อกค่า รอฝ่ายทะเบียน
export class UpdateInfoDto {
  @DraftText() prefixTh?: string | null;
  @ThaiName() firstNameTh?: string | null;
  @ThaiName() lastNameTh?: string | null;
  @EnglishName() firstNameEn?: string | null;
  @EnglishName() lastNameEn?: string | null;
  @DraftText() nickname?: string | null;

  @DraftText()
  @Validate(NationalIdConstraint)
  nationalId?: string | null;

  @DraftText()
  @Validate(PastDateConstraint)
  birthDate?: string | null;

  @Phone() phone?: string | null;

  @DraftText() school?: string | null;
  @DraftText() grade?: string | null;
  @DraftText() studyPlan?: string | null;

  @DraftText()
  @Matches(/^([0-3](\.\d{1,2})?|4(\.0{1,2})?)$/, {
    message: 'gpax ต้องอยู่ระหว่าง 0.00 ถึง 4.00',
  })
  gpax?: string | null;

  @DraftText() guardianName?: string | null;
  @DraftText() guardianRelation?: string | null;
  @Phone() guardianPhone?: string | null;

  @DraftText() chronicDisease?: string | null;
  @DraftText() drugAllergy?: string | null;
  @DraftText() foodAllergy?: string | null;
  @DraftText() shirtSize?: string | null;
}

export class AnswerDto {
  @IsUUID()
  questionId: string;

  @IsString()
  @MaxLength(MAX_ANSWER_LENGTH)
  content: string;
}

export class SaveAnswersDto {
  @IsArray()
  @ArrayMaxSize(100)
  @ArrayUnique((answer: AnswerDto) => answer?.questionId)
  @ValidateNested({ each: true })
  @Type(() => AnswerDto)
  answers: AnswerDto[];
}

export class CreateFixRequestDto {
  // extend = ขอยืดเวลาแก้เอกสาร, fix = ขอเปิดสิทธิ์แก้เอกสาร, data = ขอแก้ไขข้อมูลผู้สมัคร
  @IsEnum(FixRequestType)
  type: FixRequestType;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsNotEmpty({ message: 'ต้องบอกเหตุผล' })
  @IsString()
  @MaxLength(1000)
  reason: string;
}
