# WP4 — Backend / Frontend Integration Contract

- **Repository:** `gecoy/plasom-console`
- **Reference Base:** `main` (`585fd8d`) + Read-only inspection of unmerged WP2 branch `origin/feat/line-native-chat-webhook` (`8cdb610`)
- **Rule:** Every endpoint below is grounded in actual source code. Any endpoint or capability not yet present in `main` is explicitly marked **NOT IMPLEMENTED** or **UNMERGED (WP2 branch)**.

---

## 1. Existing Contract on `main` (BOTNOI Chat & Console Baseline)

### 1.1 List Conversations (Polling + Version Check)
- **Endpoint:** `GET /api/projects/:projectId/conversations?version=<string>`
- **Auth / Tenant:** `Authorization: Bearer <JWT>` (`authRequired`) + `findOwnedProject(projectId, req.user.id)` → `404` if not owner.
- **Request:** Optional query `version`.
- **Response (`200 OK` — unchanged):**
  ```json
  { "success": true, "changed": false, "version": "<msgMax>-<msgCount>-<tktMax>-<tktCount>-<pendMax>-<pendCount>" }
  ```
- **Response (`200 OK` — changed):**
  ```json
  {
    "success": true,
    "changed": true,
    "version": "...",
    "data": [
      {
        "id": "src-<sha256-16hex> | <ticketId>",
        "trackingCode": "CC-YYYYMMDD-XXXX | null",
        "customerName": "string",
        "brand": "string | null",
        "symptom": "string",
        "extraFields": {},
        "createdAt": "ISO-8601",
        "updatedAt": "ISO-8601",
        "pending": true,
        "lastActivityAt": "ISO-8601",
        "messages": [
          { "id": "string", "text": "string", "sender": "CUSTOMER|BOT|STAFF", "fromStaff": false, "createdAt": "ISO-8601" }
        ]
      }
    ]
  }
  ```
- **Pagination & Ordering:** Fixed limits (`CONVERSATION_TICKET_LIMIT=30`, `CONVERSATION_MESSAGE_LIMIT=200`, `CONVERSATION_PENDING_LIMIT=500`). Threads sorted by `lastActivityAt DESC`; messages inside each thread sorted `createdAt ASC`. No cursor/page pagination.
- **Privacy Guarantee:** Pending threads hash `sourceId` (`src-<16hex>`) so raw LINE User IDs are not sent to the browser.
- **Frontend Consumer:** `client/src/console/consoleApi.ts` (`fetchProjectConversationsApi`) → `ConversationsTab.tsx` (polls every 5s when tab is visible).

### 1.2 Send Admin Reply (Legacy BOTNOI Path)
- **Endpoint:** `POST /api/botnoi/projects/:projectId/reply`
- **Auth / Tenant:** `authRequired` + `Project.ownerId === req.user.id` + `Ticket.projectId === projectId`.
- **Request Body:** `{ "ticketId": "string", "text": "string (1..1000)" }`
- **Responses:**
  - `200 OK`: `{ "success": true, "data": Message }`
  - `400`: Invalid `ticketId`/`text` or project has no `botnoiBotId`
  - `401`: Unauthenticated
  - `404`: Project not owned or ticket has no `botnoiSourceId`
  - `503`: Missing project Botnoi token and server `BOTNOI_CHANNEL_ACCESS_TOKEN`
- **Frontend Consumer:** `sendProjectTicketReplyApi` in `consoleApi.ts` (disabled when `activeThread.pending === true`).

### 1.3 Receive BOTNOI Chat Events (Legacy)
- **Endpoint:** `POST /api/botnoi/events` (rate-limited separately: 120 req/min)
- **Auth:** `?projectId=...&sig=<hmac32>` OR `BOTNOI_EVENT_TOKEN` (`?token=...` or `x-botnoi-event-token`).
- **Response (`200 OK`):** `{ "success": true, "stored": "ticket|buffer", "count": number, "reviewSaved": boolean }` or `{ "success": true, "ignored": "unsupported_source|no_messages|unknown_bot" }`.

---

## 2. LINE Native Contract Status (WP1–WP3)

| Capability | Endpoint & Method | Status on `main` | Status on `origin/feat/line-native-chat-webhook` | Auth / Security | Notes |
| --- | --- | --- | --- | --- | --- |
| Configure LINE Channel | `PUT /api/projects/:projectId/line-channel` | **NOT IMPLEMENTED** | **IMPLEMENTED (UNMERGED)** | `authRequired` + `ownerId` | Body: `{ channelId, channelSecret, accessToken }`. Encrypts secret/token with AES-256-GCM. Returns `{ id, projectId, channelId, enabled, webhookPath, credentialsStoredEncrypted: true }`. Never returns secrets. |
| Get LINE Channel Status | `GET /api/projects/:projectId/line-channel` | **NOT IMPLEMENTED** | **NOT IMPLEMENTED** | — | Needed by WP3 UI to display connection status & webhook URL without exposing secrets. |
| Disable / Rotate LINE Channel | `PATCH / DELETE /api/projects/:projectId/line-channel/:channelId` | **NOT IMPLEMENTED** | **NOT IMPLEMENTED** | — | Needed for controlled cutover/rollback and credential rotation. |
| LINE Webhook Receiver | `POST /api/line/webhook/:channelId` | **NOT IMPLEMENTED** | **IMPLEMENTED (UNMERGED)** | `X-Line-Signature` (HMAC-SHA256 over raw body) | Uses `express.raw({ type: "application/json", limit: "1mb" })`. `401` on invalid signature, `404` on unknown/disabled channel, `400` on non-raw body, `200` with `{ success, processed, duplicates, ignored }`. |
| List LINE Native Conversations | `GET /api/projects/:projectId/line/conversations` *(or unified `/conversations`)* | **NOT IMPLEMENTED** | **NOT IMPLEMENTED** | — | WP2 persists `LineConversation` & `LineMessage`, but exposes **no GET endpoint** to read them. |
| List LINE Native Messages | `GET /api/projects/:projectId/line/conversations/:conversationId/messages` | **NOT IMPLEMENTED** | **NOT IMPLEMENTED** | — | No paginated message history endpoint exists yet. |
| Send Admin Reply (LINE Native) | `POST /api/projects/:projectId/line/messages` | **NOT IMPLEMENTED** | **PARTIAL (UNMERGED)** | `authRequired` + `ownerId` | Currently requires `{ lineUserId, text }` (1..5000 chars) and queries `prisma.lineChannel.findFirst({ where: { projectId, enabled: true } })`. Returns `200 { success, data: { conversationId, sentAt } }`, `429`, `502`, `504`. |
| Frontend Channel Settings UI | UI in Console (`SetupGuideTab` / Settings) | **NOT IMPLEMENTED** | **NOT IMPLEMENTED** | — | Owned by WP3. |
| Frontend LINE Customer Chat & Reply UI | UI in `ConversationsTab.tsx` or dedicated component | **NOT IMPLEMENTED** | **NOT IMPLEMENTED** | — | Owned by WP3. |

