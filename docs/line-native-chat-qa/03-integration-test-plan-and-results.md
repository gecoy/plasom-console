# WP4 — Integration Test Plan & Execution Results

- **Repository:** `gecoy/plasom-console`
- **Branch:** `feat/line-native-chat-integration-qa` (from `main` @ `585fd8d`)
- **Test Frameworks Verified:**
  - Server: `npm test --workspace=server` → `node --import tsx --test "tests/**/*.test.ts"`
  - Client: `npm test --workspace=client` → `node --test "tests/**/*.test.ts"`
  - Builds: `npm run build --workspace=server` (`prisma generate && tsc`), `npm run build --workspace=client` (`tsc --noEmit && vite build`)

> **Reporting Policy:** Every test case is recorded strictly as `PASS`, `FAIL`, `BLOCKED`, or `NOT TESTED`. No unexecuted or dependency-blocked test is reported as `PASS`.

---

## 1. Test Environment Requirements (Non-Production Only)

| Resource | Requirement | Current Status |
| --- | --- | --- |
| Test Database | Isolated PostgreSQL / Supabase staging DB with WP2 additive migration applied | **BLOCKED** (WP2 not merged; no staging DB credentials provided to QA runner) |
| Test Projects | Minimum 2 isolated Projects (`Project A`, `Project B`) owned by 2 distinct test accounts | **READY for Unit/Mock Tests**; **BLOCKED for Live E2E** |
| Test LINE OA / Channel(s) | 1–2 dedicated LINE Developers Messaging API test channels (never production OA) | **BLOCKED** (Not provisioned) |
| Test LINE User(s) | Dedicated test LINE user accounts (`U...`) | **BLOCKED** (Not provisioned) |
| Test Admin Accounts | 2 non-production accounts (`Owner A`, `Owner B`) + 1 unauthorized user | **READY for Unit/Mock Tests**; **BLOCKED for Live E2E** |
| Test Encryption Key | Random 64-hex test `LINE_CREDENTIALS_ENCRYPTION_KEY` (never production key) | **READY** (ephemeral test key) |

---

## 2. Automated Test & Build Results (Executed on `feat/line-native-chat-integration-qa`)

| ID | Suite / Command | Expected Result | Actual Result | Status | Evidence |
| --- | --- | --- | --- | --- | --- |
| **AUTO-01** | `npm.cmd test --workspace=server` (baseline 10 files) | All existing server unit/controller/security tests pass | `98 passed, 0 failed` in `2597.9ms` | **PASS** | Executed locally on `585fd8d` |
| **AUTO-02** | `npm.cmd test --workspace=client` (baseline 4 files) | All existing client unit tests pass | `27 passed, 0 failed` in `168.6ms` | **PASS** | Executed locally on `585fd8d` |
| **AUTO-03** | `npm.cmd run build --workspace=server` | Prisma client generates and `tsc` compiles with 0 errors | Exit code `0` (`prisma generate && tsc`) | **PASS** | Executed locally on `585fd8d` |
| **AUTO-04** | `npm.cmd run build --workspace=client` | `tsc --noEmit && vite build` compiles with 0 errors | `tsc --noEmit` passed; `vite build` **FAILED**: `Rolldown failed to resolve import "@fontsource/prompt/300.css" from "client/src/main.tsx"` (pre-existing issue on `main` `585fd8d`) | **FAIL** | Executed locally on `585fd8d` |
| **AUTO-05** | `server/tests/wp4-regression-isolation.test.ts` (added in WP4) | Verifies multi-tenant isolation of `getProjectConversations`, `sendBotnoiProjectReply`, and BOTNOI Voicebot `createVoicebotCallToken` regression | `4/4` WP4 tests pass (`102/102` total server tests pass, 0 failed) | **PASS** | Executed locally on `feat/line-native-chat-integration-qa` |

---

## 3. E2E Integration Test Plan (Phases D, E, F)

