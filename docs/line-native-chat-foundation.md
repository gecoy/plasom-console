# LINE Native Customer Chat — Backend Foundation (Work Package 1)

เอกสารอ้างอิงโครงสร้างฐานข้อมูล, Repository Layer และ API Contract สำหรับระบบ **LINE Native Customer Chat (1:1)** ใน Plasom Console เพื่อใช้ร่วมกันระหว่าง **Work Package 2 (Webhook & Messaging)** และ **Work Package 3 (Frontend)**

---

## 1. หมายเหตุเรื่องโครงสร้าง Path จริงเทียบกับเอกสารสเปก

Repository จริงใช้โครงสร้าง `server/` (TypeScript + Express + Prisma 6 บน PostgreSQL/Supabase) และ `client/` (React + Vite + TypeScript) แตกต่างจาก Baseline ในเอกสารสเปกเดิม (`backend/` JS + Supabase SQL):

| Path ในสเปกเดิม | Path จริงใน Repository | หมายเหตุ |
|---|---|---|
| `backend/supabase/schema.sql` | `server/prisma/schema.prisma` | Prisma schema หลัก |
| `backend/supabase/migrations/` | `server/prisma/migrations/20261211140600_add_line_native_chat_foundation/migration.sql` | Additive migration ใหม่ (ไม่แก้ migration เดิม) |
| `backend/src/lib/repo.js` | `server/src/repositories/lineChat.repository.ts` | Repository แยกเฉพาะ LINE Native Chat |
| `backend/src/app.js` | `server/src/index.ts` + `server/src/routes/projects.ts` + `server/src/routes/lineChat.routes.ts` | Mount ใต้ `/api/projects/:projectId/line-chat` |
| `backend/src/lib/config.js` | `server/.env.example` | อ่าน env ผ่าน `process.env` + `dotenv/config` |
| `backend/test/backend.test.js` | `server/tests/lineChat.test.ts` | ใช้ `node:test` + `tsx` |

> **การแยกออกจากระบบเดิม:** ระบบนี้ไม่แตะและไม่ปะปนกับ `GET /api/projects/:projectId/conversations`, `BotnoiChatEvent`, `Message` (Ticket chat), `botnoi.*` หรือ Voicebot เดิม และระบุ `conversationType = CUSTOMER_1TO1` แยกชัดเจนเพื่อไม่ปะปนกับ LINE Group Chat ในอนาคต

---

## 2. Schema & Data Model Summary

### Enums
- `LineChannelStatus`: `ACTIVE`, `INACTIVE`
- `LineConversationType`: `CUSTOMER_1TO1`
- `LineConversationStatus`: `OPEN`, `RESOLVED`, `ARCHIVED`
- `LineMessageDirection`: `INBOUND`, `OUTBOUND`
- `LineMessageType`: `TEXT`, `IMAGE`, `VIDEO`, `AUDIO`, `FILE`, `STICKER`, `LOCATION`, `UNSUPPORTED`
- `LineMessageDeliveryStatus`: `RECEIVED`, `PENDING`, `SENT`, `FAILED`

### Tables, Constraints & Indexes

1. **`LineChannel`** (1 Project มีได้หลาย LINE OA)
   - Columns: `id (cuid)`, `projectId (FK→Project, Cascade)`, `name`, `lineChannelId`, `lineDestination?`, `channelSecretEnc?`, `channelAccessTokenEnc?`, `status`, `createdAt`, `updatedAt`
   - Unique: `(projectId, lineChannelId)`, `(lineDestination)` (ป้องกันผูก LINE OA เดียวกันข้าม Tenant)
   - Index: `(projectId, status)`
   - **Security:** `channelSecretEnc` และ `channelAccessTokenEnc` ห้ามถูกส่งออกทาง API เด็ดขาด (คืนเฉพาะ `hasCredentials: boolean`)

2. **`LineCustomer`** (Customer Identity ภายใต้ Tenant + LINE OA)
   - Columns: `id (cuid)`, `projectId (FK→Project, Cascade)`, `channelId (FK→LineChannel, Cascade)`, `lineUserId`, `displayName?`, `pictureUrl?`, `statusMessage?`, `profileSyncedAt?`, `createdAt`, `updatedAt`
   - Unique: `(projectId, channelId, lineUserId)`
   - Index: `(projectId, channelId)`

