# WP4 — Architecture & Dependency Audit Report (LINE Native Customer Chat)

- **Project:** Plasom Console (`https://github.com/gecoy/plasom-console`)
- **Work Package:** WP4 — Integration QA, Migration Assessment, Cutover & Rollback Readiness
- **Audit Branch:** `feat/line-native-chat-integration-qa` (branched from `main` @ `585fd8d`)
- **Audit Date:** 2026-12-11
- **Status Summary:** **BLOCKED for Full E2E Execution** — WP2 exists on an unmerged remote branch (`origin/feat/line-native-chat-webhook`), WP1 is only partially covered inside WP2, and WP3 (Frontend Customer Chat / Admin Reply for LINE Native) is **NOT FOUND**.

---

## 1. Repository Structure Verification (Actual Source Code)

| Layer | Actual Path | Stack & Architecture | Notes |
| --- | --- | --- | --- |
| Root Monorepo | `/` | npm workspaces (`client`, `server`) | `package.json` |
| Backend | `server/` | Node.js, Express 4, TypeScript (`tsx`), Prisma ORM 6, Zod | Entry: `server/src/index.ts`; Tests: `node --import tsx --test "tests/**/*.test.ts"` |
| Frontend | `client/` | Vite 8, React 19, TypeScript, React Router 6, Axios, Tailwind CSS 4 | Entry: `client/src/App.tsx`; Tests: `node --test "tests/**/*.test.ts"` |
| Database | `server/prisma/` | PostgreSQL / Supabase via Prisma (`DATABASE_URL` + `DIRECT_URL`) | 10 migrations on `main`; no Supabase RLS policies in repo (tenant isolation is enforced in Express controllers via `ownerId`) |
| Documentation | `docs/` | Markdown | Existing file: `docs/integration-and-schedule.md` |

> **Verification Note:** This repository does **not** use `backend/`, `frontend/`, Next.js App Router, or `ingestBotnoiCall()`. All audit findings, contracts, tests, and plans below strictly reflect the real `server/` + `client/` codebase.

---

## 2. Git & Branch Audit

- **Remote verified:** `origin` → `https://github.com/gecoy/plasom-console.git`
- **Base `main` HEAD:** `585fd8d` (`fix: ธีมสว่าง หัวข้อไล่สีที่เริ่มจากสีขาว (เช่น จัดการใบงาน) มองไม่เห็น`)
- **WP4 Branch:** `feat/line-native-chat-integration-qa` (created from `585fd8d`, clean working tree before WP4 deliverables)
- **Relevant Remote Branch Found:**
  - `origin/feat/line-native-chat-webhook` (2 commits ahead of `main` `585fd8d`):
    - `ce17b64` — `feat(line): add raw webhook signature and event normalization primitives`
    - `8cdb610` — `feat(line): complete native webhook persistence and messaging`
    - **Not merged into `main` yet.**
- **Other Remote Branches Inspected:** No branch found for WP1 standalone channel management UI/API or WP3 frontend LINE Native chat UI (`origin/feat/conversations-satisfaction` and `origin/feat/setup-guide-tab-and-chat-ux` are legacy BOTNOI chat work already merged into `main`).

---

## 3. WP1–WP3 Dependency Status

