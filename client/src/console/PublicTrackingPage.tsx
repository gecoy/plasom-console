import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CalendarDays,
  Check,
  CheckCircle2,
  Circle,
  ClipboardList,
  Copy,
  Loader2,
  Search,
  ShieldCheck,
  Store,
  Wrench,
  XCircle,
} from 'lucide-react';
import api from '../lib/api';
import { getApiErrorMessage } from './consoleApi';

type TicketStatus = 'SUBMITTED' | 'RECEIVED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';

interface PublicTrackingTicket {
  trackingCode: string;
  status: TicketStatus;
  service: string;
  brand: string;
  symptom: string;
  preferredDate: string;
  createdAt: string;
  updatedAt: string;
  customerName: string;
  project: { name: string; branchName: string; category: string } | null;
  technician: { name: string; specialty: string | null } | null;
  hasReview: boolean;
}

const trackingSteps: { status: Exclude<TicketStatus, 'CANCELLED'>; label: string }[] = [
  { status: 'SUBMITTED', label: 'ส่งเรื่องแจ้งซ่อมแล้ว' },
  { status: 'RECEIVED', label: 'ร้านรับเรื่องและจัดคิวแล้ว' },
  { status: 'IN_PROGRESS', label: 'ช่างกำลังดำเนินการซ่อม' },
  { status: 'COMPLETED', label: 'ซ่อมเสร็จสมบูรณ์' },
];

const demoTicket: PublicTrackingTicket = {
  trackingCode: 'CC-20261201-DEMO',
  status: 'IN_PROGRESS',
  service: 'REPAIR',
  brand: 'Daikin',
  symptom: 'เครื่องปรับอากาศไม่เย็นและมีน้ำหยด',
  preferredDate: new Date().toISOString(),
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  customerName: 'คุณส***',
  project: { name: 'ร้านตัวอย่างแอร์เย็น', branchName: 'สาขาสุขุมวิท', category: 'เครื่องปรับอากาศ' },
  technician: { name: 'ช่างสมชาย', specialty: 'เครื่องปรับอากาศ' },
  hasReview: false,
};

// วันนัดหมายเป็นวันที่อย่างเดียว (ไม่มีเวลา) จึงแสดงแค่วัน เดือน ปี พ.ศ.
function formatThaiDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'ไม่ระบุ';
  return new Intl.DateTimeFormat('th-TH', { dateStyle: 'long' }).format(date);
}

const SERVICE_LABELS: Record<string, string> = {
  CLEANING: 'ล้าง / ทำความสะอาด',
  REPAIR: 'ซ่อม',
  INSTALLATION: 'ติดตั้ง / ย้าย',
};

function getServiceLabel(service: string): string {
  return SERVICE_LABELS[service] || service.split('_').join(' ');
}