---

## 3. Contract Gaps & Owning Work Packages

| Gap ID | Gap Description | Risk / Impact | Owning WP | Required Resolution |
| --- | --- | --- | --- | --- |
| **GAP-01** | **No GET API for LINE Conversations or Messages** (`LineConversation` and `LineMessage` cannot be read by Frontend). | **Blocker** — WP3 cannot render LINE Native chat history or conversation list. | **WP2** | Implement paginated `GET /api/projects/:projectId/line/conversations` and `GET /api/projects/:projectId/line/conversations/:conversationId/messages` (or unify with `/conversations` with explicit `provider: "LINE_NATIVE" \| "BOTNOI"`). |
| **GAP-02** | **Outbound Reply uses raw `lineUserId` + `findFirst(channel)` instead of `conversationId`.** | **High (Security & Multi-OA)** — Exposes raw LINE User IDs to browser; if a Project has >1 LINE OA, `findFirst` can send through the wrong channel. | **WP2** | Accept `conversationId` (e.g., `POST /api/projects/:projectId/line/conversations/:conversationId/messages`), verify `conversation.channel.project.ownerId === req.user.id`, and resolve `channel` + `lineUserId` server-side. |
| **GAP-03** | **No `GET /api/projects/:projectId/line-channel` (and enable/disable toggle).** | **Medium** — UI cannot show current LINE OA connection state or disable a channel cleanly during rollback. | **WP1 / WP2** | Add read-only metadata endpoint (never returning `channelSecret` or `accessToken`) and enable/disable endpoint. |
| **GAP-04** | **`/api/line/webhook` mounted AFTER global `apiLimiter` (300 req / 15 min per IP) in `server/src/index.ts`.** | **High (Reliability)** — LINE Platform webhooks arrive from shared egress IPs; high traffic across tenants can trigger `429` and drop/delay webhooks. | **WP2** | Mount `app.use("/api/line/webhook", lineWebhookRouter)` **before** `app.use("/api", apiLimiter)` with a dedicated webhook limiter (matching `/api/botnoi` pattern). |
| **GAP-05** | **Outbound delivery status & LINE `sentMessageId` not persisted.** | **Medium (Observability & UI Truthfulness)** — `LineMessage` has no `status` (`ACCEPTED`/`FAILED`) or `retryKey`; if DB write fails after LINE push returns 200, message is lost from DB. | **WP2** | Persist `status` (`ACCEPTED` / `FAILED`), capture `sentMessages[0].id` when returned by LINE API, and return distinct error/status semantics so UI distinguishes API acceptance vs delivery. |
| **GAP-06** | **No Pagination contract on existing `GET /api/projects/:projectId/conversations`.** | **Medium** — Hard caps (`30` tickets / `200` messages) truncate history silently. | **WP2 + WP3** | Define cursor/page pagination (`cursor`, `limit`, `hasMore`) for LINE Native conversation list and message history. |
| **GAP-07** | **Literal `\n` characters in `server/.env.example` on WP2 branch.** | **Low (Config Error)** — `LINE_CREDENTIALS_ENCRYPTION_KEY` is commented out on the same line, causing startup/encryption failures if copied as-is. | **WP1 / WP2** | Fix newline formatting in `server/.env.example`. |
| **GAP-08** | **Frontend Loading / Empty / Error / Reply Status States for LINE Native not implemented.** | **Blocker** — No WP3 code exists yet. | **WP3** | Implement UI states in `client/src/console/` without mock data in production paths; never show "Sent" on network/API failure. |

---

## 4. UI State Contract (Required for WP3)

When WP3 connects to WP2 APIs, Frontend must enforce:
1. **Loading State:** Skeleton/spinner while fetching conversations or messages; disable duplicate submit while `sendingReply === true`.
2. **Empty State:** Explicit empty view when `conversations.length === 0` or `messages.length === 0` (no fallback to `MOCK_THREADS` for real non-demo projects).
3. **Error State:** Display server error message via `getApiErrorMessage()`; on outbound send failure (`400`, `401`, `403`, `404`, `429`, `502`, `504`, network error), keep draft text in input box and show failed state — **never** render as "Sent".
4. **Secret Isolation:** `channelSecret` and `accessToken` must be write-only inputs (never persisted in `localStorage`/`sessionStorage`, never logged to `console`, never bundled).
