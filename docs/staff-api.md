# API ฝั่ง staff

สถานะ: ร่าง อิงสิทธิ์ของปี 37

ทุก endpoint ขึ้นต้นด้วย `/api/staff` และต้อง login ก่อน ถ้ายังไม่ login จะได้ 401 ถ้าไม่มีสิทธิ์จะได้ 403

## สิทธิ์

`admin` เข้าได้ทุก endpoint

| Method | Path | role | ใช้ทำอะไร |
|---|---|---|---|
| GET | `/stats` | staff, regis, academic | จำนวนผู้สมัคร |
| GET | `/applications` | regis | ค้นหาใบสมัคร |
| GET | `/applications/export` | regis | โหลดใบสมัครที่ส่งแล้วเป็น CSV |
| GET | `/applications/:id` | regis | ดูใบสมัครเต็ม |
| GET | `/applications/:id/files/:type` | regis | เปิดเอกสารแนบ |
| PATCH | `/applications/:id/info` | regis | แก้ข้อมูลให้น้อง |
| PUT | `/applications/:id/review` | regis | บันทึกผลตรวจข้อมูล |
| POST | `/applications/:id/fix-request` | regis | แจ้งน้องแก้เอกสาร |
| POST | `/applications/:id/fix-requests/:rid/decide` | regis | พิจารณาคำขอของน้อง |
| PUT | `/applications/:id/result` | regis | ตั้งผลคัดเลือก |
| GET | `/grading/:section` | ฝ่ายของ section นั้น | รายการใบสมัครที่ต้องตรวจ |
| GET | `/grading/:section/:applicationId` | ฝ่ายของ section นั้น | คำตอบและคะแนน |
| PUT | `/answers/:id/score` | ฝ่ายของ section นั้น | ให้คะแนน |
| GET | `/questions` | regis, academic | ดูคำถามทุก section |
| POST | `/questions` | ฝ่ายของ section นั้น | เพิ่มคำถาม |
| PUT | `/questions/:id` | ฝ่ายของ section นั้น | แก้คำถาม |
| DELETE | `/questions/:id` | ฝ่ายของ section นั้น | ลบคำถาม |
| GET | `/help-requests` | regis | รายการที่น้องขอความช่วยเหลือ |
| PUT | `/help-requests/:id/reply` | regis | ตอบน้อง |
| GET | `/settings` | admin | ดูวันรับสมัครและวันประกาศผล |
| PUT | `/settings` | admin | ตั้งวันรับสมัครและวันประกาศผล |
| GET | `/emails` | admin | ดูคิวอีเมล |
| POST | `/emails/:id/retry` | admin | ส่งอีเมลที่ล้มเหลวใหม่ |
| GET | `/accounts` | admin | รายชื่อ staff |
| PUT | `/accounts/role` | admin | ตั้งหรือถอนสิทธิ์ |

`section` มี `regis` กับ `academic` ชื่อตรงกับ role ที่ตรวจและแก้คำถามได้

## ค้นหาใบสมัคร

`GET /applications?search=สมหญิง&status=submitted&reviewStatus=pending&result=pending&page=1&pageSize=20`

- ทุกตัวเลือกไม่บังคับ `pageSize` ไม่เกิน 100
- `search` ค้นชื่อ นามสกุล ชื่อเล่น เบอร์ โรงเรียน และอีเมล พิมพ์หลายคำต้องเจอทุกคำ
- ตอบ `{ total, page, pageSize, items }`

## Export CSV

`GET /applications/export` ได้ไฟล์ `comcamp38.csv` เปิดใน Excel ได้เลย มีเฉพาะใบสมัครที่ส่งแล้ว

- ไม่มีเลขบัตรประชาชนและข้อมูลสุขภาพ แต่ยังมีชื่อ อีเมล และเบอร์โทร อย่าส่งต่อในที่สาธารณะ
- คะแนนแยกตาม section เป็นเกณฑ์ร่าง ข้อที่ตรวจหลายคนใช้ค่าเฉลี่ย แล้วรวมทุกข้อใน section
- ช่องคะแนนจะว่างจนกว่าทุกคำตอบใน section นั้นมีคนตรวจอย่างน้อยหนึ่งคน
- เวลาเป็นเวลาไทย เบอร์โทรมีขีดคั่น Excel จึงไม่ตัดเลข 0 ตัวหน้า
- ข้อความที่ขึ้นต้นด้วย `=`, `+`, `-` หรือ `@` จะมี `'` นำหน้า กัน Excel เอาไปรันเป็นสูตร

