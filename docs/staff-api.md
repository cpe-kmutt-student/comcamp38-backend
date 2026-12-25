# API ฝั่ง staff

สถานะ: ร่าง อิงสิทธิ์ของปี 37

ทุก endpoint ขึ้นต้นด้วย `/api/staff` และต้อง login ก่อน ถ้ายังไม่ login จะได้ 401 ถ้าไม่มีสิทธิ์จะได้ 403

## สิทธิ์

`admin` เข้าได้ทุก endpoint

| Method | Path | role | ใช้ทำอะไร |
|---|---|---|---|
| GET | `/stats` | staff, regis, academic | จำนวนผู้สมัคร |
| GET | `/applications` | regis | ค้นหาใบสมัคร |
| GET | `/applications/:id` | regis | ดูใบสมัครเต็ม |
| GET | `/applications/:id/files/:type` | regis | เปิดเอกสารแนบ |
| PATCH | `/applications/:id/info` | regis | แก้ข้อมูลให้น้อง |
| PUT | `/applications/:id/review` | regis | บันทึกผลตรวจข้อมูล |
| PUT | `/applications/:id/result` | regis | ตั้งผลคัดเลือก |
| GET | `/grading/:section` | ฝ่ายของ section นั้น | รายการใบสมัครที่ต้องตรวจ |
| GET | `/grading/:section/:applicationId` | ฝ่ายของ section นั้น | คำตอบและคะแนน |
| PUT | `/answers/:id/score` | ฝ่ายของ section นั้น | ให้คะแนน |
| GET | `/emails` | admin | ดูคิวอีเมล |
| POST | `/emails/:id/retry` | admin | ส่งอีเมลที่ล้มเหลวใหม่ |
| GET | `/accounts` | admin | รายชื่อ staff |
| PUT | `/accounts/role` | admin | ตั้งหรือถอนสิทธิ์ |

`section` มี `regis` กับ `academic` ชื่อตรงกับ role ที่ตรวจได้

## ค้นหาใบสมัคร

`GET /applications?search=สมหญิง&status=submitted&reviewStatus=pending&result=pending&page=1&pageSize=20`

- ทุกตัวเลือกไม่บังคับ `pageSize` ไม่เกิน 100
- `search` ค้นชื่อ นามสกุล ชื่อเล่น เบอร์ โรงเรียน และอีเมล พิมพ์หลายคำต้องเจอทุกคำ
- ตอบ `{ total, page, pageSize, items }`

## เอกสารแนบ

`GET /applications/:id` มี `files` รูปแบบเดียวกับ [API ใบสมัคร](application-api.md) ส่วนตัวไฟล์เปิดที่ `/applications/:id/files/:type`

## แก้และตรวจใบสมัคร

- ทำได้เฉพาะใบสมัครที่ส่งแล้ว ถ้ายังเป็นร่างได้ 409
- `info` ใช้ช่องและกติกาเดียวกับ [API ใบสมัคร](application-api.md) แต่ล้างช่องบังคับไม่ได้
- `review` ส่ง `{ "status": "needs_fix", "note": "รูปไม่ชัด" }` สถานะมี `pending`, `approved`, `needs_fix` ถ้าไม่ส่ง `note` โน้ตเดิมจะถูกล้าง
- `result` ส่ง `{ "result": "passed" }` มี `pending`, `passed`, `reserved`, `failed`
- น้องไม่เห็นผลตรวจ โน้ต และผลคัดเลือก
- เลขบัตรประชาชนเห็นแค่ 4 ตัวท้าย

## ให้คะแนน

`PUT /answers/:id/score` ส่ง `{ "score": 4.5, "comment": "" }`

- ทศนิยมไม่เกิน 2 ตำแหน่ง และไม่เกินคะแนนเต็มของข้อ
- คนตรวจหนึ่งคนให้ได้หนึ่งคะแนนต่อข้อ ส่งซ้ำคือแก้คะแนนของตัวเอง
- คนตรวจเห็นแค่ id ใบสมัคร ไม่เห็นชื่อหรือโรงเรียน

## คิวอีเมล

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

## ยังไม่มี

- รวมคะแนนและจัดอันดับ รอเกณฑ์จากฝ่ายวิชาการและทะเบียน
- export ข้อมูล
- ประวัติการแก้ไข เก็บแค่คนล่าสุดที่แก้
