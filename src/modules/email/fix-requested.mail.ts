import { Injectable } from '@nestjs/common';
import { html, type Mailable } from '@nestjs/mail';

// ไม่บอกในเมลว่าเอกสารไหนมีปัญหา เผื่อมีข้อมูลส่วนตัว ให้เปิดอ่านในเว็บ
@Injectable()
export class FixRequestedMail implements Mailable {
  render() {
    const url = `${process.env.FRONTEND_URL ?? 'http://localhost:3000'}/application/files`;
    return {
      subject: 'มีเอกสารที่ต้องแก้ ComCamp 38',
      html: html`<!doctype html>
        <html lang="th">
          <head>
            <meta charset="utf-8" />
            <meta name="viewport" content="width=device-width" />
          </head>
          <body
            style="margin:0;padding:24px;color:#18181b;font-family:Sarabun,Tahoma,sans-serif;font-size:16px;line-height:1.7"
          >
            <p style="margin:0 0 20px;font-weight:bold">ComCamp 38</p>
            <p style="margin:0 0 12px">
              พี่ๆ ตรวจใบสมัครแล้ว มีเอกสารที่น้องต้องอัปโหลดใหม่ เปิดดูในเว็บว่าต้องแก้อะไร
              แก้ครบแล้วอย่าลืมกดส่งให้ตรวจใหม่
            </p>
            <p style="margin:0">
              <a href="${url}" style="color:#1d4ed8">เปิดหน้าเอกสาร</a>
            </p>
          </body>
        </html>`,
    };
  }
}
