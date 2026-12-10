import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildIssueReport,
  buildIssueReportHtml,
  buildIssueReportWorkbook,
  classifyIssue,
  getPeriodRange,
  reportFilename,
  shiftAnchor,
  ticketReportDate,
  type InsightTicket,
} from '../src/console/issueInsights.ts'
import { buildWorkbookBytes } from '../src/lib/excelExport.ts'
import { collectSpecialtyOptions, resolveTicketChannel } from '../src/console/tabs/tabUtils.ts'

test('classifyIssue: จัดหมวดจากคำในอาการ ไม่สนช่องว่าง และไม่เจอคำ = อื่นๆ', () => {
  assert.equal(classifyIssue('แอร์ไม่เย็น มีแต่ลม').key, 'cooling')
  assert.equal(classifyIssue('แอร์ ไม่ เย็น').key, 'cooling')
  assert.equal(classifyIssue('น้ำหยดจากคอยล์เย็น').key, 'leak')
  assert.equal(classifyIssue('เปิดไม่ติด กดรีโมทแล้วเงียบ').key, 'screen')
  assert.equal(classifyIssue('เปิดไม่ติดเลย').key, 'power')
  assert.equal(classifyIssue('จอไม่ติด').key, 'screen')
  assert.equal(classifyIssue('มีเสียงดังตอนเปิด').key, 'noise')
  assert.equal(classifyIssue('ไฟกะพริบ 3 ครั้ง').key, 'error')
  assert.equal(classifyIssue('ล้างแอร์ประจำปี').key, 'maintenance')
  assert.equal(classifyIssue('ล้างแอร์ เพราะน้ำหยด').key, 'leak')
  assert.equal(classifyIssue('ติดตั้งแอร์ใหม่').key, 'install')
  assert.equal(classifyIssue('ขึ้น Error E5').key, 'error')
  assert.equal(classifyIssue('ช่วยดูให้หน่อยครับ').key, 'other')
  assert.equal(classifyIssue('', null, undefined).key, 'other')
})

test('getPeriodRange: สัปดาห์เริ่มวันจันทร์ ข้ามปีได้ / เดือน / ปี', () => {
  const week = getPeriodRange('week', '2026-12-10') // วันพฤหัสบดี
  assert.equal(week.start, '2026-12-07')
  assert.equal(week.end, '2026-12-13')
  assert.equal(week.label, 'สัปดาห์ 7-13 ธ.ค. 2569')
  const cross = getPeriodRange('week', '2027-01-01')
  assert.equal(cross.start, '2026-12-28')
  assert.equal(cross.end, '2027-01-03')
  assert.equal(cross.label, 'สัปดาห์ 28 ธ.ค. 2569 - 3 ม.ค. 2570')
  const sunday = getPeriodRange('week', '2026-12-13')
  assert.equal(sunday.start, '2026-12-07')
  assert.deepEqual(getPeriodRange('month', '2028-02-15'), {
    period: 'month',
    start: '2028-02-01',
    end: '2028-02-29',
    label: 'เดือนกุมภาพันธ์ 2571',
  })
  assert.equal(getPeriodRange('year', '2026-06-01').label, 'ปี 2569')
})

test('shiftAnchor: เลื่อนช่วงได้ถูก แม้วันที่ 31 หรือ 29 ก.พ.', () => {
  assert.equal(shiftAnchor('month', '2026-03-31', -1), '2026-02-28')
  assert.equal(shiftAnchor('month', '2026-12-15', 1), '2027-01-15')
  assert.equal(shiftAnchor('week', '2026-12-10', -1), '2026-12-03')
  assert.equal(shiftAnchor('year', '2028-02-29', 1), '2029-02-28')
})