| Work Package | Status | Branch / Commit | File Path(s) Inspected | Evidence | Remaining Work |
| --- | --- | --- | --- | --- | --- |
| **WP1 — LINE Native Integration / Channel Configuration** | **PARTIAL** *(unmerged)* | `origin/feat/line-native-chat-webhook` (`8cdb610`) — **NOT on `main`** | `server/src/lib/lineCredentials.ts`<br>`server/src/controllers/line.controller.ts` (`configureLineChannel`, `sendLineTextMessage`)<br>`server/src/routes/projects.ts`<br>`server/.env.example`<br>`server/tests/lineCredentials.test.ts` | AES-256-GCM credential encryption (`LINE_CREDENTIALS_ENCRYPTION_KEY`), `PUT /api/projects/:projectId/line-channel`, and outbound push via `https://api.line.me/v2/bot/message/push` with `X-Line-Retry-Key` exist on the remote WP2 branch, **not** on `main`. | 1. Merge into `main` (or integration branch).<br>2. Add `GET /api/projects/:projectId/line-channel` (and channel enable/disable/delete) so UI can inspect configuration status without returning secrets.<br>3. Fix literal `\n` formatting bug in `server/.env.example`.<br>4. Support explicit `channelId` / `conversationId` binding for multi-OA projects.<br>5. Add LINE profile lookup or customer display name strategy if required. |
| **WP2 — LINE Webhook / Backend / Database** | **PARTIAL / NEEDS VERIFICATION** *(unmerged)* | `origin/feat/line-native-chat-webhook` (`ce17b64`, `8cdb610`) — **NOT on `main`** | `server/prisma/schema.prisma`<br>`server/prisma/migrations/20261211090000_add_line_native_messaging/migration.sql`<br>`server/src/lib/lineWebhook.ts`<br>`server/src/controllers/line.controller.ts` (`receiveLineWebhook`)<br>`server/src/routes/line.routes.ts`<br>`server/src/index.ts`<br>`server/tests/lineWebhook.test.ts`<br>`server/docs/LINE_NATIVE_MESSAGING.md` | Raw body middleware (`express.raw`) mounted before `express.json()`, HMAC-SHA256 `X-Line-Signature` verification, idempotency via `LineWebhookEvent (channelId, webhookEventId)` & `LineMessage`, 1:1 `source.type === "user"` filtering (group/room logged but excluded from `LineConversation`), and additive Prisma migration exist on the remote branch, **not** on `main`. | 1. Merge into `main` and verify migration on test DB.<br>2. Add **read APIs** for conversations & messages (`GET /api/projects/:projectId/line/conversations` and `GET .../messages` with pagination), or integrate into `GET /api/projects/:projectId/conversations`.<br>3. Refactor outbound `POST /api/projects/:projectId/line/messages` to accept `conversationId` (not raw `lineUserId`) and resolve the exact `LineChannel` bound to that conversation.<br>4. Move `app.use("/api/line/webhook", lineWebhookRouter)` **before** `app.use("/api", apiLimiter)` with a dedicated webhook rate limiter so LINE shared IPs are not throttled.<br>5. Persist outbound message status / LINE `sentMessages[].id` and handle DB-failure-after-LINE-push edge case. |
| **WP3 — Frontend Customer Chat / Admin Reply** | **NOT FOUND** | None (`main` @ `585fd8d` only has BOTNOI chat UI) | `client/src/console/consoleApi.ts`<br>`client/src/console/tabs/ConversationsTab.tsx`<br>`client/src/console/ConsoleLayout.tsx`<br>`client/src/console/tabs/SetupGuideTab.tsx` | `ConversationsTab.tsx` calls `GET /api/projects/:projectId/conversations` and `POST /api/botnoi/projects/:projectId/reply` (requires `ticketId`; disables reply on `pending` threads). No LINE Native channel settings UI, no LINE Native conversation list/message history, and no LINE Native reply endpoint integration exist in `client/`. | 1. Build LINE Channel configuration UI (without ever storing/logging secrets in browser state/localStorage).<br>2. Integrate LINE Native conversation list & message history (with pagination, refresh, empty/loading/error states).<br>3. Connect Admin Reply UI to LINE Native outbound API, showing real accepted/failed status (never fake "Sent" on error).<br>4. Preserve existing BOTNOI chat & Voicebot UI without regression. |

---

## 4. Existing Architecture Audit (Baseline on `main`)

### 4.1 BOTNOI Chat Flow (Legacy Transport — Must Remain Intact)
- **Inbound Event Webhook:** `POST /api/botnoi/events` (`server/src/routes/botnoi.routes.ts` → `handleBotnoiEvent` in `server/src/controllers/botnoi.controller.ts`), mounted **before** global `/api` rate limiter with its own `botnoiEventLimiter` (120 req/min).
  - Auth: either per-project HMAC signature (`?projectId=...&sig=...`) or shared `BOTNOI_EVENT_TOKEN` (`?token=...` or `x-botnoi-event-token`).
  - Persistence: attaches to latest active `Ticket` (or within 24h of `COMPLETED`) via `Message` table (`botnoiMid @unique`), or buffers in `BotnoiChatEvent` (`mid @unique`, 7-day retention) when no ticket exists yet.
  - Review handling: parses postback/typed 1–5 star ratings and follow-up comments via `Review` table and `pushMessages()`.
  - Deduplication: `Message.botnoiMid @unique`, `BotnoiChatEvent.mid @unique`, and 60s window check for `STAFF` echo messages.
- **Legacy Botnoi Action Webhooks:** `POST /api/webhooks/:projectId` (ticket creation + `linkBotnoiChatToTicket`), `/:projectId/messages`, `/:projectId/reviews`, `/:projectId/availability`, authenticated via `x-webhook-secret` verified against `Project.webhookSecretHash`.
- **Admin Reply (BOTNOI):** `POST /api/botnoi/projects/:projectId/reply` (`sendBotnoiProjectReply`), requires JWT (`authRequired`), project ownership (`ownerId`), `ticketId`, and `Ticket.botnoiSourceId`. Pushes via `botnoi.service.ts` (`pushMessages`) using per-project AES-256-GCM encrypted token (`Project.features.botnoiTokenEnc`) or server fallback `BOTNOI_CHANNEL_ACCESS_TOKEN`.
- **Conversations Read API:** `GET /api/projects/:projectId/conversations?version=` (`getProjectConversations` in `server/src/controllers/project.controller.ts`) returns combined `BotnoiChatEvent` (pending, with SHA-256 hashed `sourceId` so raw LINE User IDs never reach the browser) and `Ticket.messages` (max 30 tickets, 200 messages/ticket, 500 pending events), polled every 5s by `ConversationsTab.tsx`.

