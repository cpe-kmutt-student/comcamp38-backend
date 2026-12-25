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

ถ้าส่งไม่สำเร็จ ระบบลองซ้ำไม่กี่ครั้งแล้วบันทึก `userId` ลง log ยังไม่มีคิวส่งย้อนหลัง

## ที่เก็บไฟล์

เอกสารของผู้สมัครอยู่ใน RustFS ส่วน database เก็บแค่ที่อยู่ไฟล์ `docker compose up -d` เปิด RustFS และสร้าง bucket ให้แล้ว ถ้าเว้น `S3_ENDPOINT` ว่าง เครื่อง dev จะเก็บไฟล์ใน `var/storage` แทน ส่วนบน server ต้องใส่

คนนอกเข้า RustFS ตรงๆ ไม่ได้ ทุกไฟล์ผ่าน backend ซึ่งเช็กสิทธิ์ก่อน

## เทส

```bash
npm test
npm run test:e2e
npm run lint
```

e2e ใช้ database ใน `.env` และลบข้อมูลที่สร้างเองเมื่อจบ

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
