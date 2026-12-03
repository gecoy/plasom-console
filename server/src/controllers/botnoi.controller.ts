import crypto from "crypto";
import { Request, Response, NextFunction } from "express";
import type { AuthRequest } from "../middleware/auth";
import { MessageSender, TicketStatus } from "@prisma/client";
import { prisma } from "../lib/prisma";
import {
  BotnoiApiError,
  buildCommentRequestMessage,
  decryptProjectBotnoiToken,
  encryptProjectBotnoiToken,
  extractBotnoiBotId,
  isBotnoiConfigured,
  listMyBots,
  matchShopParticle,
  pushMessages,
  REVIEW_POSTBACK_PREFIX,
  REVIEW_SKIP_COMMENT_PREFIX,
} from "../services/botnoi.service";

const ATTACH_COMPLETED_WINDOW_MS = 24 * 60 * 60 * 1000;
const REVIEW_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
const COMMENT_WINDOW_MS = 30 * 60 * 1000;
const COMMENT_MAX_LENGTH = 1000;
const BUFFER_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

type BotnoiMessageObject = {
  mid?: string;
  type?: string;
  text?: string;
  timestamp?: number;
  postback?: { data?: string };
};

type BotnoiSourceObject = {
  source_id?: string;
  source_type?: string;
  source_channel?: string;
};

type BotnoiEvent = {
  event_type?: string;
  [extra: string]: unknown;
  bot_id?: string;
  chat_room_source?: BotnoiSourceObject;
  source?: BotnoiSourceObject;
  sender?: { sender_type?: string; display_name?: string };
  message?: BotnoiMessageObject | BotnoiMessageObject[] | string;
  messages?: BotnoiMessageObject[] | BotnoiMessageObject | string;
};

const OUTGOING_EVENT_TYPES = new Set(["msg_out", "message_out", "bot_reply", "outgoing_msg"]);

function isOutgoing(event: BotnoiEvent): boolean {
  if (event.event_type && OUTGOING_EVENT_TYPES.has(event.event_type)) return true;
  const st = event.sender?.sender_type;
  return !event.event_type && (st === "bot" || st === "agent");
}

const SHAPE_VALUE_KEYS = new Set(["event_type", "sender_type", "source_type", "source_channel", "type"]);

export function describeShape(value: unknown, key = "", depth = 0): unknown {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) {
    if (depth >= 5) return `array(${value.length})`;
    return [`array(${value.length})`, ...value.slice(0, 3).map((v) => describeShape(v, key, depth + 1))];
  }
  if (typeof value === "object") {
    if (depth >= 5) return "object";
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>).slice(0, 40)) {
      out[k] = describeShape(v, k, depth + 1);
    }
    return out;
  }
  if (typeof value === "string") {
    return SHAPE_VALUE_KEYS.has(key) ? value.slice(0, 40) : `string(${value.length})`;
  }
  return typeof value;
}

async function logEventShape(event: BotnoiEvent, outcome: string): Promise<void> {
  try {
    const shape = describeShape(event) as object;
    console.log("[botnoi-event]", outcome, JSON.stringify(shape));
    if (outcome.startsWith("stored")) return;
    await prisma.botnoiEventLog.create({ data: { outcome, shape } });
    await prisma.botnoiEventLog.deleteMany({
      where: { createdAt: { lt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000) } },
    });
  } catch (err) {
    console.error("⚠️ [Botnoi] จด log event ไม่สำเร็จ:", (err as Error).message);
  }
}

export type ParsedChatMessage = {
  mid: string | null;
  text: string;
  sender: MessageSender;
  sentAt: Date;
  postbackData: string | null;
};

const NON_TEXT_LABELS: Record<string, string> = {
  image: "[รูปภาพ]",
  video: "[วิดีโอ]",
  audio: "[ข้อความเสียง]",
  file: "[ไฟล์แนบ]",
  location: "[ตำแหน่งที่ตั้ง]",
  sticker: "[สติกเกอร์]",
};

function tokenMatches(supplied: string | undefined): boolean {
  const expected = process.env.BOTNOI_EVENT_TOKEN;
  if (!expected || !supplied) return false;
  const a = crypto.createHash("sha256").update(expected).digest();
  const b = crypto.createHash("sha256").update(supplied).digest();
  return crypto.timingSafeEqual(a, b);
}

