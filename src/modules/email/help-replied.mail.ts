import { Injectable } from '@nestjs/common';
import { html, type Mailable } from '@nestjs/mail';

// ไม่ใส่คำถามและคำตอบในเมล เผื่อมีข้อมูลส่วนตัว ให้เปิดอ่านในเว็บ
@Injectable()
export class HelpRepliedMail implements Mailable {
  render() {
    const url = `${process.env.FRONTEND_URL ?? 'http://localhost:3000'}/application/help`;
    return {
      subject: 'พี่ค่ายตอบคำถามแล้ว ComCamp 38',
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
            <p style="margin:0 0 12px">พี่ค่ายตอบคำถามที่น้องส่งไว้แล้ว</p>
            <p style="margin:0">
              <a href="${url}" style="color:#1d4ed8">เปิดอ่านคำตอบ</a>
            </p>
          </body>
        </html>`,
    };
  }
}