## เอกสารแนบ

`GET /applications/:id` มี `files` รูปแบบเดียวกับ [API ใบสมัคร](application-api.md) ส่วนตัวไฟล์เปิดที่ `/applications/:id/files/:type`

## แก้และตรวจใบสมัคร

- ทำได้เฉพาะใบสมัครที่ส่งแล้ว ถ้ายังเป็นร่างได้ 409
- `info` ใช้ช่องและกติกาเดียวกับ [API ใบสมัคร](application-api.md) แต่ล้างช่องบังคับไม่ได้
- `review` ส่ง `{ "status": "needs_fix", "note": "รูปไม่ชัด" }` สถานะมี `pending`, `approved`, `needs_fix` ถ้าไม่ส่ง `note` โน้ตเดิมจะถูกล้าง
- `fixed` แปลว่าน้องแก้เอกสารแล้วรอตรวจใหม่ ระบบตั้งให้เอง ส่งมาได้เฉพาะตอนที่เป็น `fixed` อยู่แล้ว ใช้ตอนแก้โน้ต
- `result` ส่ง `{ "result": "passed" }` มี `pending`, `passed`, `reserved`, `failed`
- `review` อย่างเดียวไม่แจ้งน้อง ถ้าจะแจ้งใช้ `fix-request`
- น้องไม่เห็นผลตรวจและโน้ต ส่วนผลคัดเลือกเห็นเมื่อถึง `announceAt` ถ้าแก้ผลหลังจากนั้น น้องเห็นทันที
- เลขบัตรประชาชนเห็นแค่ 4 ตัวท้าย

## แจ้งน้องแก้เอกสาร

`POST /applications/:id/fix-request` ส่ง `{ "files": ["transcript"], "message": "ผลการเรียนไม่ชัด" }`

- น้องเห็น `message` ไม่เกิน 1000 ตัวอักษร
- สถานะตรวจเป็น `needs_fix` น้องอัปแทนได้เฉพาะไฟล์ใน `files` (เว้นแต่อนุมัติคำขอ `fix` ที่ให้แก้ได้ทุกชนิด) และระบบเข้าคิวอีเมล ในเมลไม่บอกว่าไฟล์ไหนมีปัญหา
- แจ้งซ้ำคือแทนเรื่องเดิม ถ้าอีเมลฉบับก่อนยังไม่ถูกส่งจะไม่เพิ่มอีกฉบับ
- น้องแก้ครบแล้วกดส่ง สถานะเป็น `fixed`
- ตั้ง `review` เป็น `approved` หรือ `pending` คือปิดเรื่อง ไฟล์กลับไปล็อก และล้างสิทธิ์ที่อนุมัติไว้ (`fixEditAllowed`, `infoEditAllowed`)
- แจ้งแก้แล้วน้องมีเวลาตาม `fixDays` ใน `/settings` (ค่าเริ่มต้น 3 วัน) เก็บเป็น `fixDeadlineAt` เลยกำหนดแล้วน้องอัปไม่ได้
- `GET /applications/:id` มี `fixMessage`, `fixRequestedAt`, `fixSentAt`, `fixDeadlineAt`, `fixEditAllowed`, `infoEditAllowed` และแต่ละไฟล์มี `needsFix` กับ `fixedAt` เป็นเวลาที่น้องอัปใหม่

`POST /applications/:id/fix-requests/:rid/decide` ส่ง `{ "approve": true }`