export function PublicTrackingPage() {
  const { trackingCode } = useParams<{ trackingCode: string }>();
  const [searchCode, setSearchCode] = useState((trackingCode || '').toUpperCase());
  const [ticket, setTicket] = useState<PublicTrackingTicket | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [copyMessage, setCopyMessage] = useState('');
  const [isDemo, setIsDemo] = useState(false);

  const fetchTicket = useCallback(async (value: string) => {
    const code = value.trim().toUpperCase();
    if (!code) {
      setError('กรุณากรอกรหัสติดตามงานซ่อม');
      setTicket(null);
      return;
    }

    setIsLoading(true);
    setError('');
    setCopyMessage('');
    setTicket(null);
    setIsDemo(false);
    try {
      const response = await api.get<{ success: boolean; data: PublicTrackingTicket }>(
        `/tickets/public-track/${encodeURIComponent(code)}`
      );
      setTicket(response.data.data);
      setSearchCode(code);
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, 'ไม่สามารถค้นหาสถานะงานได้ กรุณาลองอีกครั้ง'));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (trackingCode) {
      const code = trackingCode.toUpperCase();
      setSearchCode(code);
      void fetchTicket(code);
    }
  }, [trackingCode, fetchTicket]);

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void fetchTicket(searchCode);
  };

  const showDemo = () => {
    setTicket(demoTicket);
    setSearchCode(demoTicket.trackingCode);
    setError('');
    setCopyMessage('');
    setIsDemo(true);
  };

  const copyTrackingLink = async () => {
    if (!ticket) return;
    try {
      await navigator.clipboard.writeText(
        `${window.location.origin}/track/${encodeURIComponent(ticket.trackingCode)}`
      );
      setCopyMessage('คัดลอกลิงก์ติดตามแล้ว');
    } catch {
      setCopyMessage('คัดลอกไม่สำเร็จ กรุณาคัดลอกลิงก์จากแถบที่อยู่');
    }
  };

  const currentStep = ticket ? trackingSteps.findIndex((step) => step.status === ticket.status) : -1;

  return (
    <main className="min-h-screen bg-[#0b0f19] px-4 py-8 text-slate-100 sm:px-6 sm:py-12">
      <div className="mx-auto max-w-3xl">
        <Link
          to="/"
          className="mb-8 inline-flex items-center gap-2 text-sm text-slate-400 transition-colors hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          กลับหน้าหลัก
        </Link>

        <section className="rounded-3xl border border-slate-800 bg-[#101727]/90 p-5 shadow-2xl shadow-black/20 sm:p-8">
          <div className="mb-6 flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-orange-500/30 bg-orange-500/10 text-orange-300">
              <ClipboardList className="h-6 w-6" />
            </div>
            <div>
              <div className="mb-1 inline-flex items-center gap-1.5 text-xs font-medium text-emerald-300">
                <ShieldCheck className="h-3.5 w-3.5" />
                ตรวจสอบได้โดยไม่ต้องเข้าสู่ระบบ
              </div>
              <h1 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
                เช็กสถานะงานซ่อม
              </h1>
              <p className="mt-1 text-sm text-slate-400">
                ใช้รหัสติดตาม CC ที่ได้รับจากร้าน เพื่อดูความคืบหน้างานของคุณ
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-3 sm:flex-row">
            <label htmlFor="tracking-code" className="sr-only">
              รหัสติดตามงานซ่อม
            </label>
            <input
              id="tracking-code"
              type="text"
              autoComplete="off"
              value={searchCode}
              onChange={(event) => setSearchCode(event.target.value.toUpperCase())}
              placeholder="CC-20261201-XXXX"
              className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-[#080d17] px-4 py-3 font-mono text-sm uppercase tracking-wide text-white outline-none transition-colors placeholder:text-slate-600 focus:border-orange-400"
            />
            <button
              type="submit"
              disabled={isLoading}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-orange-500 px-5 py-3 text-sm font-bold text-white transition-colors hover:bg-orange-400 disabled:cursor-wait disabled:opacity-60"
            >
              {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
              ค้นหาสถานะ
            </button>
          </form>

          <button
            type="button"
            onClick={showDemo}
            className="mt-3 text-left text-xs font-medium text-slate-400 transition-colors hover:text-orange-300"
          >
            ดูตัวอย่างหน้าติดตามงานจำลอง
          </button>

          {error && (
            <div role="alert" className="mt-5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
              {error}
            </div>
          )}
        </section>

        {ticket && (
          <section className="mt-6 space-y-5">
            {isDemo && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
                ตัวอย่างข้อมูลจำลองสำหรับการนำเสนอ ไม่ใช่สถานะงานจริง
              </div>
            )}

            {ticket.status === 'CANCELLED' && (
              <div className="flex items-center gap-2 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-5 py-4 text-sm font-semibold text-rose-200">
                <XCircle className="h-5 w-5 shrink-0" />
                งานซ่อมนี้ถูกยกเลิกแล้ว
              </div>
            )}

            <div className="rounded-2xl border border-slate-800 bg-[#101727]/90 p-5 sm:p-7">
              <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs text-slate-500">รหัสติดตาม</p>
                  <p className="mt-1 font-mono text-lg font-bold tracking-wide text-orange-300">
                    {ticket.trackingCode}
                  </p>
                </div>
                <span className="rounded-full border border-slate-700 bg-slate-900 px-3 py-1 text-xs text-slate-300">
                  {ticket.customerName}
                </span>
              </div>

              {ticket.status !== 'CANCELLED' && (
                <ol className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                  {trackingSteps.map((step, index) => {
                    const isComplete = index < currentStep;
                    const isCurrent = index === currentStep;
                    return (
                      <li key={step.status} className="relative flex flex-col items-center text-center">
                        <div
                          className={`mb-2 flex h-10 w-10 items-center justify-center rounded-full border ${
                            isComplete
                              ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300'
                              : isCurrent
                              ? 'border-orange-400/50 bg-orange-400/10 text-orange-300'
                              : 'border-slate-700 bg-slate-900 text-slate-600'
                          }`}
                        >
                          {isComplete ? (
                            <Check className="h-5 w-5" />
                          ) : isCurrent ? (
                            <Wrench className="h-5 w-5" />
                          ) : (
                            <Circle className="h-4 w-4" />
                          )}
                        </div>
                        <span className={`text-xs leading-relaxed ${isCurrent ? 'font-semibold text-orange-200' : isComplete ? 'text-emerald-200' : 'text-slate-500'}`}>
                          {step.label}
                        </span>
                        {index < trackingSteps.length - 1 && (
                          <span className={`absolute left-[calc(50%+24px)] top-5 hidden h-px w-[calc(100%-32px)] sm:block ${isComplete ? 'bg-emerald-500/50' : 'bg-slate-800'}`} />
                        )}
                      </li>
                    );
                  })}
                </ol>
              )}
              {ticket.status === 'COMPLETED' && (
                <div className="mt-5 flex items-center gap-2 text-sm font-semibold text-emerald-300">
                  <CheckCircle2 className="h-5 w-5" />
                  งานซ่อมเสร็จสมบูรณ์
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-slate-800 bg-[#101727]/90 p-5 sm:p-7">
              <h2 className="mb-5 text-lg font-bold text-white">รายละเอียดงานซ่อม</h2>
              <dl className="grid gap-5 sm:grid-cols-2">
                <div className="flex gap-3">
                  <Store className="mt-0.5 h-4 w-4 shrink-0 text-orange-300" />
                  <div>
                    <dt className="text-xs text-slate-500">ร้านและสาขาที่ดูแล</dt>
                    <dd className="mt-1 text-sm text-slate-200">
                      {ticket.project
                        ? `${ticket.project.name} · ${ticket.project.branchName}`
                        : 'ร้านผู้ให้บริการ'}
                    </dd>
                    {ticket.project?.category && (
                      <dd className="mt-1 text-xs text-slate-400">{ticket.project.category}</dd>
                    )}
                  </div>
                </div>
                <div className="flex gap-3">
                  <Wrench className="mt-0.5 h-4 w-4 shrink-0 text-orange-300" />
                  <div>
                    <dt className="text-xs text-slate-500">ช่างผู้รับผิดชอบ</dt>
                    <dd className="mt-1 text-sm text-slate-200">
                      {ticket.technician?.name || 'ร้านกำลังจัดสรรช่าง'}
                    </dd>
                  </div>
                </div>
                <div className="flex gap-3">
                  <ClipboardList className="mt-0.5 h-4 w-4 shrink-0 text-orange-300" />
                  <div>
                    <dt className="text-xs text-slate-500">อุปกรณ์และบริการ</dt>
                    <dd className="mt-1 text-sm text-slate-200">
                      {ticket.brand} · {getServiceLabel(ticket.service)}
                    </dd>
                    <dd className="mt-1 text-sm leading-relaxed text-slate-400">{ticket.symptom}</dd>
                  </div>
                </div>
                <div className="flex gap-3">
                  <CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-orange-300" />
                  <div>
                    <dt className="text-xs text-slate-500">วันนัดหมาย</dt>
                    <dd className="mt-1 text-sm text-slate-200">{formatThaiDate(ticket.preferredDate)}</dd>
                  </div>
                </div>
              </dl>

              <button
                type="button"
                onClick={() => void copyTrackingLink()}
                className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm font-semibold text-slate-200 transition-colors hover:border-orange-400/50 hover:text-orange-200 sm:w-auto"
              >
                <Copy className="h-4 w-4" />
                คัดลอกลิงก์ติดตามงานนี้
              </button>
              {copyMessage && <p role="status" className="mt-2 text-xs text-slate-400">{copyMessage}</p>}
            </div>
          </section>
        )}

        <p className="mt-6 text-center text-xs text-slate-600">
          แสดงเฉพาะข้อมูลสถานะงานที่จำเป็น โดยปกป้องข้อมูลส่วนบุคคลของคุณ
        </p>
      </div>
    </main>
  );
}
