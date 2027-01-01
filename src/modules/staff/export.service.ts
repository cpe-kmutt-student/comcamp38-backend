import { Injectable } from '@nestjs/common';
import type { QuestionSection } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

const BATCH = 200;

const header = [
  'รหัสใบสมัคร',
  'ส่งเมื่อ',
  'อีเมล',
  'คำนำหน้า',
  'ชื่อ',
  'นามสกุล',
  'ชื่อเล่น',
  'เบอร์โทร',
  'โรงเรียน',
  'ชั้น',
  'แผนการเรียน',
  'เกรดเฉลี่ย',
  'ผู้ปกครอง',
  'เบอร์ผู้ปกครอง',
  'ไซซ์เสื้อ',
  'ผลตรวจข้อมูล',
  'คะแนนลงทะเบียน',
  'คะแนนวิชาการ',
  'ผลคัดเลือก',
];

const thaiTime = new Intl.DateTimeFormat('sv-SE', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'Asia/Bangkok',
});

const reviewLabels = {
  pending: 'รอตรวจ',
  approved: 'ข้อมูลถูกต้อง',
  needs_fix: 'ต้องแก้',
  fixed: 'แก้แล้ว รอตรวจใหม่',
};
const resultLabels = {
  pending: 'ยังไม่ตัดสิน',
  passed: 'ผ่าน',
  reserved: 'สำรอง',
  failed: 'ไม่ผ่าน',
};

// ไม่มีเลขบัตรและข้อมูลสุขภาพ เพราะไฟล์หลุดออกนอกระบบได้ง่าย
@Injectable()
export class ExportService {
  constructor(private readonly prisma: PrismaService) {}

  async csv() {
    const lines = [toLine(header)];
    let cursor: string | undefined;
    for (;;) {
      const batch = await this.prisma.client.application.findMany({
        where: { status: 'submitted' },
        include: {
          user: { select: { email: true } },
          info: true,
          answers: {
            select: {
              question: { select: { section: true } },
              scores: { select: { score: true } },
            },
          },
        },
        orderBy: { id: 'asc' },
        take: BATCH,
        ...(cursor && { cursor: { id: cursor }, skip: 1 }),
      });
      for (const { info, user, answers, ...application } of batch) {
        lines.push(
          toLine([
            application.id,
            application.submittedAt && thaiTime.format(application.submittedAt),
            user.email,
            info?.prefixTh,
            info?.firstNameTh,
            info?.lastNameTh,
            info?.nickname,
            toPhone(info?.phone),
            info?.school,
            info?.grade,
            info?.studyPlan,
            info?.gpax?.toFixed(2),
            info?.guardianName,
            toPhone(info?.guardianPhone),
            info?.shirtSize,
            reviewLabels[application.reviewStatus],
            total(answers, 'regis'),
            total(answers, 'academic'),
            resultLabels[application.result],
          ]),
        );
      }
      if (batch.length < BATCH) break;
      cursor = batch.at(-1)?.id;
    }
    return `\uFEFF${lines.join('\r\n')}\r\n`; // BOM ให้ Excel อ่านไทยออก
  }
}

// เกณฑ์ร่าง: ข้อที่ตรวจหลายคนใช้ค่าเฉลี่ย แล้วรวมทุกข้อ ยังตรวจไม่ครบให้เว้นว่าง
function total(
  answers: {
    question: { section: QuestionSection };
    scores: { score: number }[];
  }[],
  section: QuestionSection,
) {
  const inSection = answers.filter((a) => a.question.section === section);
  if (!inSection.length || inSection.some((a) => !a.scores.length)) return '';
  return inSection
    .reduce(
      (sum, { scores }) =>
        sum + scores.reduce((s, { score }) => s + score, 0) / scores.length,
      0,
    )
    .toFixed(2);
}

// มีขีด Excel จึงไม่ตัดเลข 0 ตัวหน้าทิ้ง
function toPhone(phone?: string | null) {
  return phone?.replace(/^(\d{3})(\d{3})(\d{4})$/, '$1-$2-$3');
}

function toLine(cells: (string | null | undefined)[]) {
  return cells
    .map((cell) => {
      // น้องพิมพ์เองได้ กัน Excel เอาไปรันเป็นสูตร
      const text = (cell ?? '').replace(/^[=+\-@\t\r]/, "'$&");
      return `"${text.replace(/"/g, '""')}"`;
    })
    .join(',');
}
