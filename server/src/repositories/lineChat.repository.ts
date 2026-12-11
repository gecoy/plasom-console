import {
  LineChannelStatus,
  LineConversationStatus,
  LineConversationType,
  LineMessageDeliveryStatus,
  LineMessageDirection,
  LineMessageType,
  Prisma,
} from "@prisma/client";
import { prisma } from "../lib/prisma";
import {
  ConversationCursor,
  MessageCursor,
  encodeConversationCursor,
  encodeMessageCursor,
} from "../validations/lineChat.validation";

// ===========================
// Errors
// ===========================

export class LineChatNotFoundError extends Error {
  readonly statusCode = 404;

  constructor(message: string) {
    super(message);
    this.name = "LineChatNotFoundError";
  }
}

// ===========================
// Safe Projection Types & Selectors
// ===========================

export interface SafeLineChannel {
  id: string;
  projectId: string;
  name: string;
  lineChannelId: string;
  lineDestination: string | null;
  status: LineChannelStatus;
  hasCredentials: boolean;
  createdAt: Date;
  updatedAt: Date;
}

type ChannelWithCredFlags = {
  id: string;
  projectId: string;
  name: string;
  lineChannelId: string;
  lineDestination: string | null;
  status: LineChannelStatus;
  channelSecretEnc: string | null;
  channelAccessTokenEnc: string | null;
  createdAt: Date;
  updatedAt: Date;
};

const channelSafeSourceSelect = {
  id: true,
  projectId: true,
  name: true,
  lineChannelId: true,
  lineDestination: true,
  status: true,
  channelSecretEnc: true,
  channelAccessTokenEnc: true,
  createdAt: true,
  updatedAt: true,
} as const;

