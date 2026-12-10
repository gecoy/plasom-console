import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  Award,
  BarChart3,
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  DollarSign,
  Download,
  FileSpreadsheet,
  FileText,
  Flame,
  Layers,
  Lightbulb,
  PieChart,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Star,
  Table as TableIcon,
  TrendingDown,
  TrendingUp,
  UserCheck,
  Wrench,
} from 'lucide-react';
import api from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import type { ProjectItem, SatisfactionItem, TechnicianItem } from '../mockConsoleData';
import {
  fetchProjectReviewsApi,
  fetchProjectTechniciansApi,
  mapBackendStatusToUi,
  readCachedReviews,
  readCachedTechnicians,
  readCachedTickets,
} from '../consoleApi';
import {
  type AnalyticsDateBasis,
  type AnalyticsPeriodMode,
  type AnalyticsTicketInput,
  type PeriodSelection,
  THAI_MONTHS_FULL,
  computeBusinessAnalytics,
  countTicketsByMonthInYear,
  createDefaultPeriodSelection,
  formatThaiYmd,
  getMondayOfWeek,
  parseYmdToLocalDate,
  resolveTicketDateYmd,
  shiftYmdDays,
} from './issueAnalytics';
import { ExportAnalyticsModal } from './ExportAnalyticsModal';

interface BusinessInsightDashboardProps {
  project: ProjectItem;
  /** ถ้าส่งมาจาก TicketsTab จะใช้ข้อมูลชุดเดียวกันทันทีโดยไม่โหลดซ้ำ */
  ticketsProp?: AnalyticsTicketInput[];
  techsProp?: TechnicianItem[];
  reviewsProp?: SatisfactionItem[];
  /** คลิกเพื่อสลับกลับไปเปิดดูตารางใบงานหรือเปิดใบงานรายใบ */
  onOpenTicketsTable?: (categoryFilter?: string) => void;
  onSelectTicketId?: (ticketId: string) => void;
}

function readInvoiceTotalFromExtra(extra: unknown): number | undefined {
  const raw =
    extra && typeof extra === 'object'
      ? (extra as Record<string, unknown>)._invoiceItems
      : undefined;
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  return raw.reduce(
    (sum, it: any) => sum + (Number(it?.qty) || 0) * (Number(it?.price) || 0),
    0
  );
}

function mapRawApiTicket(t: any): AnalyticsTicketInput {
  const extra = t?.extraFields && typeof t.extraFields === 'object' ? t.extraFields : {};
  return {
    id: String(t?.id || ''),
    trackingCode: String(t?.trackingCode || '-'),
    customerName: String(t?.customerName || 'ลูกค้า'),
    customerPhone: String(t?.customerPhone || '-'),
    channel: extra._channel || extra.channel || 'LINE OA',
    subject: t?.brand || t?.subject || 'งานแจ้งซ่อม',
    symptom: t?.symptom || '',
    service: t?.service || undefined,
    preferredDate: t?.preferredDate ? String(t.preferredDate).slice(0, 10) : '',
    createdAt: t?.createdAt ? String(t.createdAt) : undefined,
    timeSlot: extra._timeSlot || t?.note || '',
    address: t?.address || '',
    status: t?.status && ['PENDING', 'ASSIGNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'].includes(t.status)
      ? t.status
      : mapBackendStatusToUi(t?.status, Boolean(t?.technician?.name || t?.technicianId)),
    priority: extra._priority || t?.priority || 'NORMAL',
    assignedTechName: t?.assignedTechName || t?.technician?.name || undefined,
    cost: typeof t?.cost === 'number' ? t.cost : readInvoiceTotalFromExtra(extra),
    csatRating: typeof t?.csatRating === 'number' ? t.csatRating : t?.review?.rating,
    csatComment: t?.csatComment || t?.review?.comment,
    extraDetails: t?.extraDetails || extra,
  };
}

