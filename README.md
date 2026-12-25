# ComCamp 38 Backend

NestJS 12, Prisma 6, PostgreSQL 17, Better Auth

## เริ่มใช้งาน

ต้องมี Node.js 24 และ Docker

```bash
npm install
cp .env.example .env
docker compose up -d
npx prisma migrate deploy
npx prisma generate
npm run seed
npm run start:dev
```

API อยู่ที่ http://localhost:3001/api เช็กได้ที่ `/api/health`

`npm run seed` ใส่คำถามตัวอย่างและสร้างผู้ใช้จำลอง `<role>@test.local` รหัสผ่านอยู่ใน `TEST_USER_PASSWORD` ถ้าจะลอง login ด้วย Google ให้ขอ Client ID กับ Secret จากทีมเทคนิคมาใส่ใน `.env`

## อีเมล

ถ้าไม่ใส่ `SMTP_URL` เครื่อง dev จะเขียนอีเมลเป็นไฟล์ `.eml` ใน `var/mail` แทนการส่งจริง ส่วนบน server จะไม่ส่งเลย ถ้าจะส่งจริงให้ใส่ทั้ง `SMTP_URL` และ `MAIL_FROM`

อีเมลเข้าคิวในตาราง `email_job` พร้อมกับการกดส่งใบสมัคร แล้ว backend ส่งจากคิวทุก 10 วินาที

- ส่งไม่เกิน `MAIL_DAILY_LIMIT` ฉบับใน 24 ชั่วโมงล่าสุด ค่าเริ่มต้น 400 เพราะ Gmail ให้ 500 ส่วนที่เกินรอในคิวแล้วส่งต่อเอง
- ส่งไม่ออกจะลองใหม่ เว้นช่วงนานขึ้นเรื่อยๆ ราวสองวันแล้วเลิก ถ้าที่อยู่ไม่มีจริงเลิกทันที admin สั่งส่งใหม่ได้
- รหัสผ่านผิดหรือ Gmail แจ้งว่าเต็มโควตา จะหยุดทั้งคิว 1 ชั่วโมง แก้แล้ว restart backend เพื่อส่งต่อทันที
- ถ้ายังไม่ใส่ `SMTP_URL` บน server อีเมลจะค้างในคิว และทยอยส่งเมื่อใส่แล้ว ล้างข้อมูลทดสอบก่อนใส่
- ถ้าเน็ตหลุดจังหวะที่ส่งเสร็จพอดี ผู้รับอาจได้ซ้ำหนึ่งฉบับ

## ที่เก็บไฟล์

เอกสารของผู้สมัครอยู่ใน RustFS ส่วน database เก็บแค่ที่อยู่ไฟล์ `docker compose up -d` เปิด RustFS และสร้าง bucket ให้แล้ว ถ้าเว้น `S3_ENDPOINT` ว่าง เครื่อง dev จะเก็บไฟล์ใน `var/storage` แทน ส่วนบน server ต้องใส่

คนนอกเข้า RustFS ตรงๆ ไม่ได้ ทุกไฟล์ผ่าน backend ซึ่งเช็กสิทธิ์ก่อน

## เทส

```bash
npm test
npm run test:e2e
npm run lint
```

e2e ใช้ database ใน `.env` และลบข้อมูลที่สร้างเองเมื่อจบ ปิด backend ที่รันอยู่ก่อน ไม่งั้นมันจะแย่งส่งอีเมลในคิวของเทส

## เอกสาร

- [docs/application-api.md](docs/application-api.md) API ใบสมัคร
- [docs/staff-api.md](docs/staff-api.md) API ฝั่ง staff
- [docs/er-diagram.md](docs/er-diagram.md) โครงสร้าง database

## เว็บทดสอบบน server

ตั้งค่าใน `.env` ข้างไฟล์ compose: `POSTGRES_PASSWORD`, `BETTER_AUTH_SECRET`, `FRONTEND_URL`, `BETTER_AUTH_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`

```bash
docker compose -f docker-compose.server.yml up -d --build
docker compose -f docker-compose.server.yml exec backend node dist/seed.js
```