function toSafeLineChannel(row: ChannelWithCredFlags): SafeLineChannel {
  return {
    id: row.id,
    projectId: row.projectId,
    name: row.name,
    lineChannelId: row.lineChannelId,
    lineDestination: row.lineDestination,
    status: row.status,
    hasCredentials: Boolean(row.channelSecretEnc && row.channelAccessTokenEnc),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

const conversationItemSelect = {
  id: true,
  projectId: true,
  channelId: true,
  customerId: true,
  conversationType: true,
  status: true,
  lastMessageId: true,
  lastMessageText: true,
  lastMessageType: true,
  lastMessageDirection: true,
  lastMessageAt: true,
  unreadCount: true,
  createdAt: true,
  updatedAt: true,
  customer: {
    select: {
      id: true,
      lineUserId: true,
      displayName: true,
      pictureUrl: true,
      statusMessage: true,
      profileSyncedAt: true,
    },
  },
  channel: {
    select: {
      id: true,
      name: true,
      lineChannelId: true,
      status: true,
    },
  },
} as const;

const messageItemSelect = {
  id: true,
  projectId: true,
  channelId: true,
  conversationId: true,
  direction: true,
  messageType: true,
  text: true,
  payload: true,
  lineMessageId: true,
  lineWebhookEventId: true,
  deliveryStatus: true,
  deliveryError: true,
  sentByUserId: true,
  sentAt: true,
  createdAt: true,
} as const;

type DbClient = Pick<
  typeof prisma,
  "lineChannel" | "lineCustomer" | "lineConversation" | "lineMessage"
>;

// ===========================
// Tenant Verification Helpers
// ===========================

export async function assertChannelBelongsToProject(
  projectId: string,
  channelId: string,
  db: DbClient = prisma
): Promise<void> {
  const channel = await db.lineChannel.findFirst({
    where: { id: channelId, projectId },
    select: { id: true },
  });
  if (!channel) {
    throw new LineChatNotFoundError("ไม่พบช่องทาง LINE OA ในร้านนี้");
  }
}

// ===========================
// Channel Methods
// ===========================

export async function listChannels(projectId: string): Promise<SafeLineChannel[]> {
  const rows = await prisma.lineChannel.findMany({
    where: { projectId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: channelSafeSourceSelect,
  });
  return rows.map(toSafeLineChannel);
}

export async function findChannelById(
  projectId: string,
  channelId: string
): Promise<SafeLineChannel | null> {
  const row = await prisma.lineChannel.findFirst({
    where: { id: channelId, projectId },
    select: channelSafeSourceSelect,
  });
  return row ? toSafeLineChannel(row) : null;
}

/**
 * สำหรับ WP 2 (Webhook routing) ใช้ map `destination` จาก LINE Webhook มายัง Channel/Project
 * ห้ามส่งผลลัพธ์จากฟังก์ชันนี้ออกไปทาง API โดยตรง (มี encrypted credentials)
 */
export async function findChannelByDestination(lineDestination: string) {
  return prisma.lineChannel.findUnique({
    where: { lineDestination },
    select: {
      id: true,
      projectId: true,
      name: true,
      lineChannelId: true,
      lineDestination: true,
      channelSecretEnc: true,
      channelAccessTokenEnc: true,
      status: true,
    },
  });
}

// ===========================
// Customer & Conversation Write Methods (สำหรับ WP 1 Tests และ WP 2)
// ===========================

export interface UpsertLineCustomerInput {
  projectId: string;
  channelId: string;
  lineUserId: string;
  displayName?: string | null;
  pictureUrl?: string | null;
  statusMessage?: string | null;
  profileSyncedAt?: Date | null;
}

export async function upsertCustomer(input: UpsertLineCustomerInput) {
  await assertChannelBelongsToProject(input.projectId, input.channelId);

  const updateData: Prisma.LineCustomerUpdateInput = {};
  if (input.displayName !== undefined) updateData.displayName = input.displayName;
  if (input.pictureUrl !== undefined) updateData.pictureUrl = input.pictureUrl;
  if (input.statusMessage !== undefined) updateData.statusMessage = input.statusMessage;
  if (input.profileSyncedAt !== undefined) updateData.profileSyncedAt = input.profileSyncedAt;

  return prisma.lineCustomer.upsert({
    where: {
      projectId_channelId_lineUserId: {
        projectId: input.projectId,
        channelId: input.channelId,
        lineUserId: input.lineUserId,
      },
    },
    create: {
      projectId: input.projectId,
      channelId: input.channelId,
      lineUserId: input.lineUserId,
      displayName: input.displayName ?? null,
      pictureUrl: input.pictureUrl ?? null,
      statusMessage: input.statusMessage ?? null,
      profileSyncedAt: input.profileSyncedAt ?? null,
    },
    update: updateData,
  });
}

export interface FindOrCreateConversationInput {
  projectId: string;
  channelId: string;
  customerId: string;
}

export async function findOrCreateConversation(input: FindOrCreateConversationInput) {
  await assertChannelBelongsToProject(input.projectId, input.channelId);

  const customer = await prisma.lineCustomer.findFirst({
    where: {
      id: input.customerId,
      projectId: input.projectId,
      channelId: input.channelId,
    },
    select: { id: true },
  });
  if (!customer) {
    throw new LineChatNotFoundError("ไม่พบข้อมูลลูกค้า LINE ในช่องทางของร้านนี้");
  }

  return prisma.lineConversation.upsert({
    where: {
      projectId_channelId_customerId: {
        projectId: input.projectId,
        channelId: input.channelId,
        customerId: input.customerId,
      },
    },
    create: {
      projectId: input.projectId,
      channelId: input.channelId,
      customerId: input.customerId,
      conversationType: LineConversationType.CUSTOMER_1TO1,
      status: LineConversationStatus.OPEN,
    },
    update: {},
    select: conversationItemSelect,
  });
}

// ===========================
// Message Write & Idempotency Methods
// ===========================

export interface FindDuplicateMessageInput {
  projectId: string;
  channelId: string;
  lineMessageId?: string | null;
  lineWebhookEventId?: string | null;
}

export async function findDuplicateMessage(
  input: FindDuplicateMessageInput,
  db: DbClient = prisma
) {
  const conditions: Prisma.LineMessageWhereInput[] = [];
  if (input.lineMessageId) conditions.push({ lineMessageId: input.lineMessageId });
  if (input.lineWebhookEventId) conditions.push({ lineWebhookEventId: input.lineWebhookEventId });

  if (conditions.length === 0) return null;

  return db.lineMessage.findFirst({
    where: {
      projectId: input.projectId,
      channelId: input.channelId,
      OR: conditions,
    },
    select: messageItemSelect,
  });
}

export interface CreateMessageAndSyncInput {
  projectId: string;
  channelId: string;
  conversationId: string;
  direction: LineMessageDirection;
  messageType: LineMessageType;
  text?: string | null;
  payload?: Prisma.InputJsonValue;
  lineMessageId?: string | null;
  lineWebhookEventId?: string | null;
  deliveryStatus?: LineMessageDeliveryStatus;
  deliveryError?: string | null;
  sentByUserId?: string | null;
  sentAt: Date;
}

function isUniqueConstraintError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === "P2002"
  );
}

export async function createMessageAndSyncConversation(input: CreateMessageAndSyncInput) {
  const defaultDeliveryStatus =
    input.direction === LineMessageDirection.INBOUND
      ? LineMessageDeliveryStatus.RECEIVED
      : LineMessageDeliveryStatus.PENDING;

  try {
    return await prisma.$transaction(async (tx) => {
      await assertChannelBelongsToProject(input.projectId, input.channelId, tx);

      const conversation = await tx.lineConversation.findFirst({
        where: {
          id: input.conversationId,
          projectId: input.projectId,
          channelId: input.channelId,
          conversationType: LineConversationType.CUSTOMER_1TO1,
        },
        select: { id: true, lastMessageAt: true },
      });
      if (!conversation) {
        throw new LineChatNotFoundError("ไม่พบบทสนทนาในช่องทางของร้านนี้");
      }

      // ตรวจซ้ำก่อนเขียน เพื่อไม่ให้บวก unreadCount หรือแก้ lastMessage ซ้ำ
      const existing = await findDuplicateMessage(
        {
          projectId: input.projectId,
          channelId: input.channelId,
          lineMessageId: input.lineMessageId,
          lineWebhookEventId: input.lineWebhookEventId,
        },
        tx
      );
      if (existing) {
        return { message: existing, duplicate: true };
      }

      const message = await tx.lineMessage.create({
        data: {
          projectId: input.projectId,
          channelId: input.channelId,
          conversationId: input.conversationId,
          direction: input.direction,
          messageType: input.messageType,
          text: input.text ?? null,
          payload: input.payload ?? {},
          lineMessageId: input.lineMessageId ?? null,
          lineWebhookEventId: input.lineWebhookEventId ?? null,
          deliveryStatus: input.deliveryStatus ?? defaultDeliveryStatus,
          deliveryError: input.deliveryError ?? null,
          sentByUserId: input.sentByUserId ?? null,
          sentAt: input.sentAt,
        },
        select: messageItemSelect,
      });

      const shouldUpdateLast =
        !conversation.lastMessageAt ||
        input.sentAt.getTime() >= conversation.lastMessageAt.getTime();
      const shouldIncrementUnread = input.direction === LineMessageDirection.INBOUND;

      if (shouldUpdateLast || shouldIncrementUnread) {
        const updateData: Prisma.LineConversationUpdateInput = {};
        if (shouldUpdateLast) {
          updateData.lastMessageId = message.id;
          updateData.lastMessageText = message.text;
          updateData.lastMessageType = message.messageType;
          updateData.lastMessageDirection = message.direction;
          updateData.lastMessageAt = message.sentAt;
        }
        if (shouldIncrementUnread) {
          updateData.unreadCount = { increment: 1 };
        }

        await tx.lineConversation.update({
          where: { id: conversation.id },
          data: updateData,
        });
      }

      return { message, duplicate: false };
    });
  } catch (err) {
    // กรณี concurrent request ชน unique constraint (P2002) → transaction ถูก rollback แล้ว (unreadCount ไม่ถูกบวกซ้ำ)
    if (isUniqueConstraintError(err)) {
      const existing = await findDuplicateMessage({
        projectId: input.projectId,
        channelId: input.channelId,
        lineMessageId: input.lineMessageId,
        lineWebhookEventId: input.lineWebhookEventId,
      });
      if (existing) {
        return { message: existing, duplicate: true };
      }
    }
    throw err;
  }
}

export interface UpdateMessageDeliveryStatusInput {
  projectId: string;
  messageId: string;
  deliveryStatus: LineMessageDeliveryStatus;
  lineMessageId?: string | null;
  deliveryError?: string | null;
}

export async function updateMessageDeliveryStatus(input: UpdateMessageDeliveryStatusInput) {
  const existing = await prisma.lineMessage.findFirst({
    where: { id: input.messageId, projectId: input.projectId },
    select: { id: true },
  });
  if (!existing) {
    throw new LineChatNotFoundError("ไม่พบข้อความในร้านนี้");
  }

  return prisma.lineMessage.update({
    where: { id: existing.id },
    data: {
      deliveryStatus: input.deliveryStatus,
      ...(input.lineMessageId !== undefined ? { lineMessageId: input.lineMessageId } : {}),
      ...(input.deliveryError !== undefined ? { deliveryError: input.deliveryError } : {}),
    },
    select: messageItemSelect,
  });
}

// ===========================
// Read / Pagination Methods
// ===========================

export interface ListConversationsInput {
  projectId: string;
  channelId?: string;
  status?: LineConversationStatus;
  cursor?: ConversationCursor;
  limit: number;
}

export async function listConversations(input: ListConversationsInput) {
  if (input.channelId) {
    await assertChannelBelongsToProject(input.projectId, input.channelId);
  }

  const baseWhere: Prisma.LineConversationWhereInput = {
    projectId: input.projectId,
    conversationType: LineConversationType.CUSTOMER_1TO1,
    ...(input.channelId ? { channelId: input.channelId } : {}),
    ...(input.status ? { status: input.status } : {}),
  };

  let cursorWhere: Prisma.LineConversationWhereInput | undefined;
  if (input.cursor) {
    if (input.cursor.t !== null) {
      const cursorDate = new Date(input.cursor.t);
      // เรียง lastMessageAt DESC NULLS LAST, id DESC:
      // รายการถัดจาก (cursorDate, cursorId) คือเวลาเก่ากว่า, เวลาเท่ากันแต่ id น้อยกว่า, หรือ lastMessageAt เป็น null
      cursorWhere = {
        OR: [
          { lastMessageAt: { lt: cursorDate } },
          { lastMessageAt: cursorDate, id: { lt: input.cursor.id } },
          { lastMessageAt: null },
        ],
      };
    } else {
      // เมื่อ cursor อยู่ในกลุ่ม lastMessageAt = null แล้ว รายการถัดไปคือ null ที่ id น้อยกว่าเท่านั้น
      cursorWhere = {
        lastMessageAt: null,
        id: { lt: input.cursor.id },
      };
    }
  }

  const where: Prisma.LineConversationWhereInput = cursorWhere
    ? { AND: [baseWhere, cursorWhere] }
    : baseWhere;

  const rows = await prisma.lineConversation.findMany({
    where,
    orderBy: [{ lastMessageAt: { sort: "desc", nulls: "last" } }, { id: "desc" }],
    take: input.limit + 1,
    select: conversationItemSelect,
  });

  const hasMore = rows.length > input.limit;
  const data = hasMore ? rows.slice(0, input.limit) : rows;
  const lastItem = data[data.length - 1];
  const nextCursor =
    hasMore && lastItem ? encodeConversationCursor(lastItem.lastMessageAt, lastItem.id) : null;

  return {
    data,
    pagination: {
      limit: input.limit,
      hasMore,
      nextCursor,
    },
  };
}

export async function getConversationById(projectId: string, conversationId: string) {
  return prisma.lineConversation.findFirst({
    where: {
      id: conversationId,
      projectId,
      conversationType: LineConversationType.CUSTOMER_1TO1,
    },
    select: conversationItemSelect,
  });
}

export interface ListMessagesInput {
  projectId: string;
  conversationId: string;
  before?: MessageCursor;
  after?: MessageCursor;
  limit: number;
}

export async function listMessages(input: ListMessagesInput) {
  const conversation = await prisma.lineConversation.findFirst({
    where: {
      id: input.conversationId,
      projectId: input.projectId,
      conversationType: LineConversationType.CUSTOMER_1TO1,
    },
    select: { id: true },
  });
  if (!conversation) {
    throw new LineChatNotFoundError("ไม่พบบทสนทนาในร้านนี้");
  }

  const baseWhere: Prisma.LineMessageWhereInput = {
    projectId: input.projectId,
    conversationId: conversation.id,
  };

  if (input.after) {
    const afterDate = new Date(input.after.t);
    const rows = await prisma.lineMessage.findMany({
      where: {
        AND: [
          baseWhere,
          {
            OR: [
              { sentAt: { gt: afterDate } },
              { sentAt: afterDate, id: { gt: input.after.id } },
            ],
          },
        ],
      },
      orderBy: [{ sentAt: "asc" }, { id: "asc" }],
      take: input.limit + 1,
      select: messageItemSelect,
    });

    const hasMore = rows.length > input.limit;
    const data = hasMore ? rows.slice(0, input.limit) : rows;
    const first = data[0];
    const last = data[data.length - 1];

    return {
      data,
      pagination: {
        limit: input.limit,
        hasMore,
        nextBeforeCursor: first ? encodeMessageCursor(first.sentAt, first.id) : null,
        nextAfterCursor: last ? encodeMessageCursor(last.sentAt, last.id) : null,
      },
    };
  }

  // โหมด default (โหลดข้อความล่าสุด) และโหมด before (โหลดข้อความเก่ากว่า)
  // query DESC แล้ว reverse ก่อนคืนเพื่อให้ลำดับเป็น sentAt ASC, id ASC เสมอ
  const where: Prisma.LineMessageWhereInput = input.before
    ? {
        AND: [
          baseWhere,
          {
            OR: [
              { sentAt: { lt: new Date(input.before.t) } },
              { sentAt: new Date(input.before.t), id: { lt: input.before.id } },
            ],
          },
        ],
      }
    : baseWhere;

  const rows = await prisma.lineMessage.findMany({
    where,
    orderBy: [{ sentAt: "desc" }, { id: "desc" }],
    take: input.limit + 1,
    select: messageItemSelect,
  });

  const hasMore = rows.length > input.limit;
  const pageDesc = hasMore ? rows.slice(0, input.limit) : rows;
  const data = [...pageDesc].reverse();
  const first = data[0];
  const last = data[data.length - 1];

  return {
    data,
    pagination: {
      limit: input.limit,
      hasMore,
      nextBeforeCursor: hasMore && first ? encodeMessageCursor(first.sentAt, first.id) : null,
      nextAfterCursor: last ? encodeMessageCursor(last.sentAt, last.id) : null,
    },
  };
}