### 4.2 BOTNOI Voicebot & Call System (Explicitly Out of Migration Scope)
- **Backend:** `POST /api/tickets/voicebot-token` → `createVoicebotCallToken` in `server/src/controllers/ticket.controller.ts` (lines 833–889), wired in `server/src/routes/tickets.ts` (line 69). Mints single-use ephemeral token from `BOTNOI_VOICEBOT_MINT_URL` using `BOTNOI_VOICEBOT_ACCESS_TOKEN` and `BOTNOI_VOICEBOT_AGENT_ID`.
- **Project Metadata:** `Project.voicebotConnected` and `Project.voiceAgentId` in `server/prisma/schema.prisma`, `project.controller.ts`, and `project.validation.ts`.
- **Frontend:** `client/src/lib/botnoiVoiceClient.ts` (`BotnoiVoiceClient` WebSocket PCM audio client).
- **Isolation Confirmed:** BOTNOI Voicebot shares **no** tables, webhooks, or tokens with LINE Native messaging. Migrating LINE chat transport will not touch Voicebot if `Project.voicebotConnected`, `Project.voiceAgentId`, `createVoicebotCallToken`, and `BotnoiVoiceClient` remain untouched.

---

## 5. Files Audited

### Backend (`server/`)
- `server/package.json`
- `server/.env.example` *(real `.env` was never read or exposed)*
- `server/prisma/schema.prisma`
- `server/prisma/migrations/` (10 migration folders on `main`)
- `server/src/index.ts`
- `server/src/controllers/botnoi.controller.ts`
- `server/src/controllers/project.controller.ts`
- `server/src/controllers/webhook.controller.ts`
- `server/src/controllers/ticket.controller.ts` (Voicebot token path)
- `server/src/services/botnoi.service.ts`
- `server/src/lib/botnoiChat.ts`
- `server/src/routes/botnoi.routes.ts`
- `server/src/routes/projects.ts`
- `server/src/routes/webhooks.ts`
- `server/src/routes/tickets.ts`
- `server/src/validations/project.validation.ts`
- `server/tests/` (10 existing test files executed)

### Backend — Remote Branch Inspected Read-Only (`origin/feat/line-native-chat-webhook`)
- `server/docs/LINE_NATIVE_MESSAGING.md`
- `server/src/routes/line.routes.ts`
- `server/src/lib/lineCredentials.ts`
- `server/src/controllers/line.controller.ts`
- `server/prisma/schema.prisma` (diff vs `main`)
- `server/src/index.ts`, `server/src/routes/projects.ts`, `server/.env.example` (diff vs `main`)

### Frontend (`client/`)
- `client/package.json`
- `client/src/App.tsx`
- `client/src/lib/api.ts`
- `client/src/lib/botnoiVoiceClient.ts`
- `client/src/console/consoleApi.ts`
- `client/src/console/ConsoleLayout.tsx`
- `client/src/console/tabs/ConversationsTab.tsx`
- `client/tests/` (4 existing test files executed)

### Root & Docs
- `package.json`
- `docs/integration-and-schedule.md`

---

## 6. Files Added / Modified in WP4 (with Rationale)

| File | Action | Rationale |
| --- | --- | --- |
| `docs/line-native-chat-qa/01-architecture-and-dependency-audit.md` | Created | Phase A deliverable: Architecture & WP1–WP3 Dependency Audit |
| `docs/line-native-chat-qa/02-integration-contract.md` | Created | Phase B deliverable: Backend/Frontend Integration Contract & Contract Gaps |
| `docs/line-native-chat-qa/03-integration-test-plan-and-results.md` | Created | Phases C–F deliverable: Test Plan, Automated/Manual/Regression Results |
| `docs/line-native-chat-qa/04-migration-cutover-and-rollback-plan.md` | Created | Phases G–H deliverable: Migration Assessment, Data Mapping, Cutover & Rollback Plan |
| `docs/line-native-chat-qa/05-cutover-readiness-report.md` | Created | Phase I deliverable: Cutover Readiness, Known Issues, Blocked Items, Acceptance Criteria |
| `server/tests/wp4-regression-isolation.test.ts` | Created | Baseline regression & multi-tenant isolation automated tests on `main` (verifying existing BOTNOI chat, Conversations tenant isolation, and Voicebot token path without duplicating WP1–WP3) |

> **Scope Compliance:** Zero production code from WP1–WP3 was created or duplicated; zero BOTNOI/Voicebot code or Prisma schemas were modified.
