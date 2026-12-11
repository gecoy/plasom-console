import { test } from "node:test";
import assert from "node:assert/strict";
import { getProjectConversations } from "../src/controllers/project.controller";
import { sendBotnoiProjectReply } from "../src/controllers/botnoi.controller";
import { createVoicebotCallToken } from "../src/controllers/ticket.controller";
import { mockRes, stubPrisma } from "./helpers";

function nextSpy() {
  const calls: unknown[] = [];
  const fn = (err?: unknown) => calls.push(err);
  return Object.assign(fn, { calls });
}

test("WP4 Multi-Tenant [SEC-01]: Owner A ไม่สามารถอ่าน Conversations ของ Project B ได้ (404)", async () => {
  let queriedWhere: any;
  const restore = stubPrisma({
    project: {
      findFirst: async ({ where }: any) => {
        queriedWhere = where;
        return null;
      },
    },
  });
  try {
    const res = mockRes();
    const next = nextSpy();
    await getProjectConversations(
      { user: { id: "owner-a" }, params: { projectId: "project-b" }, query: {} } as any,
      res,
      next as any
    );

    assert.deepEqual(next.calls, []);
    assert.equal(res.statusCode, 404);
    assert.equal(res.body.success, false);
    assert.deepEqual(queriedWhere, { id: "project-b", ownerId: "owner-a" });
  } finally {
    restore();
  }
});

test("WP4 Privacy [SEC-07]: getProjectConversations ต้อง hash sourceId ไม่ส่ง LINE User ID ดิบออกไปยัง Client", async () => {
  const rawLineUserId = "U1234567890abcdef1234567890abcdef";
  const now = new Date("2026-12-11T04:00:00.000Z");
  const restore = stubPrisma({
    project: { findFirst: async () => ({ id: "project-a" }) },
    message: { aggregate: async () => ({ _max: { createdAt: null }, _count: { _all: 0 } }) },
    ticket: {
      aggregate: async () => ({ _max: { updatedAt: null }, _count: { _all: 0 } }),
      findMany: async () => [],
    },
    botnoiChatEvent: {
      aggregate: async () => ({ _max: { createdAt: now }, _count: { _all: 1 } }),
      findMany: async () => [
        {
          id: "evt-1",
          sourceId: rawLineUserId,
          sender: "CUSTOMER",
          text: "สอบถามซ่อมแอร์ครับ",
          customerName: "ลูกค้าทดสอบ",
          sentAt: now,
        },
      ],
    },
  });
  try {
    const res = mockRes();
    const next = nextSpy();
    await getProjectConversations(
      { user: { id: "owner-a" }, params: { projectId: "project-a" }, query: {} } as any,
      res,
      next as any
    );

    assert.deepEqual(next.calls, []);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.changed, true);
    assert.equal(res.body.data.length, 1);
    assert.match(res.body.data[0].id, /^src-[a-f0-9]{16}$/);
    assert.equal(JSON.stringify(res.body).includes(rawLineUserId), false);
  } finally {
    restore();
  }
});

test("WP4 Multi-Tenant [SEC-03]: Owner A ไม่สามารถส่ง Admin Reply ในนาม Project B ได้", async () => {
  const prevToken = process.env.BOTNOI_CHANNEL_ACCESS_TOKEN;
  process.env.BOTNOI_CHANNEL_ACCESS_TOKEN = "test-botnoi-token-only";
  const origFetch = globalThis.fetch;
  let fetchCalled = false;
  globalThis.fetch = (async () => {
    fetchCalled = true;
    return new Response("{}", { status: 200 });
  }) as typeof fetch;

  const restore = stubPrisma({
    project: { findFirst: async () => null },
  });
  try {
    const res = mockRes();
    const next = nextSpy();
    await sendBotnoiProjectReply(
      {
        user: { id: "owner-a" },
        params: { projectId: "project-b" },
        body: { ticketId: "ticket-b1", text: "ทดสอบข้ามสิทธิ์" },
      } as any,
      res,
      next as any
    );

    assert.deepEqual(next.calls, []);
    assert.equal(res.statusCode, 404);
    assert.equal(res.body.success, false);
    assert.equal(fetchCalled, false);
  } finally {
    restore();
    globalThis.fetch = origFetch;
    if (prevToken === undefined) delete process.env.BOTNOI_CHANNEL_ACCESS_TOKEN;
    else process.env.BOTNOI_CHANNEL_ACCESS_TOKEN = prevToken;
  }
});

test("WP4 Regression [REG-02]: BOTNOI Voicebot createVoicebotCallToken ทำงานตามปกติและไม่รั่วไหล access token", async () => {
  const prevToken = process.env.BOTNOI_VOICEBOT_ACCESS_TOKEN;
  const prevAgent = process.env.BOTNOI_VOICEBOT_AGENT_ID;
  const prevUrl = process.env.BOTNOI_VOICEBOT_MINT_URL;
  const prevWs = process.env.BOTNOI_VOICEBOT_WS_URL;
  const origFetch = globalThis.fetch;

  try {
    delete process.env.BOTNOI_VOICEBOT_ACCESS_TOKEN;
    const resMissing = mockRes();
    const nextMissing = nextSpy();
    await createVoicebotCallToken({} as any, resMissing, nextMissing as any);
    assert.deepEqual(nextMissing.calls, []);
    assert.equal(resMissing.statusCode, 500);
    assert.equal(resMissing.body.success, false);

    const fakeSecretToken = "test-voicebot-secret-must-not-leak";
    process.env.BOTNOI_VOICEBOT_ACCESS_TOKEN = fakeSecretToken;
    process.env.BOTNOI_VOICEBOT_AGENT_ID = "agt_test_001";
    process.env.BOTNOI_VOICEBOT_MINT_URL = "https://example.test/call/tokens";
    process.env.BOTNOI_VOICEBOT_WS_URL = "wss://example.test/v1/call";

    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ ephemeral_token: "eph_test_token_123" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })) as typeof fetch;

    const resOk = mockRes();
    const nextOk = nextSpy();
    await createVoicebotCallToken({} as any, resOk, nextOk as any);
    assert.deepEqual(nextOk.calls, []);
    assert.equal(resOk.statusCode, 200);
    assert.equal(resOk.body.success, true);
    assert.equal(resOk.body.data.ephemeralToken, "eph_test_token_123");
    assert.equal(resOk.body.data.wsUrl, "wss://example.test/v1/call");
    assert.equal(JSON.stringify(resOk.body).includes(fakeSecretToken), false);
  } finally {
    globalThis.fetch = origFetch;
    if (prevToken === undefined) delete process.env.BOTNOI_VOICEBOT_ACCESS_TOKEN;
    else process.env.BOTNOI_VOICEBOT_ACCESS_TOKEN = prevToken;
    if (prevAgent === undefined) delete process.env.BOTNOI_VOICEBOT_AGENT_ID;
    else process.env.BOTNOI_VOICEBOT_AGENT_ID = prevAgent;
    if (prevUrl === undefined) delete process.env.BOTNOI_VOICEBOT_MINT_URL;
    else process.env.BOTNOI_VOICEBOT_MINT_URL = prevUrl;
    if (prevWs === undefined) delete process.env.BOTNOI_VOICEBOT_WS_URL;
    else process.env.BOTNOI_VOICEBOT_WS_URL = prevWs;
  }
});
