import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  StickyNote,
  X,
  Zap,
} from 'lucide-react';
import { MOCK_THREADS, type ProjectItem } from '../mockConsoleData';
import {
  fetchProjectConversationsApi,
  readCachedThreads,
  sendProjectTicketReplyApi,
  getApiErrorMessage,
  type ConsoleChatThread,
} from '../consoleApi';
import {
  avatarInitial,
  belongsToProject,
  formatClock,
  isDemoProject,
} from './tabUtils';

interface Props {
  project: ProjectItem;
}

/** ข้อความที่แอดมินพิมพ์ในหน้านี้ (จำลอง ยังไม่ได้บันทึกลงฐานข้อมูล) */
interface StaffDraft {
  text: string;
  time: string;
}

interface ReadThreadRecord {
  count: number;
  updatedAt: string;
}

interface ThreadInternalNote {
  text: string;
  updatedAt: string;
}

const DEFAULT_QUICK_REPLIES = [
  'รับเรื่องแล้ว ช่างจะติดต่อกลับครับ',
  'รบกวนขอรูปถ่ายจุดที่เสียเพิ่มเติมครับ',
  'ช่างกำลังเดินทางไปหน้างานครับ',
  'ซ่อมเสร็จเรียบร้อย ขอบคุณที่ใช้บริการครับ',
];

function loadJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function saveJsonStorage(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

export function ConversationsTab({ project }: Props) {
  // key = project.id → สลับร้านแล้วคำค้นหา/ห้องที่เลือก/ข้อความจำลองเริ่มใหม่
  return <ConversationsTabContent key={project.id} project={project} />;
}

/** ความถี่เช็กข้อความใหม่ (5 วิ ≈ 180 คำขอ/15 นาที ต่ำกว่า rate limit 300) */
const LIVE_POLL_MS = 5000;

function ConversationsTabContent({ project }: Props) {
  const isDemo = isDemoProject(project.id);
  const initialThreads = isDemo
    ? MOCK_THREADS.filter((t) => belongsToProject(t.projectId, project.id))
    : readCachedThreads(project.id);

  const quickRepliesStorageKey = `plasom_quick_replies_${project.id}`;
  const readThreadsStorageKey = `plasom_read_threads_${project.id}`;
  const notesStorageKey = `plasom_thread_notes_${project.id}`;

  const [threads, setThreads] = useState<ConsoleChatThread[]>(initialThreads);
  const [loading, setLoading] = useState(!isDemo && initialThreads.length === 0);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState<Date | null>(() =>
    isDemo || initialThreads.length > 0 ? new Date() : null
  );
  const [query, setQuery] = useState('');
  const [threadFilter, setThreadFilter] = useState<'all' | 'pending' | 'opened'>('all');
  const [selectedId, setSelectedId] = useState<string>(initialThreads[0]?.id || '');

  // Quick Replies State (localStorage: plasom_quick_replies_${project.id})
  const [quickReplies, setQuickReplies] = useState<string[]>(() => {
    const saved = loadJsonStorage<string[] | null>(quickRepliesStorageKey, null);
    return Array.isArray(saved) && saved.length > 0 ? saved : DEFAULT_QUICK_REPLIES;
  });
  const [addingQuickReply, setAddingQuickReply] = useState(false);
  const [newQuickReplyText, setNewQuickReplyText] = useState('');

  // Read State per thread (localStorage: plasom_read_threads_${project.id})
  const [readThreads, setReadThreads] = useState<Record<string, ReadThreadRecord>>(() =>
    loadJsonStorage<Record<string, ReadThreadRecord>>(readThreadsStorageKey, {})
  );

  // Internal Admin Notes per thread (localStorage: plasom_thread_notes_${project.id})
  const [threadNotes, setThreadNotes] = useState<Record<string, ThreadInternalNote>>(() =>
    loadJsonStorage<Record<string, ThreadInternalNote>>(notesStorageKey, {})
  );
  const [isNoteOpen, setIsNoteOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [noteSavedToast, setNoteSavedToast] = useState(false);

  const [staffDrafts, setStaffDrafts] = useState<Record<string, StaffDraft[]>>({});
  const [replyText, setReplyText] = useState('');
  const [replyError, setReplyError] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [copiedCode, setCopiedCode] = useState('');
  const requestId = useRef(0);
  const messagesBoxRef = useRef<HTMLDivElement>(null);
  const replyTextareaRef = useRef<HTMLTextAreaElement>(null);
  const copyTimer = useRef<number | undefined>(undefined);
  const noteToastTimer = useRef<number | undefined>(undefined);

  const versionRef = useRef<string | undefined>(undefined);
  const pollInFlight = useRef(false);

  const markThreadAsRead = useCallback(
    (thread: ConsoleChatThread) => {
      setReadThreads((prev) => {
        const current = prev[thread.id];
        if (current && current.count >= thread.messages.length && current.updatedAt === thread.updatedAt) {
          return prev;
        }
        const next = {
          ...prev,
          [thread.id]: {
            count: thread.messages.length,
            updatedAt: thread.updatedAt,
          },
        };
        saveJsonStorage(readThreadsStorageKey, next);
        return next;
      });
    },
    [readThreadsStorageKey]
  );

  const loadThreads = useCallback(
    async (mode: 'initial' | 'refresh' | 'poll') => {
      if (isDemo) {
        if (mode === 'refresh') setLastUpdated(new Date());
        return;
      }
      if (mode === 'poll' && pollInFlight.current) return;
      const myRequest = ++requestId.current;
      if (mode === 'refresh') {
        setRefreshing(true);
        setError('');
      }
      pollInFlight.current = true;
      try {
        const result = await fetchProjectConversationsApi(
          project.id,
          mode === 'poll' ? versionRef.current : undefined
        );
        if (myRequest !== requestId.current) return;
        versionRef.current = result.version;
        if (result.changed) {
          const list = result.threads;
          setThreads(list);
          setSelectedId((cur) => (list.some((t) => t.id === cur) ? cur : list[0]?.id || ''));
        }
        setLastUpdated(new Date());
        if (mode === 'poll') setError('');
      } catch {
        if (myRequest !== requestId.current) return;
        if (mode !== 'poll') setError('โหลดประวัติแชทไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
      } finally {
        pollInFlight.current = false;
        if (myRequest === requestId.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [isDemo, project.id]
  );

  useEffect(() => {
    const requests = requestId;
    loadThreads('initial');
    return () => {
      requests.current++;
    };
  }, [loadThreads]);

  useEffect(() => {
    if (isDemo) return;
    const tick = () => {
      if (document.visibilityState === 'visible') loadThreads('poll');
    };
    const timer = window.setInterval(tick, LIVE_POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') loadThreads('poll');
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [isDemo, loadThreads]);

  const normalizedQuery = query.trim().toLocaleLowerCase();
  const searchedThreads = threads.filter(
    (thread) =>
      !normalizedQuery || thread.customerName.toLocaleLowerCase().includes(normalizedQuery)
  );
  const visibleThreads = searchedThreads.filter((thread) => {
    if (threadFilter === 'pending') return Boolean(thread.pending) || !thread.openedTicketCode;
    if (threadFilter === 'opened') return Boolean(thread.openedTicketCode) && !thread.pending;
    return true;
  });
  const activeThread = visibleThreads.find((t) => t.id === selectedId) || visibleThreads[0];
  const activeDrafts = activeThread ? staffDrafts[activeThread.id] || [] : [];

  // Sync read state when viewing activeThread
  useEffect(() => {
    if (activeThread) {
      markThreadAsRead(activeThread);
    }
  }, [activeThread, markThreadAsRead]);

  // Sync internal note draft when switching activeThread
  const activeThreadId = activeThread?.id || '';
  useEffect(() => {
    if (!activeThreadId) return;
    const savedNote = threadNotes[activeThreadId]?.text || '';
    setNoteDraft(savedNote);
    setNoteSavedToast(false);
  }, [activeThreadId, threadNotes]);

  useEffect(() => {
    const box = messagesBoxRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [activeThread?.id, activeDrafts.length]);

  const activeMessageCount = activeThread?.messages.length ?? 0;
  const lastMessageCount = useRef({ id: '', count: 0 });
  useEffect(() => {
    const box = messagesBoxRef.current;
    const prev = lastMessageCount.current;
    lastMessageCount.current = { id: activeThread?.id ?? '', count: activeMessageCount };
    if (!box || prev.id !== activeThread?.id || activeMessageCount <= prev.count) return;
    const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 160;
    if (nearBottom) box.scrollTop = box.scrollHeight;
  }, [activeThread?.id, activeMessageCount]);

  const handleSelectQuickReply = (template: string) => {
    if (!activeThread || activeThread.pending || sendingReply) return;
    setReplyText(template);
    setReplyError('');
    replyTextareaRef.current?.focus();
  };

  const handleAddQuickReply = () => {
    const trimmed = newQuickReplyText.trim();
    if (!trimmed) return;
    if (!quickReplies.includes(trimmed)) {
      const updated = [...quickReplies, trimmed];
      setQuickReplies(updated);
      saveJsonStorage(quickRepliesStorageKey, updated);
    }
    setNewQuickReplyText('');
    setAddingQuickReply(false);
  };

  const handleRemoveQuickReply = (target: string) => {
    const updated = quickReplies.filter((item) => item !== target);
    setQuickReplies(updated);
    saveJsonStorage(quickRepliesStorageKey, updated);
  };

  const handleResetQuickReplies = () => {
    setQuickReplies(DEFAULT_QUICK_REPLIES);
    saveJsonStorage(quickRepliesStorageKey, DEFAULT_QUICK_REPLIES);
  };

  const handleSaveThreadNote = () => {
    if (!activeThread) return;
    const nextNotes = {
      ...threadNotes,
      [activeThread.id]: {
        text: noteDraft.trim(),
        updatedAt: formatClock(new Date()),
      },
    };
    setThreadNotes(nextNotes);
    saveJsonStorage(notesStorageKey, nextNotes);
    setNoteSavedToast(true);
    window.clearTimeout(noteToastTimer.current);
    noteToastTimer.current = window.setTimeout(() => setNoteSavedToast(false), 2000);
  };

  const sendReply = async () => {
    const text = replyText.trim();
    if (!text || !activeThread || sendingReply || activeThread.pending) return;
    setReplyError('');

    if (!isDemo) {
      const ticketId = activeThread.id.replace(/^th-/, '');
      setSendingReply(true);
      try {
        await sendProjectTicketReplyApi(project.id, ticketId, text);
        setReplyText('');
        try {
          const result = await fetchProjectConversationsApi(project.id);
          versionRef.current = result.version;
          if (result.changed) setThreads(result.threads);
          setLastUpdated(new Date());
        } catch {
          setReplyError('ส่งข้อความแล้ว แต่โหลดประวัติแชทใหม่ไม่สำเร็จ กรุณากดรีเฟรช');
        }
      } catch (err) {
        setReplyError(
          getApiErrorMessage(err, 'ส่งข้อความไม่สำเร็จ กรุณาตรวจสอบการผูก Botnoi และลองอีกครั้ง')
        );
      } finally {
        setSendingReply(false);
      }
      return;
    }

    setStaffDrafts((prev) => ({
      ...prev,
      [activeThread.id]: [
        ...(prev[activeThread.id] || []),
        { text, time: formatClock(new Date()) },
      ],
    }));
    setReplyText('');
  };

  const copyTicketCode = async (code: string) => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(code);
      ok = true;
    } catch {
      const el = document.createElement('textarea');
      el.value = code;
      el.setAttribute('readonly', '');
      el.style.position = 'fixed';
      el.style.opacity = '0';
      document.body.appendChild(el);
      el.select();
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      }
      document.body.removeChild(el);
    }
    setCopiedCode(ok ? code : `fail:${code}`);
    window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopiedCode(''), 2000);
  };

  useEffect(
    () => () => {
      window.clearTimeout(copyTimer.current);
      window.clearTimeout(noteToastTimer.current);
    },
    []
  );

  const isThreadUnread = (th: ConsoleChatThread): boolean => {
    if (activeThread?.id === th.id) return false;
    const record = readThreads[th.id];
    if (!record) return th.messages.length > 0;
    return th.messages.length > record.count;
  };

  const unreadCountTotal = threads.filter((th) => isThreadUnread(th)).length;
  const activeSavedNote = activeThread ? threadNotes[activeThread.id] : undefined;
  const busy = loading || refreshing;

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 pb-2 border-b border-slate-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2.5">
            <span className="w-2.5 h-6 rounded-sm bg-orange-500 inline-block" />
            <span>ประวัติบทสนทนาบอท (Conversations)</span>
            {unreadCountTotal > 0 && (
              <span className="text-xs px-2.5 py-0.5 rounded-full bg-orange-500 text-white font-bold">
                ใหม่ {unreadCountTotal} ห้อง
              </span>
            )}
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            ตรวจสอบข้อความสนทนาระหว่างลูกค้ากับ AI Chatbot / Voicebot พร้อมคำตอบด่วนและสมุดโน้ตภายในแอดมิน
          </p>
        </div>
        <div className="flex flex-col items-end gap-1 shrink-0">
          <button
            type="button"
            onClick={() => loadThreads('refresh')}
            disabled={busy}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm text-slate-100 hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
            {refreshing ? 'กำลังโหลด...' : 'รีเฟรชข้อมูลล่าสุด'}
          </button>
          {lastUpdated && (
            <span className="text-[11px] text-slate-500 inline-flex items-center gap-1.5">
              {!isDemo && (
                <span className="inline-flex items-center gap-1 text-emerald-400">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  อัปเดตอัตโนมัติ
                </span>
              )}
              อัปเดตล่าสุด {formatClock(lastUpdated)}
            </span>
          )}
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-300 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => loadThreads('refresh')}
            className="text-rose-200 underline hover:text-white cursor-pointer"
          >
            ลองอีกครั้ง
          </button>
        </div>
      )}

      {loading ? (
        <div
          role="status"
          className="grid grid-cols-1 lg:grid-cols-3 bg-[#111827] rounded-2xl border border-slate-800 overflow-hidden min-h-[480px]"
        >
          <div className="border-r border-slate-800 p-4 space-y-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="space-y-2 animate-pulse">
                <div className="h-3.5 w-2/3 rounded bg-slate-800" />
                <div className="h-3 w-full rounded bg-slate-800/70" />
                <div className="h-3 w-1/3 rounded bg-slate-800/70" />
              </div>
            ))}
          </div>
          <div className="lg:col-span-2 flex flex-col items-center justify-center gap-3 text-sm text-slate-400">
            <Loader2 className="w-7 h-7 animate-spin text-orange-400" />
            <span>กำลังดึงประวัติแชทจากฐานข้อมูล...</span>
          </div>
        </div>
      ) : threads.length === 0 ? (
        !error && (
          <div className="p-12 rounded-2xl bg-[#111827] border border-slate-800 text-center">
            <div className="mx-auto w-14 h-14 rounded-full bg-orange-500/10 border border-orange-500/20 flex items-center justify-center">
              <MessageSquare className="w-6 h-6 text-orange-400" />
            </div>
            <div className="mt-4 font-bold text-white">ยังไม่มีประวัติแชท</div>
            <p className="mt-1 text-sm text-slate-400">
              เมื่อลูกค้าทักบอทหรือแจ้งซ่อมเข้ามา บทสนทนาจะแสดงที่นี่โดยอัตโนมัติ
            </p>
          </div>
        )
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 bg-[#111827] rounded-2xl border border-slate-800 overflow-hidden min-h-[480px]">
          {/* ---------- รายชื่อห้องแชท + ช่องค้นหา ---------- */}
          <div className="border-b lg:border-b-0 lg:border-r border-slate-800 flex flex-col min-h-0">
            <div className="p-3 border-b border-slate-800">
              <label htmlFor="chat-search" className="sr-only">
                ค้นหาชื่อลูกค้า
              </label>
              <div className="relative">
                <input
                  id="chat-search"
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="ค้นหาชื่อลูกค้า..."
                  className="w-full pl-3 pr-8 py-2 rounded-lg bg-[#0b0f19] border border-slate-700 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-orange-500"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    aria-label="ล้างคำค้นหา"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                  >
                    ✕
                  </button>
                )}
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {(
                  [
                    ['all', 'ทั้งหมด'],
                    ['pending', 'กำลังคุย · ยังไม่เปิดใบงาน'],
                    ['opened', 'เปิดใบงานแล้ว'],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setThreadFilter(value)}
                    aria-pressed={threadFilter === value}
                    className={`px-2.5 py-1 rounded-full border text-[10px] font-medium transition-colors cursor-pointer ${
                      threadFilter === value
                        ? 'bg-orange-500/15 border-orange-500/40 text-orange-300'
                        : 'border-slate-700 text-slate-400 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="mt-2 text-[11px] text-slate-500">
                {query || threadFilter !== 'all'
                  ? `พบ ${visibleThreads.length} จาก ${threads.length} ห้องแชท`
                  : `ทั้งหมด ${threads.length} ห้องแชท`}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto max-h-[520px] divide-y divide-slate-800">
              {visibleThreads.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400">
                  ไม่พบลูกค้าชื่อ “{query.trim()}”
                </div>
              ) : (
                visibleThreads.map((th) => {
                  const unread = isThreadUnread(th);
                  const hasSavedNote = Boolean(threadNotes[th.id]?.text);
                  return (
                    <button
                      key={th.id}
                      type="button"
                      onClick={() => {
                        setSelectedId(th.id);
                        markThreadAsRead(th);
                      }}
                      aria-current={activeThread?.id === th.id}
                      className={`w-full text-left p-4 hover:bg-slate-800/60 transition-colors cursor-pointer border-l-2 ${
                        activeThread?.id === th.id
                          ? 'bg-slate-800/90 border-orange-500'
                          : unread
                            ? 'bg-orange-500/5 border-orange-400/60'
                            : 'border-transparent'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-sm text-white truncate inline-flex items-center gap-2 min-w-0">
                          {unread && (
                            <span
                              aria-hidden="true"
                              className="w-2.5 h-2.5 rounded-full bg-orange-500 shadow-[0_0_8px_rgba(249,115,22,0.9)] shrink-0"
                            />
                          )}
                          <span className="truncate">{th.customerName}</span>
                          {unread && (
                            <span className="px-1.5 py-0.5 rounded-full bg-orange-500 text-white text-[10px] font-bold leading-none shrink-0">
                              ใหม่
                            </span>
                          )}
                        </span>
                        <span className="text-xs text-slate-400 shrink-0">{th.updatedAt}</span>
                      </div>
                      <div
                        className={`mt-1 text-xs truncate ${
                          unread ? 'text-slate-200 font-medium' : 'text-slate-400'
                        }`}
                      >
                        {th.lastMessage}
                      </div>
                      <div className="mt-2 flex items-center gap-2 flex-wrap">
                        <span className="text-[11px] px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-medium">
                          {th.channel}
                        </span>
                        {th.openedTicketCode && (
                          <span className="text-[11px] px-2 py-0.5 rounded bg-orange-500 text-white font-mono">
                            เปิดเคส: {th.openedTicketCode}
                          </span>
                        )}
                        {!th.openedTicketCode && th.pending && (
                          <span className="text-[11px] px-2 py-0.5 rounded bg-sky-500/10 text-sky-300 border border-sky-500/30 font-medium">
                            กำลังคุยกับบอท · ยังไม่เปิดใบงาน
                          </span>
                        )}
                        {hasSavedNote && (
                          <span className="text-[10px] px-2 py-0.5 rounded bg-amber-500/10 text-amber-300 border border-amber-500/25 inline-flex items-center gap-1">
                            <StickyNote className="w-2.5 h-2.5" />
                            มีโน้ตภายใน
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* ---------- ห้องอ่านแชท + โน้ตภายใน + คำตอบด่วน + ช่องตอบกลับ ---------- */}
          <div className="lg:col-span-2 flex flex-col min-h-0 bg-[#0b0f19]/60">
            {activeThread ? (
              <>
                <div className="px-6 py-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-slate-700 text-white font-bold flex items-center justify-center shrink-0">
                      {avatarInitial(activeThread.customerName)}
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-white truncate">{activeThread.customerName}</div>
                      <div className="text-xs text-slate-400">
                        {activeThread.channel} · {activeThread.messages.length + activeDrafts.length}{' '}
                        ข้อความ · อัปเดต {activeThread.updatedAt}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setIsNoteOpen((prev) => !prev)}
                      aria-expanded={isNoteOpen}
                      className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-lg border transition-colors cursor-pointer ${
                        isNoteOpen || Boolean(activeSavedNote?.text)
                          ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                          : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:text-white'
                      }`}
                    >
                      <StickyNote className="w-3.5 h-3.5" />
                      <span>โน้ตช่วยจำภายในร้าน</span>
                      {activeSavedNote?.text && (
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                      )}
                    </button>

                    {activeThread.openedTicketCode && (
                      <button
                        type="button"
                        onClick={() => copyTicketCode(activeThread.openedTicketCode!)}
                        title="กดเพื่อคัดลอกรหัสใบงาน ไปค้นหาในแท็บใบงานได้เลย"
                        className="shrink-0 inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-orange-500/10 border border-orange-500/30 text-orange-400 hover:bg-orange-500/20 cursor-pointer"
                      >
                        {copiedCode === activeThread.openedTicketCode ? (
                          <>
                            <Check className="w-3.5 h-3.5" /> คัดลอกแล้ว
                          </>
                        ) : copiedCode === `fail:${activeThread.openedTicketCode}` ? (
                          <>คัดลอกไม่ได้ · {activeThread.openedTicketCode}</>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" /> ใบงาน #{activeThread.openedTicketCode}
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>

                {/* Collapsible Internal Staff Note Panel */}
                {isNoteOpen && (
                  <div className="px-6 py-3.5 bg-amber-500/5 border-b border-amber-500/20 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-amber-300 inline-flex items-center gap-1.5">
                        <StickyNote className="w-3.5 h-3.5" />
                        โน้ตช่วยจำภายในร้าน (ลูกค้าไม่เห็น · ใช้ส่งต่อกะทำงาน)
                      </span>
                      <div className="flex items-center gap-2 text-[11px] text-slate-400">
                        {noteSavedToast ? (
                          <span className="text-emerald-400 font-semibold inline-flex items-center gap-1">
                            <Check className="w-3 h-3" /> บันทึกโน้ตแล้ว
                          </span>
                        ) : activeSavedNote?.updatedAt ? (
                          <span>บันทึกล่าสุด {activeSavedNote.updatedAt}</span>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => setIsNoteOpen(false)}
                          aria-label="ปิดแถบโน้ต"
                          className="text-slate-400 hover:text-white cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="flex items-start gap-2">
                      <textarea
                        rows={2}
                        value={noteDraft}
                        onChange={(e) => setNoteDraft(e.target.value)}
                        placeholder="เช่น ลูกค้าสะดวกเฉพาะหลัง 17:00 น., มีสุนัขในบ้าน, รอเช็กอะไหล่ก่อนโทรนัด..."
                        className="flex-1 resize-none px-3 py-2 rounded-lg bg-[#0b0f19] border border-amber-500/30 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                      />
                      <button
                        type="button"
                        onClick={handleSaveThreadNote}
                        className="px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold shrink-0 cursor-pointer"
                      >
                        บันทึกโน้ต
                      </button>
                    </div>
                  </div>
                )}

                <div ref={messagesBoxRef} className="flex-1 overflow-y-auto max-h-[440px] p-6 space-y-4">
                  {activeThread.messages.map((m, idx) => (
                    <div
                      key={idx}
                      className={`flex flex-col ${m.sender === 'USER' ? 'items-start' : 'items-end'}`}
                    >
                      <span className="text-[11px] text-slate-500 mb-1 px-1">
                        {m.sender === 'STAFF'
                          ? 'แอดมิน (STAFF)'
                          : m.sender === 'BOT'
                            ? 'บอท'
                            : activeThread.customerName}
                      </span>
                      <div
                        className={`max-w-md px-4 py-2.5 rounded-2xl text-sm leading-relaxed ${
                          m.sender === 'BOT'
                            ? 'bg-orange-500 text-white rounded-br-sm'
                            : m.sender === 'STAFF'
                              ? 'bg-sky-600 text-white rounded-br-sm'
                              : 'bg-[#111827] border border-slate-700 text-slate-100 rounded-bl-sm'
                        }`}
                      >
                        <div className="whitespace-pre-wrap break-words">{m.text}</div>
                        <div className="text-[10px] opacity-70 mt-1 text-right">{m.time}</div>
                      </div>
                    </div>
                  ))}

                  {activeDrafts.map((d, idx) => (
                    <div key={`staff-${idx}`} className="flex flex-col items-end">
                      <span className="text-[11px] text-sky-400 mb-1 px-1">
                        แอดมิน (STAFF) · จำลอง
                      </span>
                      <div className="max-w-md px-4 py-2.5 rounded-2xl rounded-br-sm text-sm leading-relaxed bg-sky-600 text-white">
                        <div className="whitespace-pre-wrap break-words">{d.text}</div>
                        <div className="text-[10px] opacity-70 mt-1 text-right">{d.time}</div>
                      </div>
                    </div>
                  ))}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    sendReply();
                  }}
                  className="px-4 py-3 border-t border-slate-800 space-y-2.5"
                >
                  {/* Quick Reply Templates Bar (ซ่อนเมื่อเป็นห้อง pending ที่ยังตอบกลับไม่ได้) */}
                  {!activeThread.pending && (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 font-semibold mr-1">
                          <Zap className="w-3 h-3 text-orange-400" />
                          ข้อความตอบด่วน:
                        </span>

                        {quickReplies.map((tpl) => (
                          <span
                            key={tpl}
                            className="inline-flex items-center rounded-full bg-slate-800/90 border border-slate-700 hover:border-sky-500/50 text-xs text-slate-200 overflow-hidden"
                          >
                            <button
                              type="button"
                              disabled={sendingReply}
                              onClick={() => handleSelectQuickReply(tpl)}
                              className="pl-2.5 pr-1.5 py-1 hover:text-sky-300 transition-colors cursor-pointer disabled:opacity-40 text-left"
                            >
                              {tpl}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveQuickReply(tpl)}
                              aria-label={`ลบข้อความตอบด่วน ${tpl}`}
                              className="pr-2 pl-1 py-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                            >
                              ×
                            </button>
                          </span>
                        ))}

                        <button
                          type="button"
                          onClick={() => setAddingQuickReply((prev) => !prev)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-dashed border-orange-500/40 bg-orange-500/10 text-orange-300 hover:bg-orange-500/20 text-[11px] font-semibold cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          <span>เพิ่มคำตอบด่วนของร้าน</span>
                        </button>

                        {quickReplies.length === 0 && (
                          <button
                            type="button"
                            onClick={handleResetQuickReplies}
                            className="text-[11px] text-slate-400 underline hover:text-white cursor-pointer"
                          >
                            คืนค่าเริ่มต้น
                          </button>
                        )}
                      </div>

                      {addingQuickReply && (
                        <div className="flex items-center gap-2 p-2 rounded-xl bg-[#070b14] border border-slate-800">
                          <input
                            type="text"
                            value={newQuickReplyText}
                            onChange={(e) => setNewQuickReplyText(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddQuickReply();
                              }
                            }}
                            maxLength={200}
                            placeholder="พิมพ์ประโยคที่ใช้บ่อยประจำร้าน แล้วกดบันทึก..."
                            className="flex-1 px-3 py-1.5 rounded-lg bg-[#111827] border border-slate-700 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-orange-500"
                          />
                          <button
                            type="button"
                            onClick={handleAddQuickReply}
                            disabled={!newQuickReplyText.trim()}
                            className="px-3 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold disabled:opacity-40 cursor-pointer"
                          >
                            บันทึก
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setAddingQuickReply(false);
                              setNewQuickReplyText('');
                            }}
                            className="px-2 py-1.5 text-xs text-slate-400 hover:text-white cursor-pointer"
                          >
                            ยกเลิก
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="flex items-end gap-2">
                    <label htmlFor="staff-reply" className="sr-only">
                      พิมพ์ข้อความตอบกลับลูกค้า
                    </label>
                    <textarea
                      ref={replyTextareaRef}
                      id="staff-reply"
                      rows={1}
                      value={replyText}
                      disabled={Boolean(activeThread.pending) || sendingReply}
                      onChange={(e) => {
                        setReplyText(e.target.value);
                        setReplyError('');
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          sendReply();
                        }
                      }}
                      maxLength={1000}
                      placeholder={
                        activeThread.pending
                          ? 'ตอบกลับได้เมื่อลูกค้าเปิดใบงานแล้ว'
                          : 'พิมพ์ข้อความตอบกลับในนามแอดมิน...'
                      }
                      className="flex-1 resize-none px-3 py-2 rounded-lg bg-[#0b0f19] border border-slate-700 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                    />
                    <button
                      type="submit"
                      disabled={!replyText.trim() || Boolean(activeThread.pending) || sendingReply}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-600 text-white text-sm font-medium hover:bg-sky-500 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <Send className="w-4 h-4" /> {sendingReply ? 'กำลังส่ง...' : 'ส่ง'}
                    </button>
                  </div>
                  {replyError && (
                    <p role="alert" className="text-xs text-rose-400">
                      {replyError}
                    </p>
                  )}
                  <p className="text-[11px] text-slate-500">
                    {activeThread.pending
                      ? 'ห้องนี้ยังไม่มีใบงาน จึงยังตอบกลับลูกค้าจาก Console ไม่ได้'
                      : isDemo
                        ? 'โหมดตัวอย่าง: ข้อความแสดงเฉพาะหน้านี้ ยังไม่ส่งถึงลูกค้าจริง'
                        : 'ข้อความจะถูกส่งถึงลูกค้าผ่าน Botnoi และบันทึกเป็นข้อความจาก STAFF'}
                  </p>
                </form>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center p-10 text-sm text-slate-400">
                เลือกห้องแชทด้านซ้ายเพื่ออ่านบทสนทนา
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
