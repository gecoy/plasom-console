# WP4 — Migration Assessment, Cutover Plan & Rollback Plan

- **Scope:** Controlled migration of **LINE Messaging Transport ONLY** from **BOTNOI LINE Provider** → **LINE Native Integration** (per Project / LINE OA).
- **Explicit Exclusion:** **BOTNOI Voicebot** (`createVoicebotCallToken`, `BotnoiVoiceClient`, `Project.voicebotConnected`, `Project.voiceAgentId`) and non-LINE channels (e.g., Facebook Messenger via BOTNOI) are **NOT** part of this migration and must remain untouched.
- **Safety Rule:** Do **NOT** delete BOTNOI code, credentials, tables (`BotnoiChatEvent`, `BotnoiEventLog`, `Ticket.botnoiSourceId`, `Message.botnoiMid`), or switch Production providers without explicit approval.

---

## 1. Phase G — Migration Assessment

### 1.1 Existing Provider Inventory (From Source Code)
Each `Project` in `server/prisma/schema.prisma` may have a **different** BOTNOI configuration — never assume all projects share one setup:

| Config Item | Storage Location in Plasom | Notes / Variance Across Projects |
| --- | --- | --- |
| Chatbot Enabled Flag | `Project.chatbotConnected` (`Boolean`) | Per-project |
| BOTNOI Bot ID | `Project.botnoiBotId` (`String?`) | May be raw 24-char hex ID or full URL (normalized by `extractBotnoiBotId`) |
| BOTNOI Provider Token | `Project.features.botnoiTokenEnc` (AES-256-GCM JSON field) OR server fallback `BOTNOI_CHANNEL_ACCESS_TOKEN` | Some projects use per-shop token; others fall back to shared server env token |
| BOTNOI Event Webhook | `POST /api/botnoi/events` with `?projectId=...&sig=<hmac32>` OR `?token=<BOTNOI_EVENT_TOKEN>` | Configured in BOTNOI Provider Event Subscribe URL |
| BOTNOI Action Webhooks | `POST /api/webhooks/:projectId{,/messages,/reviews,/availability}` with `x-webhook-secret` (`Project.webhookSecretHash`) | Used by BOTNOI AI bot flows to open tickets, log reviews, check schedule |
| Voicebot Config *(Out of Scope)* | `Project.voicebotConnected`, `Project.voiceAgentId`, `BOTNOI_VOICEBOT_*` env vars | **Must remain unchanged** |

> **Pre-Migration Inventory Query (Read-Only, Run on Production DB by Ops before Cutover):**
> Identify per-project: `Project.id`, `name`, `chatbotConnected`, `botnoiBotId`, whether `features ? 'botnoiTokenEnc'`, count of `Ticket` where `botnoiSourceId IS NOT NULL`, count of `BotnoiChatEvent`, and count of `Message` linked to those tickets.

### 1.2 Historical Data Assessment

| Data Entity | Exists in Plasom DB? | Table & Key Fields | Limitations & Gaps |
| --- | --- | --- | --- |
| **Customer LINE ID** | **Partial** | `Ticket.botnoiSourceId`, `BotnoiChatEvent.sourceId` | Only exists for customers who sent events while BOTNOI Event Subscribe was active. Verify whether BOTNOI `source_id` equals exact LINE `userId` (`U[0-9a-f]{32}`) before migrating. |
| **Customer Display Name** | **Partial** | `Ticket.customerName`, `BotnoiChatEvent.customerName` | May be missing or generic `"ลูกค้า LINE"` if not captured on event or ticket. |
| **Conversations** | **Implicit** | Grouped by `Ticket` (attached) or `(projectId, sourceId)` in `BotnoiChatEvent` (pending) | No dedicated `Conversation` table on `main`; WP2 introduces `LineConversation (channelId, lineUserId)`. |
| **Messages (Ticket-linked)** | **Yes (Partial History)** | `Message` (`id`, `ticketId`, `text`, `sender`, `fromStaff`, `botnoiMid`, `createdAt`) | Only messages received after BOTNOI Event Subscribe was turned on. |
| **Messages (Unlinked Buffer)** | **Temporary (7 days)** | `BotnoiChatEvent` (`id`, `projectId`, `sourceId`, `channel`, `sender`, `text`, `mid`, `sentAt`) | Auto-pruned after `BUFFER_RETENTION_MS = 7 days`. |
| **Older History in BOTNOI / LINE** | **No** | External to Plasom | **CRITICAL:** LINE Messaging API does **NOT** provide an API to fetch historical chat messages. Any older history not already in Plasom DB requires a **separate BOTNOI export assessment** (export channel, JSON/CSV format, pagination/date limits, and `source_id` / `mid` availability must be verified directly with BOTNOI Console/API before promising full history import). |

