export type AnalyticsPeriodMode = 'monthly' | 'weekly' | 'yearly' | 'all';
export type ExportPeriodMode = 'monthly' | 'weekly' | 'yearly';
export type AnalyticsDateBasis = 'preferredDate' | 'createdAt';

export interface AnalyticsTicketInput {
  id: string;
  trackingCode: string;
  customerName: string;
  customerPhone?: string;
  channel?: string;
  subject?: string;
  symptom?: string;
  service?: string;
  preferredDate?: string;
  createdAt?: string;
  timeSlot?: string;
  address?: string;
  status: 'PENDING' | 'ASSIGNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
  priority?: 'URGENT' | 'NORMAL' | 'LOW';
  assignedTechName?: string;
  cost?: number;
  csatRating?: number;
  csatComment?: string;
  extraDetails?: Record<string, unknown>;
}

export interface IssueCategoryPreset {
  id: string;
  label: string;
  color: string;
  keywords: string[];
  serviceMatch?: 'CLEANING' | 'REPAIR' | 'INSTALLATION';
  rootCauseHint: string;
  actionPlanHint: string;
}

export interface ClassifiedIssue {
  id: string;
  label: string;
  color: string;
  isExplicit: boolean;
  rootCauseHint: string;
  actionPlanHint: string;
}

export interface SubSymptomCount {
  symptom: string;
  count: number;
}

export interface IssueCategoryStat {
  id: string;
  label: string;
  color: string;
  count: number;
  prevCount: number;
  deltaCount: number;
  deltaPercent: number | null;
  sharePercent: number;
  completedCount: number;
  inProgressCount: number;
  pendingCount: number;
  urgentCount: number;
  overdueCount: number;
  completionRate: number;
  revenue: number;
  avgRevenue: number;
  avgCsat: number | null;
  ratedCount: number;
  topSymptoms: SubSymptomCount[];
  rootCauseHint: string;
  actionPlanHint: string;
}

export interface TrendBucketItem {
  key: string;
  label: string;
  shortLabel: string;
  startDate: string;
  endDate: string;
  total: number;
  completed: number;
  urgent: number;
  revenue: number;
  byCategory: Record<string, number>;
  topCategoryLabel: string;
}

export interface BusinessInsightCard {
  id: string;
  type: 'top_issue' | 'trend_alert' | 'quality_sla' | 'revenue_opportunity';
  severity: 'high' | 'medium' | 'positive' | 'neutral';
  title: string;
  metricBadge: string;
  summary: string;
  rootCause: string;
  recommendation: string;
}

export interface PeriodSelection {
  mode: AnalyticsPeriodMode;
  /** ปี ค.ศ. เช่น 2026 */
  year: number;
  /** เดือน 0-11 (0 = ม.ค.) */
  month: number;
  /** วันจันทร์เริ่มต้นสัปดาห์ YYYY-MM-DD */
  weekStart: string;
  dateBasis?: AnalyticsDateBasis;
}

export interface PeriodWindow {
  mode: AnalyticsPeriodMode;
  label: string;
  shortLabel: string;
  rangeText: string;
  comparisonLabel: string;
  startDate: string;
  endDate: string;
  prevStartDate: string;
  prevEndDate: string;
}

export interface ChannelStatRow {
  channel: string;
  label: string;
  count: number;
  sharePercent: number;
  completedCount: number;
  revenue: number;
}

export interface TechnicianStatRow {
  techName: string;
  totalJobs: number;
  completedJobs: number;
  activeJobs: number;
  completionRate: number;
  revenue: number;
  avgCsat: number | null;
  ratedCount: number;
  topCategory: string;
}

export interface BusinessAnalyticsReport {
  period: PeriodWindow;
  dateBasis: AnalyticsDateBasis;
  totalTickets: number;
  prevTotalTickets: number;
  totalDeltaPercent: number | null;
  completedCount: number;
  inProgressCount: number;
  assignedCount: number;
  pendingCount: number;
  cancelledCount: number;
  urgentCount: number;
  overdueCount: number;
  completionRate: number;
  prevCompletionRate: number;
  totalRevenue: number;
  prevTotalRevenue: number;
  revenueDeltaPercent: number | null;
  avgTicketValue: number;
  avgCsat: number | null;
  ratedCount: number;
  categories: IssueCategoryStat[];
  topCategory: IssueCategoryStat | null;
  fastestGrowingCategory: IssueCategoryStat | null;
  paretoTopTwoShare: number;
  trendBuckets: TrendBucketItem[];
  monthlySummaryBuckets: TrendBucketItem[];
  peakBucket: TrendBucketItem | null;
  peakTimeSlot: { slot: string; count: number; sharePercent: number } | null;
  channels: ChannelStatRow[];
  technicians: TechnicianStatRow[];
  insights: BusinessInsightCard[];
  filteredTickets: (AnalyticsTicketInput & {
    resolvedDate: string;
    issueCategory: ClassifiedIssue;
    isOverdue: boolean;
  })[];
}

export const THAI_MONTHS_FULL = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
] as const;

export const THAI_MONTHS_SHORT = [
  'ม.ค.',
  'ก.พ.',
  'มี.ค.',
  'เม.ย.',
  'พ.ค.',
  'มิ.ย.',
  'ก.ค.',
  'ส.ค.',
  'ก.ย.',
  'ต.ค.',
  'พ.ย.',
  'ธ.ค.',
] as const;

const THAI_WEEKDAYS_SHORT = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'] as const;

export const CATEGORY_PALETTE = [
  '#f97316', // orange-500
  '#3b82f6', // blue-500
  '#10b981', // emerald-500
  '#a855f7', // purple-500
  '#f59e0b', // amber-500
  '#06b6d4', // cyan-500
  '#ec4899', // pink-500
  '#64748b', // slate-500
] as const;

// ===========================
// Date Helpers (Local Calendar Safe)
// ===========================
export function toLocalYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseYmdToLocalDate(ymd: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  const d = new Date(year, month, day);
  if (d.getFullYear() !== year || d.getMonth() !== month || d.getDate() !== day) return null;
  return d;
}

export function normalizeAnyDateToYmd(raw?: string | null): string {
  if (!raw) return '';
  const trimmed = String(raw).trim();
  if (!trimmed) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return parseYmdToLocalDate(trimmed) ? trimmed : '';
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return '';
  return toLocalYmd(parsed);
}

export function resolveTicketDateYmd(
  ticket: AnalyticsTicketInput,
  basis: AnalyticsDateBasis = 'preferredDate'
): string {
  if (basis === 'createdAt') {
    return normalizeAnyDateToYmd(ticket.createdAt) || normalizeAnyDateToYmd(ticket.preferredDate);
  }
  return normalizeAnyDateToYmd(ticket.preferredDate) || normalizeAnyDateToYmd(ticket.createdAt);
}

export function getMondayOfWeek(ref: Date = new Date()): string {
  const d = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate());
  const day = d.getDay(); // 0 = Sun, 1 = Mon ... 6 = Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diffToMonday);
  return toLocalYmd(d);
}

export function shiftYmdDays(ymd: string, deltaDays: number): string {
  const d = parseYmdToLocalDate(ymd) || new Date();
  d.setDate(d.getDate() + deltaDays);
  return toLocalYmd(d);
}

export function formatThaiYmd(ymd: string, short = false): string {
  const d = parseYmdToLocalDate(ymd);
  if (!d) return ymd || '-';
  const monthLabel = short ? THAI_MONTHS_SHORT[d.getMonth()] : THAI_MONTHS_FULL[d.getMonth()];
  const buddhistYear = d.getFullYear() + 543;
  return short ? `${d.getDate()} ${monthLabel} ${String(buddhistYear).slice(-2)}` : `${d.getDate()} ${monthLabel} ${buddhistYear}`;
}

export function createDefaultPeriodSelection(now: Date = new Date()): PeriodSelection {
  return {
    mode: 'monthly',
    year: now.getFullYear(),
    month: now.getMonth(),
    weekStart: getMondayOfWeek(now),
    dateBasis: 'preferredDate',
  };
}

