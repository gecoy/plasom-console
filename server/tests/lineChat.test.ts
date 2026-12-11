import { test } from "node:test";
import assert from "node:assert/strict";
import { ZodError } from "zod";
import {
  LineChannelStatus,
  LineConversationStatus,
  LineConversationType,
  LineMessageDeliveryStatus,
  LineMessageDirection,
  LineMessageType,
} from "@prisma/client";
import {
  LineChatNotFoundError,
  createMessageAndSyncConversation,
  findOrCreateConversation,
  listChannels,
  listConversations,
  listMessages,
  updateMessageDeliveryStatus,
  upsertCustomer,
} from "../src/repositories/lineChat.repository";
import {
  getProjectLineChannels,
  getProjectLineConversationById,
  getProjectLineConversationMessages,
  getProjectLineConversations,
} from "../src/controllers/lineChat.controller";
import {
  decodeConversationCursor,
  encodeConversationCursor,
  encodeMessageCursor,
} from "../src/validations/lineChat.validation";
import { mockRes, stubPrisma } from "./helpers";

function nextSpy() {
  const calls: unknown[] = [];
  const fn = (err?: unknown) => calls.push(err);
  return Object.assign(fn, { calls });
}

// ===========================
// 1. Safe Channel Projection & No Secret Leakage
// ===========================

test("listChannels: คืนเฉพาะ safe metadata และ hasCredentials โดยไม่คืน encrypted secrets", async () => {
  const now = new Date("2026-12-11T07:00:00.000Z");
  let capturedWhere: any;
  const restore = stubPrisma({
    lineChannel: {
      findMany: async ({ where }: any) => {
        capturedWhere = where;
        return [
          {
            id: "ch1",
            projectId: "p1",
            name: "LINE OA หลัก",
            lineChannelId: "2001234567",
            lineDestination: "Udest1",
            status: LineChannelStatus.ACTIVE,
            channelSecretEnc: "iv:tag:secret",
            channelAccessTokenEnc: "iv:tag:token",
            createdAt: now,
            updatedAt: now,
          },
          {
            id: "ch2",
            projectId: "p1",
            name: "LINE OA สำรอง",
            lineChannelId: "2009999999",
            lineDestination: null,
            status: LineChannelStatus.INACTIVE,
            channelSecretEnc: null,
            channelAccessTokenEnc: null,
            createdAt: now,
            updatedAt: now,
          },
        ];
      },
    },
  });

  try {
    const channels = await listChannels("p1");
    assert.deepEqual(capturedWhere, { projectId: "p1" });
    assert.equal(channels.length, 2);
    assert.equal(channels[0].hasCredentials, true);
    assert.equal(channels[1].hasCredentials, false);
    assert.equal("channelSecretEnc" in channels[0], false);
    assert.equal("channelAccessTokenEnc" in channels[0], false);
  } finally {
    restore();
  }
});

// ===========================
// 2. Customer & Conversation Creation + Cross-Tenant channelId Guard
// ===========================

test("upsertCustomer: บันทึกลูกค้าภายใต้ projectId + channelId + lineUserId", async () => {
  let upsertArgs: any;
  const restore = stubPrisma({
    lineChannel: {
      findFirst: async ({ where }: any) =>
        where.id === "ch1" && where.projectId === "p1" ? { id: "ch1" } : null,
    },
    lineCustomer: {
      upsert: async (args: any) => {
        upsertArgs = args;
        return {
          id: "cust1",
          projectId: "p1",
          channelId: "ch1",
          lineUserId: "Uabc123",
          displayName: "สมชาย",
          pictureUrl: null,
        };
      },
    },
  });

  try {
    const customer = await upsertCustomer({
      projectId: "p1",
      channelId: "ch1",
      lineUserId: "Uabc123",
      displayName: "สมชาย",
    });
    assert.equal(customer.id, "cust1");
    assert.deepEqual(upsertArgs.where, {
      projectId_channelId_lineUserId: {
        projectId: "p1",
        channelId: "ch1",
        lineUserId: "Uabc123",
      },
    });
  } finally {
    restore();
  }
});