function buildProjectEventSignature(projectId: string): string {
  const secret =
    process.env.BOTNOI_EVENT_TOKEN?.trim() ||
    process.env.JWT_SECRET?.trim() ||
    "";
  if (!secret || !projectId) return "";
  return crypto
    .createHmac("sha256", secret)
    .update(`plasom-botnoi-event:${projectId}`)
    .digest("hex")
    .slice(0, 32);
}

function projectSignatureMatches(projectId: string, suppliedSig?: string | null): boolean {
  const expected = buildProjectEventSignature(projectId);
  if (!expected || !suppliedSig) return false;
  const a = Buffer.from(suppliedSig);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function parseReviewPostback(data: string | null | undefined) {
  if (!data) return null;
  const readable = data.trim().match(/^ได้รับคะแนน ([1-5]) ดาว งาน (\S+)$/);
  if (readable) return { trackingCode: readable[2], rating: Number(readable[1]) };
  const [prefix, trackingCode, star] = data.split(":");
  if (prefix !== REVIEW_POSTBACK_PREFIX || !trackingCode) return null;
  const rating = Number(star);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return null;
  return { trackingCode, rating };
}

export function parseReviewSkip(data: string | null | undefined): string | null {
  if (!data) return null;
  const readable = data.trim().match(/^ไม่มีคำติชมเพิ่มเติม งาน (\S+)$/);
  if (readable) return readable[1];
  const [prefix, trackingCode] = data.split(":");
  return prefix === REVIEW_SKIP_COMMENT_PREFIX && trackingCode ? trackingCode : null;
}

export function parseTypedRating(text: string): number | null {
  const t = text.trim();
  const numeric = t.match(/^([1-5])\s*(ดาว|คะแนน|⭐)?$/);
  if (numeric) return Number(numeric.at(1));
  const stars = t.match(/^(⭐|★){1,5}$/u);
  if (stars) return Array.from(t).length;
  return null;
}


function messageText(m: BotnoiMessageObject): string {
  if (m.type === "text" && m.text) return m.text;
  if (m.type === "postback") {
    const review = parseReviewPostback(m.postback?.data);
    if (review) return `ให้คะแนน ${review.rating} ดาว`;
    if (parseReviewSkip(m.postback?.data)) return "ไม่มีคำติชมเพิ่มเติม";
    return m.text || `[กดปุ่ม] ${m.postback?.data ?? ""}`.trim();
  }
  if (m.text) return m.text;
  return NON_TEXT_LABELS[m.type ?? ""] ?? `[ข้อความประเภท ${m.type ?? "ไม่ทราบ"}]`;
}

function toItems(raw: unknown): BotnoiMessageObject[] {
  if (Array.isArray(raw)) return raw.filter((m) => m && typeof m === "object");
  if (raw && typeof raw === "object") return [raw as BotnoiMessageObject];
  if (typeof raw === "string" && raw.trim()) return [{ type: "text", text: raw }];
  return [];
}

export function parseBotnoiEvent(event: BotnoiEvent, now = new Date()): ParsedChatMessage[] {
  let sender: MessageSender;
  let items: BotnoiMessageObject[];

  if (event.event_type === "incoming_msg") {
    sender = MessageSender.CUSTOMER;
    items = toItems(event.message ?? event.messages);
  } else if (isOutgoing(event)) {
    sender = event.sender?.sender_type === "agent" ? MessageSender.STAFF : MessageSender.BOT;
    items = toItems(event.messages ?? event.message);
  } else {
    return [];
  }

  const outgoing = sender !== MessageSender.CUSTOMER;
  return items
    .map((m, index) => ({
      mid: m.mid
        ? (outgoing ? `${String(m.mid)}:out:${index}` : String(m.mid)).slice(0, 200)
        : null,
      text: messageText(m).slice(0, 4000),
      sender,
      sentAt:
        typeof m.timestamp === "number" && Number.isFinite(m.timestamp)
          ? new Date(m.timestamp)
          : now,
      postbackData: m.type === "postback" ? m.postback?.data ?? null : null,
    }))
    .filter((m) => m.text.length > 0);
}

/** ข้อความทักทายของร้าน ใช้เลือกคำลงท้ายครับ/ค่ะ ของข้อความระบบ (ดึงไม่ได้ให้ใช้ครับตามเดิม) */
async function getShopGreeting(projectId: string): Promise<string> {
  try {
    const p = await prisma.project.findUnique({
      where: { id: projectId },
      select: { greetingMessage: true },
    });
    return p?.greetingMessage ?? "";
  } catch {
    return "";
  }
}

async function saveReview(
  projectId: string,
  ticket: { id: string; customerName: string; trackingCode: string },
  rating: number,
  source: { botId: string; sourceId: string; channel: string; tokenOverride?: string }
): Promise<boolean> {
  const existing = await prisma.review.findUnique({ where: { ticketId: ticket.id } });
  if (existing) return false;

  await prisma.review.create({
    data: {
      projectId,
      ticketId: ticket.id,
      customerName: ticket.customerName,
      rating,
      comment: "",
      commentRequestedAt: new Date(),
    },
  });

  try {
    const dest = {
      source_channel: source.channel,
      source_type: "user",
      source_id: source.sourceId,
    };
    const greeting = await getShopGreeting(projectId);
    const msg = [buildCommentRequestMessage(ticket.trackingCode, rating, greeting)];
    if (source.tokenOverride) {
      await pushMessages(source.botId, dest, msg, source.tokenOverride);
    } else {
      await pushMessages(source.botId, dest, msg);
    }
  } catch (err) {
    console.error("⚠️ [Botnoi] ส่งข้อความชวนเขียนคำติชมไม่สำเร็จ:", (err as Error).message);
  }
  return true;
}

async function replyQuietly(
  source: { botId: string; sourceId: string; channel: string; tokenOverride?: string },
  text: string
): Promise<void> {
  try {
    const dest = {
      source_channel: source.channel,
      source_type: "user",
      source_id: source.sourceId,
    };
    const msg = [{ type: "text" as const, text }];
    if (source.tokenOverride) {
      await pushMessages(source.botId, dest, msg, source.tokenOverride);
    } else {
      await pushMessages(source.botId, dest, msg);
    }
  } catch (err) {
    console.error("⚠️ [Botnoi] ส่งข้อความตอบกลับไม่สำเร็จ:", (err as Error).message);
  }
}

async function handleReviewComment(
  projectId: string,
  message: ParsedChatMessage,
  source: { botId: string; sourceId: string; channel: string; tokenOverride?: string },
  now: Date
): Promise<"saved" | "skipped" | null> {
  const skipCode = parseReviewSkip(message.postbackData);
  const pending = await prisma.review.findFirst({
    where: {
      projectId,
      comment: "",
      commentRequestedAt: { gte: new Date(now.getTime() - COMMENT_WINDOW_MS) },
      ticket: {
        botnoiSourceId: source.sourceId,
        ...(skipCode ? { trackingCode: skipCode } : {}),
      },
    },
    select: { id: true },
    orderBy: { commentRequestedAt: "desc" },
  });
  if (!pending) return null;

  if (skipCode) {
    await prisma.review.update({ where: { id: pending.id }, data: { commentRequestedAt: null } });
    await replyQuietly(
      source,
      matchShopParticle("รับทราบครับ ขอบคุณที่ใช้บริการนะครับ 🙏", await getShopGreeting(projectId))
    );
    return "skipped";
  }

  if (message.postbackData || message.text.startsWith("[")) return null;
  const comment = message.text.trim().slice(0, COMMENT_MAX_LENGTH);
  if (!comment) return null;

  await prisma.review.update({
    where: { id: pending.id },
    data: { comment, commentRequestedAt: null },
  });
  await replyQuietly(
    source,
    matchShopParticle(
      "ขอบคุณสำหรับคำติชมครับ 🙏 ทางร้านจะนำไปปรับปรุงบริการให้ดียิ่งขึ้น",
      await getShopGreeting(projectId)
    )
  );
  return "saved";
}

export async function handleBotnoiEvent(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const scopedProjectId =
      typeof req.query.projectId === "string" ? req.query.projectId.trim() : "";
    const suppliedSig =
      typeof req.query.sig === "string" ? req.query.sig.trim() : "";

    if (scopedProjectId || suppliedSig) {
      if (!scopedProjectId || !projectSignatureMatches(scopedProjectId, suppliedSig)) {
        res.status(401).json({ success: false, error: "token ไม่ถูกต้อง" });
        return;
      }
    } else {
      if (!process.env.BOTNOI_EVENT_TOKEN) {
        res.status(503).json({ success: false, error: "ยังไม่ได้ตั้งค่า BOTNOI_EVENT_TOKEN" });
        return;
      }
      const supplied =
        (req.query.token as string | undefined) ?? req.header("x-botnoi-event-token");
      if (!tokenMatches(supplied)) {
        res.status(401).json({ success: false, error: "token ไม่ถูกต้อง" });
        return;
      }
    }

    const event = (req.body ?? {}) as BotnoiEvent;
    const botId = event.bot_id ? extractBotnoiBotId(String(event.bot_id)) : undefined;
    const source = event.chat_room_source ?? event.source;
    const sourceId = source?.source_id;
    const channel = source?.source_channel || "line";
    const sourceType = source?.source_type || "user";

    if (!sourceId || sourceType !== "user") {
      await logEventShape(event, "unsupported_source");
      res.json({ success: true, ignored: "unsupported_source" });
      return;
    }

    const messages = parseBotnoiEvent(event);
    if (messages.length === 0) {
      await logEventShape(event, "no_messages");
      res.json({ success: true, ignored: "no_messages" });
      return;
    }

    let project: { id: string; features?: unknown } | null = null;
    if (scopedProjectId) {
      project = await prisma.project.findFirst({
        where: botId
          ? {
              id: scopedProjectId,
              OR: [{ botnoiBotId: botId }, { botnoiBotId: { contains: botId } }],
            }
          : { id: scopedProjectId },
        select: { id: true, features: true },
      });
    } else if (botId) {
      project = await prisma.project.findFirst({
        where: { botnoiBotId: botId },
        select: { id: true },
      });
      if (!project) {
        project = await prisma.project.findFirst({
          where: { botnoiBotId: { contains: botId } },
          select: { id: true },
        });
      }
    }

    let resolvedBotId = botId;
    if (!project) {
      const known =
        (
          await prisma.ticket.findFirst({
            where: {
              botnoiSourceId: sourceId,
              ...(scopedProjectId ? { projectId: scopedProjectId } : {}),
            },
            select: { project: { select: { id: true, botnoiBotId: true, features: true } } },
            orderBy: { createdAt: "desc" },
          })
        )?.project ??
        (
          await prisma.botnoiChatEvent.findFirst({
            where: {
              sourceId,
              ...(scopedProjectId ? { projectId: scopedProjectId } : {}),
            },
            select: { project: { select: { id: true, botnoiBotId: true, features: true } } },
            orderBy: { sentAt: "desc" },
          })
        )?.project ??
        null;
      const knownBotId = extractBotnoiBotId(known?.botnoiBotId);
      if (known && (!botId || knownBotId === botId)) {
        project = { id: known.id, features: known.features };
        resolvedBotId = knownBotId || botId;
      }
    }
    if (!project) {
      await logEventShape(event, "unknown_bot");
      res.json({ success: true, ignored: "unknown_bot" });
      return;
    }
    const projectId = project.id;
    const now = new Date();

    // ---------- รีวิว ----------
    let reviewSaved = false;
    let commentResult: "saved" | "skipped" | null = null;
    if (messages[0].sender === MessageSender.CUSTOMER) {
      let projectToken = decryptProjectBotnoiToken(project.features);
      if (!projectToken && project.features === undefined) {
        const pWithFeatures = await prisma.project.findUnique({
          where: { id: projectId },
          select: { features: true },
        });
        projectToken = decryptProjectBotnoiToken(pWithFeatures?.features);
      }

      const fromButton = parseReviewPostback(messages[0].postbackData);
      const typed = fromButton ? null : parseTypedRating(messages[0].text);

      if (fromButton) {
        const ticket = await prisma.ticket.findFirst({
          where: {
            projectId,
            trackingCode: fromButton.trackingCode,
            status: TicketStatus.COMPLETED,
            botnoiSourceId: sourceId,
          },
          select: { id: true, customerName: true, trackingCode: true },
        });
        if (ticket) {
          reviewSaved = await saveReview(projectId, ticket, fromButton.rating, {
            botId: resolvedBotId ?? "",
            sourceId,
            channel,
            tokenOverride: projectToken,
          });
        }
      } else if (typed !== null) {
        const ticket = await prisma.ticket.findFirst({
          where: {
            projectId,
            botnoiSourceId: sourceId,
            status: TicketStatus.COMPLETED,
            reviewRequestedAt: { gte: new Date(now.getTime() - REVIEW_WINDOW_MS) },
            review: null,
          },
          select: { id: true, customerName: true, trackingCode: true },
          orderBy: { reviewRequestedAt: "desc" },
        });
        if (ticket) {
          reviewSaved = await saveReview(projectId, ticket, typed, {
            botId: resolvedBotId ?? "",
            sourceId,
            channel,
            tokenOverride: projectToken,
          });
        }
      }

      if (!reviewSaved && !fromButton) {
        commentResult = await handleReviewComment(
          projectId,
          messages[0],
          {
            botId: resolvedBotId ?? "",
            sourceId,
            channel,
            tokenOverride: projectToken,
          },
          now
        );
      }
    }

    // ---------- ประวัติแชท ----------
    const latest = await prisma.ticket.findFirst({
      where: { projectId, botnoiSourceId: sourceId, status: { not: TicketStatus.CANCELLED } },
      select: { id: true, status: true, updatedAt: true },
      orderBy: { createdAt: "desc" },
    });
    const attachTo =
      latest &&
      (latest.status !== TicketStatus.COMPLETED ||
        now.getTime() - latest.updatedAt.getTime() <= ATTACH_COMPLETED_WINDOW_MS)
        ? latest
        : null;

    if (attachTo) {
      const messagesToStore: typeof messages = [];
      for (const message of messages) {
        if (message.sender !== MessageSender.CUSTOMER) {
          const alreadyStored = await prisma.message.findFirst({
            where: {
              ticketId: attachTo.id,
              sender: MessageSender.STAFF,
              text: message.text,
              createdAt: {
                gte: new Date(message.sentAt.getTime() - 60_000),
                lte: new Date(message.sentAt.getTime() + 60_000),
              },
            },
            select: { id: true },
          });
          if (alreadyStored) continue;
        }
        messagesToStore.push(message);
      }
      if (messagesToStore.length > 0) {
        await prisma.message.createMany({
          data: messagesToStore.map((m) => ({
            ticketId: attachTo.id,
            text: m.text,
            sender: m.sender,
            fromStaff: m.sender === MessageSender.STAFF,
            botnoiMid: m.mid,
            createdAt: m.sentAt,
          })),
          skipDuplicates: true,
        });
      }
    } else {
      await prisma.botnoiChatEvent.createMany({
        data: messages.map((m) => ({
          projectId,
          sourceId,
          channel,
          sender: m.sender,
          text: m.text,
          customerName:
            m.sender === MessageSender.CUSTOMER && event.sender?.display_name
              ? String(event.sender.display_name).slice(0, 100)
              : null,
          mid: m.mid,
          sentAt: m.sentAt,
        })),
        skipDuplicates: true,
      });
      await prisma.botnoiChatEvent.deleteMany({
        where: { projectId, sentAt: { lt: new Date(now.getTime() - BUFFER_RETENTION_MS) } },
      });
    }

    await logEventShape(event, attachTo ? "stored_ticket" : "stored_buffer");
    res.json({
      success: true,
      stored: attachTo ? "ticket" : "buffer",
      count: messages.length,
      reviewSaved,
      ...(commentResult ? { reviewComment: commentResult } : {}),
    });
  } catch (err) {
    next(err);
  }
}

