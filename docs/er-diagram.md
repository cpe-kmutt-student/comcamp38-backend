# ER diagram

ร่างจาก `prisma/schema.prisma` ถ้าแก้ schema ให้แก้ไฟล์นี้ด้วย

```mermaid
erDiagram
    User ||--o{ Session : userId
    User ||--o{ Account : userId
    User ||--o| Application : userId
    User |o--o{ Application : updatedById
    User |o--o{ Application : reviewedById
    Application ||--o| ApplicantInfo : applicationId
    Application ||--o{ ApplicationFile : applicationId
    Application ||--o{ Answer : applicationId
    Question ||--o{ Answer : questionId
    Answer ||--o{ AnswerScore : answerId
    User ||--o{ AnswerScore : graderId
    User ||--o{ EmailJob : userId
    User ||--o{ HelpRequest : userId
    User |o--o{ HelpRequest : repliedById
    User |o--o{ CampSettings : updatedById
    User |o--o{ FixRequest : decidedById
    Application ||--o{ FixRequest : applicationId

    User {
        String id PK
        String name
        String email UK
        Boolean emailVerified
        String image
        UserRole role
        DateTime createdAt
        DateTime updatedAt
    }
    Session {
        String id PK
        DateTime expiresAt
        String token UK
        String ipAddress
        String userAgent
        String userId FK
        DateTime createdAt
        DateTime updatedAt
    }
    Account {
        String id PK
        String accountId
        String providerId
        String userId FK
        String accessToken
        String refreshToken
        String idToken
        DateTime accessTokenExpiresAt
        DateTime refreshTokenExpiresAt
        String scope
        String password
        DateTime createdAt
        DateTime updatedAt
    }
    Verification {
        String id PK
        String identifier
        String value
        DateTime expiresAt
        DateTime createdAt
        DateTime updatedAt
    }
    Application {
        String id PK
        String userId FK, UK
        ApplicationStatus status
        DateTime submittedAt
        ApplicationResult result
        String updatedById FK
        ReviewStatus reviewStatus
        String reviewNote
        DateTime reviewedAt
        String reviewedById FK
        String fixMessage
        DateTime fixRequestedAt
        DateTime fixSentAt
        DateTime fixDeadlineAt
        Boolean fixEditAllowed
        Boolean infoEditAllowed
        DateTime createdAt
        DateTime updatedAt
    }
    ApplicantInfo {
        String applicationId PK, FK
        String prefixTh
        String firstNameTh
        String lastNameTh
        String firstNameEn
        String lastNameEn
        String nickname
        String nationalId
        DateTime birthDate
        String phone
        String school
        String grade
        String studyPlan
        Decimal gpax
        String guardianName
        String guardianRelation
        String guardianPhone
        String chronicDisease
        String drugAllergy
        String foodAllergy
        String shirtSize
        DateTime createdAt
        DateTime updatedAt
    }
    ApplicationFile {
        String id PK
        String applicationId FK
        FileType type
        String storageKey UK
        String originalName
        String mimeType
        Int sizeBytes
        Boolean needsFix
        DateTime fixedAt
        DateTime createdAt
        DateTime updatedAt
    }
    Question {
        String id PK
        QuestionSection section
        Int order
        String prompt
        Int maxScore
        DateTime createdAt
        DateTime updatedAt
    }
    Answer {
        String id PK
        String applicationId FK
        String questionId FK
        String content
        DateTime createdAt
        DateTime updatedAt
    }
    AnswerScore {
        String id PK
        String answerId FK
        String graderId FK
        Float score
        String comment
        DateTime createdAt
        DateTime updatedAt
    }
    EmailJob {
        String id PK
        EmailType type
        String userId FK
        EmailStatus status
        Int attempts
        DateTime nextAttemptAt
        String lastError
        DateTime sentAt
        DateTime createdAt
        DateTime updatedAt
    }
    HelpRequest {
        String id PK
        String userId FK
        HelpStatus status
        String message
        String reply
        String repliedById FK
        DateTime repliedAt
        DateTime createdAt
        DateTime updatedAt
    }
    CampSettings {
        Int id PK
        DateTime openAt
        DateTime closeAt
        DateTime announceAt
        Int fixDays
        String updatedById FK
        DateTime updatedAt
    }
    FixRequest {
        String id PK
        String applicationId FK
        FixRequestType type
        String reason
        FixRequestStatus status
        DateTime createdAt
        DateTime decidedAt
        String decidedById FK
    }
```

## สิ่งที่ตั้งใจออกแบบไว้

- ใบสมัครมี `status` แยก `draft` กับ `submitted` และเก็บเวลากดส่งใน `submittedAt` เพราะปีก่อนแยกไม่ออกว่าน้องกดส่งหรือยัง
- `Application.updatedById` บอกว่า staff คนไหนแก้ล่าสุด
- `reviewStatus` คือผลตรวจข้อมูลของฝ่ายทะเบียน แยกจาก `result` ซึ่งเป็นผลคัดเลือก
- `ApplicantInfo` มีชื่ออังกฤษและเลขบัตรประชาชน ใช้ขอ WiFi ของ KMUTT
- ช่องใน `ApplicantInfo` เว้นว่างได้ เพราะน้องบันทึกร่างได้ Backend ต้องเช็กว่าครบตอนกดส่ง
- `EmailJob` หนึ่งคนมีได้หลายฉบับในชนิดเดียวกัน เพราะ `help_replied` และ `fix_requested` ส่งได้หลายครั้ง ตารางนี้ไม่เก็บเนื้อเมล
- `HelpRequest` ถามหนึ่งครั้งตอบหนึ่งครั้ง ถามต่อคือแถวใหม่
- `CampSettings` มีแถวเดียว `id` เป็น 1 ถ้ายังไม่มีแถว ระบบเปิดรับตลอดและไม่ประกาศผล
- `FixRequest` คำขอยืดเวลาหรือขอเปิดสิทธิ์แก้เอกสาร/ขอแก้ไขข้อมูล `type` มี `extend` `fix` `data` ตัดสินแล้ว `decidedAt` กับ `decidedById` มีค่า
- อนุมัติคำขอ `fix` แล้วตั้ง `Application.fixEditAllowed` ให้น้องแก้ไฟล์ได้ทุกชนิดในรอบนั้น อนุมัติ `data` แล้วตั้ง `infoEditAllowed` ให้แก้ข้อมูลได้ ทั้งสองค่าถูกล้างเมื่อปิดเรื่องหรือแจ้งแก้รอบใหม่

## ยังไม่สรุป

- รายการข้อมูลผู้สมัคร: รอฝ่ายทะเบียน
- รูปแบบข้อสอบ: รอฝ่ายวิชาการ ตอนนี้รองรับคำตอบแบบข้อความเท่านั้น
- การจ่ายเงินและตรวจสลิป: ยังไม่มีตาราง