export function buildPeriodWindow(
  selection: PeriodSelection,
  allTicketDates: string[] = []
): PeriodWindow {
  const { mode, year, month } = selection;

  if (mode === 'weekly') {
    const startBase = parseYmdToLocalDate(selection.weekStart)
      ? getMondayOfWeek(parseYmdToLocalDate(selection.weekStart)!)
      : getMondayOfWeek();
    const endBase = shiftYmdDays(startBase, 6);
    const prevStart = shiftYmdDays(startBase, -7);
    const prevEnd = shiftYmdDays(startBase, -1);
    const rangeText = `${formatThaiYmd(startBase, true)} – ${formatThaiYmd(endBase)}`;
    return {
      mode: 'weekly',
      label: `รายงานรายสัปดาห์ (${rangeText})`,
      shortLabel: `${formatThaiYmd(startBase, true)} – ${formatThaiYmd(endBase, true)}`,
      rangeText,
      comparisonLabel: `เทียบสัปดาห์ก่อนหน้า (${formatThaiYmd(prevStart, true)} – ${formatThaiYmd(prevEnd, true)})`,
      startDate: startBase,
      endDate: endBase,
      prevStartDate: prevStart,
      prevEndDate: prevEnd,
    };
  }

  if (mode === 'yearly') {
    const startDate = `${year}-01-01`;
    const endDate = `${year}-12-31`;
    const prevStartDate = `${year - 1}-01-01`;
    const prevEndDate = `${year - 1}-12-31`;
    const buddhistYear = year + 543;
    return {
      mode: 'yearly',
      label: `รายงานรายปี พ.ศ. ${buddhistYear}`,
      shortLabel: `ปี ${buddhistYear}`,
      rangeText: `1 ม.ค. – 31 ธ.ค. ${buddhistYear}`,
      comparisonLabel: `เทียบปี พ.ศ. ${buddhistYear - 1}`,
      startDate,
      endDate,
      prevStartDate,
      prevEndDate,
    };
  }

  if (mode === 'all') {
    const validDates = allTicketDates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
    const today = toLocalYmd(new Date());
    const startDate = validDates[0] || today;
    const endDate = validDates[validDates.length - 1] || today;
    return {
      mode: 'all',
      label: 'ภาพรวมข้อมูลสะสมทั้งหมด',
      shortLabel: 'ทั้งหมด',
      rangeText:
        validDates.length > 0
          ? `${formatThaiYmd(startDate, true)} – ${formatThaiYmd(endDate, true)}`
          : 'ข้อมูลทั้งหมดในโปรเจกต์',
      comparisonLabel: 'ข้อมูลสะสมทั้งหมดของร้าน',
      startDate: '0000-01-01',
      endDate: '9999-12-31',
      prevStartDate: '',
      prevEndDate: '',
    };
  }

  // Default & Primary Mode: Monthly (รายเดือน)
  const safeMonth = Math.min(11, Math.max(0, month));
  const daysInMonth = new Date(year, safeMonth + 1, 0).getDate();
  const mm = String(safeMonth + 1).padStart(2, '0');
  const startDate = `${year}-${mm}-01`;
  const endDate = `${year}-${mm}-${String(daysInMonth).padStart(2, '0')}`;

  const prevMonthDate = new Date(year, safeMonth - 1, 1);
  const prevYear = prevMonthDate.getFullYear();
  const prevM = prevMonthDate.getMonth();
  const prevDays = new Date(prevYear, prevM + 1, 0).getDate();
  const prevMm = String(prevM + 1).padStart(2, '0');
  const prevStartDate = `${prevYear}-${prevMm}-01`;
  const prevEndDate = `${prevYear}-${prevMm}-${String(prevDays).padStart(2, '0')}`;
  const buddhistYear = year + 543;

  return {
    mode: 'monthly',
    label: `รายงานประจำเดือน${THAI_MONTHS_FULL[safeMonth]} ${buddhistYear}`,
    shortLabel: `${THAI_MONTHS_SHORT[safeMonth]} ${buddhistYear}`,
    rangeText: `1 – ${daysInMonth} ${THAI_MONTHS_FULL[safeMonth]} ${buddhistYear}`,
    comparisonLabel: `เทียบเดือน${THAI_MONTHS_FULL[prevM]} ${prevYear + 543}`,
    startDate,
    endDate,
    prevStartDate,
    prevEndDate,
  };
}

// ===========================
// Multi-Industry Issue Category Presets
// ===========================
const AIR_CATEGORIES: IssueCategoryPreset[] = [
  {
    id: 'air-not-cool',
    label: 'ความเย็นผิดปกติ / แอร์ไม่เย็น',
    color: '#f97316',
    keywords: ['ไม่เย็น', 'มีแต่ลม', 'เย็นน้อย', 'เย็นช้า', 'น้ำยาแอร์', 'น้ำยาขาด', 'น้ำยารั่ว', 'คอมเพรสเซอร์', 'คอมไม่ทำงาน', 'ลมไม่เย็น'],
    rootCauseHint: 'มักเกิดจากน้ำยาแอร์รั่วซึม คอยล์สกปรกอุดตัน หรือแคปสตาร์ทคอมเพรสเซอร์เสื่อมสภาพ',
    actionPlanHint: 'สำรองน้ำยาแอร์ (R32/R410A) และแคปซิเตอร์ติดรถช่าง พร้อมเสนอแพ็กเกจตรวจเช็กรั่วและล้างใหญ่ควบคู่กัน',
  },
  {
    id: 'air-water-leak',
    label: 'น้ำหยด / ท่อน้ำทิ้งอุดตัน',
    color: '#3b82f6',
    keywords: ['น้ำหยด', 'น้ำรั่ว', 'น้ำซึม', 'ท่อตัน', 'ท่อน้ำทิ้ง', 'น้ำแข็งเกาะ', 'น้ำล้น', 'ถาดน้ำทิ้ง'],
    rootCauseHint: 'เกิดจากเมือกฝุ่นสะสมอุดตันท่อน้ำทิ้ง ถาดรองน้ำเอียง หรือลูกค้าไม่ได้ล้างแอร์เกิน 6 เดือน',
    actionPlanHint: 'ตั้งระบบแจ้งเตือนลูกค้าล้างแอร์ตามรอบทุก 6 เดือน เพื่อลดเคสน้ำหยดฉุกเฉินและสร้างรายได้ประจำ (Recurring)',
  },
  {
    id: 'air-power-circuit',
    label: 'ระบบไฟ / เปิดไม่ติด / แผงวงจร',
    color: '#ef4444',
    keywords: ['เปิดไม่ติด', 'ไฟกระพริบ', 'ไฟไม่เข้า', 'เบรกเกอร์', 'ช็อต', 'แผงวงจร', 'บอร์ดเสีย', 'error', 'โค้ด', 'รีโมท', 'ดับเอง'],
    rootCauseHint: 'มักเกิดจากไฟตก/ไฟกระชาก จิ้งจกเข้าแผงบอร์ดอินเวอร์เตอร์ หรือสายไฟจุดเชื่อมต่อหลวม',
    actionPlanHint: 'มอบหมายช่างเชี่ยวชาญระบบอินเวอร์เตอร์/อิเล็กทรอนิกส์เข้าหน้างาน และเตรียมอุปกรณ์วัดไฟ-อะไหล่บอร์ดรุ่นยอดนิยม',
  },
  {
    id: 'air-noise-odor',
    label: 'เสียงดัง / กลิ่นอับผิดปกติ',
    color: '#a855f7',
    keywords: ['เสียงดัง', 'สั่น', 'พัดลมดัง', 'กลิ่นอับ', 'กลิ่นเหม็น', 'เหม็นเปรี้ยว', 'ลูกปืน', 'ใบพัด'],
    rootCauseHint: 'เกิดจากความชื้นสะสมเชื้อราในคอยล์เย็น ลูกปืนมอเตอร์พัดลมสึก หรือขายางรองคอยล์ร้อนเสื่อม',
    actionPlanHint: 'เพิ่มบริการล้างแอร์ปลอดเชื้อ/อบโอโซนเป็นตัวเลือกเสริม และตรวจเช็กลูกปืนพัดลม-ยางรองคอยล์ร้อนทุกครั้งก่อนส่งงาน',
  },
  {
    id: 'air-cleaning',
    label: 'ล้างแอร์ / บำรุงรักษาตามระยะ',
    color: '#10b981',
    keywords: ['ล้างแอร์', 'ล้างใหญ่', 'ล้างปลอดเชื้อ', 'ทำความสะอาด', 'บำรุงรักษา', 'ล้างประจำปี', 'เช็กระยะ'],
    serviceMatch: 'CLEANING',
    rootCauseHint: 'เป็นความต้องการบำรุงรักษาเชิงป้องกันตามรอบการใช้งานปกติของลูกค้าบ้านและสำนักงาน',
    actionPlanHint: 'จัดตารางคิวช่างแบบรวมโซนพื้นที่เดียวกัน (Route Optimization) เพื่อรับงานล้างหลายเครื่องต่อเที่ยวและเพิ่มกำไรต่อวัน',
  },
  {
    id: 'air-install',
    label: 'ติดตั้ง / ย้ายจุดแอร์',
    color: '#06b6d4',
    keywords: ['ติดตั้ง', 'ย้ายแอร์', 'ย้ายจุด', 'ถอดแอร์', 'เดินท่อ', 'แอร์ใหม่'],
    serviceMatch: 'INSTALLATION',
    rootCauseHint: 'งานติดตั้งเครื่องใหม่หรือปรับเปลี่ยนพื้นที่ใช้งาน ซึ่งใช้เวลาหน้างานและอุปกรณ์ติดตั้งมากกว่างานซ่อมทั่วไป',
    actionPlanHint: 'ล็อกคิวช่างทีมติดตั้งแยกจากทีมซ่อมด่วน และใช้มาตรฐานตรวจสอบสุญญากาศ/รอยรั่วหลังติดตั้งเพื่อลดงานเคลม',
  },
];

