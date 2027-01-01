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

มีอีเมลสองชนิด

- `application_received` ยืนยันเมื่อน้องกดส่งใบสมัคร
- `help_replied` บอกน้องว่าพี่ค่ายตอบแล้ว มีแค่ลิงก์ไปอ่านในเว็บ ไม่มีคำถามและคำตอบ
- `fix_requested` บอกน้องว่ามีเอกสารต้องแก้ มีแค่ลิงก์ ไม่บอกว่าเอกสารไหน

อีเมลเข้าคิวในตาราง `email_job` พร้อมกับการบันทึกข้อมูล แล้ว backend ส่งจากคิวทุก 10 วินาที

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

วันรับสมัครและวันประกาศผล admin ตั้งในเว็บ ไม่ได้อยู่ใน `.env`

## สำรองและกู้ข้อมูล

รันบน server ใน `~/comcamp38-test` ตอนที่ระบบเปิดอยู่

```bash
bash scripts/backup.sh
```

ได้ `db.dump` กับ `files.tar` ใน `~/comcamp38-backups/auto/<เวลา>` เก็บ 14 ชุดล่าสุด โฟลเดอร์ที่ทำเองข้างนอก `auto` ไม่ถูกลบ ชื่อที่ลงท้ายด้วย `.partial` คือยังไม่เสร็จ ห้ามใช้

ถ้าจะให้รันเองทุกวันตอนตี 3 ให้รันด้วยมือสำเร็จหนึ่งครั้งก่อน แล้วใส่บรรทัดนี้ใน `crontab -e` เวลานับตามเขตเวลาของ server

```cron
0 3 * * * bash "$HOME/comcamp38-test/scripts/backup.sh" >> "$HOME/comcamp38-backups/backup.log" 2>&1
```

ไม่มีการแจ้งเตือนถ้าสำรองไม่สำเร็จ ให้เปิดดู `backup.log` เป็นระยะ

ลองว่าชุดสำรองกู้ database ได้จริง คำสั่งนี้กู้ลง database ชั่วคราว แสดงจำนวนแถว แล้วลบเฉพาะตัวชั่วคราว ส่วนไฟล์แนบเช็กแค่ว่าอ่านได้

```bash
bash scripts/restore.sh --check ~/comcamp38-backups/auto/<เวลา>
```

กู้จริง ข้อมูลปัจจุบันจะถูกทับและเว็บหยุดชั่วคราว ต้องพิมพ์ `RESTORE` เพื่อยืนยัน

```bash
bash scripts/restore.sh ~/comcamp38-backups/auto/<เวลา>
```

- ระหว่างกู้ต้องมีที่ว่างพอเก็บทั้งข้อมูลเดิมและข้อมูลใหม่
- อีเมลที่ยังค้างคิวในชุดสำรองจะถูกส่งหลังกู้ ฉบับที่ส่งไปแล้วหลังเวลาสำรองอาจไปซ้ำ
- ชุดสำรองไม่มี `.env` ให้เก็บแยกไว้ในที่ปลอดภัย
- ชุดสำรองอยู่บน server เดียวกับข้อมูลจริง ถ้า server หายหรือดิสก์เสียจะหายไปด้วย ต้องคัดลอกไปเก็บเครื่องอื่นเอง และข้างในมีข้อมูลส่วนตัวของน้อง ให้เก็บในที่ที่คนอื่นเปิดไม่ได้