- อนุมัติได้กำหนดเวลาแก้ใหม่ ต่อจากกำหนดเดิมถ้ายังไม่เลย ไม่งั้นนับจากตอนนี้ รวมทั้งหมด (รวมวันแรกตาม `fixDays` ด้วย) ไม่เกิน 7 วันนับจากวันที่แจ้ง
- อนุมัติคำขอ `fix` ตั้ง `fixEditAllowed` ให้น้องแก้ไฟล์ได้ทุกชนิดในรอบนี้ อนุมัติคำขอ `data` ตั้ง `infoEditAllowed` ให้น้องแก้ข้อมูลผู้สมัครได้ในรอบนี้ อนุมัติ `extend` ได้แค่กำหนดเวลาใหม่
- ไม่อนุมัติแค่ปิดคำขอ น้องยื่นใหม่ได้ ตัดสินแล้วตัดสินซ้ำไม่ได้ 409
- `GET /applications/:id` มี `fixRequests` รายการคำขอของน้อง พร้อม `decidedBy` คนที่ตัดสิน

## ให้คะแนน

`PUT /answers/:id/score` ส่ง `{ "score": 4.5, "comment": "" }`

- ทศนิยมไม่เกิน 2 ตำแหน่ง และไม่เกินคะแนนเต็มของข้อ
- คนตรวจหนึ่งคนให้ได้หนึ่งคะแนนต่อข้อ ส่งซ้ำคือแก้คะแนนของตัวเอง
- คนตรวจเห็นแค่ id ใบสมัคร ไม่เห็นชื่อหรือโรงเรียน

## คำถาม

`GET /questions` และทุกคำสั่งที่แก้คำถามตอบแบบเดียวกัน

```json
{
  "questions": [
    {
      "id": "uuid",
      "section": "academic",
      "order": 1,
      "prompt": "คำถาม",
      "maxScore": 10
    }
  ],
  "isLocked": false
}
```

- `POST /questions` ส่ง `{ "section": "academic", "prompt": "คำถาม", "maxScore": 10 }` ข้อใหม่ต่อท้าย section
- `PUT /questions/:id` ส่ง `{ "prompt": "คำถาม", "maxScore": 10 }` ต้องส่งทั้งสองช่อง ย้าย section หรือสลับลำดับไม่ได้
- `prompt` ไม่เกิน 2000 ตัวอักษร `maxScore` เป็นจำนวนเต็ม 1 ถึง 1000
- มีคนส่งใบสมัครแล้ว `isLocked` เป็น `true` เพิ่ม ลบ และแก้คะแนนเต็มไม่ได้ จะได้ 403 แต่ยังแก้ข้อความคำถามได้
- ถ้ายังไม่ล็อก แต่มีน้องตอบข้อนั้นในฉบับร่างแล้ว ลบไม่ได้ จะได้ 409

## ขอความช่วยเหลือ

`GET /help-requests?status=open&page=1&pageSize=20`

- `status` มี `open` กับ `answered` ถ้าไม่ส่งคือ `open`
- `open` เรียงคนรอนานสุดก่อน `answered` เรียงที่ตอบล่าสุดก่อน

```json
{
  "total": 1,
  "page": 1,
  "pageSize": 20,
  "items": [
    {
      "id": "uuid",
      "status": "open",
      "message": "อัปไฟล์ไม่ได้",
      "reply": null,
      "repliedAt": null,
      "createdAt": "2026-12-25T03:00:00.000Z",
      "repliedBy": null,
      "user": {
        "name": "ชื่อบัญชี Google",
        "email": "name@gmail.com",
        "application": {
          "id": "uuid",
          "info": { "nickname": "มะลิ", "phone": "0812345678" }
        }
      }
    }
  ]
}
```

`application` เป็น `null` ถ้าน้องยังไม่เริ่มกรอก และ `info` เป็น `null` ถ้ายังไม่เคยบันทึกข้อมูล

`PUT /help-requests/:id/reply` ส่ง `{ "message": "คำตอบ" }` ไม่เกิน 1000 ตัวอักษร ตอบกลับ `{ "id": "uuid" }`

- ตอบได้ครั้งเดียวและแก้ไม่ได้ ถ้ามีคนตอบแล้วได้ 409
- ตอบแล้วระบบเข้าคิวอีเมลบอกน้องให้มาอ่านในเว็บ ในเมลไม่มีคำถามและคำตอบ
- น้องไม่เห็นว่าใครเป็นคนตอบ