const CAR_CATEGORIES: IssueCategoryPreset[] = [
  {
    id: 'car-brake-suspension',
    label: 'ระบบเบรก / ช่วงล่าง / ยาง',
    color: '#f97316',
    keywords: ['เบรก', 'ผ้าเบรก', 'จานเบรก', 'ช่วงล่าง', 'โช้ค', 'ลูกหมาก', 'ล้อ', 'ยาง', 'พวงมาลัย', 'เสียงเอี๊ยด', 'ตั้งศูนย์'],
    rootCauseHint: 'ผ้าเบรกหรือลูกหมากช่วงล่างสึกหรอตามระยะทางและการใช้งานในเส้นทางขรุขระ',
    actionPlanHint: 'สำรองผ้าเบรกและอะไหล่ช่วงล่างรุ่นรถยอดนิยมไว้พร้อมเปลี่ยนทันที เพื่อปิดงานจบภายในวันเดียว',
  },
  {
    id: 'car-engine-trans',
    label: 'เครื่องยนต์ / ระบบเกียร์ / ความร้อน',
    color: '#ef4444',
    keywords: ['เครื่องยนต์', 'เครื่องสั่น', 'เร่งไม่ขึ้น', 'เบาดับ', 'เกียร์', 'กระตุก', 'ความร้อน', 'หม้อน้ำ', 'น้ำมันรั่ว', 'ควันขาว', 'สตาร์ท'],
    rootCauseHint: 'ระบบจุดระเบิด หัวฉีด ซีลยาง หรือระบบระบายความร้อนเสื่อมสภาพตามอายุรถ',
    actionPlanHint: 'จัดช่องซ่อมหลักพร้อมเครื่องสแกน OBD2 ตรวจวิเคราะห์โค้ดก่อนถอดซ่อม เพื่อประเมินราคาแม่นยำและลดเวลารออะไหล่',
  },
  {
    id: 'car-maintenance',
    label: 'เช็กระยะ / เปลี่ยนถ่ายของเหลว',
    color: '#10b981',
    keywords: ['เช็กระยะ', 'น้ำมันเครื่อง', 'น้ำมันเกียร์', 'ไส้กรอง', 'บำรุงรักษา', 'เช็กสภาพ'],
    serviceMatch: 'CLEANING',
    rootCauseHint: 'งานบำรุงรักษาตามเลขไมล์ปกติ ซึ่งเป็นฐานลูกค้าประจำของอู่',
    actionPlanHint: 'เปิดช่อง Fast Track สำหรับงานเช็กระยะ 60 นาที และบันทึกเลขไมล์เพื่อส่ง LINE แจ้งเตือนเมื่อครบกำหนดรอบถัดไป',
  },
  {
    id: 'car-electric-battery',
    label: 'ระบบไฟฟ้ารถยนต์ / แบตเตอรี่',
    color: '#f59e0b',
    keywords: ['แบต', 'แบตเตอรี่', 'ไดชาร์จ', 'ไดสตาร์ท', 'ไฟโชว์', 'ไฟหน้า', 'ฟิวส์', 'ระบบไฟ'],
    rootCauseHint: 'แบตเตอรี่เสื่อมอายุ (เกิน 1.5–2 ปี) หรือไดชาร์จจ่ายไฟไม่เสถียร',
    actionPlanHint: 'เพิ่มบริการตรวจวัดค่า CCA แบตเตอรี่ฟรีทุกคันที่เข้าอู่ เพื่อป้องกันรถลูกค้าสตาร์ทไม่ติดและเพิ่มยอดขายแบตเตอรี่',
  },
  {
    id: 'car-ac',
    label: 'ระบบแอร์รถยนต์',
    color: '#06b6d4',
    keywords: ['แอร์ไม่เย็น', 'แอร์รถ', 'ตู้แอร์', 'คอมแอร์', 'พัดลมแอร์', 'ล้างตู้แอร์'],
    rootCauseHint: 'ตู้แอร์รั่วซึม คลัตช์คอมแอร์สึก หรือกรองแอร์อุดตัน',
    actionPlanHint: 'เตรียมเครื่องล้างตู้แอร์แบบส่องกล้องและอะไหล่คลัตช์แอร์ เพื่อเสนอบริการจบไวไม่ต้องรื้อคอนโซลเมื่อไม่จำเป็น',
  },
];

const IT_MOBILE_CATEGORIES: IssueCategoryPreset[] = [
  {
    id: 'it-screen',
    label: 'หน้าจอแตก / จอแสดงผลผิดปกติ',
    color: '#f97316',
    keywords: ['จอแตก', 'หน้าจอ', 'จอดำ', 'จอเป็นเส้น', 'ทัชสกรีน', 'สัมผัสไม่ได้', 'จอกระพริบ', 'กระจกจอ'],
    rootCauseHint: 'เกิดจากการตกกระแทกหรือสายแพรจอเสื่อมสภาพ',
    actionPlanHint: 'สต็อกอะไหล่จอรุ่นยอดนิยมและเสนอฟิล์มกันกระแทก/เคสกันตกหลังซ่อมเพื่อเพิ่มยอดขายต่อบิล',
  },
  {
    id: 'it-battery-charge',
    label: 'แบตเตอรี่เสื่อม / ชาร์จไม่เข้า',
    color: '#f59e0b',
    keywords: ['แบตเสื่อม', 'แบตบวม', 'แบตหมดไว', 'ชาร์จไม่เข้า', 'ตูดชาร์จ', 'พอร์ตชาร์จ', 'อะแดปเตอร์'],
    rootCauseHint: 'รอบการชาร์จแบตเตอรี่ครบอายุการใช้งาน หรือพอร์ตชาร์จสกปรก/ช็อตจากสายชาร์จไม่ได้มาตรฐาน',
    actionPlanHint: 'จัดโปรโมชันเปลี่ยนแบตเตอรี่รอรับได้ภายใน 45 นาที พร้อมรับประกันชัดเจนเพื่อสร้างความมั่นใจ',
  },
  {
    id: 'it-board-power',
    label: 'เปิดไม่ติด / เมนบอร์ด / เครื่องตกน้ำ',
    color: '#ef4444',
    keywords: ['เปิดไม่ติด', 'ตกน้ำ', 'โดนน้ำ', 'ช็อต', 'เมนบอร์ด', 'บอร์ดเสีย', 'ค้างโลโก้', 'รีสตาร์ทเอง', 'เครื่องร้อน'],
    rootCauseHint: 'ความชื้นกัดกร่อนวงจรหรือไอซีภาคจ่ายไฟบนเมนบอร์ดลัดวงจร',
    actionPlanHint: 'คัดแยกเป็นงานซ่อมละเอียด (Deep Repair) แจ้งกรอบเวลาตรวจเช็กชัดเจน และสำรองข้อมูลลูกค้าก่อนซ่อมทุกครั้ง',
  },
  {
    id: 'it-software',
    label: 'ซอฟต์แวร์ / ลงโปรแกรม / อัปเกรด',
    color: '#3b82f6',
    keywords: ['ลงวินโดวส์', 'windows', 'โปรแกรม', 'ไวรัส', 'เครื่องช้า', 'อัปเกรด', 'ssd', 'ram', 'กู้ข้อมูล', 'ล้างเครื่อง'],
    rootCauseHint: 'พื้นที่จัดเก็บเต็ม ระบบปฏิบัติการเสียหาย หรือสเปกฮาร์ดดิสก์เดิมช้าไม่รองรับงานปัจจุบัน',
    actionPlanHint: 'จัดแพ็กเกจอัปเกรด SSD + เพิ่ม RAM พร้อมทำความสะอาดระบายความร้อนเครื่องแบบเหมาจ่ายคุ้มค่า',
  },
  {
    id: 'it-camera-audio',
    label: 'กล้อง / ลำโพง / ไมค์ / ปุ่มกด',
    color: '#a855f7',
    keywords: ['กล้อง', 'ลำโพง', 'ไมค์', 'เสียงไม่ออก', 'ไม่ได้ยิน', 'ปุ่มกด', 'wifi', 'สัญญาณ', 'คีย์บอร์ด'],
    rootCauseHint: 'ฝุ่น/ความชื้นสะสมในโมดูลลำโพง-ไมค์ หรือสายแพรปุ่มกดสึกหรอ',
    actionPlanHint: 'ใช้เช็กลิสต์ทดสอบฟังก์ชันครบทุกจุด (QC 12 จุด) ทั้งก่อนรับเครื่องและก่อนส่งมอบคืนลูกค้า',
  },
];