test("upsertCustomer: ปฏิเสธ channelId ที่ไม่ได้อยู่ภายใต้ projectId เดียวกัน (cross-tenant)", async () => {
  const restore = stubPrisma({
    lineChannel: {
      findFirst: async () => null,
    },
  });

  try {
    await assert.rejects(
      () =>
        upsertCustomer({
          projectId: "p1",
          channelId: "ch_of_p2",
          lineUserId: "Uabc123",
        }),
      (err: unknown) => err instanceof LineChatNotFoundError && err.statusCode === 404
    );
  } finally {
    restore();
  }
});

test("findOrCreateConversation: สร้าง/คืนห้องแชท CUSTOMER_1TO1 และตรวจ channelId + customerId ภายใต้ tenant", async () => {
  let upsertArgs: any;
  const restore = stubPrisma({
    lineChannel: {
      findFirst: async ({ where }: any) =>
        where.id === "ch1" && where.projectId === "p1" ? { id: "ch1" } : null,
    },
    lineCustomer: {
      findFirst: async ({ where }: any) =>
        where.id === "cust1" && where.projectId === "p1" && where.channelId === "ch1"
          ? { id: "cust1" }
          : null,
    },
    lineConversation: {
      upsert: async (args: any) => {
        upsertArgs = args;
        return {
          id: "conv1",
          projectId: "p1",
          channelId: "ch1",
          customerId: "cust1",
          conversationType: LineConversationType.CUSTOMER_1TO1,
          status: LineConversationStatus.OPEN,
        };
      },
    },
  });

  try {
    const conv = await findOrCreateConversation({
      projectId: "p1",
      channelId: "ch1",
      customerId: "cust1",
    });
    assert.equal(conv.id, "conv1");
    assert.equal(upsertArgs.create.conversationType, LineConversationType.CUSTOMER_1TO1);
    assert.deepEqual(upsertArgs.where, {
      projectId_channelId_customerId: {
        projectId: "p1",
        channelId: "ch1",
        customerId: "cust1",
      },
    });
  } finally {
    restore();
  }
});

// ===========================
// 3. Message Creation, Duplicate Idempotency (P2002) & Out-of-order Protection
// ===========================

test("createMessageAndSyncConversation: บันทึกข้อความ inbound ใหม่ อัปเดต lastMessage และบวก unreadCount 1", async () => {
  const sentAt = new Date("2026-12-11T08:00:00.000Z");
  let convUpdateData: any;
  const restore = stubPrisma({
    $transaction: async (fn: any) =>
      fn({
        lineChannel: {
          findFirst: async () => ({ id: "ch1" }),
        },
        lineConversation: {
          findFirst: async () => ({ id: "conv1", lastMessageAt: null }),
          update: async ({ data }: any) => {
            convUpdateData = data;
            return {};
          },
        },
        lineMessage: {
          findFirst: async () => null,
          create: async ({ data }: any) => ({
            id: "msg1",
            ...data,
            createdAt: sentAt,
          }),
        },
      }),
  });

  try {
    const res = await createMessageAndSyncConversation({
      projectId: "p1",
      channelId: "ch1",
      conversationId: "conv1",
      direction: LineMessageDirection.INBOUND,
      messageType: LineMessageType.TEXT,
      text: "สอบถามล้างแอร์ครับ",
      lineMessageId: "line-mid-1",
      lineWebhookEventId: "line-evt-1",
      sentAt,
    });

    assert.equal(res.duplicate, false);
    assert.equal(res.message.id, "msg1");
    assert.equal(res.message.deliveryStatus, LineMessageDeliveryStatus.RECEIVED);
    assert.equal(convUpdateData.lastMessageId, "msg1");
    assert.equal(convUpdateData.lastMessageText, "สอบถามล้างแอร์ครับ");
    assert.deepEqual(convUpdateData.lastMessageAt, sentAt);
    assert.deepEqual(convUpdateData.unreadCount, { increment: 1 });
  } finally {
    restore();
  }
});