test('ticketReportDate: ใช้วันที่รับใบงานก่อน ถ้าไม่มีใช้วันนัด และค่าเสียไม่ทำให้พัง', () => {
  const base = { trackingCode: 'CC-1', status: 'PENDING' }
  assert.equal(ticketReportDate({ ...base, createdAt: new Date(2026, 11, 3, 10).toISOString(), preferredDate: '2026-12-20' }), '2026-12-03')
  assert.equal(ticketReportDate({ ...base, createdAt: 'เสีย', preferredDate: '2026-12-20' }), '2026-12-20')
  assert.equal(ticketReportDate({ ...base }), null)
})

function t(code: string, date: string, symptom: string, extra: Partial<InsightTicket> = {}): InsightTicket {
  return { trackingCode: code, status: 'PENDING', symptom, createdAt: new Date(`${date}T10:00:00`).toISOString(), ...extra }
}

const tickets: InsightTicket[] = [
  t('CC-01', '2026-12-01', 'แอร์ไม่เย็น', { status: 'COMPLETED', cost: 850 }),
  t('CC-02', '2026-12-02', 'ไม่ค่อยเย็น', { status: 'COMPLETED', cost: 500 }),
  t('CC-03', '2026-12-09', 'น้ำหยด'),
  t('CC-04', '2026-12-09', 'ไม่เย็นเลย'),
  t('CC-05', '2026-12-20', 'ช่วยดูหน่อย'),
  t('CC-06', '2026-12-21', 'ไม่เย็น', { status: 'CANCELLED' }),
  t('CC-07', '2026-11-05', 'น้ำหยด'),
  t('CC-08', '2026-11-25', 'ไม่เย็น'),
  t('CC-09', '2025-12-05', 'ไม่เย็น'),
]

test('buildIssueReport: นับตามหมวด เทียบช่วงก่อน ไม่รวมงานยกเลิก และรวมรายได้งานที่ปิด', () => {
  const r = buildIssueReport(tickets, 'month', '2026-12-10')
  assert.equal(r.total, 5)
  assert.equal(r.previousTotal, 2)
  assert.equal(r.totalChangePercent, 150)
  assert.equal(r.completed, 2)
  assert.equal(r.revenue, 1350)
  assert.equal(r.categories[0].key, 'cooling')
  assert.equal(r.categories[0].count, 3)
  assert.equal(r.categories[0].percent, 60)
  assert.equal(r.categories[0].previousCount, 1)
  assert.equal(r.categories[0].changePercent, 200)
  assert.equal(r.topCategory?.key, 'cooling')
  assert.equal(r.otherPercent, 20)
  assert.equal(r.rows.some((row) => row.trackingCode === 'CC-06'), false)
  // ธันวาคมมี 31 วัน แบ่งเป็น 5 ช่วงละ 7 วัน
  assert.deepEqual(r.trend.map((b) => b.total), [2, 2, 1, 0, 0])
  assert.equal(r.trend[4].label, '29-31 ธ.ค.')
  assert.ok(r.insights.some((s) => s.includes('ไม่เย็น / ร้อนผิดปกติ')))
  assert.ok(r.insights.some((s) => s.includes('เพิ่มขึ้น 150%')))
})

test('buildIssueReport: รายปีมี 12 เดือน และรายสัปดาห์มี 7 วัน', () => {
  const year = buildIssueReport(tickets, 'year', '2026-05-01')
  assert.equal(year.trend.length, 12)
  assert.equal(year.total, 7)
  assert.equal(year.previousTotal, 1)
  const week = buildIssueReport(tickets, 'week', '2026-12-09')
  assert.equal(week.trend.length, 7)
  assert.equal(week.total, 2)
})

test('buildIssueReport: ช่วงที่ไม่มีงานไม่พัง และมีข้อความบอก', () => {
  const r = buildIssueReport([], 'month', '2026-12-10')
  assert.equal(r.total, 0)
  assert.equal(r.topCategory, null)
  assert.deepEqual(r.categories, [])
  assert.deepEqual(r.insights, ['เดือนธันวาคม 2569 ยังไม่มีใบงาน'])
  assert.ok(buildIssueReportWorkbook(r, 'ร้าน').length > 100)
  assert.match(buildIssueReportHtml(r, 'ร้าน'), /ยังไม่มีใบงานในช่วงนี้/)
})

