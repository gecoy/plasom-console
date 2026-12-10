/**
 * วิเคราะห์ปัญหาตามหมวด + แนวโน้ม + รายงานส่งออก (ก้อน 5)
 *
 * - จัดหมวดจากคำในอาการเสียที่ลูกค้าแจ้ง (ไม่ต้องใช้ AI ใช้กับใบงานเก่าได้ทันที)
 * - ใช้วันที่รับใบงาน (createdAt) เป็นหลัก ถ้าไม่มีใช้วันนัด
 * - ไม่นับใบงานที่ยกเลิก
 * ไฟล์นี้ไม่มี React ทดสอบได้ด้วย node --test
 */
import { buildWorkbookBytes, type CellSpec, type CellValue } from '../lib/excelExport.ts';

export type ReportPeriod = 'week' | 'month' | 'year';

export interface IssueCategory {
  key: string;
  label: string;
  color: string;
  keywords: string[];
}

/** เรียงตามลำดับการตรวจ: หมวดที่เจาะจงกว่าอยู่ก่อน เจอคำแรกที่ตรงก็จบ */
export const ISSUE_CATEGORIES: readonly IssueCategory[] = [
  {
    key: 'screen',
    label: 'หน้าจอ / ปุ่มกด / รีโมท',
    color: '#38bdf8',
    keywords: ['หน้าจอ', 'จอแตก', 'จอดับ', 'จอไม่ติด', 'จอเป็นเส้น', 'จอค้าง', 'ทัช', 'ปุ่มกด', 'กดไม่ได้', 'รีโมท', 'รีโมต'],
  },
  {
    key: 'cooling',
    label: 'ไม่เย็น / ร้อนผิดปกติ',
    color: '#f97316',
    keywords: ['ไม่เย็น', 'ไม่ค่อยเย็น', 'เย็นน้อย', 'ลมร้อน', 'ลมไม่เย็น', 'ความร้อนขึ้น', 'โอเวอร์ฮีต', 'overheat', 'ร้อน'],
  },
  {
    key: 'leak',
    label: 'น้ำหยด / รั่วซึม',
    color: '#3b82f6',
    keywords: ['น้ำหยด', 'หยด', 'รั่ว', 'ซึม', 'น้ำไหล', 'น้ำออก', 'น้ำท่วม'],
  },
  {
    key: 'power',
    label: 'เปิดไม่ติด / ไฟไม่เข้า',
    color: '#eab308',
    keywords: [
      'เปิดไม่ติด', 'สตาร์ทไม่ติด', 'สตาร์ตไม่ติด', 'ไม่ติด', 'ไฟไม่เข้า', 'ไฟดับ', 'ดับเอง', 'ตัดเอง',
      'ไม่ทำงาน', 'ชาร์จไม่เข้า', 'แบตเสื่อม', 'แบตหมดไว', 'แบตบวม',
    ],
  },
  {
    key: 'noise',
    label: 'เสียงดัง / สั่น',
    color: '#a855f7',
    keywords: ['เสียงดัง', 'มีเสียง', 'เสียงแปลก', 'เสียง', 'สั่น', 'กึก'],
  },
  {
    key: 'smell',
    label: 'มีกลิ่น / ควัน',
    color: '#ef4444',
    keywords: ['กลิ่น', 'ควัน', 'ไหม้', 'เหม็น'],
  },
  {
    key: 'error',
    label: 'ไฟกะพริบ / ขึ้นรหัสเตือน',
    color: '#f43f5e',
    keywords: ['กะพริบ', 'กระพริบ', 'error', 'เออเร่อ', 'เออเรอร์', 'ขึ้นรหัส', 'โค้ด', 'ไฟเตือน', 'ไฟโชว์'],
  },
  {
    key: 'damage',
    label: 'แตก / หัก / ชำรุด',
    color: '#94a3b8',
    keywords: ['แตก', 'หัก', 'ชำรุด', 'บุบ', 'ร้าว', 'ขาด', 'เสียหาย', 'พัง'],
  },
  {
    key: 'maintenance',
    label: 'ล้าง / ตรวจเช็ก / บำรุงรักษา',
    color: '#10b981',
    keywords: [
      'ล้าง', 'ทำความสะอาด', 'เช็กระยะ', 'เช็คระยะ', 'ตรวจเช็ก', 'ตรวจเช็ค', 'เช็กสภาพ', 'เช็คสภาพ',
      'ตรวจสภาพ', 'บำรุง', 'เปลี่ยนน้ำมัน', 'เปลี่ยนไส้กรอง', 'เติมน้ำยา', 'เติมแอร์',
    ],
  },
  {
    key: 'install',
    label: 'ติดตั้ง / ย้าย / ถอด',
    color: '#14b8a6',
    keywords: ['ติดตั้ง', 'ย้าย', 'ถอด', 'ประกอบ'],
  },
];

