import { createHmac, timingSafeEqual } from "node:crypto";

export interface LineWebhookPayload {
  destination?: string;
  events?: unknown[];
}

export interface LineWebhookEvent {
  type: string;
  webhookEventId?: string;
  deliveryContext?: { isRedelivery?: boolean };
  timestamp?: number;
  source?: {
    type?: "user" | "group" | "room";
    userId?: string;
    groupId?: string;
    roomId?: string;
  };
  message?: {
    id?: string;
    type?: string;
    text?: string;
    [key: string]: unknown;
  };
  replyToken?: string;
  [key: string]: unknown;
}

export type NormalizedLineMessageEvent = {
  eventId: string;
  messageId: string;
  userId: string;
  timestamp: Date;
  messageType: string;
  text: string | null;
  isRedelivery: boolean;
};

/**
 * Verify LINE's X-Line-Signature against the exact request bytes.
 * Call this before JSON parsing; never serialize a parsed object to verify it.
 */
export function verifyLineSignature(
  rawBody: Buffer | string,
  signature: string | undefined,
  channelSecret: string
): boolean {
  if (!signature || !channelSecret) return false;

  const expected = createHmac("sha256", channelSecret)
    .update(rawBody)
    .digest();
  let received: Buffer;
  try {
    received = Buffer.from(signature, "base64");
  } catch {
    return false;
  }

  return received.length === expected.length && timingSafeEqual(received, expected);
}

export function parseLineWebhookPayload(rawBody: Buffer | string): LineWebhookPayload {
  const parsed: unknown = JSON.parse(
    Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : rawBody
  );
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("LINE webhook body must be a JSON object");
  }
  const payload = parsed as LineWebhookPayload;
  if (!Array.isArray(payload.events)) {
    throw new Error("LINE webhook payload must contain an events array");
  }
  return payload;
}

/**
 * Only direct user messages are customer conversations. Group and room
 * sources are intentionally excluded so existing group-chat handling is untouched.
 */
export function normalizeLineCustomerMessage(
  event: LineWebhookEvent
): NormalizedLineMessageEvent | null {
  if (event.type !== "message" || event.source?.type !== "user") return null;
  if (!event.webhookEventId || !event.message?.id || !event.source.userId) return null;
  if (typeof event.timestamp !== "number" || !Number.isFinite(event.timestamp)) return null;

  const messageType = event.message.type;
  if (!messageType) return null;

  return {
    eventId: event.webhookEventId,
    messageId: event.message.id,
    userId: event.source.userId,
    timestamp: new Date(event.timestamp),
    messageType,
    text: messageType === "text" && typeof event.message.text === "string"
      ? event.message.text
      : null,
    isRedelivery: event.deliveryContext?.isRedelivery === true,
  };
}

/** Compare event timestamps without allowing an older delivery to replace newer state. */
export function isNewerLineEvent(
  incomingTimestamp: Date,
  currentTimestamp: Date | null | undefined
): boolean {
  return !currentTimestamp || incomingTimestamp.getTime() > currentTimestamp.getTime();
}

export type VerifiedLineWebhook = {
  payload: LineWebhookPayload;
  customerMessages: NormalizedLineMessageEvent[];
  ignoredEventCount: number;
};

/**
 * Complete raw-body-first validation pipeline for a channel-specific route.
 * The caller must resolve the channel secret from the route/channel mapping
 * before invoking this function and persist only after it returns successfully.
 */
export function verifyAndNormalizeLineWebhook(
  rawBody: Buffer | string,
  signature: string | undefined,
  channelSecret: string
): VerifiedLineWebhook {
  if (!verifyLineSignature(rawBody, signature, channelSecret)) {
    throw new Error("INVALID_LINE_SIGNATURE");
  }

  const payload = parseLineWebhookPayload(rawBody);
  const customerMessages: NormalizedLineMessageEvent[] = [];
  for (const candidate of payload.events ?? []) {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
      continue;
    }
    const normalized = normalizeLineCustomerMessage(candidate as LineWebhookEvent);
    if (normalized) customerMessages.push(normalized);
  }

  return {
    payload,
    customerMessages,
    ignoredEventCount: (payload.events?.length ?? 0) - customerMessages.length,
  };
}
