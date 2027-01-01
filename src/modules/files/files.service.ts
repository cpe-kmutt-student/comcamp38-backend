import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { serveFile, StorageDisk } from '@nestjs/storage';
import type { FileType, Prisma } from '@prisma/client';
import type { Request, Response } from 'express';
import { PrismaService } from '../../prisma/prisma.service';
import { ApplicationService } from '../application/application.service';
import { prepareFile } from './prepare-file';

@Injectable()
export class FilesService {
  private readonly logger = new Logger(FilesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly disk: StorageDisk,
    private readonly applications: ApplicationService,
  ) {}

  async save(userId: string, type: FileType, file: Express.Multer.File) {
    // เช็กก่อนเพื่อไม่ต้องแปลงรูปเปล่าๆ ตัวที่กันจริงคือ withEditableFile
    const current = await this.prisma.client.application.findUnique({
      where: { userId },
      select: { status: true, fixDeadlineAt: true },
    });
    if (current?.status === 'submitted') {
      if (current.fixDeadlineAt && current.fixDeadlineAt <= new Date()) {
        throw new ConflictException(
          'เกินกำหนดเวลาแก้เอกสารแล้ว ยื่นคำขอขอยืดเวลาได้ที่หน้าใบสมัคร',
        );
      }
      if (!(await this.applications.canFix(userId, type))) {
        throw new ConflictException('ส่งใบสมัครแล้ว แก้ไขไม่ได้');
      }
    }

    const { bytes, mimeType, extension } = await prepareFile(type, file.buffer);
    const storageKey = `applications/${randomUUID()}.${extension}`;
    await this.disk.put(storageKey, bytes, { contentType: mimeType });

    const data = {
      storageKey,
      originalName: cleanName(file.originalname),
      mimeType,
      sizeBytes: bytes.length,
    };
    let previous: string | undefined;
    try {
      await this.applications.withEditableFile(
        userId,
        type,
        async (tx, applicationId, isFix) => {
          const where = { applicationId_type: { applicationId, type } };
          const old = await tx.applicationFile.findUnique({ where });
          previous = old?.storageKey;
          await tx.applicationFile.upsert({
            where,
            create: { ...data, applicationId, type },
            update: { ...data, ...(isFix && { fixedAt: new Date() }) },
          });
        },
      );
    } catch (error) {
      await this.discard(storageKey);
      throw error;
    }
    if (previous) await this.discard(previous);
    return this.applications.get(userId);
  }

  async remove(userId: string, type: FileType) {
    let previous: string | undefined;
    await this.applications.withDraft(userId, async (tx, applicationId) => {
      const where = { applicationId_type: { applicationId, type } };
      const old = await tx.applicationFile.findUnique({ where });
      if (!old) return;
      previous = old.storageKey;
      await tx.applicationFile.delete({ where });
    });
    if (previous) await this.discard(previous);
    return this.applications.get(userId);
  }

  // ส่งไฟล์ผ่าน backend เสมอ ที่เก็บไฟล์จึงไม่ต้องเปิดให้คนนอกเข้า
  async send(
    application: Prisma.ApplicationWhereInput,
    type: FileType,
    req: Request,
    res: Response,
  ) {
    const file = await this.prisma.client.applicationFile.findFirst({
      where: { application, type },
    });
    if (!file) throw new NotFoundException('ไม่พบไฟล์');
    return serveFile(this.disk, file.storageKey, {
      req,
      res,
      disposition: 'inline',
      filename: `${type}.${file.mimeType === 'application/pdf' ? 'pdf' : 'webp'}`,
      cacheControl: 'private, no-store', // คอมโรงเรียนอาจใช้ร่วมกันหลายคน
    });
  }

  // ลบไม่สำเร็จแค่เหลือไฟล์ค้างที่ไม่มีใครเปิดได้ ไม่ต้องทำให้คำขอล้ม
  private async discard(key: string) {
    try {
      await this.disk.delete(key);
    } catch (error) {
      this.logger.error(
        `ลบไฟล์ไม่สำเร็จ key=${key}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}

function cleanName(name: string) {
  return Array.from(name.replace(/\p{Cc}/gu, ''))
    .slice(0, 200)
    .join('');
}
