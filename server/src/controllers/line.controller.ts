import { Request, Response, NextFunction } from "express";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { prisma } from "../lib/prisma";
import { AuthRequest } from "../middleware/auth";
import { decryptLineCredential, encryptLineCredential } from "../lib/lineCredentials";
import { verifyAndNormalizeLineWebhook, LineWebhookEvent } from "../lib/lineWebhook";

function isUniqueConstraintError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

export async function configureLineChannel(
  req: AuthRequest, res: Response, next: NextFunction
): Promise<void> {
  try {
    const ownerId = req.user?.id;
    if (!ownerId) {
      res.status(401).json({ success: false, error: "กรุณาเข้าสู่ระบบก่อน" });
      return;
    }
    const projectId = req.params.projectId;
    const project = await prisma.project.findFirst({
      where: { id: projectId, ownerId },
      select: { id: true },
    });
    if (!project) {
      res.status(404).json({ success: false, error: "ไม่พบร้านค้าในบัญชีนี้" });
      return;
    }

    const channelId = typeof req.body?.channelId === "string" ? req.body.channelId.trim() : "";
    const channelSecret = typeof req.body?.channelSecret === "string" ? req.body.channelSecret.trim() : "";
    const accessToken = typeof req.body?.accessToken === "string" ? req.body.accessToken.trim() : "";
    if (!channelId || channelId.length > 100 || !channelSecret || channelSecret.length > 500 ||
        !accessToken || accessToken.length > 5000) {
      res.status(400).json({ success: false, error: "กรุณาระบุ Channel ID, Channel Secret และ Access Token ให้ถูกต้อง" });
      return;
    }

    const existing = await prisma.lineChannel.findUnique({ where: { channelId } });
    if (existing && existing.projectId !== projectId) {
      res.status(409).json({ success: false, error: "LINE Channel นี้ถูกผูกกับร้านค้าอื่นแล้ว" });
      return;
    }

    const data = {
      projectId,
      channelSecretEncrypted: encryptLineCredential(channelSecret),
      accessTokenEncrypted: encryptLineCredential(accessToken),
      enabled: true,
    };
    const channel = existing
      ? await prisma.lineChannel.update({ where: { id: existing.id }, data })
      : await prisma.lineChannel.create({ data: { ...data, channelId } });

    res.status(existing ? 200 : 201).json({
      success: true,
      data: {
        id: channel.id,
        projectId: channel.projectId,
        channelId: channel.channelId,
        enabled: channel.enabled,
        webhookPath: `/api/line/webhook/${channel.channelId}`,
        credentialsStoredEncrypted: true,
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function receiveLineWebhook(
  req: Request, res: Response, next: NextFunction
): Promise<void> {
  try {
    if (!Buffer.isBuffer(req.body)) {
      res.status(400).json({ success: false, error: "Webhook ต้องส่ง application/json แบบ raw body" });
      return;
    }
    const channel = await prisma.lineChannel.findFirst({
      where: { channelId: req.params.channelId, enabled: true },
      select: { id: true, channelSecretEncrypted: true },
    });
    if (!channel) {
      res.status(404).json({ success: false, error: "ไม่พบ LINE Channel หรือ Channel ถูกปิดใช้งาน" });
      return;
    }

    let verified;
    try {
      verified = verifyAndNormalizeLineWebhook(
        req.body,
        req.header("x-line-signature"),
        decryptLineCredential(channel.channelSecretEncrypted)
      );
    } catch (error) {
      if ((error as Error).message === "INVALID_LINE_SIGNATURE") {
        res.status(401).json({ success: false, error: "LINE signature ไม่ถูกต้อง" });
        return;
      }
      throw error;
    }

    const normalizedByEventId = new Map(
      verified.customerMessages.map((message) => [message.eventId, message])
    );
    let processed = 0;
    let duplicates = 0;

    for (const rawEvent of verified.payload.events ?? []) {
      if (!rawEvent || typeof rawEvent !== "object" || Array.isArray(rawEvent)) {
        continue;
      }
      const event = rawEvent as LineWebhookEvent;
      if (!event.webhookEventId) {
        continue;
      }
      const normalized = normalizedByEventId.get(event.webhookEventId);
      try {
        await prisma.$transaction(async (tx) => {
          await tx.lineWebhookEvent.create({
            data: {
              channelId: channel.id,
              webhookEventId: event.webhookEventId!,
              eventType: event.type || "unknown",
              eventTimestamp: typeof event.timestamp === "number" ? new Date(event.timestamp) : null,
            },
          });

          if (!normalized) return;

          const conversation = await tx.lineConversation.upsert({
            where: {
              channelId_lineUserId: {
                channelId: channel.id,
                lineUserId: normalized.userId,
              },
            },
            create: { channelId: channel.id, lineUserId: normalized.userId },
            update: {},
            select: { id: true },
          });

          await tx.lineMessage.create({
            data: {
              channelId: channel.id,
              conversationId: conversation.id,
              lineMessageId: normalized.messageId,
              sourceEventId: normalized.eventId,
              direction: "INBOUND",
              messageType: normalized.messageType,
              text: normalized.text,
              sentAt: normalized.timestamp,
            },
          });

          // Older delayed deliveries may be stored, but never roll the preview backwards.
          await tx.lineConversation.updateMany({
            where: {
              id: conversation.id,
              OR: [{ lastMessageAt: null }, { lastMessageAt: { lt: normalized.timestamp } }],
            },
            data: {
              lastMessageAt: normalized.timestamp,
              lastMessageText: normalized.text,
              lastMessageType: normalized.messageType,
            },
          });
        });
        processed++;
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          duplicates++;
          continue;
        }
        throw error;
      }
    }

    res.status(200).json({
      success: true,
      processed,
      duplicates,
      ignored: verified.ignoredEventCount,
    });
  } catch (error) {
    next(error);
  }
}

export async function sendLineTextMessage(
  req: AuthRequest, res: Response, next: NextFunction
): Promise<void> {
  try {
    const ownerId = req.user?.id;
    if (!ownerId) {
      res.status(401).json({ success: false, error: "กรุณาเข้าสู่ระบบก่อน" });
      return;
    }
    const projectId = req.params.projectId;
    const lineUserId = typeof req.body?.lineUserId === "string" ? req.body.lineUserId.trim() : "";
    const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
    if (!/^U[a-f0-9]{32}$/i.test(lineUserId) || !text || text.length > 5000) {
      res.status(400).json({ success: false, error: "กรุณาระบุ LINE User ID แบบ 1:1 และข้อความ (ไม่เกิน 5,000 ตัวอักษร)" });
      return;
    }

    const channel = await prisma.lineChannel.findFirst({
      where: { projectId, enabled: true, project: { ownerId } },
      select: { id: true, accessTokenEncrypted: true },
    });
    if (!channel) {
      res.status(404).json({ success: false, error: "ไม่พบ LINE Channel ที่เปิดใช้งานในร้านนี้" });
      return;
    }

    const accessToken = decryptLineCredential(channel.accessTokenEncrypted);
    const retryKey = randomUUID();
    const response = await fetch("https://api.line.me/v2/bot/message/push", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        "X-Line-Retry-Key": retryKey,
      },
      body: JSON.stringify({
        to: lineUserId,
        messages: [{ type: "text", text }],
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) {
      res.status(response.status === 429 ? 429 : 502).json({
        success: false,
        error: "LINE Messaging API ปฏิเสธการส่งข้อความ",
        providerStatus: response.status,
      });
      return;
    }

    const sentAt = new Date();
    const conversation = await prisma.lineConversation.upsert({
      where: {
        channelId_lineUserId: { channelId: channel.id, lineUserId },
      },
      create: {
        channelId: channel.id,
        lineUserId,
        lastMessageAt: sentAt,
        lastMessageText: text,
        lastMessageType: "text",
      },
      update: {},
      select: { id: true },
    });
    await prisma.lineMessage.create({
      data: {
        channelId: channel.id,
        conversationId: conversation.id,
        direction: "OUTBOUND",
        messageType: "text",
        text,
        sentAt,
      },
    });
    await prisma.lineConversation.updateMany({
      where: {
        id: conversation.id,
        OR: [{ lastMessageAt: null }, { lastMessageAt: { lt: sentAt } }],
      },
      data: { lastMessageAt: sentAt, lastMessageText: text, lastMessageType: "text" },
    });

    res.status(200).json({ success: true, data: { conversationId: conversation.id, sentAt } });
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      res.status(504).json({ success: false, error: "LINE Messaging API timeout" });
      return;
    }
    next(error);
  }
}