## วันรับสมัครและวันประกาศผล

`PUT /settings` ต้องส่งครบทั้งสามช่อง `null` คือไม่กำหนด ต้องมีทั้งเวลาและเขตเวลา ไม่งั้นได้ 400 `fixDays` ไม่ส่งได้ ใช้ค่าเดิม จำนวนเต็ม 1 ถึง 30

```json
{
  "openAt": "2027-01-05T09:00:00+07:00",
  "closeAt": "2027-02-05T23:59:00+07:00",
  "announceAt": "2027-02-20T18:00:00+07:00",
  "fixDays": 3
}
```

ทั้ง GET และ PUT ตอบสามช่องนี้เป็นเวลา UTC พร้อม

- `isOpen` ตอนนี้เปิดรับอยู่หรือไม่
- `isAnnounced` ถึงเวลาประกาศผลแล้วหรือไม่
- `withoutResult` จำนวนใบสมัครที่ส่งแล้วแต่ผลยังเป็น `pending` ควรเป็น 0 ก่อนประกาศ ระบบไม่ได้ห้ามถ้ายังไม่เป็น 0

กติกา ผิดแล้วได้ 400

- `closeAt` ต้องอยู่หลัง `openAt`
- จะตั้ง `announceAt` ต้องมี `closeAt` และห้ามอยู่ก่อน `closeAt`

ถ้ายังไม่เคยตั้ง ระบบเปิดรับตลอดและไม่ประกาศผล

## คิวอีเมล

`type` มี `application_received` ยืนยันรับใบสมัคร , `help_replied` แจ้งว่าพี่ค่ายตอบแล้ว และ `fix_requested` แจ้งให้แก้เอกสาร

ทั้งสอง endpoint ตอบกลับแบบเดียวกัน

```json
{
  "enabled": true,
  "dailyLimit": 400,
  "sentLast24h": 120,
  "pending": 3,
  "failedCount": 1,
  "failed": [
    {
      "id": "uuid",
      "type": "application_received",
      "attempts": 1,
      "lastError": "550 5.1.1 no such user",
      "createdAt": "2026-12-25T03:00:00.000Z",
      "user": { "email": "name@gmail.com" }
    }
  ]
}
```

- `enabled` เป็น `false` คือ server ยังไม่ได้ตั้งค่าอีเมล
- `failed` แสดงไม่เกิน 100 รายการ เก่าสุดก่อน
- ส่งใหม่ได้เฉพาะรายการที่ล้มเหลว ไม่งั้นได้ 409

## ตั้งสิทธิ์

`PUT /accounts/role` ส่ง `{ "email": "name@gmail.com", "role": "regis" }` เจ้าตัวต้อง login เว็บก่อนหนึ่งครั้ง ตั้งเป็น `user` คือถอนสิทธิ์ มีผลทันที

admin คนแรกต้องตั้งใน database เอง:

```sql
UPDATE "user" SET role = 'admin' WHERE email = 'name@gmail.com';
```

## ให้ทีมลองทุก role (เว็บทดสอบ)

ตั้ง `ENABLE_ROLE_SWITCH=true` แล้วทุกคนที่ login เลือก role ของตัวเองได้ในหน้า `/application` รวมถึง admin จึงเห็นข้อมูลทุกใบสมัคร ใช้ได้เฉพาะตอนที่ไม่มีข้อมูลจริง ค่าเริ่มต้นคือปิด และปิดเสมอเมื่อ `FRONTEND_URL` เป็น `https://38.comcamp.io`

- `GET /api/users/role-switch` ตอบ `{ "enabled": true }`
- `PUT /api/users/me/role` ส่ง `{ "role": "regis" }` ตอนปิดอยู่ได้ 404

ปิดแล้ว role ที่เลือกไว้ยังอยู่ ต้องถอนสิทธิ์คนที่ไม่เกี่ยวด้วย

## ยังไม่มี

- จัดอันดับ และเกณฑ์รวมคะแนนจริง รอฝ่ายวิชาการและทะเบียน ตอนนี้มีแค่คะแนนรวมร่างใน CSV
- ประวัติการแก้ไข เก็บแค่คนล่าสุดที่แก้