test("createMessageAndSyncConversation: ชน duplicate (P2002) คืน duplicate:true และไม่บวก unreadCount ซ้ำ", async () => {
  const existingMsg = {
    id: "msg-existing",
    projectId: "p1",
    channelId: "ch1",
    conversationId: "conv1",
    direction: LineMessageDirection.INBOUND,
    messageType: LineMessageType.TEXT,
    text: "ข้อความเดิม",
    lineMessageId: "line-mid-dup",
    lineWebhookEventId: "line-evt-dup",
    deliveryStatus: LineMessageDeliveryStatus.RECEIVED,
    sentAt: new Date("2026-12-11T08:00:00.000Z"),
  };

  let convUpdateCalled = false;
  const restore = stubPrisma({
    $transaction: async (fn: any) =>
      fn({
        lineChannel: {
          findFirst: async () => ({ id: "ch1" }),
        },
        lineConversation: {
          findFirst: async () => ({ id: "conv1", lastMessageAt: existingMsg.sentAt }),
          update: async () => {
            convUpdateCalled = true;
            return {};
          },
        },
        lineMessage: {
          findFirst: async () => null, // จำลอง concurrent race ที่หลุด pre-check
          create: async () => {
            const p2002 = Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
            throw p2002;
          },
        },
      }),
    lineMessage: {
      findFirst: async () => existingMsg,
    },
  });

  try {
    const res = await createMessageAndSyncConversation({
      projectId: "p1",
      channelId: "ch1",
      conversationId: "conv1",
      direction: LineMessageDirection.INBOUND,
      messageType: LineMessageType.TEXT,
      text: "ข้อความเดิม",
      lineMessageId: "line-mid-dup",
      lineWebhookEventId: "line-evt-dup",
      sentAt: new Date("2026-12-11T08:00:00.000Z"),
    });

    assert.equal(res.duplicate, true);
    assert.equal(res.message.id, "msg-existing");
    assert.equal(convUpdateCalled, false);
  } finally {
    restore();
  }
});

test("createMessageAndSyncConversation: ข้อความมาผิดลำดับ (sentAt เก่ากว่า) ไม่ทำให้ lastMessage ย้อนกลับผิดพลาด", async () => {
  const newerAt = new Date("2026-12-11T09:00:00.000Z");
  const olderAt = new Date("2026-12-11T08:30:00.000Z");
  let convUpdateData: any;

  const restore = stubPrisma({
    $transaction: async (fn: any) =>
      fn({
        lineChannel: {
          findFirst: async () => ({ id: "ch1" }),
        },
        lineConversation: {
          findFirst: async () => ({ id: "conv1", lastMessageAt: newerAt }),
          update: async ({ data }: any) => {
            convUpdateData = data;
            return {};
          },
        },
        lineMessage: {
          findFirst: async () => null,
          create: async ({ data }: any) => ({ id: "msg-old", ...data }),
        },
      }),
  });

  try {
    const res = await createMessageAndSyncConversation({
      projectId: "p1",
      channelId: "ch1",
      conversationId: "conv1",
      direction: LineMessageDirection.INBOUND,
      messageType: LineMessageType.TEXT,
      text: "ข้อความที่มาช้า",
      lineMessageId: "line-mid-old",
      sentAt: olderAt,
    });

    assert.equal(res.duplicate, false);
    assert.equal(convUpdateData.lastMessageId, undefined);
    assert.equal(convUpdateData.lastMessageText, undefined);
    assert.equal(convUpdateData.lastMessageAt, undefined);
    assert.deepEqual(convUpdateData.unreadCount, { increment: 1 });
  } finally {
    restore();
  }
});

test("updateMessageDeliveryStatus: ปฏิเสธเมื่อข้อความไม่ได้อยู่ภายใต้ projectId", async () => {
  const restore = stubPrisma({
    lineMessage: {
      findFirst: async () => null,
    },
  });

  try {
    await assert.rejects(
      () =>
        updateMessageDeliveryStatus({
          projectId: "p1",
          messageId: "msg_of_p2",
          deliveryStatus: LineMessageDeliveryStatus.SENT,
        }),
      (err: unknown) => err instanceof LineChatNotFoundError && err.statusCode === 404
    );
  } finally {
    restore();
  }
});

// ===========================
// 4. Cursor Pagination & Stable Ordering (รวม lastMessageAt = null และ before/after)
// ===========================