function canUseServerBotnoiToken(req: AuthRequest): boolean {
  if (!req.user) return false;
  if (req.user.role === "ADMIN") return true;
  const ownerPhone = (process.env.BOTNOI_OWNER_PHONE || "").replace(/\D/g, "");
  const userPhone = (req.user.phone || "").replace(/\D/g, "");
  return Boolean(ownerPhone && userPhone && ownerPhone === userPhone);
}

export async function getBotnoiBots(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const suppliedToken = req.header("x-botnoi-token")?.trim() || "";
    const isUserScoped = req.header("x-botnoi-scope") === "user";

    if (suppliedToken) {
      if (suppliedToken.length > 2048 || /\s/.test(suppliedToken)) {
        res.status(400).json({
          success: false,
          error: "รูปแบบ Botnoi Token ไม่ถูกต้อง (ห้ามมีช่องว่างหรือขึ้นบรรทัดใหม่)",
        });
        return;
      }
      const bots = await listMyBots(suppliedToken);
      res.json({ success: true, configured: true, source: "user_token", data: bots });
      return;
    }

    if (isUserScoped && !canUseServerBotnoiToken(req)) {
      res.json({
        success: true,
        configured: false,
        requiresUserToken: true,
        data: [],
      });
      return;
    }

    if (!isBotnoiConfigured()) {
      res.status(503).json({
        success: false,
        configured: false,
        requiresUserToken: true,
        error: "ยังไม่ได้ตั้งค่า Botnoi API",
      });
      return;
    }

    const bots = await listMyBots();
    res.json({ success: true, configured: true, source: "server_env", data: bots });
  } catch (err) {
    if (err instanceof BotnoiApiError && (err.status === 401 || err.status === 403)) {
      res.status(422).json({
        success: false,
        error: "Botnoi Token ไม่ถูกต้องหรือยังไม่ได้เปิดสิทธิการเข้าถึง กรุณาตรวจสอบ Token อีกครั้ง",
      });
      return;
    }
    next(err);
  }
}

