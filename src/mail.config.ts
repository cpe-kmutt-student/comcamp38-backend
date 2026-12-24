import {
  FileMailTransport,
  SmtpTransport,
  type MailTransport,
} from '@nestjs/mail';

// บน server ที่ยังไม่ใส่ SMTP_URL จะไม่ส่งเมล
export function isMailEnabled() {
  return Boolean(process.env.SMTP_URL) || process.env.NODE_ENV !== 'production';
}

// ไม่มี SMTP_URL = เขียนเมลเป็นไฟล์ .eml ใน var/mail แทนการส่งจริง
export function mailOptions(): { transport: MailTransport; from: string } {
  const url = process.env.SMTP_URL;
  if (url && !process.env.MAIL_FROM) {
    throw new Error('ใส่ SMTP_URL แล้วต้องใส่ MAIL_FROM ด้วย');
  }
  return {
    transport: url
      ? new SmtpTransport({ url })
      : new FileMailTransport({ directory: 'var/mail' }),
    from: process.env.MAIL_FROM || 'ComCamp 38 <no-reply@comcamp.test>',
  };
}