const FURNITURE_CATEGORIES: IssueCategoryPreset[] = [
  {
    id: 'furn-upholstery',
    label: 'หุ้มหนัง / เปลี่ยนผ้าบุใหม่',
    color: '#f97316',
    keywords: ['หนังลอก', 'หนังแตก', 'ผ้าขาด', 'หุ้มใหม่', 'เปลี่ยนหนัง', 'เปลี่ยนผ้า', 'รอยข่วน'],
    rootCauseHint: 'วัสดุหนังเทียมหรือผ้าหุ้มเดิมเสื่อมสภาพตามอายุการใช้งานหรือรอยขีดข่วนสัตว์เลี้ยง',
    actionPlanHint: 'เตรียมแคตตาล็อกหนังแท้ หนัง PVC และผ้ากันรอยข่วนสัตว์เลี้ยง (Pet-Friendly) เพื่อให้ลูกค้าอัปเกรดวัสดุได้ง่าย',
  },
  {
    id: 'furn-cushion',
    label: 'เบาะยุบ / เสริมฟองน้ำ / สปริง',
    color: '#3b82f6',
    keywords: ['เบาะยุบ', 'ฟองน้ำ', 'สปริง', 'นั่งจม', 'พนักพิงยุบ', 'เสริมเบาะ'],
    rootCauseHint: 'ฟองน้ำความหนาแน่นต่ำยุบตัวหรือสายพาน/สปริงรับน้ำหนักหย่อน',
    actionPlanHint: 'แนะนำฟองน้ำอัดความหนาแน่นสูงพร้อมเสริมสายพานรับน้ำหนัก และรับประกันการยุบตัวหลังซ่อม',
  },
  {
    id: 'furn-frame',
    label: 'โครงสร้างไม้ / ขาโซฟา / กลไกปรับเอน',
    color: '#ef4444',
    keywords: ['โครงหัก', 'ขาหัก', 'ไม้ผุ', 'โยก', 'กลไก', 'ปรับเอน', 'รีไคลเนอร์', 'มอเตอร์'],
    rootCauseHint: 'โครงไม้รับน้ำหนักเกินจุดต่อ หรือชุดเฟือง/มอเตอร์ปรับเอนสึกหรอ',
    actionPlanHint: 'ให้ลูกค้าถ่ายรูป/วิดีโอจุดชำรุดผ่าน LINE ก่อนเข้าประเมิน เพื่อเตรียมอะไหล่ขาและชุดกลไกไปตรงรุ่น',
  },
  {
    id: 'furn-clean',
    label: 'ซักทำความสะอาด / ขจัดคราบ',
    color: '#10b981',
    keywords: ['ซักโซฟา', 'ทำความสะอาด', 'คราบ', 'กลิ่นอับ', 'ไรฝุ่น'],
    serviceMatch: 'CLEANING',
    rootCauseHint: 'คราบสะสมและฝุ่นละอองจากการใช้งานในครัวเรือนหรือสำนักงาน',
    actionPlanHint: 'ต่อยอดแพ็กเกจซักโซฟา-พรมราย 6 เดือนควบคู่การเคลือบสเปรย์กันน้ำ/คราบสกปรก',
  },
];

const GENERAL_SERVICE_CATEGORIES: IssueCategoryPreset[] = [
  {
    id: 'gen-plumbing-leak',
    label: 'ท่อรั่ว / น้ำซึม / ระบบประปา-ปั๊มน้ำ',
    color: '#06b6d4',
    keywords: ['น้ำรั่ว', 'น้ำซึม', 'ท่อแตก', 'ท่อตัน', 'ปั๊มน้ำ', 'น้ำไม่ไหล', 'ก๊อกน้ำ', 'ชักโครก', 'ประปา', 'น้ำหยด'],
    rootCauseHint: 'ข้อต่อท่อเสื่อมสภาพ แรงดันปั๊มน้ำผิดปกติ หรือสิ่งปฏิกูลอุดตันในท่อระบาย',
    actionPlanHint: 'จัดชุดเครื่องมือตรวจหาจุดรั่วและอะไหล่ข้อต่อ/ซีลยางมาตรฐานติดรถช่างเพื่อลดการวิ่งซื้ออะไหล่หน้างาน',
  },
  {
    id: 'gen-electrical',
    label: 'ระบบไฟฟ้า / ไฟดับ / อุปกรณ์ไม่ทำงาน',
    color: '#ef4444',
    keywords: ['ไฟดับ', 'ไฟช็อต', 'เบรกเกอร์', 'ปลั๊ก', 'สวิตช์', 'หลอดไฟ', 'เปิดไม่ติด', 'ไฟไม่เข้า', 'สายไฟ', 'ไฟฟ้า'],
    rootCauseHint: 'จุดต่อสายไฟหลวม โหลดไฟฟ้าเกินพิกัด หรืออุปกรณ์ตัดไฟเสื่อมสภาพ',
    actionPlanHint: 'จัดคิวเร่งด่วนสำหรับงานไฟฟ้าลัดวงจร และเสนอตรวจเช็กตู้คอนซูมเมอร์/สายดินเพื่อความปลอดภัยระยะยาว',
  },
  {
    id: 'gen-cctv-network',
    label: 'กล้องวงจรปิด / สัญญาณภาพ / เครือข่าย',
    color: '#a855f7',
    keywords: ['กล้อง', 'cctv', 'ภาพไม่ขึ้น', 'ดูออนไลน์', 'บันทึกไม่ติด', 'ฮาร์ดดิสก์', 'อินเทอร์เน็ต', 'สัญญาณ'],
    rootCauseHint: 'อะแดปเตอร์จ่ายไฟกล้องเสื่อม สายสัญญาณชำรุด หรือฮาร์ดดิสก์เครื่องบันทึกเต็ม/เสีย',
    actionPlanHint: 'สำรองอะแดปเตอร์ หัว BNC/LAN และฮาร์ดดิสก์สำหรับงาน CCTV โดยเฉพาะเพื่อเปลี่ยนจบงานในครั้งเดียว',
  },
  {
    id: 'gen-cooling',
    label: 'ระบบทำความเย็น / เครื่องปรับอากาศ',
    color: '#3b82f6',
    keywords: ['แอร์', 'ไม่เย็น', 'ความเย็น', 'ตู้เย็น', 'น้ำยาแอร์'],
    rootCauseHint: 'ระบบระบายความร้อนสกปรกอุดตันหรือสารทำความเย็นรั่วซึม',
    actionPlanHint: 'วางแผนบำรุงรักษาล้างทำความสะอาดคอยล์ตามรอบเพื่อลดอัตราการเสียซ้ำ',
  },
  {
    id: 'gen-maintenance',
    label: 'ล้าง / บำรุงรักษาตรวจเช็กตามระยะ',
    color: '#10b981',
    keywords: ['ล้าง', 'ทำความสะอาด', 'บำรุงรักษา', 'เช็กระยะ', 'ตรวจเช็กประจำปี', 'ดูแลรักษา'],
    serviceMatch: 'CLEANING',
    rootCauseHint: 'งานดูแลรักษาเชิงป้องกันตามรอบเวลาเพื่อยืดอายุอุปกรณ์',
    actionPlanHint: 'จัดทำระบบสมาชิกหรือแจ้งเตือนรอบบำรุงรักษาถัดไปผ่าน LINE OA เพื่อรักษาลูกค้าเก่า',
  },
  {
    id: 'gen-installation',
    label: 'ติดตั้ง / ย้ายจุด / ต่อเติมอุปกรณ์',
    color: '#f59e0b',
    keywords: ['ติดตั้ง', 'ย้ายจุด', 'เดินสายใหม่', 'ประกอบ', 'ติดตั้งใหม่'],
    serviceMatch: 'INSTALLATION',
    rootCauseHint: 'ความต้องการขยายจุดติดตั้งหรือเปลี่ยนอุปกรณ์ชุดใหม่ของลูกค้า',
    actionPlanHint: 'ใช้แบบฟอร์มขอรูปถ่ายจุดติดตั้งล่วงหน้าในแชทบอท เพื่อประเมินวัสดุและเวลาทำงานได้แม่นยำ',
  },
];

const FALLBACK_REPAIR_PRESET: IssueCategoryPreset = {
  id: 'general-repair',
  label: 'ซ่อมแซมอาการเสียทั่วไป',
  color: '#f97316',
  keywords: [],
  rootCauseHint: 'เป็นงานแจ้งซ่อมอาการเสียเฉพาะจุดหรือข้อความแจ้งอาการที่ยังไม่ได้ระบุหมวดย่อยชัดเจน',
  actionPlanHint: 'ปรับคำถามใน AI Chatbot ให้เก็บอาการเสียย่อยชัดเจนขึ้น และให้ช่างบันทึกสาเหตุจริงหลังซ่อมเสร็จทุกครั้ง',
};

export function getPresetIssueCategoriesForStore(storeCategory = ''): IssueCategoryPreset[] {
  const c = storeCategory.toLowerCase();
  if (c.includes('แอร์') || c.includes('ความเย็น')) {
    return [...AIR_CATEGORIES, FALLBACK_REPAIR_PRESET];
  }
  if (c.includes('รถ') || c.includes('อู่') || c.includes('ออโต้')) {
    return [...CAR_CATEGORIES, FALLBACK_REPAIR_PRESET];
  }
  if (c.includes('มือถือ') || c.includes('ไอที') || c.includes('คอมพิวเตอร์') || c.includes('โน้ตบุ๊ก') || c.includes('โน๊ตบุ๊ค')) {
    return [...IT_MOBILE_CATEGORIES, FALLBACK_REPAIR_PRESET];
  }
  if (c.includes('โซฟา') || c.includes('เฟอร์นิเจอร์')) {
    return [...FURNITURE_CATEGORIES, FALLBACK_REPAIR_PRESET];
  }
  return [...GENERAL_SERVICE_CATEGORIES, FALLBACK_REPAIR_PRESET];
}