test('buildIssueReportHtml: escape ข้อความจากลูกค้าและชื่อร้าน กันสคริปต์แทรก', () => {
  const r = buildIssueReport([t('CC-X', '2026-12-02', '<img src=x onerror=alert(1)>ไม่เย็น')], 'month', '2026-12-10')
  const html = buildIssueReportHtml(r, '<script>alert(1)</script>')
  assert.equal(html.includes('<img src=x'), false)
  assert.equal(html.includes('<script>alert(1)</script>'), false)
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;ไม่เย็น'))
  assert.ok(html.includes('<svg'))
})

test('buildIssueReportWorkbook: มี 3 ชีต และกันสูตร Excel ในข้อความลูกค้า', () => {
  const r = buildIssueReport([t('CC-Y', '2026-12-02', '=HYPERLINK("x")ไม่เย็น')], 'month', '2026-12-10')
  const bytes = buildIssueReportWorkbook(r, 'ร้านทดสอบ')
  const text = new TextDecoder().decode(bytes)
  assert.ok(text.includes('xl/worksheets/sheet3.xml'))
  assert.ok(text.includes('name="สรุป"'))
  assert.ok(text.includes('name="รายการใบงาน"'))
  assert.ok(text.includes('&apos;=HYPERLINK'))
  // ขีดเดี่ยวที่ใช้แทนค่าว่างต้องไม่ถูกเติม ' ข้างหน้า
  assert.equal(text.includes('&apos;-<'), false)
  assert.equal(bytes[0], 0x50)
  assert.equal(bytes[1], 0x4b)
})

test('buildWorkbookBytes: ชื่อชีตต้องปลอดภัยและไม่ซ้ำ', () => {
  const text = new TextDecoder().decode(
    buildWorkbookBytes([
      { name: 'สรุป/รายเดือน?', rows: [['a']] },
      { name: 'สรุป/รายเดือน?', rows: [['b']] },
    ])
  )
  assert.ok(text.includes('name="สรุป รายเดือน"'))
  assert.ok(text.includes('name="สรุป รายเดือน (2)"'))
  assert.throws(() => buildWorkbookBytes([]))
})

test('reportFilename: ตัดอักขระต้องห้ามในชื่อไฟล์', () => {
  const r = buildIssueReport([], 'month', '2026-12-10')
  assert.equal(reportFilename('ร้าน/แอร์:กี้*', r, 'xlsx'), 'รายงานปัญหา_ร้าน แอร์ กี้_รายเดือน_2026-12-01.xlsx')
})

test('resolveTicketChannel: ใช้ค่าที่หน้าเว็บบันทึกก่อน แล้วดูช่องทางจาก Botnoi', () => {
  assert.equal(resolveTicketChannel({ _channel: 'Walk-in' }, 'facebook'), 'Walk-in')
  assert.equal(resolveTicketChannel({}, 'facebook'), 'Facebook')
  assert.equal(resolveTicketChannel(null, 'Messenger'), 'Facebook')
  assert.equal(resolveTicketChannel({}, 'line'), 'LINE OA')
  assert.equal(resolveTicketChannel(undefined, undefined), 'LINE OA')
  assert.equal(resolveTicketChannel({ _channel: '  ' }, null), 'LINE OA')
})

test('collectSpecialtyOptions: แยกความถนัดเป็นตัวเลือก ไม่ซ้ำ และตัดค่าว่าง', () => {
  assert.deepEqual(collectSpecialtyOptions(['ล้างแอร์, ซ่อมแอร์', 'ซ่อมแอร์', null, 'ช่างประจำร้าน', ' ']), ['ซ่อมแอร์', 'ล้างแอร์'])
})
