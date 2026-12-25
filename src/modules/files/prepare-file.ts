import {
  BadRequestException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { detectContentType } from '@nestjs/storage';
import type { FileType } from '@prisma/client';
import sharp from 'sharp';

export const MAX_FILE_BYTES = 10 * 1024 * 1024;

const MAX_SIDE = 2400; // พอให้อ่านตัวหนังสือบนเอกสารที่ถ่ายจากมือถือ
const MAX_PIXELS = 120_000_000; // กันรูปไฟล์เล็กที่คลายแล้วกินแรมมาก
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

// ดูชนิดจากเนื้อไฟล์ ไม่เชื่อชื่อหรือชนิดที่ browser ส่งมา
// รูปแปลงเป็น WebP ซึ่งตัดข้อมูลแฝงอย่างพิกัด GPS ออกด้วย
export async function prepareFile(type: FileType, bytes: Buffer) {
  const mimeType = detectContentType(bytes) ?? '';
  if (mimeType === 'application/pdf' && type !== 'photo') {
    return { bytes, mimeType, extension: 'pdf' };
  }
  if (!IMAGE_TYPES.includes(mimeType)) {
    throw new UnsupportedMediaTypeException(
      type === 'photo'
        ? 'รับเฉพาะไฟล์ JPG, PNG หรือ WebP'
        : 'รับเฉพาะไฟล์ JPG, PNG, WebP หรือ PDF',
    );
  }
  try {
    const webp = await sharp(bytes, { limitInputPixels: MAX_PIXELS })
      .autoOrient()
      .resize(MAX_SIDE, MAX_SIDE, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 85 })
      .toBuffer();
    return { bytes: webp, mimeType: 'image/webp', extension: 'webp' };
  } catch {
    throw new BadRequestException('เปิดรูปนี้ไม่ได้ ไฟล์อาจเสียหรือใหญ่เกินไป');
  }
}
