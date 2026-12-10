import { buildZipArchive } from '../../lib/excelExport.ts';
import {
  buildPdfFromJpegPages,
  dataUrlToUint8Array,
  type PdfJpegPage,
} from '../../lib/pdfExport.ts';
import {
  type BusinessAnalyticsReport,
  type ExportPeriodMode,
  formatThaiYmd,
  toLocalYmd,
} from './issueAnalytics.ts';

export interface StoreExportMetadata {
  projectName: string;
  branchName: string;
  storeCategory: string;
  exportedBy?: string;
  exportedAt?: Date;
  includeTicketDetails?: boolean;
}

const STATUS_THAI: Record<string, string> = {
  PENDING: 'รอดำเนินการ',
  ASSIGNED: 'มอบหมายแล้ว',
  IN_PROGRESS: 'กำลังดำเนินการ',
  COMPLETED: 'ปิดงานเรียบร้อย',
  CANCELLED: 'ยกเลิกใบงาน',
};

const PRIORITY_THAI: Record<string, string> = {
  URGENT: 'ด่วนมาก',
  NORMAL: 'ปกติ',
  LOW: 'ไม่เร่งด่วน',
};

export function getAnalyticsReportFilename(
  projectName: string,
  mode: ExportPeriodMode | 'all',
  shortPeriod: string,
  ext: 'xlsx' | 'pdf' | 'png',
  now: Date = new Date()
): string {
  const safeStore = (projectName || 'plasom-store')
    .trim()
    .replace(/[\\/:*?"<>|\s]+/g, '-')
    .slice(0, 36);
  const safePeriod = (shortPeriod || toLocalYmd(now))
    .trim()
    .replace(/[\\/:*?"<>|\s]+/g, '-');
  const modeTag =
    mode === 'monthly'
      ? 'รายเดือน'
      : mode === 'weekly'
      ? 'รายสัปดาห์'
      : mode === 'yearly'
      ? 'รายปี'
      : 'ทั้งหมด';
  return `รายงานวิเคราะห์_${safeStore}_${modeTag}_${safePeriod}.${ext}`;
}

// ==========================================
// 1. OpenXML Multi-Sheet Excel (.xlsx) Builder
// ==========================================
type CellValue = string | number;

interface ExcelCell {
  value: CellValue;
  /**
   * 0 = default
   * 1 = dark header (white bold text)
   * 2 = section title (13pt bold dark)
   * 3 = bordered data cell
   * 4 = orange accent header (white bold text on orange)
   * 5 = highlight summary row (bold bordered light orange)
   */
  style?: number;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sanitizeSpreadsheetString(val: string): string {
  if (/^[=+@\t\r]/.test(val) || /^-[A-Za-z]/.test(val)) {
    return `'${val}`;
  }
  return val;
}

function colIndexToLetter(colNumber: number): string {
  let n = colNumber;
  let name = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    name = String.fromCharCode(65 + rem) + name;
    n = Math.floor((n - 1) / 26);
  }
  return name;
}

function buildSheetXml(rows: (CellValue | ExcelCell)[][], colWidths: number[]): string {
  const colsXml =
    colWidths.length > 0
      ? `<cols>${colWidths
          .map(
            (w, idx) =>
              `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`
          )
          .join('')}</cols>`
      : '';

  const rowsXml = rows
    .map((row, rIdx) => {
      const rowNum = rIdx + 1;
      const cellsXml = row
        .map((cell, cIdx) => {
          const ref = `${colIndexToLetter(cIdx + 1)}${rowNum}`;
          const isSpec = typeof cell === 'object' && cell !== null;
          const val = isSpec ? cell.value : cell;
          const styleAttr = isSpec && cell.style !== undefined ? ` s="${cell.style}"` : '';

          if (typeof val === 'number' && Number.isFinite(val)) {
            return `<c r="${ref}"${styleAttr}><v>${val}</v></c>`;
          }
          const safeStr = sanitizeSpreadsheetString(String(val ?? ''));
          return `<c r="${ref}" t="inlineStr"${styleAttr}><is><t xml:space="preserve">${escapeXml(safeStr)}</t></is></c>`;
        })
        .join('');
      return `<row r="${rowNum}" ht="23" customHeight="1">${cellsXml}</row>`;
    })
    .join('');

  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    colsXml +
    `<sheetData>${rowsXml}</sheetData>` +
    `</worksheet>`
  );
}

function makeVisualBar(value: number, maxValue: number, width = 14): string {
  if (maxValue <= 0 || value <= 0) return '░'.repeat(width);
  const filled = Math.min(width, Math.max(1, Math.round((value / maxValue) * width)));
  return '█'.repeat(filled) + '░'.repeat(width - filled);
}

function formatDeltaLabel(deltaPercent: number | null, deltaCount?: number): string {
  if (deltaPercent === null) {
    if (typeof deltaCount === 'number' && deltaCount > 0) return `ใหม่ (+${deltaCount})`;
    return '-';
  }
  if (deltaPercent > 0) return `+${deltaPercent}%`;
  if (deltaPercent < 0) return `${deltaPercent}%`;
  return '0% (คงที่)';
}

export function buildAnalyticsExcelBytes(
  report: BusinessAnalyticsReport,
  meta: StoreExportMetadata
): Uint8Array {
  const exportedAt = meta.exportedAt ?? new Date();
  const includeTickets = meta.includeTicketDetails !== false;
  const formattedExportTime = exportedAt.toLocaleString('th-TH', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  // ------------------------------------------
  // Sheet 1: สรุปและบทวิเคราะห์ (Executive Summary & Insights)
  // ------------------------------------------
  const sheet1Rows: (CellValue | ExcelCell)[][] = [
    [{ value: `Plasom Business Analytics — ${report.period.label}`, style: 2 }],
    [
      { value: 'ชื่อร้านค้า / โปรเจกต์', style: 1 },
      { value: `${meta.projectName} (${meta.branchName || '-'})`, style: 3 },
      { value: 'ประเภทธุรกิจ', style: 1 },
      { value: meta.storeCategory || '-', style: 3 },
    ],
    [
      { value: 'ช่วงเวลาที่วิเคราะห์', style: 1 },
      { value: report.period.rangeText, style: 3 },
      { value: 'เกณฑ์วันที่อ้างอิง', style: 1 },
      {
        value:
          report.dateBasis === 'createdAt'
            ? 'วันที่เปิดใบงาน / แจ้งเรื่อง'
            : 'วันนัดหมายเข้าบริการ',
        style: 3,
      },
    ],
    [
      { value: 'ผู้ส่งออกรายงาน', style: 1 },
      { value: meta.exportedBy || 'ผู้ดูแลร้านค้า', style: 3 },
      { value: 'วันที่ออกรายงาน', style: 1 },
      { value: `${formattedExportTime} น.`, style: 3 },
    ],
    [''],
    [{ value: '1. ตัวชี้วัดหลักสำหรับผู้บริหารร้านค้า (Executive KPIs)', style: 2 }],
    [
      { value: 'ตัวชี้วัด (KPI)', style: 4 },
      { value: 'ผลลัพธ์ช่วงนี้', style: 4 },
      { value: 'ช่วงก่อนหน้า', style: 4 },
      { value: 'แนวโน้มเปลี่ยนแปลง', style: 4 },
    ],
    [
      { value: 'จำนวนใบงาน / ปัญหาทั้งหมด (เคส)', style: 3 },
      { value: report.totalTickets, style: 5 },
      { value: report.period.mode === 'all' ? '-' : report.prevTotalTickets, style: 3 },
      {
        value: formatDeltaLabel(
          report.totalDeltaPercent,
          report.totalTickets - report.prevTotalTickets
        ),
        style: 3,
      },
    ],
    [
      { value: 'หมวดหมู่ปัญหาที่พบบ่อยอันดับ 1', style: 3 },
      {
        value: report.topCategory
          ? `${report.topCategory.label} (${report.topCategory.count} เคส / ${report.topCategory.sharePercent}%)`
          : '-',
        style: 5,
      },
      {
        value: report.topCategory && report.period.mode !== 'all' ? report.topCategory.prevCount : '-',
        style: 3,
      },
      {
        value: report.topCategory
          ? formatDeltaLabel(report.topCategory.deltaPercent, report.topCategory.deltaCount)
          : '-',
        style: 3,
      },
    ],
    [
      { value: 'ปิดงานสำเร็จ (เคส)', style: 3 },
      { value: report.completedCount, style: 3 },
      { value: `${report.completionRate}% ของงานทั้งหมด`, style: 3 },
      {
        value:
          report.period.mode === 'all'
            ? '-'
            : `ช่วงก่อนหน้า ${report.prevCompletionRate}%`,
        style: 3,
      },
    ],
    [
      { value: 'กำลังดำเนินการ / รอดำเนินการ (เคส)', style: 3 },
      { value: report.inProgressCount + report.assignedCount + report.pendingCount, style: 3 },
      { value: `งานด่วน ${report.urgentCount} เคส`, style: 3 },
      { value: `ค้างเกินกำหนด (SLA) ${report.overdueCount} เคส`, style: 3 },
    ],
    [
      { value: 'รายได้รวมจากงานที่ปิดแล้ว (บาท)', style: 3 },
      { value: report.totalRevenue, style: 5 },
      { value: report.period.mode === 'all' ? '-' : report.prevTotalRevenue, style: 3 },
      {
        value: `${formatDeltaLabel(report.revenueDeltaPercent)} (เฉลี่ย ฿${report.avgTicketValue.toLocaleString()}/งาน)`,
        style: 3,
      },
    ],
    [
      { value: 'คะแนนความพึงพอใจลูกค้าเฉลี่ย (CSAT)', style: 3 },
      { value: report.avgCsat !== null ? `${report.avgCsat.toFixed(1)} / 5.0` : 'ยังไม่มีรีวิว', style: 3 },
      { value: `${report.ratedCount} รีวิว`, style: 3 },
      { value: report.avgCsat !== null && report.avgCsat >= 4.5 ? 'ดีเยี่ยม' : 'ติดตามต่อเนื่อง', style: 3 },
    ],
    [''],
    [{ value: '2. บทวิเคราะห์เชิงธุรกิจและแผนปรับปรุงบริการ (Business Insights & Action Plan)', style: 2 }],
    [
      { value: 'หัวข้อบทวิเคราะห์', style: 1 },
      { value: 'ข้อมูลสำคัญ', style: 1 },
      { value: 'การวิเคราะห์สาเหตุหลัก (Root Cause)', style: 1 },
      { value: 'ข้อเสนอแนะเพื่อวางแผนปรับปรุงร้านค้า', style: 1 },
    ],
    ...report.insights.map((ins) => [
      { value: `${ins.title} [${ins.metricBadge}]`, style: 5 },
      { value: ins.summary, style: 3 },
      { value: ins.rootCause, style: 3 },
      { value: ins.recommendation, style: 3 },
    ]),
    [''],
    [{ value: '3. สรุปช่องทางรับงานและประสิทธิภาพทีมช่าง', style: 2 }],
    [
      { value: 'ช่องทาง / ชื่อช่าง', style: 1 },
      { value: 'จำนวนงาน (เคส)', style: 1 },
      { value: 'ปิดงานสำเร็จ', style: 1 },
      { value: 'สัดส่วน / คะแนน CSAT / รายได้', style: 1 },
    ],
    ...report.channels.map((ch) => [
      { value: `[ช่องทาง] ${ch.label}`, style: 3 },
      { value: ch.count, style: 3 },
      { value: ch.completedCount, style: 3 },
      { value: `สัดส่วน ${ch.sharePercent}% • รายได้ ฿${ch.revenue.toLocaleString()}`, style: 3 },
    ]),
    ...report.technicians.map((tc) => [
      { value: `[ช่าง] ${tc.techName}`, style: 3 },
      { value: tc.totalJobs, style: 3 },
      { value: tc.completedJobs, style: 3 },
      {
        value: `สำเร็จ ${tc.completionRate}% • CSAT ${tc.avgCsat !== null ? tc.avgCsat.toFixed(1) : '-'} • ถนัดหมวด: ${tc.topCategory}`,
        style: 3,
      },
    ]),
  ];

  const sheet1Xml = buildSheetXml(sheet1Rows, [36, 36, 40, 46]);

  // ------------------------------------------
  // Sheet 2: หมวดหมู่ปัญหา (Issue Categories Analytics + Visual Chart Bars)
  // ------------------------------------------
  const maxCatCount = Math.max(1, ...report.categories.map((c) => c.count));
  const sheet2Header: ExcelCell[] = [
    'อันดับ',
    'หมวดหมู่ปัญหา (Issue Category)',
    'จำนวนปัญหา (เคส)',
    'สัดส่วน (%)',
    'กราฟเปรียบเทียบปริมาณปัญหา',
    'ช่วงก่อนหน้า (เคส)',
    'แนวโน้ม (%)',
    'ปิดงานสำเร็จ (เคส)',
    'อัตราปิดงาน (%)',
    'เคสด่วน / ค้าง SLA',
    'รายได้รวม (บาท)',
    'CSAT เฉลี่ย',
    'อาการย่อยที่พบบ่อย',
    'สาเหตุหลัก & แนวทางแก้ไขป้องกัน',
  ].map((h) => ({ value: h, style: 4 }));

  const sheet2Rows: (CellValue | ExcelCell)[][] = [
    [{ value: `การจัดกลุ่มปัญหาตามหมวดหมู่ (Issue Category Breakdown) — ${report.period.label}`, style: 2 }],
    sheet2Header,
    ...report.categories.map((cat, idx) =>
      [
        idx + 1,
        cat.label,
        cat.count,
        cat.sharePercent,
        `${makeVisualBar(cat.count, maxCatCount, 16)} ${cat.sharePercent}%`,
        report.period.mode === 'all' ? '-' : cat.prevCount,
        formatDeltaLabel(cat.deltaPercent, cat.deltaCount),
        cat.completedCount,
        cat.completionRate,
        `ด่วน ${cat.urgentCount} / ค้าง ${cat.overdueCount}`,
        cat.revenue,
        cat.avgCsat !== null ? cat.avgCsat : '-',
        cat.topSymptoms.map((s) => `${s.symptom} (${s.count})`).join(', ') || '-',
        `${cat.rootCauseHint} → ${cat.actionPlanHint}`,
      ].map((v) => ({ value: v, style: idx === 0 ? 5 : 3 }))
    ),
    [
      { value: 'รวมทั้งหมด', style: 5 },
      { value: `${report.categories.length} หมวดหมู่`, style: 5 },
      { value: report.totalTickets, style: 5 },
      { value: report.totalTickets > 0 ? 100 : 0, style: 5 },
      { value: '100%', style: 5 },
      { value: report.period.mode === 'all' ? '-' : report.prevTotalTickets, style: 5 },
      { value: formatDeltaLabel(report.totalDeltaPercent), style: 5 },
      { value: report.completedCount, style: 5 },
      { value: report.completionRate, style: 5 },
      { value: `ด่วน ${report.urgentCount} / ค้าง ${report.overdueCount}`, style: 5 },
      { value: report.totalRevenue, style: 5 },
      { value: report.avgCsat !== null ? report.avgCsat : '-', style: 5 },
      { value: '-', style: 5 },
      { value: '-', style: 5 },
    ],
  ];

  const sheet2Xml = buildSheetXml(
    sheet2Rows,
    [8, 32, 18, 13, 26, 18, 15, 18, 15, 20, 18, 13, 38, 52]
  );

  // ------------------------------------------
  // Sheet 3: แนวโน้มตามเวลา (Time-Series Trend + Cross-Tab by Top Categories)
  // ------------------------------------------
  const topCatColumns = report.categories.slice(0, 5);
  const buildTrendTableRows = (buckets: typeof report.trendBuckets) => {
    const maxBucket = Math.max(1, ...buckets.map((b) => b.total));
    return buckets.map((b) =>
      [
        b.label,
        b.total,
        `${makeVisualBar(b.total, maxBucket, 14)} (${b.total})`,
        b.completed,
        b.urgent,
        b.revenue,
        b.topCategoryLabel,
        ...topCatColumns.map((c) => b.byCategory[c.label] || 0),
      ].map((v) => ({ value: v, style: 3 }))
    );
  };

  const trendHeaderRow: ExcelCell[] = [
    'ช่วงเวลา',
    'จำนวนปัญหารวม (เคส)',
    'กราฟแนวโน้ม (Trend Bar)',
    'ปิดงานแล้ว (เคส)',
    'เคสด่วน (เคส)',
    'รายได้รวม (บาท)',
    'หมวดปัญหาที่พบมากสุดในช่วงนี้',
    ...topCatColumns.map((c) => `[หมวด] ${c.label}`),
  ].map((h) => ({ value: h, style: 1 }));

  const sheet3Rows: (CellValue | ExcelCell)[][] = [
    [{ value: `แนวโน้มการเกิดปัญหาตามช่วงเวลา (Issue Trend Analytics) — ${report.period.label}`, style: 2 }],
  ];

  if (report.period.mode === 'monthly') {
    sheet3Rows.push([{ value: 'สรุปแนวโน้มรายสัปดาห์ภายในเดือน (Weekly Breakdown of Month)', style: 2 }]);
    sheet3Rows.push(trendHeaderRow);
    sheet3Rows.push(...buildTrendTableRows(report.monthlySummaryBuckets));
    sheet3Rows.push(['']);
    sheet3Rows.push([{ value: 'แนวโน้มรายวันตลอดทั้งเดือน (Daily Breakdown)', style: 2 }]);
  }

  sheet3Rows.push(trendHeaderRow);
  sheet3Rows.push(...buildTrendTableRows(report.trendBuckets));

  const sheet3Xml = buildSheetXml(sheet3Rows, [
    26,
    20,
    24,
    16,
    15,
    18,
    30,
    ...topCatColumns.map(() => 24),
  ]);

  // ------------------------------------------
  // Sheet 4: รายการใบงาน (Detailed Tickets Data)
  // ------------------------------------------
  const sheet4Header: ExcelCell[] = [
    'ลำดับ',
    'รหัสใบงาน',
    'หมวดหมู่ปัญหา (Issue Category)',
    'วันที่อ้างอิง',
    'วันนัดหมาย',
    'ช่วงเวลานัด',
    'สถานะ',
    'ค้าง SLA',
    'ความเร่งด่วน',
    'ช่องทาง',
    'ชื่อลูกค้า',
    'เบอร์ติดต่อ',
    'หัวข้อ / อุปกรณ์',
    'รายละเอียดอาการเสีย',
    'ช่างผู้รับผิดชอบ',
    'ยอดค่าบริการ (บาท)',
    'คะแนน CSAT',
    'ที่อยู่หน้างาน',
  ].map((h) => ({ value: h, style: 1 }));

  const ticketsToExport = includeTickets ? report.filteredTickets : [];
  const sheet4Rows: (CellValue | ExcelCell)[][] = [
    [{ value: `รายการใบงานในรอบรายงาน (${ticketsToExport.length} รายการ) — ${report.period.label}`, style: 2 }],
    sheet4Header,
    ...ticketsToExport.map((t, idx) =>
      [
        idx + 1,
        t.trackingCode,
        t.issueCategory.label,
        t.resolvedDate || '-',
        t.preferredDate || '-',
        t.timeSlot || '-',
        STATUS_THAI[t.status] || t.status,
        t.isOverdue ? 'ค้างเกินกำหนด' : 'ปกติ',
        PRIORITY_THAI[t.priority || 'NORMAL'] || 'ปกติ',
        t.channel === 'Walk-in' ? 'หน้าร้าน / โทรศัพท์' : t.channel || 'LINE OA',
        t.customerName,
        t.customerPhone || '-',
        t.subject || '-',
        t.symptom || '-',
        t.assignedTechName || 'ยังไม่ระบุช่าง',
        typeof t.cost === 'number' ? t.cost : '',
        typeof t.csatRating === 'number' ? t.csatRating : '',
        t.address || '-',
      ].map((v) => ({ value: v, style: 3 }))
    ),
  ];

  const sheet4Xml = buildSheetXml(
    sheet4Rows,
    [8, 18, 30, 14, 14, 22, 16, 14, 14, 18, 22, 16, 24, 36, 20, 18, 12, 34]
  );

  // OpenXML Package Metadata
  const contentTypesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
    `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
    `<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
    `<Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
    `<Override PartName="/xl/worksheets/sheet4.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
    `</Types>`;

  const rootRelsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
    `</Relationships>`;

  const workbookXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ` +
    `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<sheets>` +
    `<sheet name="1.สรุปและInsight" sheetId="1" r:id="rId1"/>` +
    `<sheet name="2.หมวดหมู่ปัญหา" sheetId="2" r:id="rId2"/>` +
    `<sheet name="3.แนวโน้มตามเวลา" sheetId="3" r:id="rId3"/>` +
    `<sheet name="4.รายการใบงาน" sheetId="4" r:id="rId4"/>` +
    `</sheets>` +
    `</workbook>`;

  const workbookRelsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
    `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>` +
    `<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/>` +
    `<Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet4.xml"/>` +
    `<Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    `</Relationships>`;

  const stylesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<fonts count="4">` +
    `<font><sz val="11"/><name val="Prompt"/></font>` +
    `<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Prompt"/></font>` +
    `<font><b/><sz val="13"/><color rgb="FF0F172A"/><name val="Prompt"/></font>` +
    `<font><b/><sz val="11"/><color rgb="FF9A3412"/><name val="Prompt"/></font>` +
    `</fonts>` +
    `<fills count="5">` +
    `<fill><patternFill patternType="none"/></fill>` +
    `<fill><patternFill patternType="gray125"/></fill>` +
    `<fill><patternFill patternType="solid"><fgColor rgb="FF0F172A"/></patternFill></fill>` +
    `<fill><patternFill patternType="solid"><fgColor rgb="FFEA580C"/></patternFill></fill>` +
    `<fill><patternFill patternType="solid"><fgColor rgb="FFFFF7ED"/></patternFill></fill>` +
    `</fills>` +
    `<borders count="2">` +
    `<border><left/><right/><top/><bottom/><diagonal/></border>` +
    `<border>` +
    `<left style="thin"><color rgb="FFE2E8F0"/></left>` +
    `<right style="thin"><color rgb="FFE2E8F0"/></right>` +
    `<top style="thin"><color rgb="FFE2E8F0"/></top>` +
    `<bottom style="thin"><color rgb="FFE2E8F0"/></bottom>` +
    `<diagonal/>` +
    `</border>` +
    `</borders>` +
    `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
    `<cellXfs count="6">` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
    `<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>` +
    `<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf>` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>` +
    `<xf numFmtId="0" fontId="1" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>` +
    `<xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>` +
    `</cellXfs>` +
    `</styleSheet>`;

  return buildZipArchive([
    { path: '[Content_Types].xml', content: contentTypesXml },
    { path: '_rels/.rels', content: rootRelsXml },
    { path: 'xl/workbook.xml', content: workbookXml },
    { path: 'xl/_rels/workbook.xml.rels', content: workbookRelsXml },
    { path: 'xl/styles.xml', content: stylesXml },
    { path: 'xl/worksheets/sheet1.xml', content: sheet1Xml },
    { path: 'xl/worksheets/sheet2.xml', content: sheet2Xml },
    { path: 'xl/worksheets/sheet3.xml', content: sheet3Xml },
    { path: 'xl/worksheets/sheet4.xml', content: sheet4Xml },
  ]);
}

export function exportAnalyticsToExcel(
  report: BusinessAnalyticsReport,
  meta: StoreExportMetadata
): void {
  const exportedAt = meta.exportedAt ?? new Date();
  const bytes = buildAnalyticsExcelBytes(report, { ...meta, exportedAt });
  const blob = new Blob([bytes as unknown as BlobPart], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerBlobDownload(
    blob,
    getAnalyticsReportFilename(
      meta.projectName,
      report.period.mode,
      report.period.shortLabel,
      'xlsx',
      exportedAt
    )
  );
}

// ==========================================
// 2. High-DPI Canvas Visual Charts & Multi-Page PDF Report
// ==========================================
function drawRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function truncateCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  const clean = String(text || '-');
  if (ctx.measureText(clean).width <= maxWidth) return clean;
  let s = clean;
  while (s.length > 0 && ctx.measureText(`${s}…`).width > maxWidth) {
    s = s.slice(0, -1);
  }
  return `${s}…`;
}

function segmentThaiWords(text: string): string[] {
  const SegCtor = (Intl as unknown as { Segmenter?: any }).Segmenter;
  if (typeof SegCtor === 'function') {
    const seg = new SegCtor('th', { granularity: 'word' });
    return Array.from(seg.segment(text), (item: any) => String(item.segment));
  }
  return text.split(/(\s+)/).filter(Boolean);
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 3
): string[] {
  const clean = String(text || '-').replace(/\s+/g, ' ').trim();
  if (!clean) return ['-'];
  const tokens = segmentThaiWords(clean);
  const lines: string[] = [];
  let current = '';

  for (const tok of tokens) {
    const candidate = current + tok;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current.trim()) {
        lines.push(current.trim());
        if (lines.length >= maxLines) {
          lines[maxLines - 1] = truncateCanvasText(ctx, `${lines[maxLines - 1]}${tok}`, maxWidth);
          return lines;
        }
        current = tok.trimStart();
      } else {
        // Single long token exceeds maxWidth
        lines.push(truncateCanvasText(ctx, tok, maxWidth));
        if (lines.length >= maxLines) return lines;
        current = '';
      }
    }
  }
  if (current.trim() && lines.length < maxLines) {
    lines.push(current.trim());
  }
  return lines.length > 0 ? lines : ['-'];
}

const PAGE_W = 1240;
const PAGE_H = 1754;
const MARGIN_X = 56;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const FONT_SANS = '"Prompt", "Noto Sans Thai", sans-serif';
const FONT_MONO = '"JetBrains Mono", monospace';

function drawReportHeader(
  ctx: CanvasRenderingContext2D,
  report: BusinessAnalyticsReport,
  meta: StoreExportMetadata,
  formattedDate: string,
  compact = false
): number {
  const y = 46;
  const h = compact ? 96 : 138;

  drawRoundRect(ctx, MARGIN_X, y, CONTENT_W, h, 22);
  ctx.fillStyle = '#0f172a';
  ctx.fill();

  // Top orange accent bar inside header
  drawRoundRect(ctx, MARGIN_X + 28, y + 20, 176, 26, 13);
  ctx.fillStyle = 'rgba(249, 115, 22, 0.22)';
  ctx.fill();
  ctx.font = `700 12px ${FONT_MONO}`;
  ctx.fillStyle = '#fb923c';
  const badgeText =
    report.period.mode === 'monthly'
      ? 'MONTHLY ANALYTICS'
      : report.period.mode === 'weekly'
      ? 'WEEKLY ANALYTICS'
      : report.period.mode === 'yearly'
      ? 'YEARLY ANALYTICS'
      : 'BUSINESS INSIGHTS';
  ctx.fillText(badgeText, MARGIN_X + 42, y + 37);

  // Store & Report Title
  ctx.font = `700 ${compact ? 22 : 26}px ${FONT_SANS}`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(
    truncateCanvasText(
      ctx,
      `${meta.projectName} — ${report.period.label}`,
      CONTENT_W - 260
    ),
    MARGIN_X + 28,
    y + (compact ? 74 : 78)
  );

  // Right Period Pill
  ctx.textAlign = 'right';
  ctx.font = `600 13px ${FONT_SANS}`;
  ctx.fillStyle = '#fdba74';
  ctx.fillText(report.period.rangeText, MARGIN_X + CONTENT_W - 28, y + 38);

  if (!compact) {
    ctx.textAlign = 'left';
    ctx.font = `400 14px ${FONT_SANS}`;
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(
      `สาขา: ${meta.branchName || '-'}  •  หมวดธุรกิจ: ${meta.storeCategory || '-'}  •  ผู้ส่งออก: ${meta.exportedBy || 'ผู้ดูแลร้านค้า'}`,
      MARGIN_X + 28,
      y + 112
    );

    ctx.textAlign = 'right';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(`ออกรายงาน: ${formattedDate} น.`, MARGIN_X + CONTENT_W - 28, y + 112);
  }
  ctx.textAlign = 'left';
  return y + h + 24;
}

function drawPageFooter(
  ctx: CanvasRenderingContext2D,
  meta: StoreExportMetadata,
  pageNum: number,
  totalPages: number
) {
  const footerY = PAGE_H - 36;
  ctx.font = `500 12px ${FONT_SANS}`;
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(
    `Plasom Console Business Insight & Analytics Report • ${meta.projectName}`,
    MARGIN_X,
    footerY
  );
  ctx.textAlign = 'right';
  ctx.fillText(`หน้า ${pageNum} / ${totalPages}`, PAGE_W - MARGIN_X, footerY);
  ctx.textAlign = 'left';
}

/**
 * วาดหน้าที่ 1: KPI + กราฟวงกลม & กราฟแท่ง Issue Category + กราฟแนวโน้มตามเวลา + บทวิเคราะห์ Business Insights
 */
export function renderExecutiveChartsCanvas(
  report: BusinessAnalyticsReport,
  meta: StoreExportMetadata,
  formattedDate: string,
  pageNum = 1,
  totalPages = 1
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = PAGE_W;
  canvas.height = PAGE_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('ไม่สามารถสร้าง Canvas สำหรับวาดกราฟรายงานได้');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);

  let y = drawReportHeader(ctx, report, meta, formattedDate, false);

  // ==========================================
  // Section 1: 5 Executive KPI Cards
  // ==========================================
  const kpiGap = 14;
  const kpiW = (CONTENT_W - kpiGap * 4) / 5;
  const kpiH = 104;

  const deltaText =
    report.period.mode === 'all'
      ? 'ข้อมูลสะสมทั้งหมด'
      : report.totalDeltaPercent === null
      ? `เพิ่มขึ้นจาก 0 เคส`
      : `${report.totalDeltaPercent > 0 ? `+${report.totalDeltaPercent}` : report.totalDeltaPercent}% จากช่วงก่อน`;

  const kpis = [
    {
      label: 'จำนวนปัญหา / ใบงาน',
      value: `${report.totalTickets} เคส`,
      sub: deltaText,
      accent: '#0f172a',
    },
    {
      label: 'ปัญหาที่พบบ่อยอันดับ 1',
      value: report.topCategory ? `${report.topCategory.sharePercent}%` : '-',
      sub: report.topCategory ? report.topCategory.label : 'ยังไม่มีข้อมูล',
      accent: '#ea580c',
    },
    {
      label: 'อัตราปิดงานสำเร็จ',
      value: `${report.completionRate}%`,
      sub: `สำเร็จ ${report.completedCount} • ค้าง ${report.overdueCount}`,
      accent: '#059669',
    },
    {
      label: 'รายได้รวมที่ปิดงาน',
      value: `฿${report.totalRevenue.toLocaleString()}`,
      sub: `เฉลี่ย ฿${report.avgTicketValue.toLocaleString()} / งาน`,
      accent: '#2563eb',
    },
    {
      label: 'ความพึงพอใจ (CSAT)',
      value: report.avgCsat !== null ? `${report.avgCsat.toFixed(1)} / 5` : '-',
      sub: `${report.ratedCount} รีวิวจากลูกค้า`,
      accent: '#d97706',
    },
  ];

  kpis.forEach((card, i) => {
    const cx = MARGIN_X + i * (kpiW + kpiGap);
    drawRoundRect(ctx, cx, y, kpiW, kpiH, 16);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#e2e8f0';
    ctx.stroke();

    ctx.font = `600 12.5px ${FONT_SANS}`;
    ctx.fillStyle = '#64748b';
    ctx.fillText(card.label, cx + 16, y + 26);

    ctx.font = `800 26px ${FONT_SANS}`;
    ctx.fillStyle = card.accent;
    ctx.fillText(truncateCanvasText(ctx, card.value, kpiW - 32), cx + 16, y + 63);

    ctx.font = `500 11.5px ${FONT_SANS}`;
    ctx.fillStyle = '#475569';
    ctx.fillText(truncateCanvasText(ctx, card.sub, kpiW - 32), cx + 16, y + 87);
  });

  y += kpiH + 24;

  // ==========================================
  // Section 2: Chart 1 — Issue Category Donut + Horizontal Bar Chart
  // ==========================================
  const catBoxH = 385;
  drawRoundRect(ctx, MARGIN_X, y, CONTENT_W, catBoxH, 20);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#e2e8f0';
  ctx.stroke();

  ctx.font = `700 17px ${FONT_SANS}`;
  ctx.fillStyle = '#0f172a';
  ctx.fillText('1. กราฟจัดกลุ่มปัญหาตามหมวดหมู่ (Issue Category Breakdown)', MARGIN_X + 24, y + 34);

  ctx.font = `400 12.5px ${FONT_SANS}`;
  ctx.fillStyle = '#64748b';
  ctx.fillText(
    'เปรียบเทียบสัดส่วนและจำนวนปัญหาแต่ละประเภท เพื่อชี้เป้าปัญหาที่เกิดขึ้นบ่อยที่สุดของร้าน',
    MARGIN_X + 24,
    y + 56
  );

  if (report.categories.length === 0) {
    ctx.font = `500 15px ${FONT_SANS}`;
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'center';
    ctx.fillText('ไม่มีข้อมูลใบงานในช่วงเวลาที่เลือก', MARGIN_X + CONTENT_W / 2, y + 210);
    ctx.textAlign = 'left';
  } else {
    // Left: Donut Chart
    const centerX = MARGIN_X + 165;
    const centerY = y + 225;
    const outerR = 108;
    const innerR = 64;

    let startAngle = -Math.PI / 2;
    const topCats = report.categories.slice(0, 6);
    const totalCount = Math.max(1, report.totalTickets);

    topCats.forEach((cat) => {
      const sliceAngle = (cat.count / totalCount) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(centerX, centerY, outerR, startAngle, startAngle + sliceAngle);
      ctx.arc(centerX, centerY, innerR, startAngle + sliceAngle, startAngle, true);
      ctx.closePath();
      ctx.fillStyle = cat.color;
      ctx.fill();
      startAngle += sliceAngle;
    });

    // Center text inside Donut
    ctx.textAlign = 'center';
    ctx.font = `800 30px ${FONT_SANS}`;
    ctx.fillStyle = '#0f172a';
    ctx.fillText(String(report.totalTickets), centerX, centerY + 4);
    ctx.font = `600 12px ${FONT_SANS}`;
    ctx.fillStyle = '#64748b';
    ctx.fillText('เคสทั้งหมด', centerX, centerY + 26);
    ctx.textAlign = 'left';

    // Right: Horizontal Bar Chart for Top 6 Issue Categories
    const barAreaX = MARGIN_X + 330;
    const barAreaW = CONTENT_W - 358;
    const maxCount = Math.max(1, ...topCats.map((c) => c.count));
    let rowY = y + 86;

    topCats.forEach((cat, idx) => {
      // Label + Rank
      ctx.fillStyle = cat.color;
      ctx.beginPath();
      ctx.arc(barAreaX + 7, rowY + 8, 6, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = `700 13.5px ${FONT_SANS}`;
      ctx.fillStyle = '#0f172a';
      const rankTag = idx === 0 ? ' [อันดับ 1 พบบ่อยสุด]' : '';
      ctx.fillText(
        truncateCanvasText(ctx, `${idx + 1}. ${cat.label}${rankTag}`, barAreaW - 190),
        barAreaX + 20,
        rowY + 13
      );

      // Count & Share on right
      ctx.textAlign = 'right';
      ctx.font = `700 13.5px ${FONT_MONO}`;
      ctx.fillStyle = '#0f172a';
      const trendStr =
        report.period.mode !== 'all' && cat.deltaPercent !== null && cat.deltaPercent !== 0
          ? ` (${cat.deltaPercent > 0 ? `+${cat.deltaPercent}` : cat.deltaPercent}%)`
          : '';
      ctx.fillText(
        `${cat.count} งาน • ${cat.sharePercent}%${trendStr}`,
        barAreaX + barAreaW,
        rowY + 13
      );
      ctx.textAlign = 'left';

      // Progress track
      const trackY = rowY + 21;
      const trackH = 14;
      drawRoundRect(ctx, barAreaX + 20, trackY, barAreaW - 20, trackH, 7);
      ctx.fillStyle = '#f1f5f9';
      ctx.fill();

      const fillW = Math.max(12, ((barAreaW - 20) * cat.count) / maxCount);
      drawRoundRect(ctx, barAreaX + 20, trackY, fillW, trackH, 7);
      ctx.fillStyle = cat.color;
      ctx.fill();

      rowY += 48;
    });
  }

  y += catBoxH + 22;

  // ==========================================
  // Section 3: Chart 2 — Time-Series Stacked Bar + Trend Line Chart
  // ==========================================
  const trendBoxH = 360;
  drawRoundRect(ctx, MARGIN_X, y, CONTENT_W, trendBoxH, 20);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#e2e8f0';
  ctx.stroke();

  ctx.font = `700 17px ${FONT_SANS}`;
  ctx.fillStyle = '#0f172a';
  ctx.fillText(
    `2. กราฟแนวโน้มการเกิดปัญหาตามช่วงเวลา (${
      report.period.mode === 'weekly'
        ? 'รายวัน ตลอดสัปดาห์'
        : report.period.mode === 'monthly'
        ? 'รายวัน ตลอดเดือน'
        : 'รายเดือน'
    })`,
    MARGIN_X + 24,
    y + 34
  );

  ctx.font = `400 12.5px ${FONT_SANS}`;
  ctx.fillStyle = '#64748b';
  const peakInfo =
    report.peakBucket && report.peakBucket.total > 0
      ? `ช่วงที่พบปัญหาสูงสุด: ${report.peakBucket.label} (${report.peakBucket.total} เคส)`
      : 'แสดงปริมาณปัญหาแยกตามหมวดหมู่ในแต่ละช่วงเวลา';
  ctx.fillText(peakInfo, MARGIN_X + 24, y + 56);

  // Legend for top 4 categories on top-right
  const legendCats = report.categories.slice(0, 4);
  let lx = MARGIN_X + CONTENT_W - 24;
  ctx.textAlign = 'right';
  ctx.font = `600 11px ${FONT_SANS}`;
  for (let i = legendCats.length - 1; i >= 0; i--) {
    const lc = legendCats[i];
    const shortName = lc.label.length > 18 ? `${lc.label.slice(0, 18)}…` : lc.label;
    const tw = ctx.measureText(shortName).width;
    ctx.fillStyle = '#334155';
    ctx.fillText(shortName, lx, y + 34);
    ctx.fillStyle = lc.color;
    ctx.beginPath();
    ctx.arc(lx - tw - 10, y + 30, 5, 0, Math.PI * 2);
    ctx.fill();
    lx -= tw + 28;
  }
  ctx.textAlign = 'left';

  const plotX = MARGIN_X + 56;
  const plotY = y + 82;
  const plotW = CONTENT_W - 84;
  const plotH = 224;
  const buckets = report.trendBuckets;
  const maxBucketVal = Math.max(4, ...buckets.map((b) => b.total));

  // Horizontal grid lines (4 steps)
  for (let g = 0; g <= 4; g++) {
    const gy = plotY + plotH - (g / 4) * plotH;
    ctx.beginPath();
    ctx.moveTo(plotX, gy);
    ctx.lineTo(plotX + plotW, gy);
    ctx.strokeStyle = g === 0 ? '#cbd5e1' : '#f1f5f9';
    ctx.lineWidth = 1;
    ctx.stroke();

    const tickVal = Math.round((g / 4) * maxBucketVal);
    ctx.font = `500 11px ${FONT_MONO}`;
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'right';
    ctx.fillText(String(tickVal), plotX - 10, gy + 4);
  }
  ctx.textAlign = 'left';

  if (buckets.length > 0) {
    const slotW = plotW / buckets.length;
    const barW = Math.min(44, Math.max(10, slotW * 0.62));
    const linePoints: { x: number; y: number; total: number }[] = [];

    buckets.forEach((b, idx) => {
      const bx = plotX + idx * slotW + (slotW - barW) / 2;
      let currentTopY = plotY + plotH;

      // Stacked segments by category
      if (b.total > 0) {
        let drawn = 0;
        report.categories.forEach((cat) => {
          const cnt = b.byCategory[cat.label] || 0;
          if (cnt <= 0) return;
          const segH = (cnt / maxBucketVal) * plotH;
          currentTopY -= segH;
          ctx.fillStyle = cat.color;
          ctx.fillRect(bx, currentTopY, barW, segH);
          drawn += cnt;
        });
        if (drawn < b.total) {
          const remH = ((b.total - drawn) / maxBucketVal) * plotH;
          currentTopY -= remH;
          ctx.fillStyle = '#94a3b8';
          ctx.fillRect(bx, currentTopY, barW, remH);
        }
      }

      linePoints.push({
        x: bx + barW / 2,
        y: plotY + plotH - (b.total / maxBucketVal) * plotH,
        total: b.total,
      });

      // X-axis label (for 31 days, show every 2nd day or all if <= 15)
      const showLabel = buckets.length <= 16 || idx % 2 === 0 || idx === buckets.length - 1;
      if (showLabel) {
        ctx.font = `600 11px ${FONT_SANS}`;
        ctx.fillStyle = '#475569';
        ctx.textAlign = 'center';
        ctx.fillText(b.shortLabel, bx + barW / 2, plotY + plotH + 22);
      }

      // Value label above non-zero bar
      if (b.total > 0) {
        ctx.font = `700 11px ${FONT_MONO}`;
        ctx.fillStyle = '#0f172a';
        ctx.textAlign = 'center';
        ctx.fillText(String(b.total), bx + barW / 2, currentTopY - 7);
      }
    });
    ctx.textAlign = 'left';

    // Smooth Trend Line overlay connecting bucket totals
    if (linePoints.length >= 2) {
      ctx.beginPath();
      linePoints.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
      ctx.lineWidth = 2;
      ctx.stroke();

      linePoints.forEach((pt) => {
        if (pt.total > 0) {
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 3.5, 0, Math.PI * 2);
          ctx.fillStyle = '#0f172a';
          ctx.fill();
        }
      });
    }
  }

  y += trendBoxH + 22;

  // ==========================================
  // Section 4: Business Insights & Action Plan Cards
  // ==========================================
  const insightBoxH = PAGE_H - y - 56;
  drawRoundRect(ctx, MARGIN_X, y, CONTENT_W, insightBoxH, 20);
  ctx.fillStyle = '#fff7ed';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#fed7aa';
  ctx.stroke();

  ctx.font = `700 17px ${FONT_SANS}`;
  ctx.fillStyle = '#9a3412';
  ctx.fillText(
    '3. สรุป Insight สำคัญและข้อเสนอแนะสำหรับเจ้าของร้าน (Business Insights & Action Plan)',
    MARGIN_X + 24,
    y + 32
  );

  const cards = report.insights.slice(0, 3);
  const iGap = 14;
  const iCardW = (CONTENT_W - 48 - iGap * Math.max(0, cards.length - 1)) / Math.max(1, cards.length);
  const iCardH = insightBoxH - 54;

  cards.forEach((ins, idx) => {
    const ix = MARGIN_X + 24 + idx * (iCardW + iGap);
    const iy = y + 44;

    drawRoundRect(ctx, ix, iy, iCardW, iCardH, 14);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#fdba74';
    ctx.stroke();

    // Badge
    ctx.font = `700 11px ${FONT_MONO}`;
    ctx.fillStyle = '#ea580c';
    ctx.fillText(truncateCanvasText(ctx, ins.metricBadge, iCardW - 28), ix + 14, iy + 22);

    // Title
    ctx.font = `700 13.5px ${FONT_SANS}`;
    ctx.fillStyle = '#0f172a';
    const titleLines = wrapCanvasText(ctx, ins.title, iCardW - 28, 2);
    let ty = iy + 43;
    titleLines.forEach((line) => {
      ctx.fillText(line, ix + 14, ty);
      ty += 18;
    });

    // Summary + Root cause
    ctx.font = `400 12px ${FONT_SANS}`;
    ctx.fillStyle = '#334155';
    const sumLines = wrapCanvasText(ctx, `${ins.summary} (${ins.rootCause})`, iCardW - 28, 4);
    ty += 4;
    sumLines.forEach((line) => {
      ctx.fillText(line, ix + 14, ty);
      ty += 17;
    });

    // Recommendation at bottom
    ctx.font = `600 11.5px ${FONT_SANS}`;
    ctx.fillStyle = '#047857';
    const recLines = wrapCanvasText(ctx, `ข้อเสนอแนะ: ${ins.recommendation}`, iCardW - 28, 3);
    let ry = Math.max(ty + 6, iy + iCardH - recLines.length * 16 - 10);
    recLines.forEach((line) => {
      ctx.fillText(line, ix + 14, ry);
      ry += 16;
    });
  });

  drawPageFooter(ctx, meta, pageNum, totalPages);
  return canvas;
}

/**
 * วาดหน้าที่ 2: ตารางสรุปข้อมูลเชิงวิเคราะห์ (Issue Category Table + Time-Series Trend Table + Channel/Tech Table)
 */
function renderAnalyticsTablesCanvas(
  report: BusinessAnalyticsReport,
  meta: StoreExportMetadata,
  formattedDate: string,
  pageNum: number,
  totalPages: number
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = PAGE_W;
  canvas.height = PAGE_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('ไม่สามารถสร้าง Canvas สำหรับตารางวิเคราะห์ได้');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);

  let y = drawReportHeader(ctx, report, meta, formattedDate, true);

  // ==========================================
  // Table 1: Issue Category Breakdown Table
  // ==========================================
  ctx.font = `700 17px ${FONT_SANS}`;
  ctx.fillStyle = '#0f172a';
  ctx.fillText('ตารางที่ 1: สรุปจำนวนปัญหาและประสิทธิภาพแยกตามหมวดหมู่ (Issue Category Table)', MARGIN_X, y);
  y += 14;

  const catCols = [
    { title: '#', x: MARGIN_X + 16, w: 34 },
    { title: 'หมวดหมู่ปัญหา (Issue Category)', x: MARGIN_X + 56, w: 280 },
    { title: 'จำนวนงาน', x: MARGIN_X + 346, w: 92 },
    { title: 'สัดส่วน', x: MARGIN_X + 448, w: 80 },
    { title: 'เทียบช่วงก่อน', x: MARGIN_X + 536, w: 105 },
    { title: 'ปิดงานสำเร็จ', x: MARGIN_X + 650, w: 110 },
    { title: 'ด่วน / ค้าง', x: MARGIN_X + 768, w: 105 },
    { title: 'รายได้รวม', x: MARGIN_X + 882, w: 115 },
    { title: 'อาการย่อยที่พบบ่อย', x: MARGIN_X + 1004, w: 112 },
  ];

  const catRows = report.categories.slice(0, 8);
  const headerH = 40;
  const catRowH = 44;
  const catTableH = headerH + Math.max(1, catRows.length) * catRowH;

  drawRoundRect(ctx, MARGIN_X, y, CONTENT_W, catTableH, 14);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  drawRoundRect(ctx, MARGIN_X, y, CONTENT_W, headerH, 14);
  ctx.fillStyle = '#f1f5f9';
  ctx.fill();
  ctx.fillRect(MARGIN_X, y + headerH - 14, CONTENT_W, 14);

  ctx.font = `700 12px ${FONT_SANS}`;
  ctx.fillStyle = '#334155';
  catCols.forEach((c) => ctx.fillText(c.title, c.x, y + 25));

  let ry = y + headerH;
  if (catRows.length === 0) {
    ctx.font = `500 13px ${FONT_SANS}`;
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'center';
    ctx.fillText('ไม่มีข้อมูลหมวดหมู่ปัญหาในช่วงเวลานี้', MARGIN_X + CONTENT_W / 2, ry + 27);
    ctx.textAlign = 'left';
  } else {
    catRows.forEach((cat, idx) => {
      if (idx > 0) {
        ctx.beginPath();
        ctx.moveTo(MARGIN_X, ry);
        ctx.lineTo(MARGIN_X + CONTENT_W, ry);
        ctx.strokeStyle = '#f1f5f9';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      if (idx === 0) {
        ctx.fillStyle = 'rgba(255, 237, 213, 0.45)';
        ctx.fillRect(MARGIN_X + 2, ry + 1, CONTENT_W - 4, catRowH - 2);
      }

      ctx.font = `700 12.5px ${FONT_MONO}`;
      ctx.fillStyle = idx === 0 ? '#ea580c' : '#475569';
      ctx.fillText(String(idx + 1), catCols[0].x, ry + 27);

      ctx.fillStyle = cat.color;
      ctx.beginPath();
      ctx.arc(catCols[1].x + 6, ry + 23, 5, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = `700 13px ${FONT_SANS}`;
      ctx.fillStyle = '#0f172a';
      ctx.fillText(truncateCanvasText(ctx, cat.label, catCols[1].w - 20), catCols[1].x + 18, ry + 27);

      ctx.font = `700 13px ${FONT_MONO}`;
      ctx.fillText(`${cat.count} เคส`, catCols[2].x, ry + 27);

      ctx.fillStyle = '#ea580c';
      ctx.fillText(`${cat.sharePercent}%`, catCols[3].x, ry + 27);

      ctx.font = `600 12px ${FONT_SANS}`;
      ctx.fillStyle =
        (cat.deltaPercent ?? 0) > 0
          ? '#dc2626'
          : (cat.deltaPercent ?? 0) < 0
          ? '#059669'
          : '#64748b';
      ctx.fillText(formatDeltaLabel(cat.deltaPercent, cat.deltaCount), catCols[4].x, ry + 27);

      ctx.fillStyle = '#059669';
      ctx.fillText(`${cat.completedCount} (${cat.completionRate}%)`, catCols[5].x, ry + 27);

      ctx.fillStyle = cat.overdueCount > 0 ? '#dc2626' : '#475569';
      ctx.fillText(`${cat.urgentCount} / ${cat.overdueCount}`, catCols[6].x, ry + 27);

      ctx.font = `600 12.5px ${FONT_MONO}`;
      ctx.fillStyle = '#0f172a';
      ctx.fillText(`฿${cat.revenue.toLocaleString()}`, catCols[7].x, ry + 27);

      ctx.font = `400 11.5px ${FONT_SANS}`;
      ctx.fillStyle = '#475569';
      ctx.fillText(
        truncateCanvasText(ctx, cat.topSymptoms[0]?.symptom || '-', catCols[8].w),
        catCols[8].x,
        ry + 27
      );

      ry += catRowH;
    });
  }

  y += catTableH + 28;

  // ==========================================
  // Table 2: Time-Series Trend Summary Table
  // ==========================================
  ctx.font = `700 17px ${FONT_SANS}`;
  ctx.fillStyle = '#0f172a';
  ctx.fillText('ตารางที่ 2: แนวโน้มการเกิดปัญหาแยกตามช่วงเวลา (Time-Series Trend Table)', MARGIN_X, y);
  y += 14;

  const summaryBuckets =
    report.period.mode === 'monthly'
      ? report.monthlySummaryBuckets
      : report.trendBuckets.slice(0, 12);

  const trendCols = [
    { title: 'ช่วงเวลา', x: MARGIN_X + 20, w: 250 },
    { title: 'จำนวนงานรวม', x: MARGIN_X + 280, w: 120 },
    { title: 'ปิดงานสำเร็จ', x: MARGIN_X + 410, w: 120 },
    { title: 'เคสด่วนมาก', x: MARGIN_X + 540, w: 110 },
    { title: 'รายได้รวม', x: MARGIN_X + 660, w: 140 },
    { title: 'ปัญหาหลักที่พบมากสุดในช่วงเวลานี้', x: MARGIN_X + 815, w: 300 },
  ];

  const tRowH = 40;
  const trendTableH = headerH + Math.max(1, summaryBuckets.length) * tRowH;

  drawRoundRect(ctx, MARGIN_X, y, CONTENT_W, trendTableH, 14);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  drawRoundRect(ctx, MARGIN_X, y, CONTENT_W, headerH, 14);
  ctx.fillStyle = '#f1f5f9';
  ctx.fill();
  ctx.fillRect(MARGIN_X, y + headerH - 14, CONTENT_W, 14);

  ctx.font = `700 12px ${FONT_SANS}`;
  ctx.fillStyle = '#334155';
  trendCols.forEach((c) => ctx.fillText(c.title, c.x, y + 25));

  ry = y + headerH;
  summaryBuckets.forEach((b, idx) => {
    if (idx > 0) {
      ctx.beginPath();
      ctx.moveTo(MARGIN_X, ry);
      ctx.lineTo(MARGIN_X + CONTENT_W, ry);
      ctx.strokeStyle = '#f1f5f9';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    ctx.font = `600 12.5px ${FONT_SANS}`;
    ctx.fillStyle = '#0f172a';
    ctx.fillText(truncateCanvasText(ctx, b.label, trendCols[0].w), trendCols[0].x, ry + 25);

    ctx.font = `700 12.5px ${FONT_MONO}`;
    ctx.fillText(`${b.total} เคส`, trendCols[1].x, ry + 25);

    ctx.fillStyle = '#059669';
    ctx.fillText(`${b.completed} เคส`, trendCols[2].x, ry + 25);

    ctx.fillStyle = b.urgent > 0 ? '#dc2626' : '#64748b';
    ctx.fillText(`${b.urgent} เคส`, trendCols[3].x, ry + 25);

    ctx.fillStyle = '#0f172a';
    ctx.fillText(`฿${b.revenue.toLocaleString()}`, trendCols[4].x, ry + 25);

    ctx.font = `500 12.5px ${FONT_SANS}`;
    ctx.fillStyle = '#334155';
    ctx.fillText(
      truncateCanvasText(ctx, b.topCategoryLabel, trendCols[5].w),
      trendCols[5].x,
      ry + 25
    );

    ry += tRowH;
  });

  y += trendTableH + 28;

  // ==========================================
  // Table 3: Side-by-Side Channel Summary & Top Technicians
  // ==========================================
  const halfW = (CONTENT_W - 24) / 2;
  const remH = Math.max(180, PAGE_H - y - 64);

  // Left Box: Channels
  drawRoundRect(ctx, MARGIN_X, y, halfW, remH, 16);
  ctx.fillStyle = '#f8fafc';
  ctx.fill();
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.font = `700 15px ${FONT_SANS}`;
  ctx.fillStyle = '#0f172a';
  ctx.fillText('สัดส่วนช่องทางรับแจ้งปัญหา', MARGIN_X + 20, y + 30);

  let cy = y + 58;
  report.channels.slice(0, 4).forEach((ch) => {
    ctx.font = `600 13px ${FONT_SANS}`;
    ctx.fillStyle = '#1e293b';
    ctx.fillText(ch.label, MARGIN_X + 20, cy);

    ctx.textAlign = 'right';
    ctx.font = `700 13px ${FONT_MONO}`;
    ctx.fillStyle = '#ea580c';
    ctx.fillText(
      `${ch.count} งาน (${ch.sharePercent}%) • ฿${ch.revenue.toLocaleString()}`,
      MARGIN_X + halfW - 20,
      cy
    );
    ctx.textAlign = 'left';
    cy += 34;
  });

  // Right Box: Technicians
  const rx = MARGIN_X + halfW + 24;
  drawRoundRect(ctx, rx, y, halfW, remH, 16);
  ctx.fillStyle = '#f8fafc';
  ctx.fill();
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.font = `700 15px ${FONT_SANS}`;
  ctx.fillStyle = '#0f172a';
  ctx.fillText('สรุปผลงานทีมช่างในรอบรายงาน', rx + 20, y + 30);

  let ty2 = y + 58;
  if (report.technicians.length === 0) {
    ctx.font = `500 13px ${FONT_SANS}`;
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('ยังไม่มีข้อมูลการมอบหมายช่างในช่วงนี้', rx + 20, ty2);
  } else {
    report.technicians.slice(0, 4).forEach((tc) => {
      ctx.font = `600 13px ${FONT_SANS}`;
      ctx.fillStyle = '#1e293b';
      ctx.fillText(truncateCanvasText(ctx, tc.techName, halfW * 0.48), rx + 20, ty2);

      ctx.textAlign = 'right';
      ctx.font = `600 12.5px ${FONT_MONO}`;
      ctx.fillStyle = '#059669';
      const csatBadge = tc.avgCsat !== null ? ` • ★${tc.avgCsat.toFixed(1)}` : '';
      ctx.fillText(
        `สำเร็จ ${tc.completedJobs}/${tc.totalJobs} (${tc.completionRate}%)${csatBadge}`,
        rx + halfW - 20,
        ty2
      );
      ctx.textAlign = 'left';
      ty2 += 34;
    });
  }

  drawPageFooter(ctx, meta, pageNum, totalPages);
  return canvas;
}

/**
 * วาดหน้าที่ 3+: ตารางรายการใบงานละเอียดพร้อมหมวดหมู่ปัญหา
 */
function renderTicketRowsPageCanvas(
  report: BusinessAnalyticsReport,
  meta: StoreExportMetadata,
  rowsChunk: BusinessAnalyticsReport['filteredTickets'],
  startIndex: number,
  formattedDate: string,
  pageNum: number,
  totalPages: number
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = PAGE_W;
  canvas.height = PAGE_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('ไม่สามารถสร้าง Canvas สำหรับรายการใบงานได้');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);

  let y = drawReportHeader(ctx, report, meta, formattedDate, true);

  ctx.font = `700 17px ${FONT_SANS}`;
  ctx.fillStyle = '#0f172a';
  ctx.fillText(
    `รายการใบงานในรอบรายงาน (${report.filteredTickets.length} รายการ${
      startIndex > 0 ? ` — ต่อลำดับที่ ${startIndex + 1}` : ''
    })`,
    MARGIN_X,
    y
  );
  y += 14;

  const cols = [
    { title: 'รหัสใบงาน', x: MARGIN_X + 16, w: 135 },
    { title: 'หมวดหมู่ปัญหา (Category)', x: MARGIN_X + 160, w: 225 },
    { title: 'หัวข้อ / อาการเสีย', x: MARGIN_X + 395, w: 245 },
    { title: 'ลูกค้า', x: MARGIN_X + 650, w: 150 },
    { title: 'วันที่', x: MARGIN_X + 810, w: 105 },
    { title: 'ช่างผู้ดูแล', x: MARGIN_X + 925, w: 105 },
    { title: 'สถานะ', x: MARGIN_X + 1036, w: 84 },
  ];

  const headerH = 42;
  const rowH = 74;
  const tableH = headerH + Math.max(1, rowsChunk.length) * rowH;

  drawRoundRect(ctx, MARGIN_X, y, CONTENT_W, tableH, 14);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  drawRoundRect(ctx, MARGIN_X, y, CONTENT_W, headerH, 14);
  ctx.fillStyle = '#f1f5f9';
  ctx.fill();
  ctx.fillRect(MARGIN_X, y + headerH - 14, CONTENT_W, 14);

  ctx.font = `700 12px ${FONT_SANS}`;
  ctx.fillStyle = '#334155';
  cols.forEach((c) => ctx.fillText(c.title, c.x, y + 26));

  let ry = y + headerH;
  rowsChunk.forEach((t, idx) => {
    if (idx > 0) {
      ctx.beginPath();
      ctx.moveTo(MARGIN_X, ry);
      ctx.lineTo(MARGIN_X + CONTENT_W, ry);
      ctx.strokeStyle = '#f1f5f9';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Col 1: Code + Revenue
    ctx.font = `700 12.5px ${FONT_MONO}`;
    ctx.fillStyle = '#ea580c';
    ctx.fillText(truncateCanvasText(ctx, t.trackingCode, cols[0].w), cols[0].x, ry + 30);
    if (typeof t.cost === 'number' && t.cost > 0) {
      ctx.font = `600 11px ${FONT_MONO}`;
      ctx.fillStyle = '#059669';
      ctx.fillText(`฿${t.cost.toLocaleString()}`, cols[0].x, ry + 52);
    }

    // Col 2: Issue Category Dot + Name
    ctx.fillStyle = t.issueCategory.color;
    ctx.beginPath();
    ctx.arc(cols[1].x + 5, ry + 33, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = `600 12px ${FONT_SANS}`;
    ctx.fillStyle = '#0f172a';
    const catLines = wrapCanvasText(ctx, t.issueCategory.label, cols[1].w - 16, 2);
    catLines.forEach((ln, li) => {
      ctx.fillText(ln, cols[1].x + 15, ry + 30 + li * 17);
    });

    // Col 3: Subject & Symptom
    ctx.font = `700 12.5px ${FONT_SANS}`;
    ctx.fillStyle = '#0f172a';
    ctx.fillText(truncateCanvasText(ctx, t.subject || '-', cols[2].w), cols[2].x, ry + 28);
    ctx.font = `400 11.5px ${FONT_SANS}`;
    ctx.fillStyle = '#64748b';
    ctx.fillText(truncateCanvasText(ctx, t.symptom || '-', cols[2].w), cols[2].x, ry + 50);

    // Col 4: Customer
    ctx.font = `600 12.5px ${FONT_SANS}`;
    ctx.fillStyle = '#0f172a';
    ctx.fillText(truncateCanvasText(ctx, t.customerName, cols[3].w), cols[3].x, ry + 28);
    ctx.font = `400 11px ${FONT_MONO}`;
    ctx.fillStyle = '#64748b';
    ctx.fillText(truncateCanvasText(ctx, t.customerPhone || '-', cols[3].w), cols[3].x, ry + 50);

    // Col 5: Date
    ctx.font = `500 12px ${FONT_SANS}`;
    ctx.fillStyle = '#334155';
    ctx.fillText(formatThaiYmd(t.resolvedDate, true), cols[4].x, ry + 38);

    // Col 6: Tech
    ctx.font = `500 12px ${FONT_SANS}`;
    ctx.fillStyle = t.assignedTechName ? '#0f172a' : '#b45309';
    ctx.fillText(
      truncateCanvasText(ctx, t.assignedTechName || 'ยังไม่ระบุ', cols[5].w),
      cols[5].x,
      ry + 38
    );

    // Col 7: Status
    ctx.font = `700 11.5px ${FONT_SANS}`;
    ctx.fillStyle =
      t.status === 'COMPLETED'
        ? '#059669'
        : t.status === 'IN_PROGRESS'
        ? '#d97706'
        : t.status === 'CANCELLED'
        ? '#dc2626'
        : '#334155';
    ctx.fillText(
      truncateCanvasText(ctx, STATUS_THAI[t.status] || t.status, cols[6].w),
      cols[6].x,
      ry + 38
    );

    ry += rowH;
  });

  drawPageFooter(ctx, meta, pageNum, totalPages);
  return canvas;
}

export async function exportAnalyticsToPdf(
  report: BusinessAnalyticsReport,
  meta: StoreExportMetadata
): Promise<void> {
  const exportedAt = meta.exportedAt ?? new Date();
  const includeTickets = meta.includeTicketDetails !== false;

  if (typeof document !== 'undefined' && 'fonts' in document) {
    try {
      await document.fonts.ready;
    } catch {
      // fallback to system fonts
    }
  }

  const formattedDate = exportedAt.toLocaleString('th-TH', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const ROWS_PER_TICKET_PAGE = 18;
  const ticketPagesCount =
    includeTickets && report.filteredTickets.length > 0
      ? Math.ceil(report.filteredTickets.length / ROWS_PER_TICKET_PAGE)
      : 0;
  const totalPages = 2 + ticketPagesCount;

  const canvases: HTMLCanvasElement[] = [
    renderExecutiveChartsCanvas(report, meta, formattedDate, 1, totalPages),
    renderAnalyticsTablesCanvas(report, meta, formattedDate, 2, totalPages),
  ];

  for (let p = 0; p < ticketPagesCount; p++) {
    const startIdx = p * ROWS_PER_TICKET_PAGE;
    const chunk = report.filteredTickets.slice(startIdx, startIdx + ROWS_PER_TICKET_PAGE);
    canvases.push(
      renderTicketRowsPageCanvas(
        report,
        meta,
        chunk,
        startIdx,
        formattedDate,
        3 + p,
        totalPages
      )
    );
  }

  const jpegPages: PdfJpegPage[] = canvases.map((c) => {
    const dataUrl = c.toDataURL('image/jpeg', 0.93);
    return {
      jpegBytes: dataUrlToUint8Array(dataUrl),
      widthPx: PAGE_W,
      heightPx: PAGE_H,
    };
  });

  const pdfBytes = buildPdfFromJpegPages(jpegPages);
  const blob = new Blob([pdfBytes as unknown as BlobPart], { type: 'application/pdf' });
  triggerBlobDownload(
    blob,
    getAnalyticsReportFilename(
      meta.projectName,
      report.period.mode,
      report.period.shortLabel,
      'pdf',
      exportedAt
    )
  );
}

/**
 * ส่งออกเฉพาะแผ่นกราฟสรุปผลและ Insight ความละเอียดสูง (.png) สำหรับแชร์ในแชทผู้บริหาร / นำเสนอ
 */
export async function exportAnalyticsChartPng(
  report: BusinessAnalyticsReport,
  meta: StoreExportMetadata
): Promise<void> {
  const exportedAt = meta.exportedAt ?? new Date();
  if (typeof document !== 'undefined' && 'fonts' in document) {
    try {
      await document.fonts.ready;
    } catch {
      // fallback
    }
  }
  const formattedDate = exportedAt.toLocaleString('th-TH', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const canvas = renderExecutiveChartsCanvas(report, meta, formattedDate, 1, 1);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('สร้างไฟล์รูปภาพไม่สำเร็จ'))), 'image/png');
  });

  triggerBlobDownload(
    blob,
    getAnalyticsReportFilename(
      meta.projectName,
      report.period.mode,
      report.period.shortLabel,
      'png',
      exportedAt
    )
  );
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1200);
}
