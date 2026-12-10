/**
 * ตารางเวลาช่าง (ตัวทดลอง / POC)
 *
 * - วันและช่วงเวลาทำงานของช่างเป็น "ข้อมูลจำลอง" ยังไม่เก็บลงฐานข้อมูล
 *   ช่างแต่ละคนได้รูปแบบตารางหนึ่งแบบจาก MOCK_SCHEDULE_TEMPLATES ตาม id (คงที่ทุกครั้ง)
 * - งานที่ช่างรับไว้แล้วมาจากใบงานจริง (วันนัด + ช่วงเวลา) จึงตัดช่วงที่ไม่ว่างออกได้ถูกต้อง
 * - ไฟล์นี้ไม่มีการเรียกฐานข้อมูล ทดสอบได้ด้วยข้อมูลอย่างเดียว
 */

export type SlotKey = "morning" | "afternoon" | "evening";

export interface ScheduleSlot {
  key: SlotKey;
  /** ข้อความเดียวกับที่หน้าใบงานใช้ (extraFields._timeSlot) */
  label: string;
  shortLabel: string;
}

export const SCHEDULE_SLOTS: readonly ScheduleSlot[] = [
  { key: "morning", label: "09:00 - 12:00 น. (ช่วงเช้า)", shortLabel: "ช่วงเช้า 09:00-12:00" },
  { key: "afternoon", label: "13:00 - 16:00 น. (ช่วงบ่าย)", shortLabel: "ช่วงบ่าย 13:00-16:00" },
  { key: "evening", label: "16:00 - 19:00 น. (ช่วงเย็น)", shortLabel: "ช่วงเย็น 16:00-19:00" },
];

export interface MockScheduleTemplate {
  id: string;
  label: string;
  /** 0 = อาทิตย์ ... 6 = เสาร์ */
  workDays: number[];
  slots: SlotKey[];
}

export const MOCK_SCHEDULE_TEMPLATES: readonly MockScheduleTemplate[] = [
  {
    id: "mon-sat",
    label: "จันทร์–เสาร์ ทั้งวัน",
    workDays: [1, 2, 3, 4, 5, 6],
    slots: ["morning", "afternoon", "evening"],
  },
  {
    id: "tue-sun",
    label: "อังคาร–อาทิตย์ ทั้งวัน",
    workDays: [0, 2, 3, 4, 5, 6],
    slots: ["morning", "afternoon", "evening"],
  },
  {
    id: "mon-fri-day",
    label: "จันทร์–ศุกร์ เช้าและบ่าย",
    workDays: [1, 2, 3, 4, 5],
    slots: ["morning", "afternoon"],
  },
];

export const THAI_DAY_NAMES = ["อาทิตย์", "จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์"];
const THAI_MONTH_SHORT = [
  "ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.",
  "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค.",
];

/** ช่างหนึ่งคนจะลงงานได้ไม่เกินช่วงละ 1 งาน */
const JOBS_PER_SLOT = 1;
export const MAX_SEARCH_DAYS = 30;
export const DEFAULT_SEARCH_DAYS = 14;

export interface ScheduleTechnician {
  id: string;
  name: string;
  specialty: string | null;
  status: string;
}

export interface BookedJob {
  technicianId: string;
  /** YYYY-MM-DD */
  date: string;
  slot: SlotKey;
}

/** เลือกตารางจำลองให้ช่างจาก id แบบคงที่ (ไม่ขึ้นกับลำดับการเรียง) */
export function templateForTechnician(technicianId: string): MockScheduleTemplate {
  let hash = 0;
  for (let i = 0; i < technicianId.length; i++) {
    hash = (hash * 31 + technicianId.charCodeAt(i)) >>> 0;
  }
  return MOCK_SCHEDULE_TEMPLATES[hash % MOCK_SCHEDULE_TEMPLATES.length];
}

/** แปลงข้อความช่วงเวลาในใบงานเป็นช่วงเวลา ถ้าอ่านไม่ออกถือเป็นช่วงเช้า (ตรงกับค่าเริ่มต้นของหน้าใบงาน) */
export function slotKeyFromText(text: unknown): SlotKey {
  const value = typeof text === "string" ? text : "";
  if (/16[:.]00\s*-|เย็น|evening/i.test(value)) return "evening";
  if (/13[:.]00|บ่าย|afternoon/i.test(value)) return "afternoon";
  return "morning";
}

