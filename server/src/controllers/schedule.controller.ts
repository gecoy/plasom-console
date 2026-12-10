import { Request, Response, NextFunction } from "express";
import { TicketStatus } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { AuthRequest } from "../middleware/auth";
import { verifyProjectWebhookSecret } from "../lib/projectWebhook";
import {
  BookedJob,
  DEFAULT_SEARCH_DAYS,
  MAX_SEARCH_DAYS,
  SCHEDULE_SLOTS,
  SlotKey,
  addDays,
  buildAvailabilityReply,
  findAvailability,
  normalizeDateInput,
  slotKeyFromText,
  templateForTechnician,
  ticketDateKey,
  todayInBangkok,
} from "../lib/technicianSchedule";

const SLOT_KEYS = new Set<string>(SCHEDULE_SLOTS.map((s) => s.key));

interface ParsedQuery {
  date: string;
  specialty: string | null;
  slot: SlotKey | null;
  searchDays: number;
}

type ParseResult = { ok: true; value: ParsedQuery } | { ok: false; error: string };

/** อ่านช่วงเวลาได้ทั้ง morning/afternoon/evening และข้อความไทย เช่น "ช่วงบ่าย" */
function parseSlot(input: unknown): SlotKey | null | undefined {
  if (input === undefined || input === null || input === "") return null;
  if (typeof input !== "string") return undefined;
  const value = input.trim();
  if (!value) return null;
  if (SLOT_KEYS.has(value)) return value as SlotKey;
  if (/เช้า|09[:.]00|morning/i.test(value)) return "morning";
  if (/บ่าย|13[:.]00|afternoon/i.test(value)) return "afternoon";
  if (/เย็น|16[:.]00|evening/i.test(value)) return "evening";
  return undefined;
}

export function parseAvailabilityInput(
  raw: { date?: unknown; specialty?: unknown; slot?: unknown; days?: unknown },
  now: Date = new Date()
): ParseResult {
  const date = normalizeDateInput(raw.date);
  if (!date) {
    return { ok: false, error: "กรุณาระบุวันที่ให้ถูกต้อง เช่น 2026-12-15 หรือ 15/12/2569" };
  }
  if (date < todayInBangkok(now)) {
    return { ok: false, error: "วันที่ที่ระบุผ่านมาแล้ว กรุณาเลือกวันนี้หรือวันถัดไป" };
  }
  if (raw.specialty !== undefined && raw.specialty !== null && typeof raw.specialty !== "string") {
    return { ok: false, error: "ความถนัดของช่างต้องเป็นข้อความ" };
  }
  const specialty = typeof raw.specialty === "string" ? raw.specialty.trim().slice(0, 100) : "";
  const slot = parseSlot(raw.slot);
  if (slot === undefined) {
    return { ok: false, error: "ช่วงเวลาไม่ถูกต้อง ใช้ได้: ช่วงเช้า ช่วงบ่าย หรือช่วงเย็น" };
  }
  let searchDays = DEFAULT_SEARCH_DAYS;
  if (raw.days !== undefined && raw.days !== null && raw.days !== "") {
    const n = Number(raw.days);
    if (!Number.isInteger(n) || n < 1 || n > MAX_SEARCH_DAYS) {
      return { ok: false, error: `จำนวนวันที่ค้นหาต้องอยู่ระหว่าง 1-${MAX_SEARCH_DAYS}` };
    }
    searchDays = n;
  }
  return { ok: true, value: { date, specialty: specialty || null, slot, searchDays } };
}