3. **`LineConversation`** (Customer 1:1 Conversation)
   - Columns: `id (cuid)`, `projectId`, `channelId`, `customerId`, `conversationType (default CUSTOMER_1TO1)`, `status (default OPEN)`, `lastMessageId?`, `lastMessageText?`, `lastMessageType?`, `lastMessageDirection?`, `lastMessageAt?`, `unreadCount (default 0)`, `createdAt`, `updatedAt`
   - Unique: `(projectId, channelId, customerId)` (ป้องกันสร้าง Conversation ซ้ำเมื่อมี concurrent events)
   - Indexes:
     - `(projectId, lastMessageAt DESC, id DESC)`
     - `(projectId, channelId, status, lastMessageAt DESC)`

4. **`LineMessage`** (ข้อความ Inbound/Outbound)
   - Columns: `id (cuid)`, `projectId`, `channelId`, `conversationId`, `direction`, `messageType`, `text?`, `payload (JSONB default '{}')`, `lineMessageId?`, `lineWebhookEventId?`, `deliveryStatus (default RECEIVED)`, `deliveryError?`, `sentByUserId? (FK→User, SetNull)`, `sentAt`, `createdAt`
   - Unique (Idempotency):
     - `(channelId, lineMessageId)`
     - `(channelId, lineWebhookEventId)`
   - Indexes:
     - `(conversationId, sentAt ASC, id ASC)`
     - `(projectId, conversationId, sentAt DESC, id DESC)`

### Multi-Tenant Isolation & RLS Note
- ปัจจุบัน Backend เชื่อมต่อ PostgreSQL ผ่าน Prisma โดย enforce ownership (`Project.ownerId === req.user.id`) และตรวจ `projectId` + `channelId` ในทุก Repository query (รวมถึง `assertChannelBelongsToProject`)
- หากเปิดใช้งาน Supabase RLS ในอนาคต ทุกตารางมีคอลัมน์ `projectId` ครบถ้วน สามารถกำหนด policy อ้างอิง `Project` ได้โดยไม่ต้องเปลี่ยนโครงสร้างตาราง

### Migration Rollback Plan
Migration `20261211140600_add_line_native_chat_foundation` เป็นแบบ **Additive Only** (ไม่แก้ตารางเดิม) สามารถ Rollback ได้อย่างปลอดภัยด้วย SQL:

```sql
DROP TABLE IF EXISTS "LineMessage";
DROP TABLE IF EXISTS "LineConversation";
DROP TABLE IF EXISTS "LineCustomer";
DROP TABLE IF EXISTS "LineChannel";

DROP TYPE IF EXISTS "LineMessageDeliveryStatus";
DROP TYPE IF EXISTS "LineMessageType";
DROP TYPE IF EXISTS "LineMessageDirection";
DROP TYPE IF EXISTS "LineConversationStatus";
DROP TYPE IF EXISTS "LineConversationType";
DROP TYPE IF EXISTS "LineChannelStatus";
```

---

## 3. Repository Layer (สำหรับ WP 2 ใช้งานต่อ)

ไฟล์: `server/src/repositories/lineChat.repository.ts`

- `listChannels(projectId)` / `findChannelById(projectId, channelId)` — คืน `SafeLineChannel` (ไม่มี secret)
- `findChannelByDestination(lineDestination)` — สำหรับ WP 2 map Webhook `destination` ไปยัง Channel/Project (Internal เท่านั้น)
- `assertChannelBelongsToProject(projectId, channelId, db?)` — ตรวจ cross-tenant `channelId`
- `upsertCustomer(input)` — atomic upsert ภายใต้ `(projectId, channelId, lineUserId)`
- `findOrCreateConversation(input)` — atomic upsert ภายใต้ `(projectId, channelId, customerId)`
- `findDuplicateMessage(input)` — ตรวจซ้ำด้วย `lineMessageId` / `lineWebhookEventId`
- `createMessageAndSyncConversation(input)` — ทำใน `prisma.$transaction`:
  - หากซ้ำ (pre-check หรือชน `P2002`) คืน `{ message, duplicate: true }` โดย **ไม่บวก `unreadCount` ซ้ำ**
  - อัปเดต `lastMessage*` เฉพาะเมื่อ `lastMessageAt` เป็น `null` หรือ `sentAt >= existing.lastMessageAt` (ป้องกัน out-of-order event ทำ preview ย้อนกลับผิดพลาด)
- `updateMessageDeliveryStatus(input)` — สำหรับ WP 2 อัปเดต `PENDING → SENT / FAILED`
- `listConversations(input)` / `getConversationById(projectId, conversationId)` / `listMessages(input)`

