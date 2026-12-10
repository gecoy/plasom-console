import { useMemo, useState } from 'react';
import {
  BarChart3,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  Info,
  Printer,
  Tags,
  TrendingUp,
} from 'lucide-react';
import {
  buildIssueReport,
  buildIssueReportHtml,
  buildIssueReportWorkbook,
  categoryByKey,
  localDateKey,
  reportFilename,
  shiftAnchor,
  type InsightTicket,
  type ReportPeriod,
} from '../issueInsights';
import { downloadXlsx } from '../../lib/excelExport';

const PERIODS: { key: ReportPeriod; label: string }[] = [
  { key: 'week', label: 'รายสัปดาห์' },
  { key: 'month', label: 'รายเดือน' },
  { key: 'year', label: 'รายปี' },
];

const PREV_LABEL: Record<ReportPeriod, string> = {
  week: 'สัปดาห์ก่อน',
  month: 'เดือนก่อน',
  year: 'ปีก่อน',
};

interface Props {
  tickets: InsightTicket[];
  shopName: string;
  onNotify?: (text: string, type?: 'success' | 'error' | 'info') => void;
}

function ChangeBadge({ change }: { change: number | null }) {
  if (change === null) {
    return <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-sky-500/10 text-sky-300 border border-sky-500/20">ใหม่</span>;
  }
  if (change === 0) {
    return <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-slate-700/40 text-slate-400 border border-slate-700">เท่าเดิม</span>;
  }
  const up = change > 0;
  return (
    <span
      className={`text-[10px] px-1.5 py-0.5 rounded-md border ${
        up ? 'bg-orange-500/10 text-orange-300 border-orange-500/25' : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
      }`}
    >
      {up ? '▲' : '▼'} {Math.abs(change)}%
    </span>
  );
}