/** ดึงช่างของร้าน และงานที่ยังไม่ปิดซึ่งนัดไว้ในช่วงวันที่ค้นหา */
async function loadScheduleData(projectId: string, query: ParsedQuery) {
  const technicians = await prisma.technician.findMany({
    where: { projectId },
    orderBy: { name: "asc" },
    select: { id: true, name: true, specialty: true, status: true },
  });

  const rangeStart = new Date(`${query.date}T00:00:00.000Z`);
  const rangeEnd = new Date(`${addDays(query.date, query.searchDays + 1)}T00:00:00.000Z`);
  const tickets = await prisma.ticket.findMany({
    where: {
      projectId,
      technicianId: { not: null },
      status: { notIn: [TicketStatus.COMPLETED, TicketStatus.CANCELLED] },
      preferredDate: { gte: rangeStart, lt: rangeEnd },
    },
    select: { technicianId: true, preferredDate: true, note: true, extraFields: true },
  });

  const jobs: BookedJob[] = [];
  for (const ticket of tickets) {
    const date = ticketDateKey(ticket.preferredDate);
    if (!ticket.technicianId || !date) continue;
    const extra =
      ticket.extraFields && typeof ticket.extraFields === "object" && !Array.isArray(ticket.extraFields)
        ? (ticket.extraFields as Record<string, unknown>)
        : {};
    jobs.push({
      technicianId: ticket.technicianId,
      date,
      slot: slotKeyFromText(extra._timeSlot ?? ticket.note),
    });
  }
  return { technicians, jobs };
}

/**
 * GET /api/projects/:projectId/technicians/availability?date=YYYY-MM-DD&specialty=&slot=&days=
 * ใช้ในหน้า Console (ต้องเป็นเจ้าของร้าน)
 */
export async function getProjectTechnicianAvailability(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, error: "กรุณาเข้าสู่ระบบก่อน" });
      return;
    }
    const projectId = req.params.projectId;
    const project = await prisma.project.findFirst({
      where: { id: projectId, ownerId: req.user.id },
      select: { id: true },
    });
    if (!project) {
      res.status(404).json({ success: false, error: "ไม่พบร้านค้าในบัญชีนี้" });
      return;
    }

    const parsed = parseAvailabilityInput(req.query as Record<string, unknown>);
    if (!parsed.ok) {
      res.status(400).json({ success: false, error: parsed.error });
      return;
    }

    const { technicians, jobs } = await loadScheduleData(projectId, parsed.value);
    const result = findAvailability({ technicians, jobs, ...parsed.value });
    res.json({
      success: true,
      data: {
        ...result,
        reply: buildAvailabilityReply(result),
        isMockSchedule: true,
        schedules: technicians.map((t) => {
          const template = templateForTechnician(t.id);
          return {
            technicianId: t.id,
            name: t.name,
            status: t.status,
            templateId: template.id,
            templateLabel: template.label,
            workDays: template.workDays,
            slots: template.slots,
          };
        }),
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/webhooks/:projectId/availability
 * ให้บอทของร้านถามคิวช่าง ใช้ x-webhook-secret แบบเดียวกับ webhook เปิดใบงาน
 * body: { date, specialty?, slot? } คืน reply ที่บอทส่งต่อให้ลูกค้าได้เลย
 */
export async function getBotTechnicianAvailability(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const projectId = req.params.projectId;
    const verified = await verifyProjectWebhookSecret(projectId, req.header("x-webhook-secret"));
    if (verified === null) {
      res.status(404).json({ success: false, error: "ไม่พบร้านค้าที่ระบุ" });
      return;
    }
    if (!verified) {
      res.status(401).json({ success: false, error: "Webhook secret ไม่ถูกต้อง" });
      return;
    }

    const body = req.body && typeof req.body === "object" ? req.body : {};
    const parsed = parseAvailabilityInput({
      date: body.date,
      specialty: body.specialty,
      slot: body.slot ?? body.time_slot,
    });
    if (!parsed.ok) {
      res.status(400).json({ success: false, error: parsed.error, reply: parsed.error });
      return;
    }

    const { technicians, jobs } = await loadScheduleData(projectId, parsed.value);
    const result = findAvailability({ technicians, jobs, ...parsed.value });
    res.json({
      success: true,
      reply: buildAvailabilityReply(result),
      data: {
        date: result.date,
        slot: result.slot,
        available: result.available.length > 0,
        freeSlots: SCHEDULE_SLOTS.filter((s) =>
          result.available.some((t) => t.freeSlots.includes(s.key))
        ).map((s) => s.key),
        nextAvailable: result.nextAvailable
          ? { date: result.nextAvailable.date, slot: result.nextAvailable.slot }
          : null,
      },
    });
  } catch (err) {
    next(err);
  }
}