### 3.1 Inbound Message E2E (`LINE OA → Webhook → Signature → Handler → Mapping → DB → API → Frontend`)

| TC ID | Scenario | Expected Result | Status | Blocker / Evidence |
| --- | --- | --- | --- | --- |
| **IN-01** | Customer sends first 1:1 text message | Valid `X-Line-Signature` passes; `LineConversation` created once; `LineMessage (INBOUND)` saved; visible in Frontend | **BLOCKED** | WP2 unmerged; WP2 missing GET API (GAP-01); WP3 NOT FOUND |
| **IN-02** | Same customer sends follow-up messages | Reuses existing `LineConversation (channelId, lineUserId)`; no duplicate conversation | **BLOCKED** | WP2 unmerged; WP3 NOT FOUND |
| **IN-03** | Customer sends multiple messages in one batch | All messages persisted in order (`sentAt ASC`) | **BLOCKED** | WP2 unmerged; WP3 NOT FOUND |
| **IN-04** | Duplicate webhook event redelivered (same `webhookEventId` / `lineMessageId`) | Returns `200`, increments `duplicates`, writes 0 duplicate `LineMessage` rows | **BLOCKED** | WP2 unmerged (unit-level idempotency exists on WP2 branch, E2E not yet runnable on `main`) |
| **IN-05** | Invalid or missing `X-Line-Signature` | Rejected with `401`; 0 DB writes | **BLOCKED** | WP2 unmerged |
| **IN-06** | Malformed/incomplete payload or non-raw JSON body | Rejected with `400`; no unhandled 500 crash | **BLOCKED** | WP2 unmerged |
| **IN-07** | Unsupported event/message type (follow, unfollow, image, sticker) | Event recorded for idempotency; non-text retains type/id safely without crashing; non-message excluded from customer messages | **BLOCKED** | WP2 unmerged |
| **IN-08** | Event from LINE Group or Room (`source.type = group \| room`) | Logged in `LineWebhookEvent` only; **never** creates `LineConversation` or appears in 1:1 Customer Chat | **BLOCKED** | WP2 unmerged |
| **IN-09** | Event with unknown or disabled `channelId` / unmapped Project | Returns `404`; 0 DB writes | **BLOCKED** | WP2 unmerged |
| **IN-10** | Out-of-order / delayed event arrival | Message stored with original `sentAt`; `lastMessageAt`/`lastMessageText` preview does not roll backwards | **BLOCKED** | WP2 unmerged |

### 3.2 Outbound Message E2E (`Admin UI → Backend API → Auth/Tenant → LINE API → DB → UI`)