export const OTHER_CATEGORY: IssueCategory = {
  key: 'other',
  label: 'อื่นๆ / ไม่ระบุอาการ',
  color: '#475569',
  keywords: [],
};

const ALL_CATEGORIES: readonly IssueCategory[] = [...ISSUE_CATEGORIES, OTHER_CATEGORY];

export function categoryByKey(key: string): IssueCategory {
  return ALL_CATEGORIES.find((c) => c.key === key) ?? OTHER_CATEGORY;
}

function normalize(text: string): string {
  return text.toLowerCase().replace(/\s+/g, '');
}

/** จัดหมวดจากข้อความอาการ (และหัวข้อ/อุปกรณ์ถ้ามี) */
export function classifyIssue(...texts: (string | null | undefined)[]): IssueCategory {
  const joined = normalize(texts.filter((t): t is string => typeof t === 'string').join(' '));
  if (!joined) return OTHER_CATEGORY;
  for (const category of ISSUE_CATEGORIES) {
    if (category.keywords.some((kw) => joined.includes(normalize(kw)))) return category;
  }
  return OTHER_CATEGORY;
}

// ---------- วันที่ (ใช้สตริง YYYY-MM-DD และคำนวณแบบ UTC กันเรื่องเขตเวลา) ----------

const MONTHS_TH = [
  'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม',
];
const MONTHS_TH_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const DAYS_TH_SHORT = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];

