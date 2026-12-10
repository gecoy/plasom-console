import { useMemo, useRef, useState } from 'react';
import { CalendarDays, Clock, Loader2, Search, UserCheck, Info, MessageCircle } from 'lucide-react';
import {
  fetchTechnicianAvailabilityApi,
  getApiErrorMessage,
  type ScheduleSlotKey,
  type TechnicianAvailabilityResult,
} from '../consoleApi';
import { collectSpecialtyOptions } from './tabUtils';

const SLOT_OPTIONS: { key: ScheduleSlotKey; label: string }[] = [
  { key: 'morning', label: 'ช่วงเช้า 09:00-12:00' },
  { key: 'afternoon', label: 'ช่วงบ่าย 13:00-16:00' },
  { key: 'evening', label: 'ช่วงเย็น 16:00-19:00' },
];

const SLOT_LABEL: Record<ScheduleSlotKey, string> = {
  morning: 'เช้า',
  afternoon: 'บ่าย',
  evening: 'เย็น',
};

// เรียงวันจันทร์ก่อน (0 = อาทิตย์)
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
const DAY_SHORT = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];
const DAY_LONG = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
const MONTH_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

function localDateStr(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function formatThaiDate(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return ymd;
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `วัน${DAY_LONG[dow]}ที่ ${d} ${MONTH_SHORT[m - 1]} ${y + 543}`;
}

interface Props {
  projectId: string;
  isDemo: boolean;
  specialties: (string | null | undefined)[];
}

export function TechnicianSchedulePanel({ projectId, isDemo, specialties }: Props) {
  const [today] = useState(() => localDateStr(new Date()));
  const [date, setDate] = useState(() => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    return localDateStr(tomorrow);
  });
  const [specialty, setSpecialty] = useState('');
  const [slot, setSlot] = useState<ScheduleSlotKey | ''>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<TechnicianAvailabilityResult | null>(null);
  const requestId = useRef(0);

  const specialtyOptions = useMemo(() => collectSpecialtyOptions(specialties), [specialties]);

  const handleCheck = async () => {
    if (isDemo) return;
    if (!date) {
      setError('กรุณาเลือกวันที่');
      return;
    }
    if (date < today) {
      setError('วันที่ที่เลือกผ่านมาแล้ว กรุณาเลือกวันนี้หรือวันถัดไป');
      return;
    }
    const current = ++requestId.current;
    setLoading(true);
    setError('');
    try {
      const data = await fetchTechnicianAvailabilityApi(projectId, { date, specialty, slot });
      if (current !== requestId.current) return;
      setResult(data);
    } catch (err) {
      if (current !== requestId.current) return;
      setResult(null);
      setError(getApiErrorMessage(err, 'เช็กคิวช่างไม่สำเร็จ กรุณาลองใหม่อีกครั้ง'));
    } finally {
      if (current === requestId.current) setLoading(false);
    }
  };

  return (
    <div className="bg-[#111827] p-5 sm:p-6 rounded-2xl border border-slate-800 shadow-sm space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-sky-500/10 border border-sky-500/25 text-sky-400 flex items-center justify-center shrink-0">
            <CalendarDays className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-bold text-white">เช็กคิวว่างของช่าง</h3>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/10 text-amber-300 border border-amber-500/30">
                ตัวทดลอง · ตารางเวลาจำลอง
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-1 leading-relaxed">
              เลือกวันและงานที่ลูกค้าต้องการ ระบบจะบอกว่าช่างที่ถนัดงานนั้นว่างไหม ถ้าไม่ว่างจะหาวันที่ใกล้ที่สุดให้
            </p>
          </div>
        </div>
      </div>

      {isDemo ? (
        <div className="p-3 rounded-xl bg-slate-800/40 border border-slate-700 text-xs text-slate-300 flex items-start gap-2">
          <Info className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
          <span>ร้านตัวอย่างยังใช้เช็กคิวไม่ได้ ลองสร้างร้านจริงและเพิ่มช่างก่อน</span>
        </div>
      ) : (
        <form
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end"
          onSubmit={(e) => {
            e.preventDefault();
            void handleCheck();
          }}
        >
          <label className="space-y-1.5 block">
            <span className="text-xs font-medium text-slate-300">วันที่ลูกค้าต้องการ</span>
            <input
              type="date"
              value={date}
              min={today}
              onChange={(e) => setDate(e.target.value)}
              className="w-full h-[40px] px-3 rounded-xl bg-[#0b0f19] border border-slate-700 text-sm text-slate-100 focus:border-orange-500 focus:outline-none [color-scheme:dark]"
            />
          </label>
          <label className="space-y-1.5 block">
            <span className="text-xs font-medium text-slate-300">งานที่ต้องการ</span>
            <select
              value={specialty}
              onChange={(e) => setSpecialty(e.target.value)}
              className="w-full h-[40px] px-3 rounded-xl bg-[#0b0f19] border border-slate-700 text-sm text-slate-100 focus:border-orange-500 focus:outline-none cursor-pointer"
            >
              <option value="">ทุกงาน (ช่างทุกคน)</option>
              {specialtyOptions.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1.5 block">
            <span className="text-xs font-medium text-slate-300">ช่วงเวลา</span>
            <select
              value={slot}
              onChange={(e) => setSlot(e.target.value as ScheduleSlotKey | '')}
              className="w-full h-[40px] px-3 rounded-xl bg-[#0b0f19] border border-slate-700 text-sm text-slate-100 focus:border-orange-500 focus:outline-none cursor-pointer"
            >
              <option value="">ทุกช่วงเวลา</option>
              {SLOT_OPTIONS.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <button
            type="submit"
            disabled={loading}
            className="h-[40px] px-4 rounded-xl bg-orange-500 hover:bg-orange-600 disabled:opacity-60 disabled:cursor-not-allowed text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            <span>{loading ? 'กำลังเช็ก...' : 'เช็กคิว'}</span>
          </button>
        </form>
      )}

      {error && (
        <div role="alert" className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300">
          {error}
        </div>
      )}

      {result && !isDemo && (
        <div className="space-y-4">
          <div className="p-3.5 rounded-xl bg-[#0b0f19] border border-slate-700">
            <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-400">
              <MessageCircle className="w-3.5 h-3.5 text-emerald-400" />
              <span>ข้อความที่บอทจะตอบลูกค้า</span>
            </div>
            <p className="text-sm text-slate-100 mt-1.5 leading-relaxed">{result.reply}</p>
          </div>

          {result.available.length > 0 ? (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-emerald-300 flex items-center gap-1.5">
                <UserCheck className="w-3.5 h-3.5" />
                <span>
                  ช่างที่ว่าง {formatThaiDate(result.date)} ({result.available.length} คน)
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {result.available.map((t) => (
                  <div key={t.technicianId} className="p-3 rounded-xl bg-emerald-500/5 border border-emerald-500/20">
                    <div className="text-sm font-semibold text-white truncate">{t.name}</div>
                    <div className="text-[11px] text-slate-400 truncate">{t.specialty || 'ช่างประจำร้าน'}</div>
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {t.freeSlots.map((s) => (
                        <span
                          key={s}
                          className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                        >
                          ว่าง{SLOT_LABEL[s]}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : result.nextAvailable ? (
            <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 space-y-1">
              <div className="font-semibold flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5" />
                <span>วันที่เลือกไม่มีช่างว่าง</span>
              </div>
              <div>
                วันที่ใกล้ที่สุดที่ว่าง: <b>{formatThaiDate(result.nextAvailable.date)}</b> ช่วง
                {SLOT_LABEL[result.nextAvailable.slot]} ({result.nextAvailable.technicians.map((t) => t.name).join(', ')})
              </div>
            </div>
          ) : (
            <div className="p-3.5 rounded-xl bg-slate-800/40 border border-slate-700 text-xs text-slate-300">
              {result.matchedTechnicians === 0
                ? 'ยังไม่มีช่างที่ถนัดงานนี้ หรือช่างทุกคนปิดรับงานอยู่'
                : 'ไม่พบคิวว่างภายใน 14 วันข้างหน้า'}
            </div>
          )}

          {result.schedules.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-300">ตารางทำงานรายสัปดาห์ (ข้อมูลจำลอง)</div>
              <div className="overflow-x-auto rounded-xl border border-slate-800">
                <table className="w-full text-xs min-w-[520px]">
                  <thead>
                    <tr className="bg-[#0b0f19] text-slate-400">
                      <th className="text-left font-medium px-3 py-2">ช่าง</th>
                      {WEEK_ORDER.map((d) => (
                        <th key={d} className="font-medium px-1.5 py-2 text-center w-10">
                          {DAY_SHORT[d]}
                        </th>
                      ))}
                      <th className="text-left font-medium px-3 py-2">ช่วงเวลา</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.schedules.map((s) => {
                      const off = s.status === 'INACTIVE';
                      return (
                        <tr key={s.technicianId} className="border-t border-slate-800">
                          <td className="px-3 py-2 text-slate-200">
                            <div className="font-medium truncate max-w-[160px]">{s.name}</div>
                            <div className="text-[10px] text-slate-500">{off ? 'ปิดรับงาน' : s.templateLabel}</div>
                          </td>
                          {WEEK_ORDER.map((d) => {
                            const works = !off && s.workDays.includes(d);
                            return (
                              <td key={d} className="px-1.5 py-2 text-center">
                                <span
                                  className={`inline-block w-6 h-6 leading-6 rounded-lg text-[10px] font-semibold ${
                                    works
                                      ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                                      : 'bg-slate-800/60 text-slate-600 border border-slate-800'
                                  }`}
                                  title={works ? 'ทำงาน' : 'หยุด'}
                                >
                                  {works ? '✓' : '–'}
                                </span>
                              </td>
                            );
                          })}
                          <td className="px-3 py-2 text-slate-400 whitespace-nowrap">
                            {off ? '-' : s.slots.map((k) => SLOT_LABEL[k]).join(' / ')}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="text-[11px] text-slate-500">
                ตารางทำงานยังเป็นข้อมูลจำลอง แต่งานที่ช่างรับไว้แล้วดึงจากใบงานจริง ช่างรับได้ช่วงละ 1 งาน
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