test("listConversations: รองรับ cursor เมื่อ lastMessageAt เป็น non-null และ null (NULLS LAST) ไม่หาย/ไม่ซ้ำ", async () => {
  const t1 = new Date("2026-12-11T10:00:00.000Z");
  const capturedQueries: any[] = [];

  const restore = stubPrisma({
    lineConversation: {
      findMany: async (args: any) => {
        capturedQueries.push(args);
        if (capturedQueries.length === 1) {
          // หน้าแรกส่งมา 3 แถว (limit = 2 → hasMore = true, nextCursor ชี้ไปที่ row ที่ 2 ที่ lastMessageAt = null)
          return [
            { id: "c2", lastMessageAt: t1 },
            { id: "c9", lastMessageAt: null },
            { id: "c4", lastMessageAt: null },
          ];
        }
        return [{ id: "c4", lastMessageAt: null }];
      },
    },
  });

  try {
    // 1) ใช้ non-null cursor: where ต้องรวม lastMessageAt: null ด้วย (เพราะ NULLS LAST ตามหลัง non-null เสมอ)
    const nonNullCursor = decodeConversationCursor(encodeConversationCursor(t1, "c3"))!;
    const page1 = await listConversations({
      projectId: "p1",
      cursor: nonNullCursor,
      limit: 2,
    });

    assert.equal(page1.data.length, 2);
    assert.equal(page1.pagination.hasMore, true);
    assert.ok(page1.pagination.nextCursor);
    assert.deepEqual(capturedQueries[0].orderBy, [
      { lastMessageAt: { sort: "desc", nulls: "last" } },
      { id: "desc" },
    ]);
    assert.deepEqual(capturedQueries[0].where.AND[1], {
      OR: [
        { lastMessageAt: { lt: t1 } },
        { lastMessageAt: t1, id: { lt: "c3" } },
        { lastMessageAt: null },
      ],
    });

    // 2) ใช้ null cursor จากหน้าแรก: where ต้องกรองเฉพาะ lastMessageAt = null และ id < "c9"
    const nullCursor = decodeConversationCursor(page1.pagination.nextCursor!)!;
    assert.deepEqual(nullCursor, { t: null, id: "c9" });

    const page2 = await listConversations({
      projectId: "p1",
      cursor: nullCursor,
      limit: 2,
    });

    assert.equal(page2.data.length, 1);
    assert.equal(page2.data[0].id, "c4");
    assert.equal(page2.pagination.hasMore, false);
    assert.equal(page2.pagination.nextCursor, null);
    assert.deepEqual(capturedQueries[1].where.AND[1], {
      lastMessageAt: null,
      id: { lt: "c9" },
    });
  } finally {
    restore();
  }
});

test("listMessages: โหมด before และ default คืนข้อความเรียง sentAt ASC, id ASC เสมอ และโหมด after ดึงข้อความใหม่กว่า", async () => {
  const t1 = new Date("2026-12-11T08:00:00.000Z");
  const t2 = new Date("2026-12-11T08:01:00.000Z");
  const t3 = new Date("2026-12-11T08:02:00.000Z");
  const queries: any[] = [];

  const restore = stubPrisma({
    lineConversation: {
      findFirst: async () => ({ id: "conv1" }),
    },
    lineMessage: {
      findMany: async (args: any) => {
        queries.push(args);
        if (queries.length === 1) {
          // โหมด before query DESC → mock คืนจากใหม่ไปเก่า (3 แถวสำหรับ limit 2)
          return [
            { id: "m3", sentAt: t3 },
            { id: "m2", sentAt: t2 },
            { id: "m1", sentAt: t1 },
          ];
        }
        // โหมด after query ASC
        return [
          { id: "m2", sentAt: t2 },
          { id: "m3", sentAt: t3 },
        ];
      },
    },
  });

  try {
    const beforeCursor = { t: "2026-12-11T08:05:00.000Z", id: "m9" };
    const olderPage = await listMessages({
      projectId: "p1",
      conversationId: "conv1",
      before: beforeCursor,
      limit: 2,
    });

    // ต้อง reverse กลับมาเป็น ASC: m2 แล้ว m3
    assert.deepEqual(
      olderPage.data.map((m) => m.id),
      ["m2", "m3"]
    );
    assert.equal(olderPage.pagination.hasMore, true);
    assert.ok(olderPage.pagination.nextBeforeCursor);
    assert.ok(olderPage.pagination.nextAfterCursor);
    assert.deepEqual(queries[0].orderBy, [{ sentAt: "desc" }, { id: "desc" }]);

    const afterCursor = { t: t1.toISOString(), id: "m1" };
    const newerPage = await listMessages({
      projectId: "p1",
      conversationId: "conv1",
      after: afterCursor,
      limit: 5,
    });

    assert.deepEqual(
      newerPage.data.map((m) => m.id),
      ["m2", "m3"]
    );
    assert.equal(newerPage.pagination.hasMore, false);
    assert.deepEqual(queries[1].orderBy, [{ sentAt: "asc" }, { id: "asc" }]);
  } finally {
    restore();
  }
});