export function classifyTicketIssueCategory(
  ticket: AnalyticsTicketInput,
  storeCategory = ''
): ClassifiedIssue {
  const presets = getPresetIssueCategoriesForStore(storeCategory);

  // 1. ถ้ามีการระบุหมวดหมู่ปัญหาไว้อย่างชัดเจนใน extraDetails._issueCategory ให้ใช้ค่านั้นก่อน
  const explicitRaw =
    ticket.extraDetails && typeof ticket.extraDetails === 'object'
      ? String((ticket.extraDetails as Record<string, unknown>)._issueCategory ?? '').trim()
      : '';

  if (explicitRaw && explicitRaw !== 'AUTO') {
    const matchedPreset = presets.find(
      (p) => p.id === explicitRaw || p.label.toLowerCase() === explicitRaw.toLowerCase()
    );
    if (matchedPreset) {
      return {
        id: matchedPreset.id,
        label: matchedPreset.label,
        color: matchedPreset.color,
        isExplicit: true,
        rootCauseHint: matchedPreset.rootCauseHint,
        actionPlanHint: matchedPreset.actionPlanHint,
      };
    }
    return {
      id: `custom-${explicitRaw}`,
      label: explicitRaw,
      color: CATEGORY_PALETTE[Math.abs(hashString(explicitRaw)) % CATEGORY_PALETTE.length],
      isExplicit: true,
      rootCauseHint: 'หมวดหมู่ปัญหาที่ผู้ดูแลร้านกำหนดเองสำหรับติดตามเคสเฉพาะทาง',
      actionPlanHint: 'ติดตามความถี่และระยะเวลาแก้ไขของหมวดปัญหานี้เพื่อจัดเตรียมทีมช่างและอะไหล่ให้เหมาะสม',
    };
  }

  // 2. วิเคราะห์จากข้อความอาการเสีย + หัวข้อ + ฟิลด์เพิ่มเติมของใบงาน
  const extraText =
    ticket.extraDetails && typeof ticket.extraDetails === 'object'
      ? Object.entries(ticket.extraDetails)
          .filter(([k]) => !k.startsWith('_'))
          .map(([, v]) => (typeof v === 'string' ? v : ''))
          .join(' ')
      : '';

  const fullText = `${ticket.symptom || ''} ${ticket.subject || ''} ${extraText}`.toLowerCase();

  for (const preset of presets) {
    if (preset.keywords.length > 0 && preset.keywords.some((kw) => fullText.includes(kw.toLowerCase()))) {
      return {
        id: preset.id,
        label: preset.label,
        color: preset.color,
        isExplicit: false,
        rootCauseHint: preset.rootCauseHint,
        actionPlanHint: preset.actionPlanHint,
      };
    }
  }

  // 3. ตรวจสอบจากฟิลด์ service (CLEANING / INSTALLATION) กรณีข้อความไม่ได้ระบุคีย์เวิร์ดอาการเสียอื่น
  if (ticket.service) {
    const byService = presets.find((p) => p.serviceMatch === ticket.service);
    if (byService) {
      return {
        id: byService.id,
        label: byService.label,
        color: byService.color,
        isExplicit: false,
        rootCauseHint: byService.rootCauseHint,
        actionPlanHint: byService.actionPlanHint,
      };
    }
  }

  // 4. ลองตรวจในชุดหมวดหมู่บริการทั่วไปอีกครั้ง (เช่น ร้านแอร์ที่มีงานไฟฟ้า หรือร้านทั่วไปที่มีงานแอร์)
  for (const preset of GENERAL_SERVICE_CATEGORIES) {
    if (preset.keywords.some((kw) => fullText.includes(kw.toLowerCase()))) {
      return {
        id: preset.id,
        label: preset.label,
        color: preset.color,
        isExplicit: false,
        rootCauseHint: preset.rootCauseHint,
        actionPlanHint: preset.actionPlanHint,
      };
    }
  }

  return {
    id: FALLBACK_REPAIR_PRESET.id,
    label: FALLBACK_REPAIR_PRESET.label,
    color: FALLBACK_REPAIR_PRESET.color,
    isExplicit: false,
    rootCauseHint: FALLBACK_REPAIR_PRESET.rootCauseHint,
    actionPlanHint: FALLBACK_REPAIR_PRESET.actionPlanHint,
  };
}

function hashString(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (h << 5) - h + str.charCodeAt(i);
    h |= 0;
  }
  return h;
}

function calcDeltaPercent(current: number, previous: number): number | null {
  if (previous <= 0) {
    return current > 0 ? null : 0;
  }
  return Math.round(((current - previous) / previous) * 100);
}

const SLA_OVERDUE_MS = 24 * 60 * 60 * 1000;

export function checkTicketOverdue(
  ticket: AnalyticsTicketInput,
  nowMs: number = Date.now(),
  todayYmd: string = toLocalYmd(new Date(nowMs))
): boolean {
  if (ticket.status === 'COMPLETED' || ticket.status === 'CANCELLED') return false;
  if (ticket.status === 'PENDING' && ticket.createdAt) {
    const createdMs = Date.parse(ticket.createdAt);
    if (!Number.isNaN(createdMs) && nowMs - createdMs > SLA_OVERDUE_MS) return true;
  }
  const prefYmd = normalizeAnyDateToYmd(ticket.preferredDate);
  return Boolean(prefYmd && prefYmd < todayYmd);
}

function extractConciseSymptomLabel(ticket: AnalyticsTicketInput): string {
  const raw = (ticket.symptom && ticket.symptom !== '-' ? ticket.symptom : ticket.subject) || '';
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!cleaned) return 'ไม่ระบุรายละเอียดอาการ';
  return cleaned.length > 42 ? `${cleaned.slice(0, 42)}…` : cleaned;
}

function getChannelDisplayLabel(channel?: string): string {
  if (!channel) return 'LINE OA';
  if (channel === 'Walk-in') return 'หน้าร้าน / โทรศัพท์';
  return channel;
}

// ===========================
// Time-Series Trend Bucket Builders
// ===========================
function buildTrendBucketsForWindow(
  selection: PeriodSelection,
  window: PeriodWindow,
  ticketsInPeriod: {
    resolvedDate: string;
    status: AnalyticsTicketInput['status'];
    priority?: AnalyticsTicketInput['priority'];
    cost?: number;
    issueCategory: ClassifiedIssue;
  }[]
): { trendBuckets: TrendBucketItem[]; monthlySummaryBuckets: TrendBucketItem[] } {
  const makeBucket = (
    key: string,
    label: string,
    shortLabel: string,
    startDate: string,
    endDate: string
  ): TrendBucketItem => {
    const matching = ticketsInPeriod.filter(
      (t) => t.resolvedDate >= startDate && t.resolvedDate <= endDate
    );
    const byCategory: Record<string, number> = {};
    let completed = 0;
    let urgent = 0;
    let revenue = 0;

    for (const t of matching) {
      byCategory[t.issueCategory.label] = (byCategory[t.issueCategory.label] || 0) + 1;
      if (t.status === 'COMPLETED') {
        completed += 1;
        revenue += Number(t.cost) || 0;
      }
      if (t.priority === 'URGENT') urgent += 1;
    }

    let topCategoryLabel = '-';
    let topCategoryMax = 0;
    for (const [cat, cnt] of Object.entries(byCategory)) {
      if (cnt > topCategoryMax) {
        topCategoryMax = cnt;
        topCategoryLabel = cat;
      }
    }

    return {
      key,
      label,
      shortLabel,
      startDate,
      endDate,
      total: matching.length,
      completed,
      urgent,
      revenue,
      byCategory,
      topCategoryLabel,
    };
  };

  if (window.mode === 'weekly') {
    const buckets: TrendBucketItem[] = [];
    for (let i = 0; i < 7; i++) {
      const ymd = shiftYmdDays(window.startDate, i);
      const d = parseYmdToLocalDate(ymd)!;
      const dayName = THAI_WEEKDAYS_SHORT[d.getDay()];
      buckets.push(
        makeBucket(
          ymd,
          `${dayName} ${d.getDate()} ${THAI_MONTHS_SHORT[d.getMonth()]}`,
          `${dayName} ${d.getDate()}`,
          ymd,
          ymd
        )
      );
    }
    return { trendBuckets: buckets, monthlySummaryBuckets: buckets };
  }

  if (window.mode === 'yearly') {
    const year = selection.year;
    const buckets: TrendBucketItem[] = [];
    for (let m = 0; m < 12; m++) {
      const mm = String(m + 1).padStart(2, '0');
      const lastDay = new Date(year, m + 1, 0).getDate();
      const start = `${year}-${mm}-01`;
      const end = `${year}-${mm}-${String(lastDay).padStart(2, '0')}`;
      buckets.push(
        makeBucket(
          `${year}-${mm}`,
          `${THAI_MONTHS_FULL[m]} ${year + 543}`,
          THAI_MONTHS_SHORT[m],
          start,
          end
        )
      );
    }
    return { trendBuckets: buckets, monthlySummaryBuckets: buckets };
  }

  if (window.mode === 'all') {
    // แสดงแนวโน้มรายเดือนย้อนหลัง 6 เดือน (อ้างอิงจากเดือนล่าสุดที่มีข้อมูล หรือเดือนปัจจุบัน)
    const dates = ticketsInPeriod.map((t) => t.resolvedDate).filter(Boolean).sort();
    const latestDate = dates.length > 0 ? parseYmdToLocalDate(dates[dates.length - 1]) : null;
    const anchor = latestDate || new Date();
    const buckets: TrendBucketItem[] = [];
    for (let offset = 5; offset >= 0; offset--) {
      const d = new Date(anchor.getFullYear(), anchor.getMonth() - offset, 1);
      const y = d.getFullYear();
      const m = d.getMonth();
      const mm = String(m + 1).padStart(2, '0');
      const lastDay = new Date(y, m + 1, 0).getDate();
      const start = `${y}-${mm}-01`;
      const end = `${y}-${mm}-${String(lastDay).padStart(2, '0')}`;
      buckets.push(
        makeBucket(
          `${y}-${mm}`,
          `${THAI_MONTHS_SHORT[m]} ${y + 543}`,
          `${THAI_MONTHS_SHORT[m]} ${String(y + 543).slice(-2)}`,
          start,
          end
        )
      );
    }
    return { trendBuckets: buckets, monthlySummaryBuckets: buckets };
  }

  // Monthly Mode:
  // 1) Daily buckets (วันที่ 1..30/31) สำหรับกราฟแนวโน้มรายวันในเดือนนั้น
  // 2) Weekly-of-month summary buckets (สัปดาห์ที่ 1..5 ของเดือน) สำหรับตารางสรุปรายงานประจำเดือน
  const safeMonth = Math.min(11, Math.max(0, selection.month));
  const year = selection.year;
  const mm = String(safeMonth + 1).padStart(2, '0');
  const daysInMonth = new Date(year, safeMonth + 1, 0).getDate();

  const dailyBuckets: TrendBucketItem[] = [];
  for (let day = 1; day <= daysInMonth; day++) {
    const dd = String(day).padStart(2, '0');
    const ymd = `${year}-${mm}-${dd}`;
    dailyBuckets.push(
      makeBucket(
        ymd,
        `${day} ${THAI_MONTHS_SHORT[safeMonth]} ${year + 543}`,
        `${day}`,
        ymd,
        ymd
      )
    );
  }

  const weekRanges: [number, number][] = [
    [1, 7],
    [8, 14],
    [15, 21],
    [22, 28],
  ];
  if (daysInMonth >= 29) {
    weekRanges.push([29, daysInMonth]);
  }

  const weekSummaryBuckets: TrendBucketItem[] = weekRanges.map(([sDay, eDay], idx) => {
    const sYmd = `${year}-${mm}-${String(sDay).padStart(2, '0')}`;
    const eYmd = `${year}-${mm}-${String(eDay).padStart(2, '0')}`;
    return makeBucket(
      `${year}-${mm}-W${idx + 1}`,
      `สัปดาห์ที่ ${idx + 1} (${sDay}–${eDay} ${THAI_MONTHS_SHORT[safeMonth]})`,
      `สัปดาห์ ${idx + 1} (${sDay}–${eDay})`,
      sYmd,
      eYmd
    );
  });

  return { trendBuckets: dailyBuckets, monthlySummaryBuckets: weekSummaryBuckets };
}