### 1.3 Data Mapping Specification (BOTNOI → LINE Native)

| Domain Concept | BOTNOI Source (Plasom DB) | LINE Native Target (WP2 Schema) | Unique Identifier / Matching Rule | Edge-Case / Missing Data Handling |
| --- | --- | --- | --- | --- |
| **Project** | `Project.id` | `LineChannel.projectId` | 1:1 `Project.id` | Abort migration for project if `Project` not found |
| **LINE OA / Channel** | `Project.botnoiBotId` + LINE OA bound in BOTNOI | `LineChannel` (`id`, `channelId`) | `LineChannel.channelId` (`@unique`) | Must be verified manually against LINE Developers Console Channel ID |
| **Customer** | `Ticket.botnoiSourceId` / `BotnoiChatEvent.sourceId` | `LineConversation.lineUserId` | Regex `^U[a-f0-9]{32}$` | Skip & log non-LINE (`facebook`, `group`, `room`) or invalid `sourceId` |
| **Conversation** | Grouped `(projectId, sourceId)` where `channel == 'line'` | `LineConversation` (`channelId`, `lineUserId`) | `@@unique([channelId, lineUserId])` | Upsert; set `lastMessageAt` to max `sentAt` |
| **Message** | `Message` + `BotnoiChatEvent` | `LineMessage` | Dedup key: `botnoiMid` / `mid` → `lineMessageId` (when format matches LINE message ID) or deterministic backfill key `legacy:<tableName>:<id>` in `sourceEventId` | Never overwrite existing native message; skip on `P2002` |
| **Sender / Direction** | `CUSTOMER` → `INBOUND`; `BOT` / `STAFF` → `OUTBOUND` | `LineMessage.direction` (`INBOUND` / `OUTBOUND`) | Enum mapping | Note: WP2 `LineMessage` currently lacks `BOT` vs `STAFF` distinction (`direction` only) — flag for WP2 if UI must distinguish bot vs admin |
| **Timestamp** | `Message.createdAt` / `BotnoiChatEvent.sentAt` | `LineMessage.sentAt` | UTC ISO-8601 (`DateTime`) | Preserve exact UTC timestamp; never substitute migration runtime |
| **Provider Reference** | `botnoiMid` / `BotnoiChatEvent.mid` | `LineMessage.lineMessageId` / `sourceEventId` | Stored for idempotent backfill | Keep original `Message` & `BotnoiChatEvent` rows intact (read-only archive) |

---

## 2. Phase H — Controlled Cutover Plan

> **Golden Rules:**
> 1. Migrate **one pilot Project / LINE OA at a time** (never big-bang all tenants).
> 2. **Do NOT** disable BOTNOI Provider until LINE Native passes Post-Cutover Validation.
> 3. **Do NOT** ingest duplicate events from both BOTNOI and LINE Native into the same active customer view without explicit routing/idempotency rules.
> 4. Production cutover requires explicit stakeholder sign-off.

### Step 1: Pre-Cutover Validation
- [ ] All WP1, WP2, WP3 PRs merged to `main` and all blocking gaps (`GAP-01` through `GAP-08`) resolved.
- [ ] Staging E2E, Multi-Tenant, Reliability, and Regression tests **PASS**.
- [ ] `LINE_CREDENTIALS_ENCRYPTION_KEY` (64-hex random key) provisioned in Production Secret Manager (backed up securely).
- [ ] Target pilot Project's LINE Developers Console credentials (Channel ID, Channel Secret, Channel Access Token) verified.
- [ ] Confirmed whether pilot Project still relies on BOTNOI AI auto-reply/ticket-creation/CSAT review flows (note: switching LINE OA Webhook URL away from BOTNOI to Plasom Native **stops BOTNOI from receiving LINE OA webhooks**, which disables BOTNOI AI chatbot replies on that OA unless Plasom or a proxy handles them!).

### Step 2: Backup
- [ ] Take a full PostgreSQL / Supabase point-in-time snapshot (`pg_dump` / Supabase backup) before running Prisma migration or cutover.
- [ ] Export pilot Project's `Project` config row, `Ticket` (`botnoiSourceId`), `Message`, and `BotnoiChatEvent` rows to secure backup storage.
- [ ] Record current LINE Developers Console Webhook URL (BOTNOI URL) so it can be restored verbatim during Rollback.