// ===========================
// 5. Controller Authorization, Validation (400) & Multi-Tenant Isolation
// ===========================

test("Controller: ไม่มี req.user คืน 401", async () => {
  const res = mockRes();
  const next = nextSpy();
  await getProjectLineChannels({ params: { projectId: "p1" } } as any, res, next as any);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.success, false);
});

test("Controller: ผู้ใช้ Project A ไม่สามารถอ่านช่องทาง/บทสนทนาของ Project B ได้ (404)", async () => {
  let channelQueried = false;
  const restore = stubPrisma({
    project: {
      findFirst: async ({ where }: any) =>
        where.id === "pA" && where.ownerId === "userA" ? { id: "pA" } : null,
    },
    lineChannel: {
      findMany: async () => {
        channelQueried = true;
        return [];
      },
    },
  });

  try {
    const res = mockRes();
    await getProjectLineChannels(
      { user: { id: "userA" }, params: { projectId: "pB" } } as any,
      res,
      nextSpy() as any
    );
    assert.equal(res.statusCode, 404);
    assert.equal(res.body.success, false);
    assert.equal(channelQueried, false);
  } finally {
    restore();
  }
});

test("Controller: ส่ง channelId ข้าม Tenant เข้า getProjectLineConversations ถูกปฏิเสธด้วย 404", async () => {
  const restore = stubPrisma({
    project: {
      findFirst: async () => ({ id: "pA" }),
    },
    lineChannel: {
      findFirst: async () => null, // channelId ไม่ได้อยู่ใต้ pA
    },
  });

  try {
    const res = mockRes();
    const next = nextSpy();
    await getProjectLineConversations(
      {
        user: { id: "userA" },
        params: { projectId: "pA" },
        query: { channelId: "ch_of_pB" },
      } as any,
      res,
      next as any
    );
    assert.equal(res.statusCode, 404);
    assert.equal(res.body.success, false);
    assert.deepEqual(next.calls, []);
  } finally {
    restore();
  }
});

test("Controller: ปฏิเสธ cursor เสียและการส่ง before+after พร้อมกันด้วย ZodError (400)", async () => {
  const restore = stubPrisma({
    project: {
      findFirst: async () => ({ id: "pA" }),
    },
  });

  try {
    // 1) Invalid conversation cursor
    const next1 = nextSpy();
    await getProjectLineConversations(
      {
        user: { id: "userA" },
        params: { projectId: "pA" },
        query: { cursor: "not-a-valid-base64-json!!!" },
      } as any,
      mockRes(),
      next1 as any
    );
    assert.equal(next1.calls.length, 1);
    assert.ok(next1.calls[0] instanceof ZodError);

    // 2) ส่ง before และ after พร้อมกัน
    const validCursor = encodeMessageCursor(new Date("2026-12-11T08:00:00.000Z"), "m1");
    const next2 = nextSpy();
    await getProjectLineConversationMessages(
      {
        user: { id: "userA" },
        params: { projectId: "pA", conversationId: "conv1" },
        query: { before: validCursor, after: validCursor },
      } as any,
      mockRes(),
      next2 as any
    );
    assert.equal(next2.calls.length, 1);
    assert.ok(next2.calls[0] instanceof ZodError);

    // 3) limit เกิน 100
    const next3 = nextSpy();
    await getProjectLineConversationMessages(
      {
        user: { id: "userA" },
        params: { projectId: "pA", conversationId: "conv1" },
        query: { limit: "101" },
      } as any,
      mockRes(),
      next3 as any
    );
    assert.equal(next3.calls.length, 1);
    assert.ok(next3.calls[0] instanceof ZodError);
  } finally {
    restore();
  }
});

test("Controller: getProjectLineConversationById คืน 404 เมื่อ conversationId อยู่คนละ Project", async () => {
  const restore = stubPrisma({
    project: {
      findFirst: async () => ({ id: "pA" }),
    },
    lineConversation: {
      findFirst: async () => null,
    },
  });

  try {
    const res = mockRes();
    await getProjectLineConversationById(
      {
        user: { id: "userA" },
        params: { projectId: "pA", conversationId: "conv_of_pB" },
      } as any,
      res,
      nextSpy() as any
    );
    assert.equal(res.statusCode, 404);
    assert.equal(res.body.success, false);
  } finally {
    restore();
  }
});