export function slotByKey(key: SlotKey): ScheduleSlot {
  return SCHEDULE_SLOTS.find((s) => s.key === key) ?? SCHEDULE_SLOTS[0];
}

function isValidYmd(y: number, m: number, d: number): boolean {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return false;
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1) return false;
  const check = new Date(Date.UTC(y, m - 1, d));
  return check.getUTCFullYear() === y && check.getUTCMonth() === m - 1 && check.getUTCDate() === d;
}

function ymd(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/**
 * รับวันที่ได้ทั้ง 2026-12-15, 15/12/2026 และ 15/12/2569 (พ.ศ.)
 * คืน YYYY-MM-DD หรือ null ถ้าไม่ใช่วันที่จริง
 */
export function normalizeDateInput(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const value = input.trim();
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value);
  if (match) {
    const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
    return isValidYmd(y, m, d) ? ymd(y, m, d) : null;
  }
  match = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(value);
  if (match) {
    let y = Number(match[3]);
    if (y > 2400) y -= 543;
    const [m, d] = [Number(match[2]), Number(match[1])];
    return isValidYmd(y, m, d) ? ymd(y, m, d) : null;
  }
  return null;
}

/** วันในสัปดาห์ของ YYYY-MM-DD (ไม่ขึ้นกับเขตเวลาของเครื่อง) */
export function dayOfWeek(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + days));
  return ymd(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate());
}