/** POST /api/botnoi/projects/:projectId/reply — ส่งข้อความแอดมินไปยังห้องลูกค้า (รองรับ Token ประจำร้านลูกค้า) */
export async function sendBotnoiProjectReply(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user?.id;
    const projectId = String(req.params.projectId || "");
    const body = req.body as { ticketId?: unknown; text?: unknown } | undefined;
    const ticketId = typeof body?.ticketId === "string" ? body.ticketId.trim() : "";
    const text = typeof body?.text === "string" ? body.text.trim() : "";

    if (!userId) {
      res.status(401).json({ success: false, error: "กรุณาเข้าสู่ระบบก่อน" });
      return;
    }
    if (!ticketId || !text || text.length > 1000) {
      res.status(400).json({ success: false, error: "กรุณาระบุ ticketId และข้อความไม่เกิน 1,000 ตัวอักษร" });
      return;
    }

    const project = await prisma.project.findFirst({
      where: { id: projectId, ownerId: userId },
      select: { id: true, botnoiBotId: true, features: true },
    });
    if (!project) {
      if (!isBotnoiConfigured()) {
        res.status(503).json({ success: false, error: "ยังไม่ได้ตั้งค่า Botnoi API" });
        return;
      }
      res.status(404).json({ success: false, error: "ไม่พบโปรเจกต์หรือคุณไม่มีสิทธิ์เข้าถึง" });
      return;
    }

    const projectToken = decryptProjectBotnoiToken(project.features);
    if (!projectToken && !isBotnoiConfigured()) {
      res.status(503).json({
        success: false,
        error: "ยังไม่ได้ผูก Provider Token ของร้านนี้ (ตั้งค่าได้ที่แท็บคู่มือเชื่อม AI ส่วนที่ 3)",
      });
      return;
    }

    const cleanBotId = extractBotnoiBotId(project.botnoiBotId);
    if (!cleanBotId) {
      res.status(400).json({ success: false, error: "โปรเจกต์นี้ยังไม่ได้ผูก Botnoi Bot" });
      return;
    }

    const ticket = await prisma.ticket.findFirst({
      where: { id: ticketId, projectId, botnoiSourceId: { not: null } },
      select: { id: true, botnoiSourceId: true, botnoiChannel: true },
    });
    if (!ticket?.botnoiSourceId) {
      res.status(404).json({ success: false, error: "ไม่พบห้องแชทลูกค้าที่ผูกกับใบงานนี้" });
      return;
    }

    const dest = {
      source_channel: ticket.botnoiChannel || "line",
      source_type: "user",
      source_id: ticket.botnoiSourceId,
    };
    const payload = [{ type: "text" as const, text }];
    if (projectToken) {
      await pushMessages(cleanBotId, dest, payload, projectToken);
    } else {
      await pushMessages(cleanBotId, dest, payload);
    }

    const message = await prisma.message.create({
      data: {
        ticketId: ticket.id,
        text,
        sender: MessageSender.STAFF,
        fromStaff: true,
        userId,
      },
    });

    res.json({ success: true, data: message });
  } catch (err) {
    next(err);
  }
}