export function IssueInsightsPanel({ tickets, shopName, onNotify }: Props) {
  // เก็บวันนี้ไว้ตอนเปิดหน้า (ไม่เรียก new Date() ทุกครั้งที่ render)
  const [today] = useState(() => localDateKey(new Date()));
  const [period, setPeriod] = useState<ReportPeriod>('month');
  const [anchor, setAnchor] = useState(today);

  const report = useMemo(() => buildIssueReport(tickets, period, anchor), [tickets, period, anchor]);
  const isCurrentOrFuture = report.range.end >= today;
  const maxCount = Math.max(1, ...report.categories.map((c) => c.count));
  const maxBucket = Math.max(1, ...report.trend.map((b) => b.total));
  const stackOrder = report.categories.map((c) => c.key);

  const handleExcel = () => {
    try {
      downloadXlsx(buildIssueReportWorkbook(report, shopName), reportFilename(shopName, report, 'xlsx'));
      onNotify?.(`ดาวน์โหลดรายงาน${report.range.label}แล้ว (${report.total} งาน)`);
    } catch {
      onNotify?.('สร้างไฟล์ Excel ไม่สำเร็จ กรุณาลองใหม่', 'error');
    }
  };

  const handlePdf = () => {
    const win = window.open('', '_blank');
    if (!win) {
      onNotify?.('เบราว์เซอร์บล็อกหน้าต่างใหม่ กรุณาอนุญาตป๊อปอัปเพื่อพิมพ์หรือบันทึก PDF', 'error');
      return;
    }
    win.document.write(buildIssueReportHtml(report, shopName));
    win.document.close();
  };

  return (
    <div className="p-5 rounded-2xl bg-[#111827] border border-slate-800 shadow-sm space-y-5">
      {/* หัวข้อ + เลือกช่วงเวลา + ส่งออก */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-orange-500/15 border border-orange-500/30 text-orange-400 flex items-center justify-center shrink-0">
            <Tags className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-white">ปัญหาแยกตามหมวด &amp; แนวโน้ม</h3>
            <p className="text-xs text-slate-400 mt-0.5">
              จัดหมวดจากอาการที่ลูกค้าแจ้ง นับตามวันที่รับใบงาน (ทุกใบงานของร้าน ไม่รวมงานที่ยกเลิก)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center p-1 rounded-xl bg-[#0b0f19] border border-slate-800" role="group" aria-label="เลือกช่วงรายงาน">
            {PERIODS.map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => setPeriod(p.key)}
                aria-pressed={period === p.key}
                className={`h-[30px] px-3 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                  period === p.key ? 'bg-orange-500 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1 rounded-xl bg-[#0b0f19] border border-slate-800 p-1">
            <button
              type="button"
              onClick={() => setAnchor((a) => shiftAnchor(period, a, -1))}
              className="w-[30px] h-[30px] rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 flex items-center justify-center cursor-pointer"
              aria-label="ช่วงก่อนหน้า"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-2 text-xs font-semibold text-slate-200 whitespace-nowrap min-w-[150px] text-center">
              {report.range.label}
            </span>
            <button
              type="button"
              onClick={() => setAnchor((a) => shiftAnchor(period, a, 1))}
              disabled={isCurrentOrFuture}
              className="w-[30px] h-[30px] rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed flex items-center justify-center cursor-pointer"
              aria-label="ช่วงถัดไป"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
          {anchor !== today && (
            <button
              type="button"
              onClick={() => setAnchor(today)}
              className="h-[38px] px-3 rounded-xl text-xs font-medium text-slate-300 hover:text-white bg-[#0b0f19] border border-slate-800 hover:border-slate-600 cursor-pointer"
            >
              ช่วงปัจจุบัน
            </button>
          )}
          <button
            type="button"
            onClick={handleExcel}
            className="h-[38px] px-3 rounded-xl bg-[#0b0f19] hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors"
            title="ส่งออกรายงานเป็น Excel (สรุป, แนวโน้ม, รายการใบงาน)"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
            <span>รายงาน Excel</span>
          </button>
          <button
            type="button"
            onClick={handlePdf}
            className="h-[38px] px-3 rounded-xl bg-[#0b0f19] hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors"
            title="พิมพ์หรือบันทึกรายงานเป็น PDF (มีกราฟ)"
          >
            <Printer className="w-3.5 h-3.5 text-blue-400" />
            <span>รายงาน PDF</span>
          </button>
        </div>
      </div>

      {/* ตัวเลขสรุป */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-xl bg-[#0b0f19] border border-slate-800">
          <div className="text-[11px] text-slate-400">ใบงานในช่วงนี้</div>
          <div className="flex items-end gap-2 mt-1">
            <span className="text-2xl font-bold text-white font-mono">{report.total}</span>
            <span className="mb-1"><ChangeBadge change={report.previousTotal === 0 && report.total === 0 ? 0 : report.totalChangePercent} /></span>
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">{PREV_LABEL[period]} {report.previousTotal} งาน</div>
        </div>
        <div className="p-3.5 rounded-xl bg-[#0b0f19] border border-slate-800">
          <div className="text-[11px] text-slate-400">ปัญหาที่เจอบ่อยสุด</div>
          <div className="text-sm font-bold text-orange-300 mt-1.5 leading-snug">{report.topCategory?.label ?? '-'}</div>
          <div className="text-[10px] text-slate-500 mt-0.5">
            {report.topCategory ? `${report.topCategory.count} งาน (${report.topCategory.percent}%)` : 'ยังไม่มีข้อมูล'}
          </div>
        </div>
        <div className="p-3.5 rounded-xl bg-[#0b0f19] border border-slate-800">
          <div className="text-[11px] text-slate-400">ปิดงานแล้ว</div>
          <div className="text-2xl font-bold text-emerald-400 font-mono mt-1">{report.completed}</div>
          <div className="text-[10px] text-slate-500 mt-0.5">รายได้ ฿{report.revenue.toLocaleString()}</div>
        </div>
        <div className="p-3.5 rounded-xl bg-[#0b0f19] border border-slate-800">
          <div className="text-[11px] text-slate-400">จัดหมวดไม่ได้</div>
          <div className={`text-2xl font-bold font-mono mt-1 ${report.otherPercent >= 30 ? 'text-amber-300' : 'text-slate-200'}`}>
            {report.otherPercent}%
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">อาการไม่ชัดหรือไม่ได้ระบุ</div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* หมวดปัญหา */}
        <div className="p-4 rounded-xl bg-[#0b0f19] border border-slate-800">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-200 mb-3">
            <BarChart3 className="w-4 h-4 text-orange-400" />
            <span>จำนวนปัญหาแต่ละหมวด</span>
          </div>
          {report.categories.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">ยังไม่มีใบงานในช่วงนี้</p>
          ) : (
            <ul className="space-y-2.5">
              {report.categories.map((c) => (
                <li key={c.key}>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="flex items-center gap-2 text-slate-300 min-w-0">
                      <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: c.color }} />
                      <span className="truncate">{c.label}</span>
                    </span>
                    <span className="flex items-center gap-2 shrink-0">
                      <span className="font-mono text-slate-100">{c.count}</span>
                      <span className="text-slate-500 w-9 text-right">{c.percent}%</span>
                      <ChangeBadge change={c.changePercent} />
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-800 mt-1.5 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{ width: `${(c.count / maxCount) * 100}%`, backgroundColor: c.color }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* แนวโน้ม */}
        <div className="p-4 rounded-xl bg-[#0b0f19] border border-slate-800 flex flex-col">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-200 mb-3">
            <TrendingUp className="w-4 h-4 text-sky-400" />
            <span>แนวโน้มจำนวนงาน ({report.range.label})</span>
          </div>
          <div className="flex-1 flex items-end gap-1.5 min-h-[170px]" role="img" aria-label={`กราฟแนวโน้มจำนวนงาน ${report.range.label}`}>
            {report.trend.map((b) => (
              <div key={b.start} className="flex-1 min-w-0 flex flex-col items-center gap-1 h-full justify-end">
                <span className="text-[10px] text-slate-400 font-mono h-3.5">{b.total || ''}</span>
                <div
                  className="w-full max-w-[36px] rounded-t-md overflow-hidden flex flex-col-reverse bg-slate-800/40"
                  style={{ height: `${Math.max((b.total / maxBucket) * 130, b.total ? 4 : 2)}px` }}
                  title={`${b.label}: ${b.total} งาน`}
                >
                  {stackOrder.map((key) =>
                    b.counts[key] ? (
                      <div
                        key={key}
                        style={{ height: `${(b.counts[key] / b.total) * 100}%`, backgroundColor: categoryByKey(key).color }}
                      />
                    ) : null
                  )}
                </div>
                <span className="text-[9px] sm:text-[10px] text-slate-500 truncate w-full text-center">{b.label}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ข้อสังเกต */}
      <div className="p-4 rounded-xl bg-orange-500/5 border border-orange-500/20">
        <div className="flex items-center gap-2 text-xs font-semibold text-orange-300 mb-2">
          <Info className="w-4 h-4" />
          <span>ข้อสังเกตสำหรับเจ้าของร้าน</span>
        </div>
        <ul className="space-y-1.5 text-xs text-slate-300 list-disc pl-5">
          {report.insights.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}