/** วันนี้ตามเวลาประเทศไทย (UTC+7) */
export function todayInBangkok(now: Date = new Date()): string {
  return new Date(now.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** วันนัดในใบงานเก็บเป็น DateTime หน้าเว็บอ่าน 10 ตัวแรกของ ISO จึงใช้วิธีเดียวกัน */
export function ticketDateKey(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
}

export function formatThaiDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return `วัน${THAI_DAY_NAMES[dayOfWeek(date)]}ที่ ${d} ${THAI_MONTH_SHORT[m - 1]} ${y + 543}`;
}

function normalizeText(value: string): string {
  return value.toLowerCase().replace(/\s+/g, "");
}

/** ช่างถนัดงานที่ถามหรือไม่ (ไม่ระบุความถนัดที่ต้องการ = ใช้ได้ทุกคน) */
export function matchesSpecialty(specialty: string | null | undefined, query: string | null | undefined): boolean {
  const q = normalizeText(query ?? "");
  if (!q) return true;
  const spec = normalizeText(specialty ?? "");
  if (!spec) return false;
  if (spec.includes(q) || q.includes(spec)) return true;
  return (specialty ?? "")
    .split(/[,/|、]+/)
    .map((part) => normalizeText(part))
    .filter((part) => part.length >= 2)
    .some((part) => part.includes(q) || q.includes(part));
}

export interface TechnicianDay {
  technicianId: string;
  name: string;
  specialty: string | null;
  template: MockScheduleTemplate;
  worksThisDay: boolean;
  freeSlots: SlotKey[];
  bookedSlots: SlotKey[];
}

export function technicianDay(
  technician: ScheduleTechnician,
  jobs: BookedJob[],
  date: string
): TechnicianDay {
  const template = templateForTechnician(technician.id);
  const inactive = technician.status === "INACTIVE";
  const worksThisDay = !inactive && template.workDays.includes(dayOfWeek(date));
  const counts = new Map<SlotKey, number>();
  for (const job of jobs) {
    if (job.technicianId !== technician.id || job.date !== date) continue;
    counts.set(job.slot, (counts.get(job.slot) ?? 0) + 1);
  }
  const bookedSlots = SCHEDULE_SLOTS.map((s) => s.key).filter((key) => (counts.get(key) ?? 0) > 0);
  const freeSlots = worksThisDay
    ? template.slots.filter((key) => (counts.get(key) ?? 0) < JOBS_PER_SLOT)
    : [];
  return {
    technicianId: technician.id,
    name: technician.name,
    specialty: technician.specialty,
    template,
    worksThisDay,
    freeSlots,
    bookedSlots,
  };
}

export interface AvailabilityQuery {
  technicians: ScheduleTechnician[];
  jobs: BookedJob[];
  date: string;
  specialty?: string | null;
  slot?: SlotKey | null;
  searchDays?: number;
}

export interface AvailableTechnician {
  technicianId: string;
  name: string;
  specialty: string | null;
  freeSlots: SlotKey[];
}

export interface NextAvailable {
  date: string;
  slot: SlotKey;
  technicians: { technicianId: string; name: string }[];
}

export interface AvailabilityResult {
  date: string;
  specialty: string | null;
  slot: SlotKey | null;
  /** จำนวนช่างที่ถนัดงานนี้ (ไม่นับช่างที่ปิดรับงาน) */
  matchedTechnicians: number;
  available: AvailableTechnician[];
  nextAvailable: NextAvailable | null;
}

function availableOn(query: AvailabilityQuery, date: string): AvailableTechnician[] {
  return query.technicians
    .filter((t) => t.status !== "INACTIVE" && matchesSpecialty(t.specialty, query.specialty))
    .map((t) => technicianDay(t, query.jobs, date))
    .map((day) => ({
      technicianId: day.technicianId,
      name: day.name,
      specialty: day.specialty,
      freeSlots: query.slot ? day.freeSlots.filter((s) => s === query.slot) : day.freeSlots,
    }))
    .filter((t) => t.freeSlots.length > 0);
}

/**
 * เช็กว่าช่างที่ถนัดงานนี้ว่างในวัน (และช่วงเวลา) ที่ลูกค้าต้องการหรือไม่
 * ถ้าไม่ว่าง หาวันและช่วงเวลาที่ใกล้ที่สุดถัดไปให้ภายใน searchDays วัน
 */
export function findAvailability(query: AvailabilityQuery): AvailabilityResult {
  const searchDays = Math.min(
    Math.max(Math.trunc(query.searchDays ?? DEFAULT_SEARCH_DAYS), 1),
    MAX_SEARCH_DAYS
  );
  const matchedTechnicians = query.technicians.filter(
    (t) => t.status !== "INACTIVE" && matchesSpecialty(t.specialty, query.specialty)
  ).length;
  const available = availableOn(query, query.date);

  let nextAvailable: NextAvailable | null = null;
  if (available.length === 0 && matchedTechnicians > 0) {
    for (let offset = 1; offset <= searchDays && !nextAvailable; offset++) {
      const date = addDays(query.date, offset);
      const free = availableOn(query, date);
      if (free.length === 0) continue;
      const firstSlot = SCHEDULE_SLOTS.map((s) => s.key).find((key) =>
        free.some((t) => t.freeSlots.includes(key))
      );
      if (!firstSlot) continue;
      nextAvailable = {
        date,
        slot: firstSlot,
        technicians: free
          .filter((t) => t.freeSlots.includes(firstSlot))
          .map((t) => ({ technicianId: t.technicianId, name: t.name })),
      };
    }
  }

  return {
    date: query.date,
    specialty: query.specialty?.trim() || null,
    slot: query.slot ?? null,
    matchedTechnicians,
    available,
    nextAvailable,
  };
}

/** ข้อความสั้นๆ ให้บอทตอบลูกค้า (ไม่บอกชื่อช่าง ป้องกันลูกค้าเจาะจงคน) */
export function buildAvailabilityReply(result: AvailabilityResult): string {
  const when = formatThaiDate(result.date);
  const slotText = result.slot ? ` ${slotByKey(result.slot).shortLabel}` : "";
  if (result.matchedTechnicians === 0) {
    return result.specialty
      ? `ขออภัย ร้านยังไม่มีช่างสำหรับงาน "${result.specialty}" แอดมินจะติดต่อกลับเพื่อแนะนำอีกครั้ง`
      : "ขออภัย ตอนนี้ร้านยังไม่มีช่างที่เปิดรับงาน แอดมินจะติดต่อกลับอีกครั้ง";
  }
  if (result.available.length > 0) {
    const slots = SCHEDULE_SLOTS.filter((s) =>
      result.available.some((t) => t.freeSlots.includes(s.key))
    ).map((s) => s.shortLabel);
    return `${when}${slotText} มีช่างว่าง ช่วงที่ยังว่าง: ${slots.join(", ")}`;
  }
  if (result.nextAvailable) {
    return (
      `${when}${slotText} ช่างไม่ว่าง ` +
      `วันที่ใกล้ที่สุดที่ว่างคือ ${formatThaiDate(result.nextAvailable.date)} ` +
      `${slotByKey(result.nextAvailable.slot).shortLabel}`
    );
  }
  return `${when}${slotText} ช่างไม่ว่าง และยังไม่มีคิวว่างในช่วงนี้ แอดมินจะติดต่อกลับเพื่อนัดวันให้`;
}
