import { Injectable } from '@nestjs/common';
import { html, type Mailable } from '@nestjs/mail';

export interface ApplicationReceived {
  nickname: string;
  submittedAt: Date;
}

const thaiTime = new Intl.DateTimeFormat('th-TH', {
  dateStyle: 'long',
  timeStyle: 'short',
  timeZone: 'Asia/Bangkok',
});

// หน้าตาร่าง รอโลโก้และสีจากฝ่ายกราฟิก
// อย่าใส่เลขบัตร เบอร์โทร หรือข้อมูลสุขภาพในเมล
@Injectable()
export class ApplicationReceivedMail implements Mailable<ApplicationReceived> {
  render({ nickname, submittedAt }: ApplicationReceived) {
    const siteUrl = process.env.FRONTEND_URL ?? 'http://localhost:3000';
    return {
      subject: 'ได้รับใบสมัคร ComCamp 38 แล้ว',
      html: html`<!doctype html>
        <html lang="th">
          <head>
            <meta charset="utf-8" />
            <meta name="viewport" content="width=device-width" />
          </head>
          <body
            style="margin:0;padding:24px 12px;background:#f4f4f5;color:#18181b;font-family:Sarabun,Tahoma,sans-serif;font-size:16px;line-height:1.7"
          >
            <table
              role="presentation"
              width="100%"
              cellpadding="0"
              cellspacing="0"
              style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e4e4e7"
            >
              <tr>
                <td style="padding:28px 24px">
                  <p style="margin:0 0 20px;font-weight:bold">ComCamp 38</p>
                  <h1 style="margin:0 0 16px;font-size:22px;line-height:1.4">
                    ได้รับใบสมัครแล้ว
                  </h1>
                  <p style="margin:0 0 12px">สวัสดีน้อง${nickname}</p>
                  <p style="margin:0 0 20px">
                    พี่ๆ ได้รับใบสมัครของน้องเมื่อ ${thaiTime.format(submittedAt)} น.
                  </p>
                  <p style="margin:0 0 4px;font-weight:bold">หลังจากนี้</p>
                  <ul style="margin:0 0 20px;padding-left:20px">
                    <li>ใบสมัครที่ส่งแล้วแก้ไขไม่ได้</li>
                    <li>วันประกาศผลจะแจ้งบนเว็บไซต์ค่าย</li>
                  </ul>
                  <p style="margin:0">
                    <a href="${`${siteUrl}/application`}" style="color:#1d4ed8"
                      >ดูสถานะใบสมัคร</a
                    >
                  </p>
                </td>
              </tr>
            </table>
          </body>
        </html>`,
    };
  }
}
