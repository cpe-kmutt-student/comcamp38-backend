import { IsISO8601, IsInt, IsOptional, Matches, Max, Min, ValidateIf } from 'class-validator';

// ISO8601 กว้างกว่าที่ Date อ่านได้ และต้องมีเขตเวลา ไม่งั้นเวลาเพี้ยนตามเครื่อง server
const DATE_TIME =
  /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/;

// ต้องส่งครบทุกช่อง null = ไม่กำหนด
const DateOrNull = () => (target: object, key: string) => {
  ValidateIf((_, value) => value !== null)(target, key);
  IsISO8601({ strict: true, strictSeparator: true })(target, key);
  Matches(DATE_TIME)(target, key);
};

export class UpdateSettingsDto {
  @DateOrNull() openAt: string | null;
  @DateOrNull() closeAt: string | null;
  @DateOrNull() announceAt: string | null;

  // น้องมีเวลากี่วันหลังถูกแจ้งให้แก้เอกสาร ไม่ส่ง = ใช้ค่าเดิม
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(30)
  fixDays?: number;
}