### Step 3: Provider & Schema Configuration
- [ ] Run `npx prisma migrate deploy` on target DB (additive tables only: `LineChannel`, `LineConversation`, `LineWebhookEvent`, `LineMessage`).
- [ ] Configure pilot Project's `LineChannel` via `PUT /api/projects/:projectId/line-channel` (encrypted at rest).
- [ ] Verify `/api/line/webhook/:channelId` responds `200 OK` to LINE Developers Console "Verify" button (valid signature, empty `events: []`).

### Step 4: Controlled Webhook Switch (Cutover Execution)
- [ ] Schedule low-traffic maintenance window (e.g., 15–30 minutes).
- [ ] Freeze optional historical backfill script (if running) up to cutover timestamp `T0`.
- [ ] In LINE Developers Console for the pilot LINE OA: update Webhook URL from BOTNOI URL → `https://<api-host>/api/line/webhook/<LINE_CHANNEL_ID>` and enable "Use webhook".
- [ ] **In-flight Event Handling during Cutover:**
  - Events sent before `T0` land in BOTNOI → `POST /api/botnoi/events` (remains active; **do not disable**).
  - Events sent after `T0` land in `POST /api/line/webhook/:channelId` (`LineWebhookEvent` + `LineMessage`).
  - Run delta reconciliation after `T0 + 5 min` to copy any late-arriving BOTNOI events from `[T0 - 5m, T0 + 5m]` into archive/mapping using idempotent keys (`lineMessageId` / `sourceEventId`).

### Step 5: Post-Cutover Validation (Within 15 Minutes)
- [ ] Send live test 1:1 message from internal test LINE account to pilot LINE OA → verify `200 OK`, DB persistence, and UI display.
- [ ] Send Admin Reply from Plasom Console → verify receipt on test LINE account and accurate UI status.
- [ ] Verify 0 signature failures (`401`), 0 `5xx` errors, and 0 `429` rate-limit errors in server logs.
- [ ] Verify BOTNOI Voicebot and non-migrated Projects continue operating normally.

---

## 3. Rollback Plan

### 3.1 Rollback Triggers (Any One Triggers Immediate Rollback)
1. LINE Webhook fails to receive events or returns sustained `5xx` / `429`.
2. `X-Line-Signature` verification fails for valid LINE Platform traffic.
3. Inbound messages fail to persist to `LineMessage` / `LineConversation`.
4. Customer or Conversation mapping links messages to the wrong customer or wrong Project.
5. Admin Reply fails to deliver or sends through the wrong LINE Channel/OA.
6. Any cross-tenant data leakage, secret/token exposure, or data corruption.

### 3.2 Rollback Execution Steps (Non-Destructive)
1. **Halt Cutover:** Stop any further tenant cutovers immediately.
2. **Audit Received Events:** Query `LineWebhookEvent` and `LineMessage` for the pilot `channelId` since `T0` to capture all events received during the native window.
3. **Identify Unpersisted Messages:** Check server error logs (`5xx` / timeout) for any webhook or outbound reply failures since `T0`.
4. **Snapshot Incident State:** Export relevant server logs and DB rows (`LineWebhookEvent`, `LineConversation`, `LineMessage`) for post-mortem before changing state.
5. **Restore LINE Webhook URL:** In LINE Developers Console, revert the pilot LINE OA Webhook URL back to the recorded BOTNOI Webhook URL and click "Verify".
6. **Disable Native Channel (Do Not Delete Data):** Set `LineChannel.enabled = false` for the pilot channel so no stray native pushes or webhooks are processed.
7. **Verify BOTNOI Provider:** Confirm BOTNOI Console shows active webhook delivery and `POST /api/botnoi/events` resumes receiving events.
8. **Verify Inbound & Outbound on BOTNOI:** Send a test customer message and a test Admin Reply via BOTNOI path to confirm end-to-end recovery.
9. **Reconcile Gap Messages:** Export messages persisted in `LineMessage` during `[T0, T_rollback]` and attach/reconcile them with pilot Project tickets/staff notes so no customer inquiry is lost.
10. **Document Rollback:** Record incident timeline, root cause, affected message count, and fix prerequisites before scheduling any retry.

> **Non-Destructive Guarantee:** BOTNOI configuration, credentials (`BOTNOI_CHANNEL_ACCESS_TOKEN`, `BOTNOI_EVENT_TOKEN`, `Project.features.botnoiTokenEnc`), code (`botnoi.controller.ts`, `botnoi.service.ts`, `botnoiChat.ts`), and tables (`BotnoiChatEvent`, `BotnoiEventLog`) are **never deleted** during cutover or rollback.
