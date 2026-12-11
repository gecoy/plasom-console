import { Response, NextFunction } from "express";
import { prisma } from "../lib/prisma";
import { AuthRequest } from "../middleware/auth";
import {
  LineChatNotFoundError,
  getConversationById,
  listChannels,
  listConversations,
  listMessages,
} from "../repositories/lineChat.repository";
import {
  decodeConversationCursor,
  decodeMessageCursor,
  listLineConversationsQuerySchema,
  listLineMessagesQuerySchema,
} from "../validations/lineChat.validation";

function getOwnerId(req: AuthRequest, res: Response): string | undefined {
  if (!req.user) {
    res.status(401).json({ success: false, error: "กรุณาเข้าสู่ระบบก่อน" });
    return undefined;
  }
  return req.user.id;
}

async function findOwnedProject(projectId: string, ownerId: string): Promise<boolean> {
  const project = await prisma.project.findFirst({
    where: { id: projectId, ownerId },
    select: { id: true },
  });
  return Boolean(project);
}

// ===========================
// GET /api/projects/:projectId/line-chat/channels
// ===========================
export async function getProjectLineChannels(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const ownerId = getOwnerId(req, res);
    if (!ownerId) return;

    const { projectId } = req.params;
    if (!(await findOwnedProject(projectId, ownerId))) {
      res.status(404).json({ success: false, error: "ไม่พบร้านค้าในบัญชีนี้" });
      return;
    }

    const channels = await listChannels(projectId);
    res.json({ success: true, data: channels });
  } catch (err) {
    next(err);
  }
}

// ===========================
// GET /api/projects/:projectId/line-chat/conversations
// ===========================
export async function getProjectLineConversations(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const ownerId = getOwnerId(req, res);
    if (!ownerId) return;

    const { projectId } = req.params;
    if (!(await findOwnedProject(projectId, ownerId))) {
      res.status(404).json({ success: false, error: "ไม่พบร้านค้าในบัญชีนี้" });
      return;
    }

    const query = listLineConversationsQuerySchema.parse(req.query);
    const decodedCursor = query.cursor ? decodeConversationCursor(query.cursor) : undefined;
    if (query.cursor && !decodedCursor) {
      res.status(400).json({ success: false, error: "ข้อมูลไม่ถูกต้อง: cursor ไม่ถูกต้อง" });
      return;
    }

    const result = await listConversations({
      projectId,
      channelId: query.channelId,
      status: query.status,
      cursor: decodedCursor ?? undefined,
      limit: query.limit,
    });

    res.json({
      success: true,
      data: result.data,
      pagination: result.pagination,
    });
  } catch (err) {
    if (err instanceof LineChatNotFoundError) {
      res.status(err.statusCode).json({ success: false, error: err.message });
      return;
    }
    next(err);
  }
}

// ===========================
// GET /api/projects/:projectId/line-chat/conversations/:conversationId
// ===========================
export async function getProjectLineConversationById(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const ownerId = getOwnerId(req, res);
    if (!ownerId) return;

    const { projectId, conversationId } = req.params;
    if (!(await findOwnedProject(projectId, ownerId))) {
      res.status(404).json({ success: false, error: "ไม่พบร้านค้าในบัญชีนี้" });
      return;
    }

    const conversation = await getConversationById(projectId, conversationId);
    if (!conversation) {
      res.status(404).json({ success: false, error: "ไม่พบบทสนทนาในร้านนี้" });
      return;
    }

    res.json({ success: true, data: conversation });
  } catch (err) {
    next(err);
  }
}

// ===========================
// GET /api/projects/:projectId/line-chat/conversations/:conversationId/messages
// ===========================
export async function getProjectLineConversationMessages(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const ownerId = getOwnerId(req, res);
    if (!ownerId) return;

    const { projectId, conversationId } = req.params;
    if (!(await findOwnedProject(projectId, ownerId))) {
      res.status(404).json({ success: false, error: "ไม่พบร้านค้าในบัญชีนี้" });
      return;
    }

    const query = listLineMessagesQuerySchema.parse(req.query);
    const decodedBefore = query.before ? decodeMessageCursor(query.before) : undefined;
    const decodedAfter = query.after ? decodeMessageCursor(query.after) : undefined;
    if ((query.before && !decodedBefore) || (query.after && !decodedAfter)) {
      res.status(400).json({ success: false, error: "ข้อมูลไม่ถูกต้อง: cursor ไม่ถูกต้อง" });
      return;
    }

    const result = await listMessages({
      projectId,
      conversationId,
      before: decodedBefore ?? undefined,
      after: decodedAfter ?? undefined,
      limit: query.limit,
    });

    res.json({
      success: true,
      data: result.data,
      pagination: result.pagination,
    });
  } catch (err) {
    if (err instanceof LineChatNotFoundError) {
      res.status(err.statusCode).json({ success: false, error: err.message });
      return;
    }
    next(err);
  }
}
