import { useMemo, useState } from 'react';
import {
  BarChart3,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Loader2,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import type { ProjectItem, SatisfactionItem } from '../mockConsoleData';
import {
  type AnalyticsDateBasis,
  type AnalyticsTicketInput,
  type ExportPeriodMode,
  type PeriodSelection,
  THAI_MONTHS_FULL,
  computeBusinessAnalytics,
  countTicketsByMonthInYear,
  getMondayOfWeek,
  parseYmdToLocalDate,
  resolveTicketDateYmd,
  shiftYmdDays,
} from './issueAnalytics';
import {
  exportAnalyticsChartPng,
  exportAnalyticsToExcel,
  exportAnalyticsToPdf,
} from './reportExport';

interface ExportAnalyticsModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: ProjectItem;
  tickets: AnalyticsTicketInput[];
  reviews?: SatisfactionItem[];
  exportedBy?: string;
  initialSelection?: PeriodSelection;
  onExportSuccess?: (message: string) => void;
}

export function ExportAnalyticsModal({
  isOpen,
  onClose,
  project,
  tickets,
  reviews = [],
  exportedBy,
  initialSelection,
  onExportSuccess,
}: ExportAnalyticsModalProps) {
  const [baseYear] = useState<number>(() => new Date().getFullYear());
  const [mode, setMode] = useState<ExportPeriodMode>(() => {
    if (
      initialSelection?.mode === 'weekly' ||
      initialSelection?.mode === 'monthly' ||
      initialSelection?.mode === 'yearly'
    ) {
      return initialSelection.mode;
    }
    return 'monthly';
  });
  const [year, setYear] = useState<number>(
    () => initialSelection?.year ?? new Date().getFullYear()
  );
  const [month, setMonth] = useState<number>(
    () => initialSelection?.month ?? new Date().getMonth()
  );
  const [weekStart, setWeekStart] = useState<string>(
    () => initialSelection?.weekStart || getMondayOfWeek(new Date())
  );
  const [dateBasis, setDateBasis] = useState<AnalyticsDateBasis>(
    () => initialSelection?.dateBasis || 'preferredDate'
  );
  const [includeTicketDetails, setIncludeTicketDetails] = useState(true);
  const [exportingFormat, setExportingFormat] = useState<'pdf' | 'xlsx' | 'png' | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const availableYears = useMemo(() => {
    const years = new Set<number>([baseYear - 1, baseYear, baseYear + 1, year]);
    for (const t of tickets) {
      const ymd = resolveTicketDateYmd(t, dateBasis);
      if (/^\d{4}-/.test(ymd)) {
        years.add(Number(ymd.slice(0, 4)));
      }
    }
    return Array.from(years).sort((a, b) => b - a);
  }, [tickets, dateBasis, baseYear, year]);

  const monthCounts = useMemo(
    () => countTicketsByMonthInYear(tickets, year, dateBasis),
    [tickets, year, dateBasis]
  );

  // ค้นหาวันที่ล่าสุดที่มีใบงาน เผื่อช่วยผู้ใช้กระโดดไปยังเดือน/สัปดาห์ที่มีข้อมูลจริง
  const latestTicketDate = useMemo(() => {
    const dates = tickets
      .map((t) => resolveTicketDateYmd(t, dateBasis))
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort();
    return dates[dates.length - 1] || '';
  }, [tickets, dateBasis]);

  const report = useMemo(
    () =>
      computeBusinessAnalytics({
        tickets,
        storeCategory: project.category,
        reviews,
        selection: {
          mode,
          year,
          month,
          weekStart,
          dateBasis,
        },
      }),
    [tickets, project.category, reviews, mode, year, month, weekStart, dateBasis]
  );

  if (!isOpen) return null;

  const handleJumpToLatestData = () => {
    const d = parseYmdToLocalDate(latestTicketDate);
    if (!d) return;
    setYear(d.getFullYear());
    setMonth(d.getMonth());
    setWeekStart(getMondayOfWeek(d));
  };

  const handleShiftPeriod = (dir: -1 | 1) => {
    if (mode === 'monthly') {
      const next = new Date(year, month + dir, 1);
      setYear(next.getFullYear());
      setMonth(next.getMonth());
    } else if (mode === 'weekly') {
      setWeekStart((prev) => shiftYmdDays(prev, dir * 7));
    } else {
      setYear((y) => y + dir);
    }
  };

  const handleExport = async (format: 'pdf' | 'xlsx' | 'png') => {
    setErrorMsg('');
    setExportingFormat(format);
    try {
      const meta = {
        projectName: project.name,
        branchName: project.branchName,
        storeCategory: project.category,
        exportedBy: exportedBy || 'ผู้ดูแลร้านค้า',
        includeTicketDetails,
      };
      if (format === 'xlsx') {
        exportAnalyticsToExcel(report, meta);
        onExportSuccess?.(
          `ส่งออกไฟล์ Excel วิเคราะห์ธุรกิจ (${report.period.shortLabel} • ${report.totalTickets} เคส) เรียบร้อยแล้ว`
        );
      } else if (format === 'pdf') {
        await exportAnalyticsToPdf(report, meta);
        onExportSuccess?.(
          `ส่งออกรายงาน PDF พร้อมกราฟและตาราง (${report.period.shortLabel} • ${report.totalTickets} เคส) เรียบร้อยแล้ว`
        );
      } else {
        await exportAnalyticsChartPng(report, meta);
        onExportSuccess?.(
          `บันทึกรูปภาพกราฟและ Insight (${report.period.shortLabel}) เรียบร้อยแล้ว`
        );
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'ไม่สามารถส่งออกไฟล์รายงานได้ กรุณาลองใหม่อีกครั้ง');
    } finally {
      setExportingFormat(null);
    }
  };

  const previewBuckets =
    mode === 'monthly' ? report.monthlySummaryBuckets : report.trendBuckets;
  const maxPreviewBucket = Math.max(1, ...previewBuckets.map((b) => b.total));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="bg-[#111827] rounded-2xl border border-slate-800 shadow-2xl max-w-3xl w-full overflow-hidden text-slate-100 flex flex-col max-h-[90vh] animate-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="p-5 border-b border-slate-800 bg-gradient-to-r from-[#0f172a] via-[#162033] to-[#0f172a] flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-orange-500/15 border border-orange-500/30 text-orange-400 flex items-center justify-center shrink-0">
              <Download className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base sm:text-lg font-bold text-white">
                  ส่งออกรายงานวิเคราะห์ธุรกิจ (Export Report &amp; Data Analytics)
                </h3>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-orange-500/15 text-orange-300 border border-orange-500/30">
                  กราฟ + ตาราง + Insight
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                เลือกรอบเวลารายงาน (รายเดือน / รายสัปดาห์ / รายปี) เพื่อส่งออกข้อมูลหมวดหมู่ปัญหา แนวโน้ม และข้อเสนอแนะสำหรับ{' '}
                <strong className="text-slate-200">{project.name}</strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่างส่งออกรายงาน"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 space-y-5 overflow-y-auto text-xs">
          {/* Step 1: Period Mode Selector (Monthly Highlighted as Must-Have) */}
          <div className="space-y-2.5">
            <label className="font-bold text-slate-200 flex items-center gap-2 text-xs sm:text-sm">
              <Calendar className="w-4 h-4 text-orange-400" />
              <span>1. เลือกช่วงเวลาที่ต้องการส่งออกรายงาน</span>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {(
                [
                  {
                    id: 'monthly' as const,
                    title: 'รายเดือน (Monthly)',
                    desc: 'สรุปภาพรวมประจำเดือน • แนวโน้มรายสัปดาห์/รายวัน',
                    badge: 'แนะนำ • มาตรฐานธุรกิจ',
                  },
                  {
                    id: 'weekly' as const,
                    title: 'รายสัปดาห์ (Weekly)',
                    desc: 'ติดตามงาน 7 วัน (จ.–อา.) เทียบสัปดาห์ก่อนหน้า',
                    badge: undefined,
                  },
                  {
                    id: 'yearly' as const,
                    title: 'รายปี (Yearly)',
                    desc: 'วิเคราะห์แนวโน้ม 12 เดือน และฤดูกาลเกิดปัญหา',
                    badge: undefined,
                  },
                ]
              ).map((opt) => {
                const active = mode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setMode(opt.id)}
                    className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between gap-1.5 ${
                      active
                        ? 'bg-orange-500/15 border-orange-500 text-white ring-1 ring-orange-500/30 shadow-md'
                        : 'bg-[#0b0f19] border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-bold text-xs sm:text-sm text-white">{opt.title}</span>
                      {active && <Check className="w-4 h-4 text-orange-400 shrink-0" />}
                    </div>
                    <p className="text-[11px] text-slate-400 leading-snug">{opt.desc}</p>
                    {opt.badge && (
                      <span className="w-fit mt-0.5 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-orange-500/20 text-orange-300 border border-orange-500/30">
                        {opt.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Step 2: Specific Month / Week / Year Picker + Date Basis */}
          <div className="p-4 rounded-xl bg-[#0b0f19] border border-slate-800 space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              {/* Contextual Navigator */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleShiftPeriod(-1)}
                  className="p-2 rounded-lg bg-[#111827] border border-slate-700 text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
                  title="ช่วงก่อนหน้า"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>

                {mode === 'monthly' && (
                  <>
                    <select
                      aria-label="เลือกเดือนที่ส่งออก"
                      value={month}
                      onChange={(e) => setMonth(Number(e.target.value))}
                      className="h-[38px] px-3 rounded-xl bg-[#111827] border border-slate-700 text-white font-semibold focus:border-orange-500 cursor-pointer"
                    >
                      {THAI_MONTHS_FULL.map((mName, idx) => (
                        <option key={mName} value={idx}>
                          {mName} ({monthCounts[idx]} งาน)
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="เลือกปีที่ส่งออก"
                      value={year}
                      onChange={(e) => setYear(Number(e.target.value))}
                      className="h-[38px] px-3 rounded-xl bg-[#111827] border border-slate-700 text-white font-semibold focus:border-orange-500 cursor-pointer"
                    >
                      {availableYears.map((y) => (
                        <option key={y} value={y}>
                          พ.ศ. {y + 543} ({y})
                        </option>
                      ))}
                    </select>
                  </>
                )}

                {mode === 'weekly' && (
                  <div className="flex items-center gap-2">
                    <span className="px-3 py-2 rounded-xl bg-[#111827] border border-slate-700 text-white font-semibold">
                      {report.period.rangeText}
                    </span>
                    <input
                      type="date"
                      aria-label="เลือกวันในสัปดาห์"
                      value={weekStart}
                      onChange={(e) => {
                        const d = parseYmdToLocalDate(e.target.value);
                        if (d) setWeekStart(getMondayOfWeek(d));
                      }}
                      className="h-[38px] px-2.5 rounded-xl bg-[#111827] border border-slate-700 text-slate-200 focus:border-orange-500 cursor-pointer"
                    />
                  </div>
                )}

                {mode === 'yearly' && (
                  <select
                    aria-label="เลือกปีรายงาน"
                    value={year}
                    onChange={(e) => setYear(Number(e.target.value))}
                    className="h-[38px] px-3.5 rounded-xl bg-[#111827] border border-slate-700 text-white font-semibold focus:border-orange-500 cursor-pointer"
                  >
                    {availableYears.map((y) => (
                      <option key={y} value={y}>
                        รายงานประจำปี พ.ศ. {y + 543} ({y})
                      </option>
                    ))}
                  </select>
                )}

                <button
                  type="button"
                  onClick={() => handleShiftPeriod(1)}
                  className="p-2 rounded-lg bg-[#111827] border border-slate-700 text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
                  title="ช่วงถัดไป"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              {/* Date Basis & Option */}
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="เกณฑ์วันที่ใช้วิเคราะห์"
                  value={dateBasis}
                  onChange={(e) => setDateBasis(e.target.value as AnalyticsDateBasis)}
                  className="h-[36px] px-2.5 rounded-xl bg-[#111827] border border-slate-700 text-slate-300 text-[11px] focus:border-orange-500 cursor-pointer"
                >
                  <option value="preferredDate">อ้างอิง: วันนัดหมายบริการ</option>
                  <option value="createdAt">อ้างอิง: วันที่รับแจ้งเรื่อง</option>
                </select>
              </div>
            </div>

            {report.totalTickets === 0 && tickets.length > 0 && latestTicketDate && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 flex flex-wrap items-center justify-between gap-2">
                <span>
                  ช่วงเวลาที่เลือกยังไม่มีใบงาน (ร้านนี้มีใบงานทั้งหมด {tickets.length} รายการ)
                </span>
                <button
                  type="button"
                  onClick={handleJumpToLatestData}
                  className="px-3 py-1 rounded-lg bg-amber-500 text-slate-950 font-bold text-[11px] hover:bg-amber-400 cursor-pointer"
                >
                  ไปที่ช่วงเวลาที่มีข้อมูลล่าสุด
                </button>
              </div>
            )}

            <label className="flex items-center gap-2 text-slate-300 cursor-pointer select-none pt-1 border-t border-slate-800/80">
              <input
                type="checkbox"
                checked={includeTicketDetails}
                onChange={(e) => setIncludeTicketDetails(e.target.checked)}
                className="rounded border-slate-600 accent-orange-500 w-3.5 h-3.5"
              />
              <span>
                แนบตารางรายการใบงานรายใบพร้อมหมวดหมู่ปัญหา (Detailed Tickets Table) ท้ายรายงานด้วย
              </span>
            </label>
          </div>

          {/* Step 3: Live Report Preview (Charts + Tables + Insight Summary) */}
          <div className="p-4 rounded-xl bg-[#0b0f19] border border-slate-800 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
              <div className="flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-orange-400" />
                <span className="font-bold text-white">ตัวอย่างข้อมูลที่จะถูกส่งออก: {report.period.label}</span>
              </div>
              <span className="text-[11px] text-slate-400 font-mono">{report.period.rangeText}</span>
            </div>

            {/* Mini KPI Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="p-2.5 rounded-xl bg-[#111827] border border-slate-800">
                <div className="text-[10px] text-slate-400">จำนวนงานทั้งหมด</div>
                <div className="text-base font-bold text-white font-mono mt-0.5">
                  {report.totalTickets} เคส
                </div>
                <div className="text-[10px] text-orange-300 mt-0.5">
                  {report.totalDeltaPercent === null
                    ? report.period.comparisonLabel
                    : `${report.totalDeltaPercent > 0 ? `+${report.totalDeltaPercent}` : report.totalDeltaPercent}% จากช่วงก่อน`}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-[#111827] border border-slate-800">
                <div className="text-[10px] text-slate-400">ปัญหาที่พบบ่อยที่สุด</div>
                <div className="text-xs font-bold text-orange-400 truncate mt-1">
                  {report.topCategory ? report.topCategory.label : '-'}
                </div>
                <div className="text-[10px] text-slate-400 mt-0.5">
                  {report.topCategory
                    ? `${report.topCategory.count} เคส (${report.topCategory.sharePercent}%)`
                    : 'ไม่มีข้อมูล'}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-[#111827] border border-slate-800">
                <div className="text-[10px] text-slate-400">อัตราปิดงานสำเร็จ</div>
                <div className="text-base font-bold text-emerald-400 font-mono mt-0.5">
                  {report.completionRate}%
                </div>
                <div className="text-[10px] text-slate-400 mt-0.5">
                  สำเร็จ {report.completedCount} • ค้าง {report.overdueCount}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-[#111827] border border-slate-800">
                <div className="text-[10px] text-slate-400">รายได้รวม / CSAT</div>
                <div className="text-base font-bold text-sky-400 font-mono mt-0.5">
                  ฿{report.totalRevenue.toLocaleString()}
                </div>
                <div className="text-[10px] text-amber-300 mt-0.5">
                  CSAT: {report.avgCsat !== null ? `★ ${report.avgCsat.toFixed(1)}/5.0` : 'ยังไม่มีรีวิว'}
                </div>
              </div>
            </div>

            {/* Mini Chart Preview: Category Bars + Trend Bars */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Issue Categories Preview */}
              <div className="p-3 rounded-xl bg-[#111827] border border-slate-800 space-y-2">
                <div className="text-[11px] font-bold text-slate-200 flex items-center justify-between">
                  <span>กราฟจัดกลุ่มหมวดหมู่ปัญหา (Issue Categories)</span>
                  <span className="text-[10px] text-slate-400">{report.categories.length} หมวด</span>
                </div>
                {report.categories.length === 0 ? (
                  <div className="py-4 text-center text-[11px] text-slate-500">ไม่มีรายการในช่วงนี้</div>
                ) : (
                  <div className="space-y-1.5">
                    {report.categories.slice(0, 4).map((cat) => (
                      <div key={cat.id} className="space-y-0.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="truncate text-slate-300 pr-2">{cat.label}</span>
                          <span className="font-mono text-slate-200 shrink-0">
                            {cat.count} ({cat.sharePercent}%)
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${Math.max(5, cat.sharePercent)}%`, backgroundColor: cat.color }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Time Trend Preview */}
              <div className="p-3 rounded-xl bg-[#111827] border border-slate-800 flex flex-col justify-between space-y-2">
                <div className="text-[11px] font-bold text-slate-200 flex items-center justify-between">
                  <span className="flex items-center gap-1">
                    <TrendingUp className="w-3.5 h-3.5 text-orange-400" />
                    <span>กราฟแนวโน้มตามเวลา</span>
                  </span>
                  <span className="text-[10px] text-slate-400">
                    {report.peakBucket ? `พีค: ${report.peakBucket.shortLabel}` : '-'}
                  </span>
                </div>
                <div className="h-20 flex items-end gap-1.5 pt-2 px-1">
                  {previewBuckets.map((b) => {
                    const heightPct = b.total > 0 ? Math.max(14, Math.round((b.total / maxPreviewBucket) * 100)) : 6;
                    return (
                      <div
                        key={b.key}
                        className="flex-1 flex flex-col items-center gap-1 min-w-0"
                        title={`${b.label}: ${b.total} เคส`}
                      >
                        <div className="w-full h-14 flex items-end justify-center">
                          <div
                            className={`w-full max-w-[24px] rounded-t-md transition-all ${
                              b.total > 0
                                ? 'bg-gradient-to-t from-orange-600 to-amber-400'
                                : 'bg-slate-800/80'
                            }`}
                            style={{ height: `${heightPct}%` }}
                          />
                        </div>
                        <span className="text-[9px] text-slate-400 truncate max-w-full">
                          {b.shortLabel}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Top Insight Preview */}
            {report.insights[0] && (
              <div className="p-3 rounded-xl bg-orange-500/10 border border-orange-500/25 text-[11px] space-y-1">
                <div className="font-bold text-orange-300 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Insight ที่จะแนบในรายงาน: {report.insights[0].title}</span>
                </div>
                <p className="text-slate-300 leading-relaxed">
                  {report.insights[0].summary} — <span className="text-emerald-300">{report.insights[0].recommendation}</span>
                </p>
              </div>
            )}
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-300 text-xs">
              {errorMsg}
            </div>
          )}
        </div>

        {/* Footer Export Buttons */}
        <div className="p-4 sm:p-5 border-t border-slate-800 bg-[#0f172a] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => handleExport('png')}
            disabled={exportingFormat !== null}
            className="px-3.5 py-2.5 rounded-xl bg-[#0b0f19] hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
            title="ดาวน์โหลดเฉพาะแผ่นกราฟและ Insight เป็นไฟล์รูปภาพ .png"
          >
            {exportingFormat === 'png' ? (
              <Loader2 className="w-4 h-4 animate-spin text-purple-400" />
            ) : (
              <ImageIcon className="w-4 h-4 text-purple-400" />
            )}
            <span>บันทึกรูปกราฟ (.PNG)</span>
          </button>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <button
              type="button"
              onClick={() => handleExport('xlsx')}
              disabled={exportingFormat !== null}
              className="px-4 py-2.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-200 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 transition-colors"
            >
              {exportingFormat === 'xlsx' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
              )}
              <span>ส่งออก Excel วิเคราะห์ 4 ชีต (.XLSX)</span>
            </button>

            <button
              type="button"
              onClick={() => handleExport('pdf')}
              disabled={exportingFormat !== null}
              className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-400 hover:to-amber-400 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer shadow-lg shadow-orange-500/25 disabled:opacity-50 transition-all"
            >
              {exportingFormat === 'pdf' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileText className="w-4 h-4" />
              )}
              <span>ส่งออกรายงานกราฟ &amp; ตาราง (.PDF)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