// ===========================
// Automated Business Insights Generator
// ===========================
function buildStoreInsights(params: {
  period: PeriodWindow;
  totalTickets: number;
  prevTotalTickets: number;
  totalDeltaPercent: number | null;
  completionRate: number;
  overdueCount: number;
  urgentCount: number;
  totalRevenue: number;
  avgCsat: number | null;
  categories: IssueCategoryStat[];
  topCategory: IssueCategoryStat | null;
  fastestGrowingCategory: IssueCategoryStat | null;
  paretoTopTwoShare: number;
  peakBucket: TrendBucketItem | null;
  peakTimeSlot: { slot: string; count: number; sharePercent: number } | null;
}): BusinessInsightCard[] {
  const {
    period,
    totalTickets,
    prevTotalTickets,
    totalDeltaPercent,
    completionRate,
    overdueCount,
    urgentCount,
    totalRevenue,
    avgCsat,
    categories,
    topCategory,
    fastestGrowingCategory,
    paretoTopTwoShare,
    peakBucket,
    peakTimeSlot,
  } = params;

  if (totalTickets === 0) {
    return [
      {
        id: 'empty-period',
        type: 'trend_alert',
        severity: 'neutral',
        title: 'ยังไม่มีใบงานในช่วงเวลาที่เลือก',
        metricBadge: period.shortLabel,
        summary: `ไม่พบรายการใบงานใน${period.label} (${period.rangeText})`,
        rootCause: 'อาจเป็นช่วงเวลาที่ยังไม่มีการเปิดใบงาน หรือใบงานถูกนัดหมายไว้ในเดือน/สัปดาห์อื่น',
        recommendation: 'ลองสลับช่วงเวลาเป็นเดือนที่มีข้อมูล หรือตรวจสอบการเชื่อมต่อ Webhook ของ AI Chatbot เพื่อรับใบงานอัตโนมัติ',
      },
    ];
  }

  const insights: BusinessInsightCard[] = [];

  // Insight 1: Top #1 Most Frequent Issue Category & Root Cause
  if (topCategory) {
    const topSubText =
      topCategory.topSymptoms.length > 0
        ? `อาการย่อยที่พบบ่อย: ${topCategory.topSymptoms
            .slice(0, 2)
            .map((s) => `"${s.symptom}" (${s.count} เคส)`)
            .join(', ')}`
        : '';

    const paretoNote =
      categories.length >= 2 && paretoTopTwoShare >= 60
        ? ` (ปัญหา 2 อันดับแรกรวมกันคิดเป็น ${paretoTopTwoShare}% ของงานทั้งหมด)`
        : '';

    insights.push({
      id: 'top-issue-category',
      type: 'top_issue',
      severity: topCategory.sharePercent >= 40 ? 'high' : 'medium',
      title: `ปัญหาที่พบบ่อยอันดับ 1: ${topCategory.label}`,
      metricBadge: `${topCategory.count} เคส (${topCategory.sharePercent}%)`,
      summary: `เกิดปัญหาหมวด "${topCategory.label}" สูงที่สุดจำนวน ${topCategory.count} จาก ${totalTickets} เคส${paretoNote} ${topSubText}`.trim(),
      rootCause: topCategory.rootCauseHint,
      recommendation: topCategory.actionPlanHint,
    });
  }

  // Insight 2: Time-Series Trend & Peak Workload Alert
  const trendDirectionText =
    period.mode === 'all'
      ? `สะสมทั้งหมด ${totalTickets} เคส`
      : totalDeltaPercent === null
      ? `เพิ่มขึ้นจาก 0 เป็น ${totalTickets} เคส (${period.comparisonLabel})`
      : totalDeltaPercent > 0
      ? `เพิ่มขึ้น +${totalDeltaPercent}% จาก ${prevTotalTickets} เป็น ${totalTickets} เคส (${period.comparisonLabel})`
      : totalDeltaPercent < 0
      ? `ลดลง ${totalDeltaPercent}% จาก ${prevTotalTickets} เหลือ ${totalTickets} เคส (${period.comparisonLabel})`
      : `ทรงตัวเท่ากับช่วงก่อนหน้าที่ ${totalTickets} เคส`;

  const growthSpotText =
    fastestGrowingCategory && fastestGrowingCategory.deltaCount > 0
      ? ` โดยเฉพาะหมวด "${fastestGrowingCategory.label}" ที่เพิ่มขึ้น +${fastestGrowingCategory.deltaCount} เคส`
      : '';

  const peakText = peakBucket && peakBucket.total > 0
    ? `ช่วงที่งานหนาแน่นที่สุดคือ ${peakBucket.label} (${peakBucket.total} เคส)`
    : '';
  const slotText = peakTimeSlot
    ? `และลูกค้าเลือกช่วงเวลา "${peakTimeSlot.slot}" มากที่สุด (${peakTimeSlot.sharePercent}%)`
    : '';

  insights.push({
    id: 'trend-peak-analysis',
    type: 'trend_alert',
    severity: (totalDeltaPercent ?? 0) >= 20 ? 'high' : 'neutral',
    title: 'แนวโน้มปริมาณปัญหา & ช่วงเวลาที่งานหนาแน่น',
    metricBadge:
      period.mode === 'all'
        ? `${totalTickets} เคส`
        : totalDeltaPercent === null
        ? 'เคสใหม่'
        : `${totalDeltaPercent > 0 ? `+${totalDeltaPercent}` : totalDeltaPercent}%`,
    summary: `ปริมาณใบงาน${trendDirectionText}${growthSpotText} ${peakText} ${slotText}`.trim(),
    rootCause:
      peakBucket && peakBucket.total > 0
        ? `ความต้องการบริการกระจุกตัวในช่วง ${peakBucket.label} ซึ่งหมวด "${peakBucket.topCategoryLabel}" เป็นตัวขับเคลื่อนหลัก`
        : 'ปริมาณความต้องการกระจายตัวตามรอบการนัดหมายของลูกค้า',
    recommendation:
      peakTimeSlot
        ? `จัดตารางช่างเสริมในช่วง "${peakTimeSlot.slot}" และเกลี่ยคิวงานบำรุงรักษาที่ไม่เร่งด่วนไปยังช่วงเวลาอื่นเพื่อลดปัญหาคิวชน`
        : 'ติดตามแนวโน้มรายเดือนต่อเนื่องเพื่อวางแผนอัตรากำลังช่างล่วงหน้าก่อนเข้าช่วงพีค',
  });

  // Insight 3: SLA, Resolution Quality & Revenue Opportunity
  const categoryWithBacklog = [...categories].sort(
    (a, b) => b.overdueCount + b.urgentCount - (a.overdueCount + a.urgentCount)
  )[0];
  const topRevenueCategory = [...categories].sort((a, b) => b.revenue - a.revenue)[0];

  if (overdueCount > 0 || completionRate < 70) {
    insights.push({
      id: 'quality-sla-bottleneck',
      type: 'quality_sla',
      severity: 'high',
      title: 'จุดคอขวดงานค้าง & การรักษามาตรฐานเวลาบริการ (SLA)',
      metricBadge: `ค้าง ${overdueCount} เคส • ปิดงาน ${completionRate}%`,
      summary: `มีใบงานค้างเกินกำหนด ${overdueCount} เคส และเคสด่วน ${urgentCount} เคส (อัตราปิดงานสำเร็จปัจจุบันอยู่ที่ ${completionRate}%)`,
      rootCause:
        categoryWithBacklog && (categoryWithBacklog.overdueCount > 0 || categoryWithBacklog.urgentCount > 0)
          ? `งานค้างสะสมสูงสุดในหมวด "${categoryWithBacklog.label}" (ด่วน/ค้างรวม ${categoryWithBacklog.overdueCount + categoryWithBacklog.urgentCount} เคส) อาจเกิดจากรอจัดสรรช่างหรือรออะไหล่`
          : 'มีใบงานที่ยังไม่ได้มอบหมายช่างหรือเลยกำหนดวันนัดหมายแต่ยังไม่ได้อัปเดตสถานะปิดงาน',
      recommendation:
        'เร่งมอบหมายช่างให้ใบงานที่ค้างเกิน 24 ชม. ทันที และใช้ฟีเจอร์ส่งลิงก์ติดตามสถานะแจ้งลูกค้าเพื่อลดความกังวลและป้องกันรีวิวคะแนนต่ำ',
    });
  } else {
    const csatText = avgCsat !== null ? ` คะแนนความพึงพอใจเฉลี่ยสูงถึง ${avgCsat.toFixed(1)}/5.0` : '';
    const revText =
      topRevenueCategory && topRevenueCategory.revenue > 0
        ? ` หมวดที่ทำรายได้สูงสุดคือ "${topRevenueCategory.label}" (฿${topRevenueCategory.revenue.toLocaleString()})`
        : totalRevenue > 0
        ? ` รายได้รวมที่บันทึกแล้ว ฿${totalRevenue.toLocaleString()}`
        : '';

    insights.push({
      id: 'revenue-service-opportunity',
      type: 'revenue_opportunity',
      severity: 'positive',
      title: 'ประสิทธิภาพการปิดงาน & โอกาสต่อยอดรายได้ร้านค้า',
      metricBadge: `ปิดงานสำเร็จ ${completionRate}%`,
      summary: `ทีมงานรักษาอัตราปิดงานสำเร็จได้ดีที่ ${completionRate}% โดยไม่มีงานค้างเกินกำหนด${csatText}${revText}`,
      rootCause: 'การคัดแยกอาการและจ่ายงานให้ช่างตรงความถนัดช่วยให้ปิดงานได้รวดเร็วและลูกค้าพึงพอใจ',
      recommendation:
        'ต่อยอดรายได้ด้วยการส่งข้อความเชิญชวนลูกค้าที่ปิดงานแล้วให้จองคิวบำรุงรักษารอบถัดไป และบันทึกรายการใบเสร็จทุกใบงานเพื่อวิเคราะห์กำไรต่อหมวดบริการ',
    });
  }

  return insights;
}

