# WP4 — Cutover Readiness Report

- **Project:** Plasom Console (`gecoy/plasom-console`)
- **Audit Branch:** `feat/line-native-chat-integration-qa` (from `main` @ `585fd8d`)
- **Date:** 2026-12-11
- **Overall Cutover Decision:** **NOT READY / BLOCKED**

> **Executive Summary:** Production cutover to LINE Native Customer Chat **MUST NOT PROCEED** at this stage. WP2 (`origin/feat/line-native-chat-webhook`) is unmerged and has critical contract/security gaps (missing GET APIs, multi-OA channel resolution bug, webhook rate-limit placement), WP3 (Frontend LINE Native Customer Chat & Admin Reply UI) is **NOT FOUND**, and `client` production `vite build` currently fails on `main` due to a pre-existing `@fontsource/prompt/300.css` import error.

---

## 1. Cutover Readiness Matrix (14 Areas)

| # | Readiness Area | Status | Rationale / Evidence |
| --- | --- | --- | --- |
| 1 | **Backend Readiness** | **NOT READY** | WP2 is unmerged on `origin/feat/line-native-chat-webhook`; missing GET conversation/message endpoints (GAP-01) and `conversationId`-scoped outbound reply (GAP-02). |
| 2 | **Frontend Readiness** | **NOT READY** | WP3 is **NOT FOUND**. `ConversationsTab.tsx` only supports BOTNOI chat. Additionally, `client` `vite build` fails on `main` (`@fontsource/prompt/300.css`). |
| 3 | **Database Readiness** | **BLOCKED** | Additive WP2 Prisma migration exists on `origin/feat/line-native-chat-webhook`, not on `main`, and has not been deployed/verified against a staging DB. |
| 4 | **LINE Channel Readiness** | **BLOCKED** | No test LINE OA provisioned; no `GET /api/projects/:projectId/line-channel` status/disable API (GAP-03); `server/.env.example` has broken `\n` formatting (GAP-07). |
| 5 | **Webhook Readiness** | **NOT READY** | WP2 webhook handler exists on remote branch, but `/api/line/webhook` is mounted *after* global `apiLimiter` (GAP-04), risking `429` drops from LINE shared IPs. |
| 6 | **Authentication / Authorization** | **NEEDS MANUAL VERIFICATION** | `authRequired` + `ownerId` checks exist on `main` and WP2 branch; needs E2E verification once WP1–WP3 merge. |
| 7 | **Multi-Tenant Security** | **NOT READY** | Baseline `main` tenant isolation verified (`PASS`), but WP2 `sendLineTextMessage` uses `findFirst` by `projectId` (unsafe for multi-OA projects) and requires raw `lineUserId` from client (GAP-02). |
| 8 | **Inbound Message** | **BLOCKED** | E2E blocked by unmerged WP2, missing GET API (GAP-01), missing WP3 UI, and unprovisioned test LINE OA. |
| 9 | **Outbound Message** | **BLOCKED** | E2E blocked by GAP-02, GAP-05 (no outbound status/sentMessageId persistence), and missing WP3 UI. |
| 10 | **Reliability** | **BLOCKED** | WP2 has idempotency primitives (`LineWebhookEvent`, `X-Line-Retry-Key`), but E2E reliability/retry/timeout/refresh tests cannot run until WP2+WP3 merge and GAP-04/GAP-05 are fixed. |
| 11 | **Regression (BOTNOI Chat & Voicebot)** | **READY (Automated) / NEEDS MANUAL VERIFICATION (Live UI)** | All 98 baseline server tests + new WP4 regression tests + 27 client tests pass. BOTNOI Voicebot (`createVoicebotCallToken`, `BotnoiVoiceClient`) is completely isolated and unaffected. Live staging walkthrough still required. |
| 12 | **Migration Assessment** | **READY (Documented) / BLOCKED (Execution)** | Assessment and data mapping completed (`04-migration-cutover-and-rollback-plan.md`); BOTNOI external historical export format & pilot DB inventory still need Ops verification prior to cutover. |
| 13 | **Backup Procedure** | **READY (Documented)** | Pre-cutover DB snapshot and BOTNOI webhook URL recording steps defined; requires Ops execution before cutover. |
| 14 | **Rollback Plan** | **READY (Documented) / NEEDS MANUAL VERIFICATION** | 10-step non-destructive rollback plan and triggers defined; requires dry-run on staging before production cutover. |

---

## 2. Known Issues

