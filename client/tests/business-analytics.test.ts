import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  type AnalyticsTicketInput,
  classifyTicketIssueCategory,
  computeBusinessAnalytics,
  countTicketsByMonthInYear,
  getMondayOfWeek,
} from '../src/console/analytics/issueAnalytics.ts';
import {
  buildAnalyticsExcelBytes,
  getAnalyticsReportFilename,
} from '../src/console/analytics/reportExport.ts';

function makeTicket(
  id: string,
  overrides: Partial<AnalyticsTicketInput> = {}
): AnalyticsTicketInput {
  return {
    id,
    trackingCode: `CC-202612-${id}`,
    customerName: `คุณลูกค้า ${id}`,
    customerPhone: '0812345678',
    channel: 'LINE OA',
    subject: 'แอร์ติดผนัง Daikin',
    symptom: 'แอร์มีแต่ลม ไม่เย็นเลย',
    preferredDate: '2026-12-10',
    createdAt: '2026-12-09T09:00:00.000Z',
    timeSlot: '09:00 - 12:00 น. (ช่วงเช้า)',
    status: 'COMPLETED',
    priority: 'NORMAL',
    assignedTechName: 'ช่างเอก',
    cost: 1500,
    csatRating: 5,
    ...overrides,
  };
}

test('classifyTicketIssueCategory: จัดกลุ่มปัญหาตามประเภทธุรกิจและรองรับการกำหนดหมวดหมู่เอง', () => {
  // ร้านแอร์
  const acNotCool = classifyTicketIssueCategory(
    makeTicket('1', { symptom: 'แอร์มีแต่ลม ไม่มีความเย็นเลย' }),
    'งานแอร์และเครื่องทำความเย็น'
  );
  assert.equal(acNotCool.label, 'ความเย็นผิดปกติ / แอร์ไม่เย็น');

  const acLeak = classifyTicketIssueCategory(
    makeTicket('2', { symptom: 'มีน้ำหยดจากตัวเครื่องในห้องนอน ท่อตัน' }),
    'งานแอร์และเครื่องทำความเย็น'
  );
  assert.equal(acLeak.label, 'น้ำหยด / ท่อน้ำทิ้งอุดตัน');

  const acClean = classifyTicketIssueCategory(
    makeTicket('3', { subject: 'ล้างแอร์ประจำปี', symptom: 'ล้างแอร์ 2 เครื่อง', service: 'CLEANING' }),
    'งานแอร์และเครื่องทำความเย็น'
  );
  assert.equal(acClean.label, 'ล้างแอร์ / บำรุงรักษาตามระยะ');

  // อู่รถยนต์
  const carBrake = classifyTicketIssueCategory(
    makeTicket('4', { subject: 'Honda Civic', symptom: 'เหยียบเบรกแล้วมีเสียงเอี๊ยดล้อหน้า' }),
    'อู่ซ่อมรถยนต์และเช็กระยะ'
  );
  assert.equal(carBrake.label, 'ระบบเบรก / ช่วงล่าง / ยาง');

  // ร้านซ่อมมือถือ/ไอที
  const phoneScreen = classifyTicketIssueCategory(
    makeTicket('5', { subject: 'iPhone 15', symptom: 'ทำตกหน้าจอแตก ทัชสกรีนไม่ได้' }),
    'ซ่อมมือถือและอุปกรณ์ไอที'
  );
  assert.equal(phoneScreen.label, 'หน้าจอแตก / จอแสดงผลผิดปกติ');

  // Explicit override _issueCategory
  const explicitCat = classifyTicketIssueCategory(
    makeTicket('6', {
      symptom: 'อาการทั่วไป',
      extraDetails: { _issueCategory: 'ระบบไฟ / เปิดไม่ติด / แผงวงจร' },
    }),
    'งานแอร์และเครื่องทำความเย็น'
  );
  assert.equal(explicitCat.isExplicit, true);
  assert.equal(explicitCat.label, 'ระบบไฟ / เปิดไม่ติด / แผงวงจร');
});

test('computeBusinessAnalytics (Monthly): คำนวณหมวดปัญหาอันดับ 1 แนวโน้มเทียบเดือนก่อน และสร้าง Business Insights', () => {
  const tickets: AnalyticsTicketInput[] = [
    // เดือน พ.ย. 2026 (เดือนก่อนหน้า: 2 เคส)
    makeTicket('nov-1', { preferredDate: '2026-11-10', symptom: 'แอร์ไม่เย็น น้ำยาขาด', cost: 1200 }),
    makeTicket('nov-2', { preferredDate: '2026-11-20', symptom: 'ล้างแอร์ประจำปี', cost: 800 }),
    // เดือน ธ.ค. 2026 (เดือนที่เลือก: 5 เคส)
    makeTicket('dec-1', { preferredDate: '2026-12-03', symptom: 'แอร์ไม่เย็นเลย มีแต่ลม', cost: 1800 }),
    makeTicket('dec-2', { preferredDate: '2026-12-05', symptom: 'คอมเพรสเซอร์ไม่ทำงาน แอร์ไม่เย็น', cost: 2500 }),
    makeTicket('dec-3', { preferredDate: '2026-12-11', symptom: 'แอร์เย็นน้อยมาก', status: 'IN_PROGRESS', cost: undefined }),
    makeTicket('dec-4', { preferredDate: '2026-12-14', symptom: 'น้ำหยดตรงท่อน้ำทิ้ง', cost: 900 }),
    makeTicket('dec-5', { preferredDate: '2026-12-22', symptom: 'ล้างแอร์ปลอดเชื้อ', cost: 1000 }),
  ];

  const report = computeBusinessAnalytics({
    tickets,
    storeCategory: 'งานแอร์และเครื่องทำความเย็น',
    selection: {
      mode: 'monthly',
      year: 2026,
      month: 11, // ธันวาคม (0-indexed)
      weekStart: '2026-12-07',
      dateBasis: 'preferredDate',
    },
    nowMs: new Date(2026, 11, 15, 10, 0).getTime(),
  });

  assert.equal(report.totalTickets, 5);
  assert.equal(report.prevTotalTickets, 2);
  assert.equal(report.totalDeltaPercent, 150); // เพิ่มขึ้น +150% จาก 2 เป็น 5
  assert.ok(report.topCategory);
  assert.equal(report.topCategory.label, 'ความเย็นผิดปกติ / แอร์ไม่เย็น');
  assert.equal(report.topCategory.count, 3);
  assert.equal(report.topCategory.sharePercent, 60);

  // มีทั้งกราฟรายวัน 31 วัน และสรุปรายสัปดาห์ของเดือน 5 ช่วง
  assert.equal(report.trendBuckets.length, 31);
  assert.equal(report.monthlySummaryBuckets.length, 5);
  assert.ok(report.insights.length >= 3);
  assert.ok(report.insights[0].title.includes('ความเย็นผิดปกติ / แอร์ไม่เย็น'));

  const monthCounts = countTicketsByMonthInYear(tickets, 2026, 'preferredDate');
  assert.equal(monthCounts[10], 2); // พ.ย.
  assert.equal(monthCounts[11], 5); // ธ.ค.
});