// ===========================
// Main Analytics Computation Entrypoint
// ===========================
export function computeBusinessAnalytics(params: {
  tickets: AnalyticsTicketInput[];
  storeCategory?: string;
  selection: PeriodSelection;
  reviews?: { ticketCode?: string; rating: number; createdAt?: string }[];
  nowMs?: number;
}): BusinessAnalyticsReport {
  const {
    tickets,
    storeCategory = '',
    selection,
    reviews = [],
    nowMs = Date.now(),
  } = params;

  const dateBasis: AnalyticsDateBasis = selection.dateBasis || 'preferredDate';
  const todayYmd = toLocalYmd(new Date(nowMs));

  // Map review ratings by ticketCode as fallback if ticket doesn't have csatRating directly
  const reviewByCode = new Map<string, number>();
  for (const rv of reviews) {
    if (rv.ticketCode && rv.ticketCode !== '-' && Number.isFinite(rv.rating)) {
      reviewByCode.set(rv.ticketCode.trim(), rv.rating);
    }
  }

  const enrichedAll = tickets.map((t) => {
    const resolvedDate = resolveTicketDateYmd(t, dateBasis);
    const issueCategory = classifyTicketIssueCategory(t, storeCategory);
    const isOverdue = checkTicketOverdue(t, nowMs, todayYmd);
    const csatRating =
      typeof t.csatRating === 'number' && t.csatRating > 0
        ? t.csatRating
        : reviewByCode.get((t.trackingCode || '').trim());
    return {
      ...t,
      csatRating,
      resolvedDate,
      issueCategory,
      isOverdue,
    };
  });

  const period = buildPeriodWindow(
    selection,
    enrichedAll.map((t) => t.resolvedDate).filter(Boolean)
  );

  const inWindow = (ymd: string, start: string, end: string) => {
    if (!start || !end) return false;
    if (period.mode === 'all') return true;
    return Boolean(ymd && ymd >= start && ymd <= end);
  };

  const currentTickets = enrichedAll.filter((t) =>
    inWindow(t.resolvedDate, period.startDate, period.endDate)
  );
  const prevTickets =
    period.mode === 'all'
      ? []
      : enrichedAll.filter((t) =>
          inWindow(t.resolvedDate, period.prevStartDate, period.prevEndDate)
        );

  const totalTickets = currentTickets.length;
  const prevTotalTickets = prevTickets.length;
  const totalDeltaPercent =
    period.mode === 'all' ? null : calcDeltaPercent(totalTickets, prevTotalTickets);

  const completedTickets = currentTickets.filter((t) => t.status === 'COMPLETED');
  const prevCompletedTickets = prevTickets.filter((t) => t.status === 'COMPLETED');
  const inProgressCount = currentTickets.filter((t) => t.status === 'IN_PROGRESS').length;
  const assignedCount = currentTickets.filter((t) => t.status === 'ASSIGNED').length;
  const pendingCount = currentTickets.filter((t) => t.status === 'PENDING').length;
  const cancelledCount = currentTickets.filter((t) => t.status === 'CANCELLED').length;
  const urgentCount = currentTickets.filter((t) => t.priority === 'URGENT').length;
  const overdueCount = currentTickets.filter((t) => t.isOverdue).length;

  const completionRate =
    totalTickets > 0 ? Math.round((completedTickets.length / totalTickets) * 100) : 0;
  const prevCompletionRate =
    prevTotalTickets > 0
      ? Math.round((prevCompletedTickets.length / prevTotalTickets) * 100)
      : 0;

  const totalRevenue = completedTickets.reduce((s, t) => s + (Number(t.cost) || 0), 0);
  const prevTotalRevenue = prevCompletedTickets.reduce((s, t) => s + (Number(t.cost) || 0), 0);
  const revenueDeltaPercent =
    period.mode === 'all' ? null : calcDeltaPercent(totalRevenue, prevTotalRevenue);
  const avgTicketValue =
    completedTickets.length > 0 ? Math.round(totalRevenue / completedTickets.length) : 0;

  // CSAT in period
  const ratedTickets = currentTickets.filter(
    (t) => typeof t.csatRating === 'number' && t.csatRating >= 1 && t.csatRating <= 5
  );
  let avgCsat: number | null = null;
  let ratedCount = ratedTickets.length;
  if (ratedTickets.length > 0) {
    avgCsat =
      Math.round(
        (ratedTickets.reduce((s, t) => s + (t.csatRating || 0), 0) / ratedTickets.length) * 10
      ) / 10;
  } else if (reviews.length > 0) {
    const periodReviews = reviews.filter((r) => {
      if (period.mode === 'all') return true;
      const d = normalizeAnyDateToYmd(r.createdAt);
      return Boolean(d && d >= period.startDate && d <= period.endDate);
    });
    if (periodReviews.length > 0) {
      ratedCount = periodReviews.length;
      avgCsat =
        Math.round(
          (periodReviews.reduce((s, r) => s + r.rating, 0) / periodReviews.length) * 10
        ) / 10;
    }
  }

  // Group by Issue Category
  const catMap = new Map<
    string,
    {
      meta: ClassifiedIssue;
      items: typeof currentTickets;
      prevCount: number;
    }
  >();

  for (const t of currentTickets) {
    const key = t.issueCategory.label;
    const existing = catMap.get(key);
    if (existing) {
      existing.items.push(t);
    } else {
      catMap.set(key, { meta: t.issueCategory, items: [t], prevCount: 0 });
    }
  }

  for (const pt of prevTickets) {
    const key = pt.issueCategory.label;
    const existing = catMap.get(key);
    if (existing) {
      existing.prevCount += 1;
    } else {
      catMap.set(key, { meta: pt.issueCategory, items: [], prevCount: 1 });
    }
  }

  const categories: IssueCategoryStat[] = Array.from(catMap.values())
    .filter((entry) => entry.items.length > 0)
    .map((entry, idx) => {
      const count = entry.items.length;
      const completed = entry.items.filter((t) => t.status === 'COMPLETED');
      const inProg = entry.items.filter(
        (t) => t.status === 'IN_PROGRESS' || t.status === 'ASSIGNED'
      ).length;
      const pending = entry.items.filter((t) => t.status === 'PENDING').length;
      const urgent = entry.items.filter((t) => t.priority === 'URGENT').length;
      const overdue = entry.items.filter((t) => t.isOverdue).length;
      const revenue = completed.reduce((s, t) => s + (Number(t.cost) || 0), 0);
      const rated = entry.items.filter(
        (t) => typeof t.csatRating === 'number' && t.csatRating >= 1
      );
      const catCsat =
        rated.length > 0
          ? Math.round(
              (rated.reduce((s, t) => s + (t.csatRating || 0), 0) / rated.length) * 10
            ) / 10
          : null;

      // Top sub-symptoms inside this category
      const symCounts = new Map<string, number>();
      for (const item of entry.items) {
        const sym = extractConciseSymptomLabel(item);
        symCounts.set(sym, (symCounts.get(sym) || 0) + 1);
      }
      const topSymptoms: SubSymptomCount[] = Array.from(symCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([symptom, c]) => ({ symptom, count: c }));

      return {
        id: entry.meta.id,
        label: entry.meta.label,
        color: entry.meta.color || CATEGORY_PALETTE[idx % CATEGORY_PALETTE.length],
        count,
        prevCount: entry.prevCount,
        deltaCount: count - entry.prevCount,
        deltaPercent:
          period.mode === 'all' ? null : calcDeltaPercent(count, entry.prevCount),
        sharePercent: totalTickets > 0 ? Math.round((count / totalTickets) * 100) : 0,
        completedCount: completed.length,
        inProgressCount: inProg,
        pendingCount: pending,
        urgentCount: urgent,
        overdueCount: overdue,
        completionRate: count > 0 ? Math.round((completed.length / count) * 100) : 0,
        revenue,
        avgRevenue: completed.length > 0 ? Math.round(revenue / completed.length) : 0,
        avgCsat: catCsat,
        ratedCount: rated.length,
        topSymptoms,
        rootCauseHint: entry.meta.rootCauseHint,
        actionPlanHint: entry.meta.actionPlanHint,
      };
    })
    .sort((a, b) => b.count - a.count || b.revenue - a.revenue);

  // Ensure distinct colors for top displayed categories if two shared fallback color
  const usedColors = new Set<string>();
  categories.forEach((cat, idx) => {
    if (usedColors.has(cat.color)) {
      const alt = CATEGORY_PALETTE.find((c) => !usedColors.has(c)) || CATEGORY_PALETTE[idx % CATEGORY_PALETTE.length];
      cat.color = alt;
    }
    usedColors.add(cat.color);
  });

  const topCategory = categories[0] || null;
  const fastestGrowingCategory =
    period.mode === 'all'
      ? null
      : [...categories]
          .filter((c) => c.deltaCount > 0)
          .sort((a, b) => b.deltaCount - a.deltaCount)[0] || null;

  const topTwoCount = (categories[0]?.count || 0) + (categories[1]?.count || 0);
  const paretoTopTwoShare =
    totalTickets > 0 ? Math.round((topTwoCount / totalTickets) * 100) : 0;

  // Trend Buckets
  const { trendBuckets, monthlySummaryBuckets } = buildTrendBucketsForWindow(
    selection,
    period,
    currentTickets
  );

  // For peak bucket in monthly mode, prefer weekly-of-month summary if daily max is tied at 1, or pick highest non-zero bucket
  const candidatePeakSource =
    period.mode === 'monthly' ? monthlySummaryBuckets : trendBuckets;
  const peakBucket =
    [...candidatePeakSource].filter((b) => b.total > 0).sort((a, b) => b.total - a.total)[0] ||
    null;

  // Peak time slot
  const slotMap = new Map<string, number>();
  for (const t of currentTickets) {
    const slot = (t.timeSlot || '').trim();
    if (slot && slot !== '-') {
      slotMap.set(slot, (slotMap.get(slot) || 0) + 1);
    }
  }
  const topSlotEntry = Array.from(slotMap.entries()).sort((a, b) => b[1] - a[1])[0];
  const peakTimeSlot = topSlotEntry
    ? {
        slot: topSlotEntry[0],
        count: topSlotEntry[1],
        sharePercent: totalTickets > 0 ? Math.round((topSlotEntry[1] / totalTickets) * 100) : 0,
      }
    : null;

  // Channel stats
  const channelKeys = ['LINE OA', 'Walk-in', 'Voicebot'];
  const extraChannels = Array.from(
    new Set(currentTickets.map((t) => t.channel || 'LINE OA'))
  ).filter((c) => !channelKeys.includes(c));

  const channels: ChannelStatRow[] = [...channelKeys, ...extraChannels].map((ch) => {
    const list = currentTickets.filter((t) => (t.channel || 'LINE OA') === ch);
    const done = list.filter((t) => t.status === 'COMPLETED');
    return {
      channel: ch,
      label: getChannelDisplayLabel(ch),
      count: list.length,
      sharePercent: totalTickets > 0 ? Math.round((list.length / totalTickets) * 100) : 0,
      completedCount: done.length,
      revenue: done.reduce((s, t) => s + (Number(t.cost) || 0), 0),
    };
  });

  // Technician stats
  const techBuckets = new Map<string, typeof currentTickets>();
  for (const t of currentTickets) {
    const techName = (t.assignedTechName || '').trim() || 'ยังไม่ระบุช่าง';
    const arr = techBuckets.get(techName) || [];
    arr.push(t);
    techBuckets.set(techName, arr);
  }

  const technicians: TechnicianStatRow[] = Array.from(techBuckets.entries())
    .map(([techName, list]) => {
      const done = list.filter((t) => t.status === 'COMPLETED');
      const active = list.filter(
        (t) => t.status !== 'COMPLETED' && t.status !== 'CANCELLED'
      );
      const rated = list.filter(
        (t) => typeof t.csatRating === 'number' && t.csatRating >= 1
      );
      const catFreq = new Map<string, number>();
      for (const item of list) {
        catFreq.set(item.issueCategory.label, (catFreq.get(item.issueCategory.label) || 0) + 1);
      }
      const topCat = Array.from(catFreq.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || '-';
      return {
        techName,
        totalJobs: list.length,
        completedJobs: done.length,
        activeJobs: active.length,
        completionRate: list.length > 0 ? Math.round((done.length / list.length) * 100) : 0,
        revenue: done.reduce((s, t) => s + (Number(t.cost) || 0), 0),
        avgCsat:
          rated.length > 0
            ? Math.round(
                (rated.reduce((s, t) => s + (t.csatRating || 0), 0) / rated.length) * 10
              ) / 10
            : null,
        ratedCount: rated.length,
        topCategory: topCat,
      };
    })
    .sort((a, b) => {
      if ((a.techName === 'ยังไม่ระบุช่าง') !== (b.techName === 'ยังไม่ระบุช่าง')) {
        return a.techName === 'ยังไม่ระบุช่าง' ? 1 : -1;
      }
      return b.completedJobs - a.completedJobs || b.totalJobs - a.totalJobs;
    });

  const insights = buildStoreInsights({
    period,
    totalTickets,
    prevTotalTickets,
    totalDeltaPercent,
    completionRate,
    overdueCount,
    urgentCount,
    totalRevenue,
    avgCsat,
    categories,
    topCategory,
    fastestGrowingCategory,
    paretoTopTwoShare,
    peakBucket,
    peakTimeSlot,
  });

  return {
    period,
    dateBasis,
    totalTickets,
    prevTotalTickets,
    totalDeltaPercent,
    completedCount: completedTickets.length,
    inProgressCount,
    assignedCount,
    pendingCount,
    cancelledCount,
    urgentCount,
    overdueCount,
    completionRate,
    prevCompletionRate,
    totalRevenue,
    prevTotalRevenue,
    revenueDeltaPercent,
    avgTicketValue,
    avgCsat,
    ratedCount,
    categories,
    topCategory,
    fastestGrowingCategory,
    paretoTopTwoShare,
    trendBuckets,
    monthlySummaryBuckets,
    peakBucket,
    peakTimeSlot,
    channels,
    technicians,
    insights,
    filteredTickets: currentTickets,
  };
}

/** นับจำนวนใบงานของแต่ละเดือนในปีที่เลือก เพื่อแสดง badge ในตัวเลือกเดือน */
export function countTicketsByMonthInYear(
  tickets: AnalyticsTicketInput[],
  year: number,
  basis: AnalyticsDateBasis = 'preferredDate'
): number[] {
  const counts = new Array(12).fill(0);
  const prefix = `${year}-`;
  for (const t of tickets) {
    const ymd = resolveTicketDateYmd(t, basis);
    if (ymd.startsWith(prefix)) {
      const m = Number(ymd.slice(5, 7)) - 1;
      if (m >= 0 && m <= 11) counts[m] += 1;
    }
  }
  return counts;
}