async function fetchAllTicketsForAnalytics(projectId: string): Promise<any[]> {
  const all: any[] = [];
  for (let page = 1; page <= 50; page++) {
    const res = await api.get(`/projects/${projectId}/tickets`, {
      params: { page, limit: 100 },
    });
    const payload = res.data?.data;
    const list: any[] = Array.isArray(payload)
      ? payload
      : Array.isArray(payload?.tickets)
      ? payload.tickets
      : [];
    all.push(...list);
    const total = Number(res.data?.total);
    if (list.length < 100 || (Number.isFinite(total) && all.length >= total)) break;
  }
  const seen = new Set<string>();
  return all.filter((t) => {
    const id = String(t?.id ?? '');
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

export function BusinessInsightDashboard({
  project,
  ticketsProp,
  techsProp,
  reviewsProp,
  onOpenTicketsTable,
  onSelectTicketId,
}: BusinessInsightDashboardProps) {
  const { user } = useAuth();
  const isDemo = project.id.startsWith('proj-');

  const [fetchedTickets, setFetchedTickets] = useState<AnalyticsTicketInput[]>(() =>
    isDemo ? [] : readCachedTickets(project.id).map(mapRawApiTicket)
  );
  const [fetchedTechs, setFetchedTechs] = useState<TechnicianItem[]>(() =>
    isDemo
      ? []
      : readCachedTechnicians(project.id)
          .filter((tc: any) => tc.status !== 'INACTIVE')
          .map((tc: any) => ({
            id: tc.id,
            projectId: project.id,
            name: tc.name,
            specialty: tc.specialty || 'ช่างประจำร้าน',
            activeJobs: Number(tc.activeJobs ?? 0),
            status: tc.status === 'BUSY' ? 'BUSY' : 'AVAILABLE',
          }))
  );
  const [fetchedReviews, setFetchedReviews] = useState<SatisfactionItem[]>(() =>
    isDemo ? [] : readCachedReviews(project.id)
  );
  const [refreshing, setRefreshing] = useState(false);

  const tickets = ticketsProp ?? fetchedTickets;
  const techs = techsProp ?? fetchedTechs;
  const reviews = reviewsProp ?? fetchedReviews;

  const loadStandaloneData = useCallback(
    async (showSpinner = false) => {
      if (isDemo) return;
      if (showSpinner) setRefreshing(true);
      try {
        const [ticketsRes, techsRes, reviewsRes] = await Promise.allSettled([
          ticketsProp ? Promise.resolve(null) : fetchAllTicketsForAnalytics(project.id),
          techsProp ? Promise.resolve(null) : fetchProjectTechniciansApi(project.id),
          reviewsProp ? Promise.resolve(null) : fetchProjectReviewsApi(project.id),
        ]);

        if (ticketsRes.status === 'fulfilled' && Array.isArray(ticketsRes.value)) {
          setFetchedTickets(ticketsRes.value.map(mapRawApiTicket));
        }
        if (techsRes.status === 'fulfilled' && Array.isArray(techsRes.value)) {
          setFetchedTechs(
            techsRes.value
              .filter((tc: any) => tc.status !== 'INACTIVE')
              .map((tc: any) => ({
                id: tc.id,
                projectId: project.id,
                name: tc.name,
                specialty: tc.specialty || 'ช่างประจำร้าน',
                activeJobs: Number(tc.activeJobs ?? 0),
                status: tc.status === 'BUSY' ? 'BUSY' : 'AVAILABLE',
              }))
          );
        }
        if (reviewsRes.status === 'fulfilled' && Array.isArray(reviewsRes.value)) {
          setFetchedReviews(reviewsRes.value);
        }
      } finally {
        setRefreshing(false);
      }
    },
    [isDemo, project.id, ticketsProp, techsProp, reviewsProp]
  );

  useEffect(() => {
    loadStandaloneData(false);
  }, [loadStandaloneData]);

  // Period Selection State (Default: Monthly, auto-adjusted to latest ticket month on initial mount if current month is empty)
  const [baseYear] = useState<number>(() => new Date().getFullYear());
  const [selection, setSelection] = useState<PeriodSelection>(() =>
    createDefaultPeriodSelection(new Date())
  );
  const didAutoSnapMonth = useRef(false);

  useEffect(() => {
    if (didAutoSnapMonth.current || tickets.length === 0) return;
    didAutoSnapMonth.current = true;
    const now = new Date();
    const curPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const hasCurrentMonth = tickets.some((t) =>
      resolveTicketDateYmd(t, selection.dateBasis).startsWith(curPrefix)
    );
    if (!hasCurrentMonth) {
      const sortedDates = tickets
        .map((t) => resolveTicketDateYmd(t, selection.dateBasis))
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
        .sort();
      const latest = sortedDates[sortedDates.length - 1];
      const parsed = latest ? parseYmdToLocalDate(latest) : null;
      if (parsed) {
        setSelection((prev) => ({
          ...prev,
          year: parsed.getFullYear(),
          month: parsed.getMonth(),
          weekStart: getMondayOfWeek(parsed),
        }));
      }
    }
  }, [tickets, selection.dateBasis]);

  const [monthlyGranularity, setMonthlyGranularity] = useState<'daily' | 'weekly'>('daily');
  const [selectedCategoryLabel, setSelectedCategoryLabel] = useState<string | null>(null);
  const [hoveredBucketKey, setHoveredBucketKey] = useState<string | null>(null);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg(null), 3200);
  };

  const availableYears = useMemo(() => {
    const years = new Set<number>([baseYear - 1, baseYear, baseYear + 1, selection.year]);
    for (const t of tickets) {
      const ymd = resolveTicketDateYmd(t, selection.dateBasis);
      if (/^\d{4}-/.test(ymd)) years.add(Number(ymd.slice(0, 4)));
    }
    return Array.from(years).sort((a, b) => b - a);
  }, [tickets, selection.dateBasis, selection.year, baseYear]);

  const monthCounts = useMemo(
    () => countTicketsByMonthInYear(tickets, selection.year, selection.dateBasis),
    [tickets, selection.year, selection.dateBasis]
  );

  const report = useMemo(
    () =>
      computeBusinessAnalytics({
        tickets,
        storeCategory: project.category,
        selection,
        reviews,
      }),
    [tickets, project.category, selection, reviews]
  );

  const activeCategory = useMemo(
    () =>
      selectedCategoryLabel
        ? report.categories.find((c) => c.label === selectedCategoryLabel) || null
        : null,
    [report.categories, selectedCategoryLabel]
  );

  const displayedTrendBuckets =
    selection.mode === 'monthly' && monthlyGranularity === 'weekly'
      ? report.monthlySummaryBuckets
      : report.trendBuckets;

  const maxTrendTotal = Math.max(1, ...displayedTrendBuckets.map((b) => b.total));
  const hoveredBucket =
    displayedTrendBuckets.find((b) => b.key === hoveredBucketKey) || null;

  const handleShiftPeriod = (dir: -1 | 1) => {
    setSelection((prev) => {
      if (prev.mode === 'monthly') {
        const next = new Date(prev.year, prev.month + dir, 1);
        return { ...prev, year: next.getFullYear(), month: next.getMonth() };
      }
      if (prev.mode === 'weekly') {
        return { ...prev, weekStart: shiftYmdDays(prev.weekStart, dir * 7) };
      }
      if (prev.mode === 'yearly') {
        return { ...prev, year: prev.year + dir };
      }
      return prev;
    });
  };

  const renderDeltaPill = (deltaPercent: number | null, deltaCount?: number) => {
    if (selection.mode === 'all') {
      return <span className="text-[11px] text-slate-400">สะสมทั้งหมด</span>;
    }
    if (deltaPercent === null) {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-orange-300">
          <ArrowUpRight className="w-3 h-3" />
          <span>เคสใหม่ {deltaCount ? `(+${deltaCount})` : ''}</span>
        </span>
      );
    }
    if (deltaPercent > 0) {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-300">
          <TrendingUp className="w-3 h-3" />
          <span>+{deltaPercent}% เทียบช่วงก่อน</span>
        </span>
      );
    }
    if (deltaPercent < 0) {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400">
          <TrendingDown className="w-3 h-3" />
          <span>{deltaPercent}% เทียบช่วงก่อน</span>
        </span>
      );
    }
    return <span className="text-[11px] text-slate-400">0% เท่าช่วงก่อน</span>;
  };

  // Donut SVG Helper
  const donutRadius = 56;
  const donutCircumference = 2 * Math.PI * donutRadius;

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      {toastMsg && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2.5 px-4 py-3 rounded-xl border border-emerald-500/40 bg-[#111827] text-slate-100 text-xs font-semibold shadow-2xl">
          <Check className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* ==========================================
          1. Header Banner & Period Analytics Controls
      ========================================== */}
      <div className="p-5 rounded-2xl bg-gradient-to-br from-[#0f172a] via-[#131c2e] to-[#0b0f19] border border-slate-800/90 shadow-xl space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-orange-500/25 to-amber-500/15 border border-orange-500/30 text-orange-400 flex items-center justify-center shrink-0 shadow-lg shadow-orange-500/10">
              <BarChart3 className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg sm:text-xl font-extrabold text-white tracking-tight">
                  Dashboard &amp; Business Insight
                </h2>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-orange-500/15 text-orange-300 border border-orange-500/30">
                  {report.period.shortLabel}
                </span>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 inline-flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  วิเคราะห์ข้อมูลจริง
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                จัดกลุ่มปัญหาตามหมวดหมู่ (Issue Category) • วิเคราะห์แนวโน้มตามช่วงเวลา • ชี้เป้าปัญหาที่เกิดบ่อยเพื่อวางแผนปรับปรุงร้าน{' '}
                <strong className="text-slate-200">{project.name}</strong>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!ticketsProp && !isDemo && (
              <button
                type="button"
                onClick={() => loadStandaloneData(true)}
                disabled={refreshing}
                className="h-[38px] px-3 rounded-xl bg-[#0b0f19] hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                <span>รีเฟรช</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsExportModalOpen(true)}
              className="h-[38px] px-4 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-400 hover:to-amber-400 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer shadow-lg shadow-orange-500/25 transition-all"
            >
              <Download className="w-4 h-4" />
              <span>Export รายงานวิเคราะห์ (PDF / Excel)</span>
            </button>
          </div>
        </div>

        {/* Period Switcher Bar (Monthly / Weekly / Yearly / All) */}
        <div className="pt-3 border-t border-slate-800/80 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center bg-[#070b14] p-1 rounded-xl border border-slate-800">
              {(
                [
                  { id: 'monthly' as AnalyticsPeriodMode, label: 'รายเดือน (Monthly)' },
                  { id: 'weekly' as AnalyticsPeriodMode, label: 'รายสัปดาห์ (Weekly)' },
                  { id: 'yearly' as AnalyticsPeriodMode, label: 'รายปี (Yearly)' },
                  { id: 'all' as AnalyticsPeriodMode, label: 'สะสมทั้งหมด' },
                ]
              ).map((tab) => {
                const active = selection.mode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSelection((prev) => ({ ...prev, mode: tab.id }))}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-orange-500 text-white shadow-sm'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {/* Period Navigator */}
            {selection.mode !== 'all' && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleShiftPeriod(-1)}
                  className="p-1.5 rounded-lg bg-[#0b0f19] border border-slate-700 text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
                  title="ช่วงก่อนหน้า"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>

                {selection.mode === 'monthly' && (
                  <>
                    <select
                      aria-label="เลือกเดือนวิเคราะห์"
                      value={selection.month}
                      onChange={(e) =>
                        setSelection((prev) => ({ ...prev, month: Number(e.target.value) }))
                      }
                      className="h-[34px] px-2.5 rounded-lg bg-[#0b0f19] border border-slate-700 text-xs font-semibold text-white focus:border-orange-500 cursor-pointer"
                    >
                      {THAI_MONTHS_FULL.map((mName, idx) => (
                        <option key={mName} value={idx}>
                          {mName} ({monthCounts[idx]})
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="เลือกปีวิเคราะห์"
                      value={selection.year}
                      onChange={(e) =>
                        setSelection((prev) => ({ ...prev, year: Number(e.target.value) }))
                      }
                      className="h-[34px] px-2.5 rounded-lg bg-[#0b0f19] border border-slate-700 text-xs font-semibold text-white focus:border-orange-500 cursor-pointer"
                    >
                      {availableYears.map((y) => (
                        <option key={y} value={y}>
                          พ.ศ. {y + 543}
                        </option>
                      ))}
                    </select>
                  </>
                )}

                {selection.mode === 'weekly' && (
                  <span className="px-3 py-1.5 rounded-lg bg-[#0b0f19] border border-slate-700 text-xs font-semibold text-white">
                    {report.period.rangeText}
                  </span>
                )}

                {selection.mode === 'yearly' && (
                  <select
                    aria-label="เลือกปีวิเคราะห์รายปี"
                    value={selection.year}
                    onChange={(e) =>
                      setSelection((prev) => ({ ...prev, year: Number(e.target.value) }))
                    }
                    className="h-[34px] px-3 rounded-lg bg-[#0b0f19] border border-slate-700 text-xs font-semibold text-white focus:border-orange-500 cursor-pointer"
                  >
                    {availableYears.map((y) => (
                      <option key={y} value={y}>
                        ปี พ.ศ. {y + 543}
                      </option>
                    ))}
                  </select>
                )}

                <button
                  type="button"
                  onClick={() => handleShiftPeriod(1)}
                  className="p-1.5 rounded-lg bg-[#0b0f19] border border-slate-700 text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
                  title="ช่วงถัดไป"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const now = new Date();
                    setSelection((prev) => ({
                      ...prev,
                      year: now.getFullYear(),
                      month: now.getMonth(),
                      weekStart: getMondayOfWeek(now),
                    }));
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-orange-500/10 hover:bg-orange-500/20 border border-orange-500/30 text-orange-300 text-[11px] font-semibold cursor-pointer"
                >
                  วันนี้ / ปัจจุบัน
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-400 text-[11px]">เกณฑ์วันที่:</span>
            <select
              aria-label="เกณฑ์วันที่สำหรับแดชบอร์ด"
              value={selection.dateBasis || 'preferredDate'}
              onChange={(e) =>
                setSelection((prev) => ({
                  ...prev,
                  dateBasis: e.target.value as AnalyticsDateBasis,
                }))
              }
              className="h-[34px] px-2.5 rounded-lg bg-[#0b0f19] border border-slate-700 text-xs text-slate-200 focus:border-orange-500 cursor-pointer"
            >
              <option value="preferredDate">วันนัดหมายเข้าบริการ</option>
              <option value="createdAt">วันที่เปิดใบงาน / รับแจ้ง</option>
            </select>
          </div>
        </div>
      </div>

      {/* ==========================================
          2. Executive KPI Cards (5 Cards)
      ========================================== */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        {/* KPI 1: Total Issues */}
        <div className="p-4 rounded-2xl bg-[#111827] border border-slate-800 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">จำนวนปัญหาในช่วงนี้</span>
            <div className="w-8 h-8 rounded-xl bg-slate-800 text-slate-200 border border-slate-700 flex items-center justify-center">
              <Layers className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2.5">
            <div className="text-2xl font-extrabold font-mono text-white">
              {report.totalTickets} <span className="text-xs font-normal text-slate-400">เคส</span>
            </div>
            <div className="mt-1">
              {renderDeltaPill(
                report.totalDeltaPercent,
                report.totalTickets - report.prevTotalTickets
              )}
            </div>
          </div>
        </div>

        {/* KPI 2: #1 Most Frequent Issue Category */}
        <div className="p-4 rounded-2xl bg-gradient-to-br from-orange-500/12 via-[#111827] to-[#111827] border border-orange-500/30 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-orange-300">ปัญหาที่พบบ่อยอันดับ 1</span>
            <div className="w-8 h-8 rounded-xl bg-orange-500/15 text-orange-400 border border-orange-500/30 flex items-center justify-center">
              <Flame className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2.5">
            <div
              className="text-sm font-extrabold text-white line-clamp-1"
              title={report.topCategory?.label || '-'}
            >
              {report.topCategory ? report.topCategory.label : 'ยังไม่มีข้อมูลปัญหา'}
            </div>
            <div className="text-[11px] text-orange-300 font-mono font-semibold mt-1">
              {report.topCategory
                ? `${report.topCategory.count} เคส • คิดเป็น ${report.topCategory.sharePercent}% ของทั้งหมด`
                : '0 เคส'}
            </div>
          </div>
        </div>

        {/* KPI 3: Resolution Rate & SLA */}
        <div className="p-4 rounded-2xl bg-[#111827] border border-slate-800 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">อัตราแก้ไขปัญหาสำเร็จ</span>
            <div className="w-8 h-8 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 flex items-center justify-center">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2.5">
            <div className="text-2xl font-extrabold font-mono text-emerald-400">
              {report.completionRate}%
            </div>
            <div className="text-[11px] text-slate-400 mt-1 flex items-center justify-between">
              <span>สำเร็จ {report.completedCount}/{report.totalTickets}</span>
              {report.overdueCount > 0 ? (
                <span className="text-red-400 font-semibold">ค้าง {report.overdueCount} เคส</span>
              ) : (
                <span className="text-emerald-400 font-semibold">ไม่มีงานค้าง SLA</span>
              )}
            </div>
          </div>
        </div>

        {/* KPI 4: Revenue */}
        <div className="p-4 rounded-2xl bg-[#111827] border border-slate-800 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">รายได้รวมที่ปิดงาน</span>
            <div className="w-8 h-8 rounded-xl bg-blue-500/10 text-blue-400 border border-blue-500/20 flex items-center justify-center">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2.5">
            <div className="text-2xl font-extrabold font-mono text-blue-400">
              ฿{report.totalRevenue.toLocaleString()}
            </div>
            <div className="text-[11px] text-slate-400 mt-1">
              เฉลี่ย ฿{report.avgTicketValue.toLocaleString()} / งานที่ปิด
            </div>
          </div>
        </div>

        {/* KPI 5: CSAT */}
        <div className="p-4 rounded-2xl bg-[#111827] border border-slate-800 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">ความพึงพอใจ (CSAT)</span>
            <div className="w-8 h-8 rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20 flex items-center justify-center">
              <Star className="w-4 h-4 fill-amber-400" />
            </div>
          </div>
          <div className="mt-2.5">
            <div className="text-2xl font-extrabold font-mono text-amber-400">
              {report.avgCsat !== null ? report.avgCsat.toFixed(1) : '—'}{' '}
              <span className="text-xs font-normal text-slate-400">/ 5.0</span>
            </div>
            <div className="text-[11px] text-slate-400 mt-1">
              จาก {report.ratedCount} รีวิว • ช่างพร้อม {techs.filter((t) => t.status === 'AVAILABLE').length}/{techs.length} คน
            </div>
          </div>
        </div>
      </div>

      {/* ==========================================
          3. Core Section A: Issue Category Grouping & Frequency Ranking
      ========================================== */}
      <div className="p-5 rounded-2xl bg-[#111827] border border-slate-800 shadow-sm space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-3.5">
          <div className="flex items-start gap-2.5">
            <div className="p-2 rounded-xl bg-orange-500/15 text-orange-400 border border-orange-500/30 shrink-0">
              <PieChart className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-white">
                การจัดกลุ่มปัญหาตามหมวดหมู่ (Issue Category Analysis)
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                จัดเรียงตามความถี่ของปัญหาที่ลูกค้าแจ้งเข้ามา คลิกที่หมวดหมู่เพื่อวิเคราะห์สาเหตุเชิงลึกและดูรายการใบงานในหมวดนั้น
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {report.categories.length >= 2 && (
              <span className="text-[11px] px-3 py-1 rounded-full bg-orange-500/10 text-orange-300 border border-orange-500/25 font-medium">
                2 หมวดแรกคิดเป็น {report.paretoTopTwoShare}% ของปัญหาทั้งหมด
              </span>
            )}
            {selectedCategoryLabel && (
              <button
                type="button"
                onClick={() => setSelectedCategoryLabel(null)}
                className="text-xs px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" />
                <span>ดูทุกหมวด</span>
              </button>
            )}
          </div>
        </div>

        {report.categories.length === 0 ? (
          <div className="py-12 px-4 text-center rounded-xl bg-[#0b0f19] border border-slate-800 space-y-2">
            <AlertCircle className="w-8 h-8 text-slate-600 mx-auto" />
            <div className="text-sm font-semibold text-slate-300">
              ยังไม่มีใบงานใน{report.period.label}
            </div>
            <p className="text-xs text-slate-500">
              ลองเลือกช่วงเดือนอื่นจากแถบด้านบน หรือสลับเป็นโหมด &quot;สะสมทั้งหมด&quot; เพื่อดูภาพรวมของร้าน
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-6 items-center">
            {/* Interactive Donut Chart */}
            <div className="flex flex-col items-center justify-center p-4 rounded-2xl bg-[#0b0f19] border border-slate-800/80 space-y-3">
              <div className="relative w-44 h-44 flex items-center justify-center">
                <svg viewBox="0 0 148 148" className="w-full h-full -rotate-90">
                  <circle
                    cx="74"
                    cy="74"
                    r={donutRadius}
                    fill="transparent"
                    stroke="rgba(30, 41, 59, 0.85)"
                    strokeWidth="18"
                  />
                  {(() => {
                    let cumulative = 0;
                    return report.categories.map((cat) => {
                      if (cat.count <= 0) return null;
                      const segLen = (cat.count / report.totalTickets) * donutCircumference;
                      const dashArray = `${Math.max(segLen - 2, 0)} ${donutCircumference}`;
                      const dashOffset = -cumulative;
                      cumulative += segLen;
                      const isSelected = selectedCategoryLabel === cat.label;
                      return (
                        <circle
                          key={cat.id}
                          cx="74"
                          cy="74"
                          r={donutRadius}
                          fill="transparent"
                          stroke={cat.color}
                          strokeWidth={isSelected ? '22' : '18'}
                          strokeDasharray={dashArray}
                          strokeDashoffset={dashOffset}
                          onClick={() =>
                            setSelectedCategoryLabel((prev) =>
                              prev === cat.label ? null : cat.label
                            )
                          }
                          className="cursor-pointer transition-all duration-300 hover:opacity-85"
                          style={{
                            filter: isSelected ? `drop-shadow(0 0 8px ${cat.color})` : undefined,
                          }}
                        >
                          <title>{`${cat.label}: ${cat.count} เคส (${cat.sharePercent}%)`}</title>
                        </circle>
                      );
                    });
                  })()}
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center px-4">
                  <span className="text-3xl font-black text-white font-mono leading-none">
                    {activeCategory ? activeCategory.count : report.totalTickets}
                  </span>
                  <span className="text-[11px] text-slate-400 mt-1 line-clamp-1">
                    {activeCategory ? `${activeCategory.sharePercent}% ของทั้งหมด` : 'ปัญหาทั้งหมด (เคส)'}
                  </span>
                </div>
              </div>
              <div className="text-center">
                <div className="text-xs font-bold text-white">
                  {report.categories.length} หมวดหมู่ปัญหาที่พบ
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  คลิกที่ชิ้นกราฟหรือการ์ดเพื่อเจาะลึกสาเหตุ
                </div>
              </div>
            </div>

            {/* Ranked Issue Category List */}
            <div className="space-y-2.5">
              {report.categories.map((cat, idx) => {
                const isSelected = selectedCategoryLabel === cat.label;
                return (
                  <div
                    key={cat.id}
                    onClick={() =>
                      setSelectedCategoryLabel((prev) => (prev === cat.label ? null : cat.label))
                    }
                    className={`p-3.5 rounded-xl border transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-orange-500/10 border-orange-500/60 ring-1 ring-orange-500/30'
                        : 'bg-[#0b0f19] border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-6 h-6 rounded-lg text-xs font-bold font-mono flex items-center justify-center shrink-0 text-white"
                          style={{ backgroundColor: cat.color }}
                        >
                          {idx + 1}
                        </span>
                        <span className="font-bold text-xs sm:text-sm text-white truncate">
                          {cat.label}
                        </span>
                        {idx === 0 && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-orange-500/20 text-orange-300 border border-orange-500/40 shrink-0">
                            พบบ่อยที่สุด
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5 text-xs shrink-0">
                        {selection.mode !== 'all' && cat.deltaPercent !== null && cat.deltaPercent !== 0 && (
                          <span
                            className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full border ${
                              cat.deltaPercent > 0
                                ? 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                                : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                            }`}
                          >
                            {cat.deltaPercent > 0 ? `+${cat.deltaPercent}%` : `${cat.deltaPercent}%`}
                          </span>
                        )}
                        <span className="font-mono text-slate-300">
                          <strong className="text-white">{cat.count}</strong> เคส
                        </span>
                        <span
                          className="font-mono font-bold text-sm"
                          style={{ color: cat.color }}
                        >
                          {cat.sharePercent}%
                        </span>
                      </div>
                    </div>

                    {/* Bar */}
                    <div className="w-full h-2 rounded-full bg-slate-800/90 overflow-hidden mt-2.5">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${Math.max(4, cat.sharePercent)}%`,
                          backgroundColor: cat.color,
                        }}
                      />
                    </div>

                    {/* Sub-metrics & Top Sub-symptoms */}
                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span className="text-slate-500">อาการที่พบ:</span>
                        {cat.topSymptoms.slice(0, 2).map((s) => (
                          <span
                            key={s.symptom}
                            className="px-2 py-0.5 rounded-md bg-slate-900 border border-slate-800 text-slate-300 truncate max-w-[210px]"
                          >
                            {s.symptom} ({s.count})
                          </span>
                        ))}
                      </div>
                      <div className="flex items-center gap-3 font-mono shrink-0">
                        <span className="text-emerald-400">ปิดงาน {cat.completionRate}%</span>
                        {cat.overdueCount > 0 && (
                          <span className="text-red-400 font-semibold">
                            ค้าง {cat.overdueCount}
                          </span>
                        )}
                        {cat.revenue > 0 && (
                          <span className="text-sky-400">฿{cat.revenue.toLocaleString()}</span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Drilldown Panel when a specific Issue Category is clicked */}
        {activeCategory && (
          <div className="p-4 rounded-xl bg-gradient-to-r from-orange-500/10 via-[#0b0f19] to-[#0b0f19] border border-orange-500/35 space-y-3 animate-in fade-in duration-150">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Lightbulb className="w-4 h-4 text-orange-400" />
                <span className="font-bold text-sm text-white">
                  เจาะลึกหมวดปัญหา: {activeCategory.label} ({activeCategory.count} เคส)
                </span>
              </div>
              {onOpenTicketsTable && (
                <button
                  type="button"
                  onClick={() => onOpenTicketsTable(activeCategory.label)}
                  className="px-3 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <TableIcon className="w-3.5 h-3.5" />
                  <span>กรองดูใบงานหมวดนี้ในตาราง</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-[#111827] border border-slate-800">
                <div className="font-bold text-amber-300 mb-1">การวิเคราะห์สาเหตุหลัก (Root Cause)</div>
                <p className="text-slate-300 leading-relaxed">{activeCategory.rootCauseHint}</p>
              </div>
              <div className="p-3 rounded-xl bg-[#111827] border border-slate-800">
                <div className="font-bold text-emerald-300 mb-1">แนวทางวางแผนปรับปรุงบริการ (Action Plan)</div>
                <p className="text-slate-300 leading-relaxed">{activeCategory.actionPlanHint}</p>
              </div>
            </div>

            {/* Matching tickets preview */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-400">
                ตัวอย่างใบงานในหมวดนี้ ({report.filteredTickets.filter((t) => t.issueCategory.label === activeCategory.label).length} รายการ):
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {report.filteredTickets
                  .filter((t) => t.issueCategory.label === activeCategory.label)
                  .slice(0, 6)
                  .map((t) => (
                    <div
                      key={t.id}
                      onClick={() => onSelectTicketId?.(t.id)}
                      className={`p-2.5 rounded-xl bg-[#111827] border border-slate-800 text-xs space-y-1 ${
                        onSelectTicketId ? 'hover:border-orange-500/50 cursor-pointer' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold text-orange-400">{t.trackingCode}</span>
                        <span className="text-[10px] text-slate-400">{formatThaiYmd(t.resolvedDate, true)}</span>
                      </div>
                      <div className="font-semibold text-white truncate">{t.subject}</div>
                      <div className="text-[11px] text-slate-400 line-clamp-1">{t.symptom}</div>
                    </div>
                  ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ==========================================
          4. Core Section B: Time-Series Issue Trend Chart
      ========================================== */}
      <div className="p-5 rounded-2xl bg-[#111827] border border-slate-800 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-3.5">
          <div className="flex items-start gap-2.5">
            <div className="p-2 rounded-xl bg-blue-500/15 text-blue-400 border border-blue-500/30 shrink-0">
              <TrendingUp className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-white">
                แนวโน้มการเกิดปัญหาในแต่ละช่วงเวลา (Issue Trend Over Time)
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                กราฟแท่งซ้อนแยกสีตามหมวดหมู่ปัญหา ช่วยให้เห็นว่าช่วงวัน/เดือนใดเกิดปัญหาพุ่งสูงและเกิดจากปัญหาประเภทใด
              </p>
            </div>
          </div>

          {selection.mode === 'monthly' && (
            <div className="inline-flex items-center bg-[#0b0f19] p-1 rounded-xl border border-slate-800 shrink-0">
              <button
                type="button"
                onClick={() => setMonthlyGranularity('daily')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                  monthlyGranularity === 'daily'
                    ? 'bg-orange-500 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                รายวันตลอดเดือน
              </button>
              <button
                type="button"
                onClick={() => setMonthlyGranularity('weekly')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                  monthlyGranularity === 'weekly'
                    ? 'bg-orange-500 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                สรุปรายสัปดาห์ของเดือน
              </button>
            </div>
          )}
        </div>

        {/* Category Color Legend */}
        {report.categories.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-300">
            {report.categories.slice(0, 6).map((cat) => (
              <span key={cat.id} className="inline-flex items-center gap-1.5">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: cat.color }}
                />
                <span>{cat.label}</span>
              </span>
            ))}
          </div>
        )}

        {/* Stacked Bar Chart */}
        <div className="p-4 rounded-2xl bg-[#0b0f19] border border-slate-800/80 space-y-3">
          {/* Active Hover Info Strip */}
          <div className="min-h-[22px] flex flex-wrap items-center justify-between gap-2 text-xs">
            {hoveredBucket ? (
              <>
                <span className="font-bold text-orange-300">
                  {hoveredBucket.label}: รวม {hoveredBucket.total} เคส (ปิดงานแล้ว {hoveredBucket.completed} เคส)
                </span>
                <span className="text-slate-400 text-[11px]">
                  หมวดหลัก: <strong className="text-white">{hoveredBucket.topCategoryLabel}</strong>
                </span>
              </>
            ) : (
              <span className="text-[11px] text-slate-500">
                ชี้เมาส์เหนือแท่งกราฟเพื่อดูรายละเอียดแต่ละช่วงเวลา
              </span>
            )}
          </div>

          <div className="h-52 flex items-end gap-1 sm:gap-2 pt-4 pb-1 px-1 overflow-x-auto">
            {displayedTrendBuckets.map((bucket) => {
              const totalPct =
                bucket.total > 0 ? Math.max(10, Math.round((bucket.total / maxTrendTotal) * 100)) : 0;
              const isHovered = hoveredBucketKey === bucket.key;
              return (
                <div
                  key={bucket.key}
                  onMouseEnter={() => setHoveredBucketKey(bucket.key)}
                  onMouseLeave={() => setHoveredBucketKey(null)}
                  className="flex-1 min-w-[20px] h-full flex flex-col items-center justify-end gap-1.5 group cursor-pointer"
                >
                  {/* Number above bar */}
                  <span
                    className={`text-[10px] font-mono font-bold transition-opacity ${
                      bucket.total > 0
                        ? 'text-slate-200'
                        : 'text-slate-700 opacity-0 group-hover:opacity-100'
                    }`}
                  >
                    {bucket.total}
                  </span>

                  {/* Bar Track */}
                  <div className="w-full max-w-[40px] flex-1 flex items-end justify-center">
                    {bucket.total === 0 ? (
                      <div className="w-full h-1.5 rounded-full bg-slate-800/80 group-hover:bg-slate-700" />
                    ) : (
                      <div
                        className={`w-full rounded-t-lg overflow-hidden flex flex-col-reverse transition-all ${
                          isHovered ? 'ring-2 ring-orange-400/80 brightness-110' : ''
                        }`}
                        style={{ height: `${totalPct}%` }}
                      >
                        {report.categories.map((cat) => {
                          const cnt = bucket.byCategory[cat.label] || 0;
                          if (cnt <= 0) return null;
                          const segPct = (cnt / bucket.total) * 100;
                          return (
                            <div
                              key={cat.id}
                              style={{
                                height: `${segPct}%`,
                                backgroundColor: cat.color,
                              }}
                              title={`${bucket.label} • ${cat.label}: ${cnt} เคส`}
                            />
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* X-Axis Label */}
                  <span
                    className={`text-[10px] truncate max-w-full ${
                      isHovered ? 'text-orange-300 font-bold' : 'text-slate-400'
                    }`}
                  >
                    {bucket.shortLabel}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Peak & Trend Summary Strip */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-[#0b0f19] border border-slate-800 flex items-start gap-2.5">
            <Calendar className="w-4 h-4 text-orange-400 shrink-0 mt-0.5" />
            <div>
              <div className="text-[11px] text-slate-400">ช่วงที่เกิดปัญหาสูงสุด (Peak Period)</div>
              <div className="font-bold text-white mt-0.5">
                {report.peakBucket && report.peakBucket.total > 0
                  ? `${report.peakBucket.label} (${report.peakBucket.total} เคส)`
                  : 'ยังไม่มีช่วงพีค'}
              </div>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-[#0b0f19] border border-slate-800 flex items-start gap-2.5">
            <Clock className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
            <div>
              <div className="text-[11px] text-slate-400">ช่วงเวลานัดหมายยอดนิยม</div>
              <div className="font-bold text-white mt-0.5">
                {report.peakTimeSlot
                  ? `${report.peakTimeSlot.slot} (${report.peakTimeSlot.sharePercent}%)`
                  : 'ไม่ระบุช่วงเวลา'}
              </div>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-[#0b0f19] border border-slate-800 flex items-start gap-2.5">
            <TrendingUp className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <div className="text-[11px] text-slate-400">หมวดปัญหาที่เพิ่มขึ้นสูงสุด</div>
              <div className="font-bold text-white mt-0.5 truncate">
                {report.fastestGrowingCategory
                  ? `${report.fastestGrowingCategory.label} (+${report.fastestGrowingCategory.deltaCount} เคส)`
                  : selection.mode === 'all'
                  ? 'เลือกโหมดรายเดือน/สัปดาห์เพื่อดูอัตราเพิ่ม'
                  : 'ไม่มีหมวดที่พุ่งขึ้นผิดปกติ'}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ==========================================
          5. Core Section C: Business Insights & Actionable Store Recommendations
      ========================================== */}
      <div className="p-5 rounded-2xl bg-gradient-to-br from-[#131b2e] via-[#111827] to-[#0f172a] border border-orange-500/25 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-3.5">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-amber-500/15 text-amber-300 border border-amber-500/30">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-white">
                บทวิเคราะห์สาเหตุ &amp; ข้อเสนอแนะเพื่อปรับปรุงร้านค้า (Business Insights)
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                ประมวลผลอัตโนมัติจากสถิติปัญหา แนวโน้ม และสถานะใบงานจริงในรอบ {report.period.shortLabel}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsExportModalOpen(true)}
            className="text-xs text-orange-400 hover:text-orange-300 font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <span>ส่งออก Insight ลงรายงาน PDF/Excel</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {report.insights.map((ins) => {
            const borderTone =
              ins.severity === 'high'
                ? 'border-orange-500/40 bg-[#0b0f19]'
                : ins.severity === 'positive'
                ? 'border-emerald-500/35 bg-[#0b0f19]'
                : 'border-slate-800 bg-[#0b0f19]';
            const badgeTone =
              ins.severity === 'high'
                ? 'bg-orange-500/15 text-orange-300 border-orange-500/30'
                : ins.severity === 'positive'
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                : 'bg-sky-500/15 text-sky-300 border-sky-500/30';

            return (
              <div
                key={ins.id}
                className={`p-4 rounded-2xl border ${borderTone} flex flex-col justify-between space-y-3`}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-[10px] font-mono font-bold px-2.5 py-0.5 rounded-full border ${badgeTone}`}>
                      {ins.metricBadge}
                    </span>
                  </div>
                  <h4 className="text-xs sm:text-sm font-bold text-white leading-snug">
                    {ins.title}
                  </h4>
                  <p className="text-xs text-slate-300 leading-relaxed">{ins.summary}</p>
                  <div className="p-2.5 rounded-xl bg-[#111827] border border-slate-800/90 text-[11px] text-slate-400 leading-relaxed">
                    <strong className="text-amber-300">สาเหตุที่ควรตรวจสอบ: </strong>
                    {ins.rootCause}
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-[11px] text-emerald-200 leading-relaxed">
                  <strong className="text-emerald-300">แผนปรับปรุงบริการ: </strong>
                  {ins.recommendation}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* ==========================================
          6. Supporting Operational Breakdown: Channels & Technician Performance
      ========================================== */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Channel Breakdown */}
        <div className="p-5 rounded-2xl bg-[#111827] border border-slate-800 shadow-sm space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <div className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-400">
                <Wrench className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-white">สัดส่วนช่องทางรับแจ้งปัญหา &amp; รายได้</h4>
                <p className="text-[11px] text-slate-400">เปรียบเทียบปริมาณงานจาก LINE OA, Voicebot และหน้าร้าน</p>
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            {report.channels.map((ch) => (
              <div
                key={ch.channel}
                className="p-3 rounded-xl bg-[#0b0f19] border border-slate-800 flex items-center justify-between gap-3 text-xs"
              >
                <div>
                  <div className="font-bold text-white">{ch.label}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    ปิดงานแล้ว {ch.completedCount} เคส • รายได้ ฿{ch.revenue.toLocaleString()}
                  </div>
                </div>
                <div className="text-right font-mono shrink-0">
                  <div className="text-sm font-bold text-white">{ch.count} งาน</div>
                  <div className="text-[11px] text-orange-400 font-semibold">{ch.sharePercent}%</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Technician Performance with Primary Issue Category */}
        <div className="p-5 rounded-2xl bg-[#111827] border border-slate-800 shadow-sm space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <div className="p-1.5 rounded-lg bg-amber-500/10 text-amber-400">
                <Award className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-white">ประสิทธิภาพทีมช่าง &amp; ความเชี่ยวชาญตามปัญหา</h4>
                <p className="text-[11px] text-slate-400">จำนวนงานที่รับผิดชอบ อัตราปิดงาน และหมวดปัญหาที่ดูแลหลัก</p>
              </div>
            </div>
            <span className="text-xs text-slate-400 font-mono">ช่าง {techs.length} คน</span>
          </div>

          {report.technicians.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 bg-[#0b0f19] rounded-xl border border-slate-800">
              ยังไม่มีข้อมูลงานของช่างในช่วงเวลานี้
            </div>
          ) : (
            <div className="space-y-2.5">
              {report.technicians.slice(0, 5).map((tc) => (
                <div
                  key={tc.techName}
                  className="p-3 rounded-xl bg-[#0b0f19] border border-slate-800 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-full bg-orange-500/20 border border-orange-500/30 text-orange-300 font-bold flex items-center justify-center shrink-0">
                      <UserCheck className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-white truncate">{tc.techName}</div>
                      <div className="text-[11px] text-slate-400 truncate">
                        งานหลัก: {tc.topCategory}
                      </div>
                    </div>
                  </div>
                  <div className="text-right font-mono shrink-0">
                    <div className="font-bold text-white">
                      {tc.completedJobs}/{tc.totalJobs} งาน ({tc.completionRate}%)
                    </div>
                    <div className="text-[11px] text-amber-400">
                      {tc.avgCsat !== null ? `★ ${tc.avgCsat.toFixed(1)}/5.0` : 'ยังไม่มีรีวิว'}
                      {tc.revenue > 0 ? ` • ฿${tc.revenue.toLocaleString()}` : ''}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Quick Footer Actions */}
      <div className="p-4 rounded-2xl bg-[#0b0f19] border border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 text-slate-300">
          <FileText className="w-4 h-4 text-orange-400" />
          <span>ต้องการนำข้อมูลกราฟและตารางไปทำรายงานสรุปธุรกิจประจำสัปดาห์ ประจำเดือน หรือประจำปี?</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onOpenTicketsTable && (
            <button
              type="button"
              onClick={() => onOpenTicketsTable()}
              className="px-3.5 py-2 rounded-xl bg-[#111827] hover:bg-slate-800 border border-slate-700 text-slate-200 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <TableIcon className="w-3.5 h-3.5 text-orange-400" />
              <span>เปิดตารางจัดการใบงาน</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsExportModalOpen(true)}
            className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-sm"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>เปิดหน้าต่าง Export รายงานวิเคราะห์</span>
          </button>
        </div>
      </div>

      {isExportModalOpen && (
        <ExportAnalyticsModal
          isOpen={isExportModalOpen}
          onClose={() => setIsExportModalOpen(false)}
          project={project}
          tickets={tickets}
          reviews={reviews}
          exportedBy={user?.name || 'ผู้ดูแลร้านค้า'}
          initialSelection={selection}
          onExportSuccess={(msg) => showToast(msg)}
        />
      )}
    </div>
  );
}
