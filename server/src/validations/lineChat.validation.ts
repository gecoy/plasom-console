import { z } from "zod";
import { LineConversationStatus } from "@prisma/client";

// ===========================
// Cursor Encoding / Decoding (opaque base64url JSON)
// ===========================

export interface ConversationCursor {
  t: string | null; // ISO-8601 lastMessageAt หรือ null (NULLS LAST)
  id: string;
}

export interface MessageCursor {
  t: string; // ISO-8601 sentAt
  id: string;
}

const isoDateStringSchema = z
  .string()
  .refine((val) => !Number.isNaN(Date.parse(val)), "รูปแบบเวลาใน cursor ไม่ถูกต้อง");

const conversationCursorPayloadSchema = z.object({
  t: isoDateStringSchema.nullable(),
  id: z.string().min(1).max(128),
});

const messageCursorPayloadSchema = z.object({
  t: isoDateStringSchema,
  id: z.string().min(1).max(128),
});

export function encodeConversationCursor(lastMessageAt: Date | null, id: string): string {
  const payload: ConversationCursor = {
    t: lastMessageAt ? lastMessageAt.toISOString() : null,
    id,
  };
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function decodeConversationCursor(raw: string): ConversationCursor | null {
  try {
    const decoded = Buffer.from(raw, "base64url").toString("utf8");
    const parsed = JSON.parse(decoded);
    const result = conversationCursorPayloadSchema.safeParse(parsed);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

export function encodeMessageCursor(sentAt: Date, id: string): string {
  const payload: MessageCursor = {
    t: sentAt.toISOString(),
    id,
  };
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function decodeMessageCursor(raw: string): MessageCursor | null {
  try {
    const decoded = Buffer.from(raw, "base64url").toString("utf8");
    const parsed = JSON.parse(decoded);
    const result = messageCursorPayloadSchema.safeParse(parsed);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

// ===========================
// Query Validation Schemas
// ===========================

export const listLineConversationsQuerySchema = z.object({
  channelId: z.string().trim().min(1).max(128).optional(),
  status: z.nativeEnum(LineConversationStatus).optional(),
  limit: z.coerce.number().int().min(1, "limit ต้องอยู่ระหว่าง 1 ถึง 100").max(100, "limit ต้องอยู่ระหว่าง 1 ถึง 100").optional().default(20),
  cursor: z
    .string()
    .trim()
    .min(1)
    .max(512)
    .refine((val) => decodeConversationCursor(val) !== null, "cursor ไม่ถูกต้อง")
    .optional(),
});

export const listLineMessagesQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1, "limit ต้องอยู่ระหว่าง 1 ถึง 100").max(100, "limit ต้องอยู่ระหว่าง 1 ถึง 100").optional().default(50),
    before: z
      .string()
      .trim()
      .min(1)
      .max(512)
      .refine((val) => decodeMessageCursor(val) !== null, "before cursor ไม่ถูกต้อง")
      .optional(),
    after: z
      .string()
      .trim()
      .min(1)
      .max(512)
      .refine((val) => decodeMessageCursor(val) !== null, "after cursor ไม่ถูกต้อง")
      .optional(),
  })
  .refine((data) => !(data.before && data.after), {
    message: "ไม่สามารถส่ง before และ after พร้อมกันได้",
    path: ["before"],
  });

export type ListLineConversationsQuery = z.infer<typeof listLineConversationsQuerySchema>;
export type ListLineMessagesQuery = z.infer<typeof listLineMessagesQuerySchema>;
