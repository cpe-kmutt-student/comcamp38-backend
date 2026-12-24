# API ใบสมัคร

สถานะ: ร่าง รอรายการข้อมูลจากฝ่ายทะเบียนและคำถามจริง

ทุก endpoint ต้อง login และทำงานกับใบสมัครของคนที่ login อยู่เท่านั้น ตอนเรียกจากหน้าเว็บให้ใส่ `credentials: "include"`

| Method | Path | ใช้ทำอะไร |
|---|---|---|
| GET | `/api/application` | อ่านใบสมัครของตัวเอง |
| GET | `/api/application/questions` | อ่านคำถามทั้งหมด |
| PATCH | `/api/application/info` | บันทึกข้อมูลส่วนตัว |
| PUT | `/api/application/answers` | บันทึกคำตอบ |
| POST | `/api/application/submit` | กดส่งใบสมัคร |

`info`, `answers` และ `submit` ตอบกลับเป็นใบสมัครล่าสุด รูปแบบเดียวกับ GET

## GET /api/application

```json
{
  "status": "draft",
  "submittedAt": null,
  "info": {
    "firstNameTh": "ทดสอบ",
    "nationalIdLast4": "0121",
    "birthDate": "2010-05-01",
    "gpax": "3.50"
  },
  "answers": [{ "questionId": "uuid", "content": "คำตอบ" }]
}
```

- ตัวอย่างย่อ `info` จริงมีครบทุกช่อง ช่องที่ยังไม่กรอกเป็น `null` ถ้ายังไม่เคยบันทึก `info` ทั้งก้อนเป็น `null`
- `status` มี `draft` กับ `submitted`
- เลขบัตรประชาชนส่งกลับแค่ 4 ตัวท้าย ถ้าน้องไม่ได้แก้ อย่าส่ง `nationalId` กลับมา
- ไม่มีผลคัดเลือกใน API นี้ เพราะน้องจะเห็นก่อนวันประกาศ

## PATCH /api/application/info

ส่งเฉพาะช่องที่จะแก้ ช่องที่ไม่ส่งจะไม่เปลี่ยน ส่ง `""` หรือ `null` คือล้างค่า ทุกช่องเป็นข้อความ

| ช่อง | กติกา |
|---|---|
| `firstNameTh`, `lastNameTh` | ตัวอักษรไทย |
| `firstNameEn`, `lastNameEn` | ตัวอักษรอังกฤษ |
| `nationalId` | 13 หลัก และเลขตรวจสอบถูกต้อง |
| `birthDate` | `YYYY-MM-DD` เป็นวันในอดีต |
| `phone`, `guardianPhone` | 10 หลัก ขึ้นต้นด้วย 0 |
| `gpax` | 0.00 ถึง 4.00 |
| `prefixTh`, `nickname`, `school`, `grade`, `studyPlan`, `guardianName`, `guardianRelation`, `shirtSize` | ไม่เกิน 200 ตัวอักษร |
| `chronicDisease`, `drugAllergy`, `foodAllergy` | ไม่เกิน 200 ตัวอักษร ไม่บังคับตอนกดส่ง |

## PUT /api/application/answers

```json
{ "answers": [{ "questionId": "uuid", "content": "คำตอบ" }] }
```

ส่งเฉพาะข้อที่จะบันทึกได้ คำตอบยาวไม่เกิน 2000 ตัวอักษร (ตัวเลขร่าง) ข้อที่ไม่ส่งจะไม่เปลี่ยน

## POST /api/application/submit

ส่งสำเร็จแล้วระบบส่งอีเมลยืนยันไปที่อีเมลที่ใช้ login ถ้าอีเมลส่งไม่ออก ใบสมัครยังถือว่าส่งแล้ว

ไม่ต้องส่ง body ส่งแล้วแก้ไม่ได้ ถ้ายังไม่ครบจะได้ 400 พร้อมรายการที่ขาด

```json
{
  "statusCode": 400,
  "error": "Bad Request",
  "message": "ใบสมัครยังไม่ครบ",
  "missing": { "info": ["phone"], "questions": ["uuid"] }
}
```

## Error

| Code | แปลว่า |
|---|---|
| 400 | ข้อมูลผิดหรือยังไม่ครบ `message` เป็นข้อความหรือ array ของข้อความ |
| 401 | ยังไม่ได้ login |
| 409 | ส่งใบสมัครแล้ว แก้ไม่ได้ |

## ยังไม่มี

- อัปโหลดเอกสาร ตอนกดส่งจึงยังไม่เช็กเอกสาร
- วันเปิดและปิดรับสมัคร ตอนนี้ส่งได้ตลอด
- ประกาศผล ยืนยันสิทธิ์ และมัดจำ