/** GET /api/botnoi/projects/:projectId/event-url */
export async function getProjectBotnoiEventUrl(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, error: "กรุณาเข้าสู่ระบบ" });
      return;
    }
    const { projectId } = req.params;
    const project = await prisma.project.findUnique({ where: { id: projectId } });
    if (!project) {
      res.status(404).json({ success: false, error: "ไม่พบโปรเจกต์" });
      return;
    }
    if (project.ownerId !== req.user.id && req.user.role !== "ADMIN") {
      res.status(403).json({ success: false, error: "ไม่มีสิทธิ์เข้าถึงโปรเจกต์นี้" });
      return;
    }

    const sig = buildProjectEventSignature(project.id);
    if (!sig) {
      res.status(503).json({ success: false, error: "ยังไม่ได้ตั้งค่ากุญแจเข้ารหัส Event" });
      return;
    }

    const proto = (req.header("x-forwarded-proto") || req.protocol || "https")
      .split(",")[0]
      .trim();
    const host = (req.header("x-forwarded-host") || req.get("host") || "")
      .split(",")[0]
      .trim();
    const defaultVercelApiUrl = "https://plasom-console-api.vercel.app";
    const baseUrl = (
      process.env.PUBLIC_API_URL ||
      (process.env.VERCEL ? defaultVercelApiUrl : `${proto}://${host}`)
    ).replace(/\/$/, "");
    const query = `projectId=${encodeURIComponent(project.id)}&sig=${encodeURIComponent(sig)}`;

    res.json({
      success: true,
      data: {
        eventPath: `/botnoi/events?${query}`,
        eventSubscribeUrl: `${baseUrl}/api/botnoi/events?${query}`,
        webhookUrl: `${baseUrl}/api/webhooks/${project.id}`,
        hasProviderToken: Boolean(decryptProjectBotnoiToken(project.features)),
      },
    });
  } catch (err) {
    next(err);
  }
}