| Issue ID | Severity | Location | Description |
| --- | --- | --- | --- |
| **KI-01** | **Critical (Blocker)** | `origin/feat/line-native-chat-webhook` (`line.controller.ts`) | **No read APIs** for `LineConversation` / `LineMessage` (`GAP-01`). Frontend cannot display LINE Native chats. |
| **KI-02** | **High (Security / Multi-OA)** | `origin/feat/line-native-chat-webhook` (`line.controller.ts:195-219`) | `sendLineTextMessage` takes raw `lineUserId` from request body and picks `lineChannel.findFirst({ where: { projectId, enabled: true } })`, which breaks multi-OA projects and leaks raw LINE User IDs to the client (`GAP-02`). |
| **KI-03** | **High (Reliability)** | `origin/feat/line-native-chat-webhook` (`server/src/index.ts:85`) | `app.use("/api/line/webhook", lineWebhookRouter)` is mounted **after** `app.use("/api", apiLimiter)` (300 req / 15 min per IP), risking webhook `429` drops from LINE Platform shared IPs (`GAP-04`). |
| **KI-04** | **High (Build Failure on `main`)** | `client/src/main.tsx` (`main` @ `585fd8d`) | `npm run build --workspace=client` fails during `vite build`: `Rolldown failed to resolve import "@fontsource/prompt/300.css"`. Pre-existing issue on `main` (outside WP4 scope; must be fixed before deploying client). |
| **KI-05** | **Medium (Observability)** | `origin/feat/line-native-chat-webhook` (`line.controller.ts:245-278`) | Outbound `LineMessage` does not store `status` (`ACCEPTED`/`FAILED`), LINE `sentMessages[0].id`, or `BOT` vs `STAFF` sender role (`GAP-05`). |
| **KI-06** | **Medium (Functional)** | Migration / Cutover | Switching a LINE OA Webhook URL from BOTNOI to Plasom LINE Native stops BOTNOI from receiving LINE OA webhooks (disabling BOTNOI AI auto-reply/ticket-creation on that OA). Product/Ops must confirm transition plan for AI auto-reply before switching any live OA. |
| **KI-07** | **Low (Config)** | `origin/feat/line-native-chat-webhook` (`server/.env.example`) | Literal `\n` characters placed on a single comment line instead of actual newlines (`GAP-07`). |

---

## 3. Blocked Items & Unblock Checklist

To resume WP4 Phase D–F (Full E2E Integration, Multi-Tenant, and Reliability Testing):
1. **WP1 / WP2 owners:** Resolve `GAP-01` through `GAP-07` on `feat/line-native-chat-webhook` and merge into `main` (or shared integration branch).
2. **WP3 owner:** Implement LINE Channel Settings UI and LINE Native Customer Chat / Admin Reply UI (`GAP-08`) and merge into `main`.
3. **Client maintainer:** Fix `@fontsource/prompt/300.css` Vite build error on `main` (`KI-04`).
4. **Ops / QA:** Provision staging PostgreSQL DB, test `LINE_CREDENTIALS_ENCRYPTION_KEY`, and 1–2 non-production LINE Developers Messaging API test channels + test LINE user accounts.

---

## 4. WP4 Acceptance Criteria Checklist

- [x] ตรวจสอบ Repository Structure จริงแล้ว (`01-architecture-and-dependency-audit.md`)
- [x] ตรวจสอบ Branch และ Commit ของ WP1–WP3 แล้ว (`01-architecture-and-dependency-audit.md`)
- [x] จัดทำ Dependency Status พร้อมหลักฐานแล้ว (`01-architecture-and-dependency-audit.md`)
- [x] จัดทำ Architecture Audit Report แล้ว (`01-architecture-and-dependency-audit.md`)
- [x] จัดทำ Integration Contract แล้ว (`02-integration-contract.md`)
- [x] จัดทำ Test Plan แล้ว (`03-integration-test-plan-and-results.md`)
- [ ] **BLOCKED** — ตรวจสอบ LINE Webhook เมื่อ Implementation พร้อม (รอ WP2 merge + แก้ GAP-04)
- [ ] **BLOCKED** — ตรวจสอบ Signature Verification เมื่อ Implementation พร้อม (รอ WP2 merge)
- [ ] **BLOCKED** — ตรวจสอบ Customer / Conversation Mapping (รอ WP2 merge + GAP-01)
- [ ] **BLOCKED** — ตรวจสอบ Message Persistence (รอ WP2 merge + GAP-05)
- [ ] **BLOCKED** — ตรวจสอบ Admin Reply เมื่อ Implementation พร้อม (รอ WP2 GAP-02 + WP3)
- [x] ตรวจสอบ Multi-Tenant Isolation แล้ว *(Baseline `main` PASS via automated test; LINE Native E2E **BLOCKED**)*
- [ ] **BLOCKED** — ตรวจสอบ Reliability (รอ WP2 + WP3 merge)
- [x] ตรวจสอบ Regression ของระบบเดิมแล้ว *(Automated PASS; Live UI Manual Walkthrough `NOT TESTED`)*
- [x] BOTNOI Voicebot ไม่ได้รับผลกระทบ *(Automated regression test PASS + code isolation verified)*
- [x] จัดทำ Migration Assessment แล้ว (`04-migration-cutover-and-rollback-plan.md`)
- [x] จัดทำ Migration Execution Plan แล้ว (`04-migration-cutover-and-rollback-plan.md`)
- [x] จัดทำ Rollback Plan แล้ว (`04-migration-cutover-and-rollback-plan.md`)
- [x] จัดทำ Cutover Readiness Report แล้ว (`05-cutover-readiness-report.md`)