test('computeBusinessAnalytics (Weekly & Yearly): รองรับการวิเคราะห์รายสัปดาห์ 7 วัน และรายปี 12 เดือน', () => {
  const monday = getMondayOfWeek(new Date(2026, 11, 10)); // สัปดาห์ของ 10 ธ.ค. 2026 -> จันทร์ 7 ธ.ค.
  assert.equal(monday, '2026-12-07');

  const tickets: AnalyticsTicketInput[] = [
    makeTicket('w1', { preferredDate: '2026-12-07', symptom: 'น้ำหยดจากแอร์' }),
    makeTicket('w2', { preferredDate: '2026-12-10', symptom: 'น้ำหยดท่อน้ำทิ้งตัน' }),
    makeTicket('y1', { preferredDate: '2026-04-15', symptom: 'แอร์ไม่เย็นหน้าร้อน' }),
  ];

  const weeklyReport = computeBusinessAnalytics({
    tickets,
    storeCategory: 'งานแอร์และเครื่องทำความเย็น',
    selection: {
      mode: 'weekly',
      year: 2026,
      month: 11,
      weekStart: monday,
      dateBasis: 'preferredDate',
    },
  });
  assert.equal(weeklyReport.totalTickets, 2);
  assert.equal(weeklyReport.trendBuckets.length, 7);

  const yearlyReport = computeBusinessAnalytics({
    tickets,
    storeCategory: 'งานแอร์และเครื่องทำความเย็น',
    selection: {
      mode: 'yearly',
      year: 2026,
      month: 11,
      weekStart: monday,
      dateBasis: 'preferredDate',
    },
  });
  assert.equal(yearlyReport.totalTickets, 3);
  assert.equal(yearlyReport.trendBuckets.length, 12);
  assert.equal(yearlyReport.trendBuckets[3].total, 1); // เมษายน
  assert.equal(yearlyReport.trendBuckets[11].total, 2); // ธันวาคม
});

test('buildAnalyticsExcelBytes & getAnalyticsReportFilename: สร้างไฟล์ .xlsx 4 แผ่นงานครบทั้ง Insight หมวดปัญหา แนวโน้ม และใบงาน', () => {
  const report = computeBusinessAnalytics({
    tickets: [
      makeTicket('e1', { preferredDate: '2026-12-05', symptom: 'แอร์ไม่เย็น น้ำยารั่ว', cost: 2200 }),
      makeTicket('e2', { preferredDate: '2026-12-12', symptom: 'น้ำหยดตรงท่อ', cost: 900 }),
    ],
    storeCategory: 'งานแอร์และเครื่องทำความเย็น',
    selection: {
      mode: 'monthly',
      year: 2026,
      month: 11,
      weekStart: '2026-12-07',
      dateBasis: 'preferredDate',
    },
  });

  const filename = getAnalyticsReportFilename(
    'สยามแอร์แคร์',
    'monthly',
    report.period.shortLabel,
    'xlsx'
  );
  assert.ok(filename.includes('รายเดือน'));
  assert.ok(filename.endsWith('.xlsx'));

  const bytes = buildAnalyticsExcelBytes(report, {
    projectName: 'สยามแอร์แคร์',
    branchName: 'สาขาพระราม 2',
    storeCategory: 'งานแอร์และเครื่องทำความเย็น',
    exportedBy: 'แอดมินทดสอบ',
    exportedAt: new Date(2026, 11, 15, 14, 0),
  });

  // ตรวจ ZIP signature ("PK\x03\x04")
  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4b);
  assert.equal(bytes[2], 0x03);
  assert.equal(bytes[3], 0x04);

  const xmlText = new TextDecoder('utf-8').decode(bytes);
  assert.ok(xmlText.includes('1.สรุปและInsight'));
  assert.ok(xmlText.includes('2.หมวดหมู่ปัญหา'));
  assert.ok(xmlText.includes('3.แนวโน้มตามเวลา'));
  assert.ok(xmlText.includes('4.รายการใบงาน'));
  assert.ok(xmlText.includes('ความเย็นผิดปกติ / แอร์ไม่เย็น'));
  assert.ok(xmlText.includes('CC-202612-e1'));
});