| TC ID | Scenario | Expected Result | Status | Blocker / Evidence |
| --- | --- | --- | --- | --- |
| **OUT-01** | Authorized owner sends reply in existing conversation | Pushes via LINE Messaging API to exact `lineUserId` on conversation's `LineChannel`; persists outbound message; UI shows real status | **BLOCKED** | WP2 unmerged + GAP-02 (`conversationId` binding); WP3 NOT FOUND |
| **OUT-02** | Reply in existing conversation preserves message ordering | Appears in chronological order after refresh/reopen | **BLOCKED** | WP2 unmerged + GAP-01; WP3 NOT FOUND |
| **OUT-03** | Attempt to send using channel not bound to conversation | Rejected (`403`/`404`) | **BLOCKED** | GAP-02 (WP2 currently uses `findFirst` by `projectId` instead of conversation's channel) |
| **OUT-04** | Unauthorized user / non-owner attempts reply | Rejected (`401`/`404`); LINE API is **not** called | **BLOCKED** | WP2 unmerged |
| **OUT-05** | LINE API returns `4xx`/`5xx` or `429` | Backend returns `502`/`429` without leaking token; UI displays failure and **never** shows "Sent" | **BLOCKED** | WP2 unmerged; WP3 NOT FOUND |
| **OUT-06** | LINE API timeout (>10s) or network error | Backend returns `504`/error; no blind unlimited retry; UI preserves draft and shows failure | **BLOCKED** | WP2 unmerged; WP3 NOT FOUND |
| **OUT-07** | Database failure after LINE API acceptance | Error surfaced clearly; partial-failure reconciliation logged (GAP-05) | **BLOCKED** | WP2 unmerged + GAP-05 |
| **OUT-08** | Validation failure (empty text, >5000 chars, invalid target) | Rejected with `400`; LINE API is not called | **BLOCKED** | WP2 unmerged |
| **OUT-09** | Token/Secret non-leakage check | `channelSecret` and `accessToken` absent from API responses, Frontend bundle, `localStorage`, and client/server logs | **BLOCKED** | WP2 unmerged; WP3 NOT FOUND |

### 3.3 Multi-Tenant & Security Test Plan (Phase E)

| TC ID | Security Check | Expected Result | Status | Blocker / Evidence |
| --- | --- | --- | --- | --- |
| **SEC-01** | Project A reads Project B's conversations (`GET /api/projects/:projectId/conversations`) | Returns `404` (`ไม่พบร้านค้าในบัญชีนี้`) | **PASS** (Baseline) / **BLOCKED** (LINE Native) | Verified on `main` via `wp4-regression-isolation.test.ts`; LINE Native GET API missing (GAP-01) |
| **SEC-02** | Project A reads Project B's ticket messages | Returns `404` | **PASS** (Baseline) / **BLOCKED** (LINE Native) | Verified on `main`; LINE Native GET API missing |
| **SEC-03** | Project A sends outbound message via Project B's channel/ticket | Returns `404`; provider API not called | **PASS** (BOTNOI) / **BLOCKED** (LINE Native) | Verified on `main` via `wp4-regression-isolation.test.ts`; WP2 unmerged |
| **SEC-04** | Multi-OA Project (Project A has OA1 + OA2) sends to OA2 customer | Must use OA2 access token, never OA1 | **BLOCKED** | GAP-02 (`findFirst` bug in WP2) |
| **SEC-05** | RLS vs Backend Authorization audit | Confirm Prisma connects via service role and all tenant scoping is enforced in Express controllers (`ownerId`) | **PASS** (Audited) | Verified in `server/prisma/schema.prisma` & `project.controller.ts` |
| **SEC-06** | Webhook Rate Limit & CORS | LINE webhook must bypass global 300/15m IP limiter (`apiLimiter`) and use dedicated webhook limiter; CORS restricts to `CLIENT_URL` | **FAIL (Code Audit on WP2)** | GAP-04: WP2 mounts `/api/line/webhook` *after* `apiLimiter` |
| **SEC-07** | Secret/Token & PII leakage in logs | No `channelSecret`, `accessToken`, `BOTNOI_CHANNEL_ACCESS_TOKEN`, or raw customer phone/message text in error/shape logs | **PARTIAL** | `botnoi.controller.ts` `describeShape` strips text values; WP2 `line.controller.ts` returns no secrets in responses; live log audit **BLOCKED** until E2E |

### 3.4 Reliability Test Plan (Phase F)

| TC ID | Reliability Scenario | Expected Result | Status | Blocker |
| --- | --- | --- | --- | --- |
| **REL-01** | Duplicate webhook redelivery | Idempotent (`P2002` caught, no duplicate rows) | **BLOCKED** | WP2 unmerged |
| **REL-02** | Batch of multiple events in single webhook POST | Each event processed independently; partial duplicate does not drop other events | **BLOCKED** | WP2 unmerged |
| **REL-03** | Out-of-order events | Preview (`lastMessageAt`) never regresses | **BLOCKED** | WP2 unmerged |
| **REL-04** | DB timeout/failure on webhook | Returns `5xx` so LINE Platform can redeliver | **BLOCKED** | WP2 unmerged |
| **REL-05** | LINE API timeout / network failure on outbound | Returns `504`/`502`, no infinite retry loop (`X-Line-Retry-Key` used) | **BLOCKED** | WP2 unmerged |
| **REL-06** | Frontend refresh / reopen consistency | Conversations & messages match DB after reload | **BLOCKED** | WP3 NOT FOUND |

---

## 4. Regression Test Results (Existing System on `main`)

| REG ID | Legacy Subsystem | Verification Method | Expected Result | Actual Result | Status |
| --- | --- | --- | --- | --- | --- |
| **REG-01** | BOTNOI Webhook & Chat History (`botnoi.controller.ts`, `botnoiChat.ts`) | Automated (`server/tests/botnoi.test.ts` + `wp4-regression-isolation.test.ts`) | Event parsing, buffering, ticket linking, echo dedup, and review postbacks pass | All BOTNOI unit/controller tests pass | **PASS** |
| **REG-02** | BOTNOI Voicebot (`createVoicebotCallToken` in `ticket.controller.ts`, `BotnoiVoiceClient` in `client/src/lib/botnoiVoiceClient.ts`) | Automated (`wp4-regression-isolation.test.ts`) + Code Audit | Voicebot token minting endpoint (`POST /api/tickets/voicebot-token`) unaffected; handles missing token (`500`) and returns `{ ephemeralToken, wsUrl }` on success without leaking server token | Verified in automated regression test; `BotnoiVoiceClient` untouched | **PASS** |
| **REG-03** | Existing `ConversationsTab.tsx` & `consoleApi.ts` | Automated (`client/tests/console-tabs.test.ts`, `channel-specialty.test.ts`) + `tsc --noEmit` | Thread filtering, channel resolution, and TypeScript check pass | 27/27 client tests pass; `tsc --noEmit` passes (`vite build` fails on unrelated `@fontsource/prompt/300.css` import in `client/src/main.tsx`) | **PASS (Tests/TSC) / FAIL (Vite Build)** |
| **REG-04** | Existing Tickets, Schedule, AI Questions, Auth, Security | Automated (`server/tests/*.test.ts`) | All 98 baseline server tests pass | 98/98 pass | **PASS** |
| **REG-05** | Manual UI Walkthrough (Sidebar, Settings, SetupGuideTab, Live Voicebot Call) | Manual browser test against running server + real DB/Voicebot | Navigation, Settings save, and live Voicebot call work end-to-end | Not executed in automated QA environment | **NOT TESTED** *(Manual verification required on staging)* |

---

## 5. Manual Test Steps (For Staging Verification Once WP1–WP3 Merge)

1. **Pre-test:** Deploy merged branch to staging with test `DATABASE_URL`, test `LINE_CREDENTIALS_ENCRYPTION_KEY`, and test LINE OA credentials.
2. **LINE Channel Setup:** Log in as Test Owner A → open LINE Channel settings → save Test Channel ID, Secret, and Access Token → reload page → verify status shows "Connected" and neither secret nor token is visible in UI, Network response, or `localStorage`.
3. **Inbound 1:1:** Send text + sticker from Test LINE User to Test LINE OA → confirm message appears in Customer Chat within polling/refresh window without duplicate conversation.
4. **Group/Room Exclusion:** Add Test LINE OA to a test LINE Group and send a message → confirm it does **not** appear in 1:1 Customer Chat.
5. **Outbound Reply:** Send reply from Admin UI → confirm Test LINE User receives it on LINE → simulate invalid token or offline network → confirm UI shows failure and does **not** show "Sent".
6. **Tenant Isolation:** Log in as Test Owner B → attempt to access Owner A's `projectId` / `conversationId` via API → confirm `404`/`403`.
7. **Regression:** Open existing BOTNOI chat thread, verify history loads; trigger Voicebot call button on landing page, confirm `POST /api/tickets/voicebot-token` works as before.