---

## 4. API Contract (Work Package 1)

### Authentication & Authorization
- **Header:** `Authorization: Bearer <JWT>` (ตรวจสอบผ่าน `authRequired`)
- **Tenant Check:** ทุก endpoint ตรวจว่า `:projectId` มี `ownerId === req.user.id` หากไม่ใช่หรือไม่มีอยู่จะคืน `404`
- **Channel Check:** หากส่ง `channelId` ที่ไม่ได้อยู่ภายใต้ `:projectId` เดียวกันจะคืน `404`

### Standard Error Responses
| HTTP Status | เงื่อนไข | รูปแบบ Response |
|---|---|---|
| `400` | Query params ไม่ผ่าน Zod validation, cursor เสีย, `limit` นอกช่วง 1–100, หรือส่ง `before` และ `after` พร้อมกัน | `{ "success": false, "error": "ข้อมูลไม่ถูกต้อง: ..." }` |
| `401` | ไม่มี JWT, Token ไม่ถูกต้อง หรือหมดอายุ | `{ "success": false, "error": "กรุณาเข้าสู่ระบบก่อน" }` |
| `404` | ไม่พบร้านค้าในบัญชีนี้, `channelId` อยู่ข้าม Tenant, หรือไม่พบบทสนทนาในร้านนี้ | `{ "success": false, "error": "ไม่พบร้านค้าในบัญชีนี้" }` |
| `500` | ข้อผิดพลาดภายในเซิร์ฟเวอร์ | `{ "success": false, "error": "เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์ กรุณาลองใหม่อีกครั้ง" }` |

---

### 4.1 `GET /api/projects/:projectId/line-chat/channels`
ดึงรายการ LINE OA/Channels ของร้าน (ไม่รวม Secret/Token)

**Response `200 OK`:**
```json
{
  "success": true,
  "data": [
    {
      "id": "cm4abc123channel",
      "projectId": "cm4proj001",
      "name": "LINE OA สาขาหลัก",
      "lineChannelId": "2001234567",
      "lineDestination": "U0123456789abcdef",
      "status": "ACTIVE",
      "hasCredentials": true,
      "createdAt": "2026-12-11T06:00:00.000Z",
      "updatedAt": "2026-12-11T06:00:00.000Z"
    }
  ]
}
```

---

### 4.2 `GET /api/projects/:projectId/line-chat/conversations`
ดึงรายการ Customer 1:1 Conversations แบบ Cursor Pagination

**Query Parameters:**
| Param | Type | Default | คำอธิบาย |
|---|---|---|---|
| `channelId` | `string` (optional) | - | กรองเฉพาะ LINE OA ภายใต้ `projectId` นี้ |
| `status` | `OPEN \| RESOLVED \| ARCHIVED` (optional) | - | กรองตามสถานะห้องแชท |
| `limit` | `integer` (`1..100`) | `20` | จำนวนรายการต่อหน้า |
| `cursor` | `string` (opaque base64url, optional) | - | ค่า `pagination.nextCursor` จากหน้าก่อนหน้า |

**Ordering & Pagination Semantics:**
- เรียงตาม `lastMessageAt DESC NULLS LAST, id DESC`
- รองรับเคส `lastMessageAt = null` โดย cursor encode เป็น `{ t: string | null, id: string }` ทำให้รายการไม่หายและไม่ซ้ำข้ามหน้า

**Response `200 OK`:**
```json
{
  "success": true,
  "data": [
    {
      "id": "cm4conv001",
      "projectId": "cm4proj001",
      "channelId": "cm4abc123channel",
      "customerId": "cm4cust001",
      "conversationType": "CUSTOMER_1TO1",
      "status": "OPEN",
      "lastMessageId": "cm4msg010",
      "lastMessageText": "สอบถามค่าล้างแอร์ครับ",
      "lastMessageType": "TEXT",
      "lastMessageDirection": "INBOUND",
      "lastMessageAt": "2026-12-11T07:30:00.000Z",
      "unreadCount": 2,
      "createdAt": "2026-12-10T10:00:00.000Z",
      "updatedAt": "2026-12-11T07:30:00.000Z",
      "customer": {
        "id": "cm4cust001",
        "lineUserId": "U9876543210fedcba",
        "displayName": "คุณสมชาย",
        "pictureUrl": null,
        "statusMessage": null,
        "profileSyncedAt": "2026-12-10T10:00:00.000Z"
      },
      "channel": {
        "id": "cm4abc123channel",
        "name": "LINE OA สาขาหลัก",
        "lineChannelId": "2001234567",
        "status": "ACTIVE"
      }
    }
  ],
  "pagination": {
    "limit": 20,
    "hasMore": true,
    "nextCursor": "eyJ0IjoiMjAyNi0xMi0xMVQwNzozMDowMC4wMDBaIiwiaWQiOiJjbTRjb252MDAxIn0"
  }
}
```