function ymd(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function parts(date: string): [number, number, number] {
  const [y, m, d] = date.split('-').map(Number);
  return [y, m, d];
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = parts(date);
  const next = new Date(Date.UTC(y, m - 1, d + days));
  return ymd(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate());
}

function dayOfWeek(date: string): number {
  const [y, m, d] = parts(date);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** วันที่ตามเวลาเครื่อง (ร้านใช้งานในไทย) */
export function localDateKey(date: Date): string {
  return ymd(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

function shortDate(date: string, withYear = false): string {
  const [y, m, d] = parts(date);
  return `${d} ${MONTHS_TH_SHORT[m - 1]}${withYear ? ` ${y + 543}` : ''}`;
}

export interface PeriodRange {
  period: ReportPeriod;
  start: string;
  /** วันสุดท้าย (รวมวันนี้ด้วย) */
  end: string;
  label: string;
}

/** ช่วงเวลาที่มีวัน anchor อยู่ สัปดาห์เริ่มวันจันทร์ */
export function getPeriodRange(period: ReportPeriod, anchor: string): PeriodRange {
  const [y, m] = parts(anchor);
  if (period === 'week') {
    const offset = (dayOfWeek(anchor) + 6) % 7;
    const start = addDays(anchor, -offset);
    const end = addDays(start, 6);
    const [sy, sm] = parts(start);
    const [ey, em] = parts(end);
    const label =
      sy === ey && sm === em
        ? `สัปดาห์ ${parts(start)[2]}-${parts(end)[2]} ${MONTHS_TH_SHORT[sm - 1]} ${sy + 543}`
        : `สัปดาห์ ${shortDate(start, sy !== ey)} - ${shortDate(end, true)}`;
    return { period, start, end, label };
  }
  if (period === 'month') {
    return {
      period,
      start: ymd(y, m, 1),
      end: ymd(y, m, daysInMonth(y, m)),
      label: `เดือน${MONTHS_TH[m - 1]} ${y + 543}`,
    };
  }
  return { period, start: ymd(y, 1, 1), end: ymd(y, 12, 31), label: `ปี ${y + 543}` };
}

/** เลื่อนไปช่วงก่อนหน้า (-1) หรือถัดไป (+1) */
export function shiftAnchor(period: ReportPeriod, anchor: string, step: number): string {
  const [y, m, d] = parts(anchor);
  if (period === 'week') return addDays(anchor, 7 * step);
  if (period === 'month') {
    const target = new Date(Date.UTC(y, m - 1 + step, 1));
    const ty = target.getUTCFullYear();
    const tm = target.getUTCMonth() + 1;
    return ymd(ty, tm, Math.min(d, daysInMonth(ty, tm)));
  }
  const ty = y + step;
  return ymd(ty, m, Math.min(d, daysInMonth(ty, m)));
}

interface Bucket {
  label: string;
  start: string;
  end: string;
}

function buildBuckets(range: PeriodRange): Bucket[] {
  if (range.period === 'week') {
    return Array.from({ length: 7 }, (_, i) => {
      const day = addDays(range.start, i);
      return { label: `${DAYS_TH_SHORT[dayOfWeek(day)]} ${parts(day)[2]}`, start: day, end: day };
    });
  }
  if (range.period === 'month') {
    const [y, m] = parts(range.start);
    const last = daysInMonth(y, m);
    const buckets: Bucket[] = [];
    for (let from = 1; from <= last; from += 7) {
      const to = Math.min(from + 6, last);
      buckets.push({ label: `${from}-${to} ${MONTHS_TH_SHORT[m - 1]}`, start: ymd(y, m, from), end: ymd(y, m, to) });
    }
    return buckets;
  }
  const [y] = parts(range.start);
  return MONTHS_TH_SHORT.map((label, i) => ({
    label,
    start: ymd(y, i + 1, 1),
    end: ymd(y, i + 1, daysInMonth(y, i + 1)),
  }));
}

// ---------- รายงาน ----------

export interface InsightTicket {
  trackingCode: string;
  symptom?: string | null;
  subject?: string | null;
  createdAt?: string | null;
  preferredDate?: string | null;
  status: string;
  assignedTechName?: string | null;
  channel?: string | null;
  cost?: number | null;
}

/** วันที่ที่ใช้นับ: วันที่รับใบงาน ถ้าไม่มีใช้วันนัด */
export function ticketReportDate(ticket: InsightTicket): string | null {
  if (ticket.createdAt) {
    const created = new Date(ticket.createdAt);
    if (!Number.isNaN(created.getTime())) return localDateKey(created);
  }
  if (ticket.preferredDate && /^\d{4}-\d{2}-\d{2}/.test(ticket.preferredDate)) {
    return ticket.preferredDate.slice(0, 10);
  }
  return null;
}

export interface CategoryStat {
  key: string;
  label: string;
  color: string;
  count: number;
  percent: number;
  previousCount: number;
  /** เปอร์เซ็นต์ที่เปลี่ยนจากช่วงก่อน (null = ช่วงก่อนไม่มีเลย) */
  changePercent: number | null;
}

export interface TrendBucket {
  label: string;
  start: string;
  end: string;
  total: number;
  counts: Record<string, number>;
}

export interface ReportRow {
  trackingCode: string;
  date: string;
  categoryLabel: string;
  symptom: string;
  status: string;
  technician: string;
  channel: string;
  cost: number | null;
}

export interface IssueReport {
  range: PeriodRange;
  previousRange: PeriodRange;
  total: number;
  previousTotal: number;
  totalChangePercent: number | null;
  completed: number;
  revenue: number;
  categories: CategoryStat[];
  topCategory: CategoryStat | null;
  otherPercent: number;
  trend: TrendBucket[];
  insights: string[];
  rows: ReportRow[];
}

function percentChange(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

const PERIOD_NOUN: Record<ReportPeriod, string> = {
  week: 'สัปดาห์ก่อน',
  month: 'เดือนก่อน',
  year: 'ปีก่อน',
};

export const STATUS_LABEL_TH: Record<string, string> = {
  PENDING: 'รอดำเนินการ',
  ASSIGNED: 'มอบหมายช่างแล้ว',
  IN_PROGRESS: 'กำลังดำเนินการ',
  COMPLETED: 'ปิดงานเรียบร้อย',
  CANCELLED: 'ยกเลิก',
};

function inRange(date: string | null, start: string, end: string): date is string {
  return Boolean(date) && (date as string) >= start && (date as string) <= end;
}

export function buildIssueReport(
  tickets: InsightTicket[],
  period: ReportPeriod,
  anchor: string
): IssueReport {
  const range = getPeriodRange(period, anchor);
  const previousRange = getPeriodRange(period, shiftAnchor(period, anchor, -1));
  const active = tickets
    .filter((t) => t.status !== 'CANCELLED')
    .map((t) => ({ ticket: t, date: ticketReportDate(t), category: classifyIssue(t.symptom, t.subject) }));

  const current = active.filter((x) => inRange(x.date, range.start, range.end));
  const previous = active.filter((x) => inRange(x.date, previousRange.start, previousRange.end));

  const countBy = (list: typeof active) => {
    const map = new Map<string, number>();
    for (const x of list) map.set(x.category.key, (map.get(x.category.key) ?? 0) + 1);
    return map;
  };
  const currentCounts = countBy(current);
  const previousCounts = countBy(previous);
  const total = current.length;
  const previousTotal = previous.length;

  const categories: CategoryStat[] = ALL_CATEGORIES.map((c) => {
    const count = currentCounts.get(c.key) ?? 0;
    const previousCount = previousCounts.get(c.key) ?? 0;
    return {
      key: c.key,
      label: c.label,
      color: c.color,
      count,
      percent: total ? Math.round((count / total) * 100) : 0,
      previousCount,
      changePercent: percentChange(count, previousCount),
    };
  })
    .filter((c) => c.count > 0 || c.previousCount > 0)
    .sort((a, b) => b.count - a.count || b.previousCount - a.previousCount || a.label.localeCompare(b.label, 'th'));

  const topCategory = categories.find((c) => c.key !== 'other' && c.count > 0) ?? null;
  const otherPercent = categories.find((c) => c.key === 'other')?.percent ?? 0;

  const trend: TrendBucket[] = buildBuckets(range).map((b) => {
    const inBucket = current.filter((x) => inRange(x.date, b.start, b.end));
    const counts: Record<string, number> = {};
    for (const x of inBucket) counts[x.category.key] = (counts[x.category.key] ?? 0) + 1;
    return { ...b, total: inBucket.length, counts };
  });

  const completedList = current.filter((x) => x.ticket.status === 'COMPLETED');
  const revenue = completedList.reduce((sum, x) => sum + (Number(x.ticket.cost) || 0), 0);

  const rows: ReportRow[] = current
    .slice()
    .sort((a, b) => (a.date as string).localeCompare(b.date as string) || a.ticket.trackingCode.localeCompare(b.ticket.trackingCode))
    .map((x) => ({
      trackingCode: x.ticket.trackingCode,
      date: x.date as string,
      categoryLabel: x.category.label,
      symptom: x.ticket.symptom || '-',
      status: STATUS_LABEL_TH[x.ticket.status] || x.ticket.status,
      technician: x.ticket.assignedTechName || 'ยังไม่ระบุ',
      channel: x.ticket.channel === 'Walk-in' ? 'หน้าร้าน / โทรศัพท์' : x.ticket.channel || '-',
      cost: typeof x.ticket.cost === 'number' && Number.isFinite(x.ticket.cost) ? x.ticket.cost : null,
    }));

  const report: IssueReport = {
    range,
    previousRange,
    total,
    previousTotal,
    totalChangePercent: percentChange(total, previousTotal),
    completed: completedList.length,
    revenue,
    categories,
    topCategory,
    otherPercent,
    trend,
    insights: [],
    rows,
  };
  report.insights = buildInsights(report);
  return report;
}

export function buildInsights(report: IssueReport): string[] {
  const { range, total, previousTotal, totalChangePercent, topCategory, categories, trend, otherPercent } = report;
  const prevNoun = PERIOD_NOUN[range.period];
  if (total === 0) {
    return previousTotal > 0
      ? [`${range.label} ยังไม่มีใบงาน (${prevNoun}มี ${previousTotal} งาน)`]
      : [`${range.label} ยังไม่มีใบงาน`];
  }
  const out: string[] = [];
  if (topCategory) {
    out.push(`ปัญหาที่เจอบ่อยที่สุดคือ "${topCategory.label}" ${topCategory.count} งาน (${topCategory.percent}% ของงานทั้งหมด)`);
  }
  if (totalChangePercent !== null && totalChangePercent !== 0) {
    out.push(
      `งานเข้า ${total} งาน ${totalChangePercent > 0 ? 'เพิ่มขึ้น' : 'ลดลง'} ${Math.abs(totalChangePercent)}% เมื่อเทียบกับ${prevNoun} (${previousTotal} งาน)`
    );
  } else if (totalChangePercent === 0) {
    out.push(`งานเข้า ${total} งาน เท่ากับ${prevNoun}`);
  }
  const rising = categories
    .filter((c) => c.key !== 'other' && c.count - c.previousCount >= 2)
    .sort((a, b) => b.count - b.previousCount - (a.count - a.previousCount))[0];
  if (rising) {
    out.push(
      rising.previousCount === 0
        ? `"${rising.label}" มี ${rising.count} งาน ซึ่ง${prevNoun}ไม่มีเลย ควรดูว่าเกิดจากอะไร`
        : `"${rising.label}" เพิ่มจาก ${rising.previousCount} เป็น ${rising.count} งาน ควรดูว่าเกิดจากอะไร`
    );
  }
  const busiest = trend.reduce<TrendBucket | null>((best, b) => (b.total > (best?.total ?? 0) ? b : best), null);
  if (busiest && trend.filter((b) => b.total > 0).length > 1) {
    out.push(`ช่วงที่งานเข้ามากที่สุดคือ ${busiest.label} (${busiest.total} งาน)`);
  }
  if (otherPercent >= 30) {
    out.push(`มีงาน ${otherPercent}% ที่จัดหมวดไม่ได้ เพราะอาการไม่ชัด ลองให้บอทถามอาการเป็นตัวเลือก`);
  }
  return out;
}

// ---------- ส่งออก ----------

const PERIOD_FILE: Record<ReportPeriod, string> = { week: 'รายสัปดาห์', month: 'รายเดือน', year: 'รายปี' };

export function reportFilename(shopName: string, report: IssueReport, ext: 'xlsx' | 'pdf'): string {
  const shop = shopName.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40) || 'ร้าน';
  return `รายงานปัญหา_${shop}_${PERIOD_FILE[report.range.period]}_${report.range.start}.${ext}`;
}

/** กันสูตร Excel ทำงานเองเมื่อข้อความขึ้นต้นด้วย = + @ หรือ - ตามด้วยข้อความ (ขีดเดี่ยว "-" ปล่อยไว้) */
function safeText(value: string): string {
  return /^[=+@\t\r]/.test(value) || /^-./.test(value) ? `'${value}` : value;
}

function changeText(change: number | null): string {
  if (change === null) return 'ใหม่';
  if (change === 0) return 'เท่าเดิม';
  return `${change > 0 ? '+' : ''}${change}%`;
}

export function buildIssueReportWorkbook(report: IssueReport, shopName: string, exportedAt: Date = new Date()): Uint8Array {
  const head = (v: string): CellSpec => ({ value: v, style: 1 });
  const cell = (v: CellValue): CellSpec => ({ value: typeof v === 'string' ? safeText(v) : v, style: 3 });
  const title = (v: string): CellSpec => ({ value: v, style: 2 });

  const summaryRows: (CellValue | CellSpec)[][] = [
    [title(`รายงานปัญหาตามหมวด — ${safeText(shopName)}`)],
    [`ช่วงเวลา: ${report.range.label} (${report.range.start} ถึง ${report.range.end})`],
    [`ส่งออกเมื่อ: ${exportedAt.toLocaleString('th-TH')}`],
    ['นับจากวันที่รับใบงาน ไม่รวมงานที่ยกเลิก'],
    [''],
    [title('ภาพรวม')],
    [head('รายการ'), head('ช่วงนี้'), head(PERIOD_NOUN[report.range.period])],
    [cell('ใบงานทั้งหมด'), cell(report.total), cell(report.previousTotal)],
    [cell('ปิดงานแล้ว'), cell(report.completed), cell('-')],
    [cell('รายได้จากงานที่ปิด (บาท)'), cell(report.revenue), cell('-')],
    [''],
    [title('ปัญหาแยกตามหมวด')],
    [head('หมวดปัญหา'), head('จำนวน'), head('สัดส่วน (%)'), head(PERIOD_NOUN[report.range.period]), head('เปลี่ยนแปลง')],
    ...report.categories.map((c) => [
      cell(c.label),
      cell(c.count),
      cell(c.percent),
      cell(c.previousCount),
      cell(changeText(c.changePercent)),
    ]),
    [''],
    [title('ข้อสังเกต')],
    ...report.insights.map((text) => [cell(text)]),
  ];

  const trendCats = report.categories.map((c) => c.key);
  const trendRows: (CellValue | CellSpec)[][] = [
    [title(`แนวโน้ม ${report.range.label}`)],
    [head('ช่วง'), head('รวม'), ...trendCats.map((k) => head(categoryByKey(k).label))],
    ...report.trend.map((b) => [cell(b.label), cell(b.total), ...trendCats.map((k) => cell(b.counts[k] ?? 0))]),
  ];

  const ticketRows: (CellValue | CellSpec)[][] = [
    [head('รหัสใบงาน'), head('วันที่รับงาน'), head('หมวดปัญหา'), head('อาการ'), head('สถานะ'), head('ช่าง'), head('ช่องทาง'), head('ค่าใช้จ่าย (บาท)')],
    ...report.rows.map((r) => [
      cell(r.trackingCode),
      cell(r.date),
      cell(r.categoryLabel),
      cell(r.symptom),
      cell(r.status),
      cell(r.technician),
      cell(r.channel),
      cell(r.cost ?? ''),
    ]),
  ];

  return buildWorkbookBytes([
    { name: 'สรุป', rows: summaryRows, colWidths: [42, 14, 14, 14, 14] },
    { name: 'แนวโน้ม', rows: trendRows, colWidths: [16, 10, ...trendCats.map(() => 22)] },
    { name: 'รายการใบงาน', rows: ticketRows, colWidths: [24, 14, 26, 40, 18, 18, 18, 16] },
  ]);
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function categoryBarsSvg(report: IssueReport): string {
  const rows = report.categories.filter((c) => c.count > 0);
  if (rows.length === 0) return '';
  const max = Math.max(...rows.map((c) => c.count));
  const rowH = 30;
  const width = 640;
  const labelW = 220;
  const barMax = width - labelW - 70;
  const bars = rows
    .map((c, i) => {
      const y = i * rowH + 6;
      const w = Math.max(2, Math.round((c.count / max) * barMax));
      return (
        `<text x="0" y="${y + 15}" font-size="12" fill="#334155">${escapeHtml(c.label)}</text>` +
        `<rect x="${labelW}" y="${y + 3}" width="${w}" height="16" rx="4" fill="${c.color}"/>` +
        `<text x="${labelW + w + 8}" y="${y + 15}" font-size="12" fill="#0f172a">${c.count} (${c.percent}%)</text>`
      );
    })
    .join('');
  return `<svg viewBox="0 0 ${width} ${rows.length * rowH + 10}" width="100%" role="img" aria-label="จำนวนปัญหาแยกตามหมวด">${bars}</svg>`;
}

function trendSvg(report: IssueReport): string {
  const buckets = report.trend;
  const max = Math.max(1, ...buckets.map((b) => b.total));
  const width = 640;
  const top = 18; // เว้นที่ให้ตัวเลขบนแท่งสูงสุด
  const chartH = 150;
  const height = top + chartH + 40;
  const gap = 8;
  const colW = (width - gap * (buckets.length + 1)) / buckets.length;
  const order = report.categories.map((c) => c.key);
  const cols = buckets
    .map((b, i) => {
      const x = gap + i * (colW + gap);
      let yTop = top + chartH;
      const stacks = order
        .map((key) => {
          const n = b.counts[key] ?? 0;
          if (!n) return '';
          const h = (n / max) * chartH;
          yTop -= h;
          return `<rect x="${x.toFixed(1)}" y="${yTop.toFixed(1)}" width="${colW.toFixed(1)}" height="${h.toFixed(1)}" fill="${categoryByKey(key).color}"/>`;
        })
        .join('');
      const total = b.total ? `<text x="${(x + colW / 2).toFixed(1)}" y="${(yTop - 4).toFixed(1)}" font-size="11" text-anchor="middle" fill="#0f172a">${b.total}</text>` : '';
      const label = `<text x="${(x + colW / 2).toFixed(1)}" y="${top + chartH + 18}" font-size="10" text-anchor="middle" fill="#64748b">${escapeHtml(b.label)}</text>`;
      return stacks + total + label;
    })
    .join('');
  return `<svg viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="แนวโน้มจำนวนงาน"><line x1="0" y1="${top + chartH}" x2="${width}" y2="${top + chartH}" stroke="#cbd5e1"/>${cols}</svg>`;
}

/** หน้า HTML สำหรับพิมพ์ / บันทึก PDF มีทั้งกราฟและตาราง (ข้อความจากผู้ใช้ escape ทุกจุด) */
export function buildIssueReportHtml(report: IssueReport, shopName: string, exportedAt: Date = new Date()): string {
  const shop = escapeHtml(shopName);
  const legend = report.categories
    .filter((c) => c.count > 0)
    .map(
      (c) =>
        `<span style="display:inline-flex;align-items:center;gap:4px;margin-right:12px;font-size:11px;color:#334155"><span style="width:10px;height:10px;border-radius:2px;background:${c.color};display:inline-block"></span>${escapeHtml(c.label)}</span>`
    )
    .join('');
  const catRows = report.categories
    .map(
      (c) =>
        `<tr><td>${escapeHtml(c.label)}</td><td class="n">${c.count}</td><td class="n">${c.percent}%</td><td class="n">${c.previousCount}</td><td class="n">${changeText(c.changePercent)}</td></tr>`
    )
    .join('');
  const ticketRows = report.rows
    .map(
      (r) =>
        `<tr><td class="mono">${escapeHtml(r.trackingCode)}</td><td>${escapeHtml(r.date)}</td><td>${escapeHtml(r.categoryLabel)}</td><td>${escapeHtml(r.symptom)}</td><td>${escapeHtml(r.status)}</td><td>${escapeHtml(r.technician)}</td></tr>`
    )
    .join('');
  const insights = report.insights.map((t) => `<li>${escapeHtml(t)}</li>`).join('');
  const prev = PERIOD_NOUN[report.range.period];
  const change =
    report.totalChangePercent === null
      ? ''
      : ` <span style="color:${report.totalChangePercent >= 0 ? '#c2410c' : '#047857'}">(${report.totalChangePercent > 0 ? '+' : ''}${report.totalChangePercent}% จาก${prev})</span>`;

  return `<!DOCTYPE html>
<html lang="th">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(reportFilename(shopName, report, 'pdf').replace(/\.pdf$/, ''))}</title>
<style>
@media print { @page { size: A4 portrait; margin: 14mm; } body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } .page-break { page-break-before: always; } }
body { font-family: "Noto Sans Thai", "Prompt", sans-serif; color: #0f172a; margin: 0; padding: 20px; }
h1 { font-size: 20px; margin: 0; }
h2 { font-size: 15px; margin: 22px 0 8px; color: #c2410c; }
.meta { color: #64748b; font-size: 12px; margin: 4px 0 0; }
.kpis { display: flex; gap: 10px; margin-top: 14px; }
.kpi { flex: 1; border: 1px solid #e2e8f0; border-radius: 10px; padding: 10px 12px; }
.kpi small { display: block; color: #64748b; font-size: 11px; }
.kpi b { font-size: 20px; }
table { width: 100%; border-collapse: collapse; font-size: 11px; }
th { background: #f1f5f9; text-align: left; padding: 6px 8px; border-bottom: 2px solid #cbd5e1; }
td { padding: 6px 8px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
td.n, th.n { text-align: right; white-space: nowrap; }
td.mono { font-family: monospace; color: #c2410c; white-space: nowrap; }
ul { margin: 0; padding-left: 18px; font-size: 12px; line-height: 1.7; }
</style>
</head>
<body>
<h1>รายงานปัญหาตามหมวด — ${shop}</h1>
<p class="meta">${escapeHtml(report.range.label)} (${report.range.start} ถึง ${report.range.end}) · ส่งออกเมื่อ ${escapeHtml(exportedAt.toLocaleString('th-TH'))} · นับจากวันที่รับใบงาน ไม่รวมงานที่ยกเลิก</p>
<div class="kpis">
<div class="kpi"><small>ใบงานทั้งหมด</small><b>${report.total}</b>${change}</div>
<div class="kpi"><small>ปิดงานแล้ว</small><b>${report.completed}</b></div>
<div class="kpi"><small>รายได้จากงานที่ปิด</small><b>฿${report.revenue.toLocaleString('th-TH')}</b></div>
<div class="kpi"><small>ปัญหาที่เจอบ่อยสุด</small><b style="font-size:14px">${report.topCategory ? escapeHtml(report.topCategory.label) : '-'}</b></div>
</div>
<h2>ข้อสังเกต</h2>
<ul>${insights}</ul>
<h2>จำนวนปัญหาแยกตามหมวด</h2>
${categoryBarsSvg(report) || '<p class="meta">ยังไม่มีข้อมูล</p>'}
<h2>แนวโน้มจำนวนงาน</h2>
${trendSvg(report)}
<div>${legend}</div>
<h2>ตารางสรุปหมวดปัญหา</h2>
<table><thead><tr><th>หมวดปัญหา</th><th class="n">จำนวน</th><th class="n">สัดส่วน</th><th class="n">${prev}</th><th class="n">เปลี่ยนแปลง</th></tr></thead><tbody>${catRows || '<tr><td colspan="5">ยังไม่มีข้อมูล</td></tr>'}</tbody></table>
<h2 class="page-break">รายการใบงาน (${report.rows.length} งาน)</h2>
<table><thead><tr><th>รหัส</th><th>วันที่รับงาน</th><th>หมวด</th><th>อาการ</th><th>สถานะ</th><th>ช่าง</th></tr></thead><tbody>${ticketRows || '<tr><td colspan="6">ยังไม่มีใบงานในช่วงนี้</td></tr>'}</tbody></table>
<script>window.onload = function () { window.print(); };</script>
</body>
</html>`;
}