/** PUT /api/botnoi/projects/:projectId/provider-token — ผูก Token ของ Provider ร้านลูกค้าเพื่อส่งปุ่มให้ดาว 1-5 ดาวและตอบแชทแอดมิน */
export async function saveProjectBotnoiToken(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, error: "กรุณาเข้าสู่ระบบ" });
      return;
    }
    const { projectId } = req.params;
    const rawToken = typeof req.body?.token === "string" ? req.body.token.trim() : "";
    if (!rawToken || rawToken.length > 2048 || /\s/.test(rawToken)) {
      res.status(400).json({
        success: false,
        error: "กรุณาวาง Token จากแท็บสิทธิการเข้าถึงของ Provider ให้ถูกต้อง (ห้ามมีช่องว่าง)",
      });
      return;
    }

    const project = await prisma.project.findUnique({ where: { id: projectId } });
    if (!project) {
      res.status(404).json({ success: false, error: "ไม่พบโปรเจกต์" });
      return;
    }
    if (project.ownerId !== req.user.id && req.user.role !== "ADMIN") {
      res.status(403).json({ success: false, error: "ไม่มีสิทธิ์แก้ไขโปรเจกต์นี้" });
      return;
    }

    // ทดสอบ Token กับ Botnoi จริงทันทีเพื่อให้มั่นใจว่าใช้งานได้
    await listMyBots(rawToken);

    const existingFeatures =
      project.features && typeof project.features === "object" && !Array.isArray(project.features)
        ? (project.features as Record<string, unknown>)
        : {};
    const encryptedToken = encryptProjectBotnoiToken(rawToken);
    const cleanedBotId = project.botnoiBotId
      ? extractBotnoiBotId(project.botnoiBotId)
      : project.botnoiBotId;

    await prisma.project.update({
      where: { id: project.id },
      data: {
        botnoiBotId: cleanedBotId,
        features: {
          ...existingFeatures,
          botnoiTokenEnc: encryptedToken,
        },
      },
    });

    res.json({
      success: true,
      data: { hasProviderToken: true, botnoiBotId: cleanedBotId },
    });
  } catch (err) {
    if (err instanceof BotnoiApiError && (err.status === 401 || err.status === 403)) {
      res.status(422).json({
        success: false,
        error: "Token ไม่ถูกต้อง หรือยังไม่ได้เปิดสวิตช์ในแท็บ APIs ของ Provider บน developers.botnoi.ai",
      });
      return;
    }
    next(err);
  }
}
