import { QuestionSection } from '@prisma/client';
import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Trim } from '../staff/staff.dto';

export class QuestionDto {
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  prompt: string;

  @IsInt()
  @Min(1)
  @Max(1000)
  maxScore: number;
}

export class CreateQuestionDto extends QuestionDto {
  @IsEnum(QuestionSection)
  section: QuestionSection;
}