---

### 4.3 `GET /api/projects/:projectId/line-chat/conversations/:conversationId`
ดึงรายละเอียด Conversation 1 รายการพร้อม Customer Profile และ Channel metadata

**Response `200 OK`:** `{ "success": true, "data": { ...conversationObject } }`

---

### 4.4 `GET /api/projects/:projectId/line-chat/conversations/:conversationId/messages`
ดึงประวัติข้อความของ Conversation

**Query Parameters:**
| Param | Type | Default | คำอธิบาย |
|---|---|---|---|
| `limit` | `integer` (`1..100`) | `50` | จำนวนข้อความต่อหน้า |
| `before` | `string` (opaque base64url, optional) | - | โหลดข้อความที่เก่ากว่า cursor (`pagination.nextBeforeCursor`) |
| `after` | `string` (opaque base64url, optional) | - | โหลดข้อความที่ใหม่กว่า cursor (`pagination.nextAfterCursor`) สำหรับ polling |

> **ข้อกำหนด:** ห้ามส่ง `before` และ `after` พร้อมกัน (ระบบจะคืน `400`)

**Ordering & Pagination Semantics:**
- ทุกโหมด (`default`, `before`, `after`) จะคืน `data` เรียงตาม **`sentAt ASC, id ASC`** เสมอ (oldest → newest)
- โหมด `default` ดึงข้อความล่าสุดจำนวน `limit` รายการ แล้วจัดเรียงกลับเป็น `ASC` เพื่อให้ UI แสดงข้อความล่าสุดด้านล่างได้ทันที และใช้ `nextBeforeCursor` สำหรับปุ่ม "โหลดข้อความเก่า"

**Response `200 OK`:**
```json
{
  "success": true,
  "data": [
    {
      "id": "cm4msg009",
      "projectId": "cm4proj001",
      "channelId": "cm4abc123channel",
      "conversationId": "cm4conv001",
      "direction": "INBOUND",
      "messageType": "TEXT",
      "text": "สวัสดีครับ",
      "payload": {},
      "lineMessageId": "51234567890123",
      "lineWebhookEventId": "01JEXAMPLEEVENTID001",
      "deliveryStatus": "RECEIVED",
      "deliveryError": null,
      "sentByUserId": null,
      "sentAt": "2026-12-11T07:25:00.000Z",
      "createdAt": "2026-12-11T07:25:00.120Z"
    }
  ],
  "pagination": {
    "limit": 50,
    "hasMore": false,
    "nextBeforeCursor": null,
    "nextAfterCursor": "eyJ0IjoiMjAyNi0xMi0xMVQwNzoyNTowMC4wMDBaIiwiaWQiOiJjbTRtc2cwMDkifQ"
  }
}
```

---

### 4.5 Reserved Endpoints (สำหรับ Work Package 2 — ยังไม่ implement ใน WP 1)
- `POST /api/line/webhook` — รับ LINE Webhook + verify `X-Line-Signature` จาก Raw Body
- `POST /api/projects/:projectId/line-chat/conversations/:conversationId/messages` — ส่งข้อความตอบกลับลูกค้าผ่าน LINE Messaging API
- `POST / PATCH /api/projects/:projectId/line-chat/channels` — เพิ่ม/อัปเดต LINE Channel และเข้ารหัส credentials

---

## 5. Environment Variables & วิธีทดสอบ

### Environment Variables (`server/.env.example`)
- `DATABASE_URL` / `DIRECT_URL` — PostgreSQL (Supabase) connection strings
- `JWT_SECRET` — คีย์สำหรับเซ็น/ตรวจ JWT
- `LINE_CREDENTIAL_ENCRYPTION_KEY` — (placeholder สำหรับ WP 2 ใช้เข้ารหัส Channel Secret / Access Token, ห้าม commit ค่าจริง)

### คำสั่งทดสอบและ Migration (รันในโฟลเดอร์ `server/`)
```bash
npx prisma validate
npx prisma generate
npx prisma migrate deploy   # หรือ npx prisma migrate dev ในเครื่องพัฒนา
npm test
npm run build
```
