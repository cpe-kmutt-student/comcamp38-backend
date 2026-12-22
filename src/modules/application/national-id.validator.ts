import {
  ValidatorConstraint,
  type ValidatorConstraintInterface,
} from 'class-validator';

@ValidatorConstraint({ name: 'nationalId' })
export class NationalIdConstraint implements ValidatorConstraintInterface {
  validate(value: unknown) {
    if (typeof value !== 'string' || !/^\d{13}$/.test(value)) return false;
    // หลักที่ 13 คำนวณจาก 12 หลักแรก คูณน้ำหนัก 13 ถึง 2
    const digits = value.split('').map(Number);
    const sum = digits
      .slice(0, 12)
      .reduce((total, digit, i) => total + digit * (13 - i), 0);
    return (11 - (sum % 11)) % 10 === digits[12];
  }

  defaultMessage() {
    return 'เลขบัตรประชาชนไม่ถูกต้อง';
  }
}
