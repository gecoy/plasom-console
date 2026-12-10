import api from '../lib/api';
import { resolveTicketChannel } from './tabs/tabUtils';
import type {
  BotFeatures,
  ChatThread,
  ConsoleTicket,
  ProjectItem,
  SatisfactionItem,
} from './mockConsoleData';

export interface ConsoleChatMessage {
  sender: 'USER' | 'BOT' | 'STAFF';
  text: string;
  time: string;
}

export type ConsoleChatThread = Omit<ChatThread, 'messages'> & {
  messages: ConsoleChatMessage[];
};

export interface CreateProjectPayload {
  name: string;
  category: string;
  branchName: string;
  chatbotConnected?: boolean;
  botnoiBotId?: string | null;
  voicebotConnected?: boolean;
  voiceAgentId?: string | null;
  greetingMessage?: string;
  requiredFields?: string[];
  features?: BotFeatures;
}

export interface ApiProjectRecord {
  id: string;
  ownerId: string;
  name: string;
  category: string;
  branchName: string;
  chatbotConnected: boolean;
  botnoiBotId: string | null;
  voicebotConnected: boolean;
  voiceAgentId: string | null;
  greetingMessage: string;
  requiredFields: string[];
  features: Partial<BotFeatures> | null;
  createdAt: string;
  updatedAt: string;
  webhookUrl?: string;
  webhookSecret?: string;
}

const DEFAULT_FEATURES: BotFeatures = {
  createTicket: true,
  trackStatus: true,
  priceEstimate: false,
  faqAutoReply: true,
  collectCsat: true,
  humanHandover: false,
};

// ==========================================
// Helper: Fast Local Cache (0ms Instant Load)
// ==========================================
function readCache<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeCache(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

export function readCachedTickets(projectId: string): any[] {
  return readCache<any[]>(`plasom_tickets_cache_${projectId}`, []);
}

export function readCachedTechnicians(projectId: string): any[] {
  return readCache<any[]>(`plasom_techs_cache_${projectId}`, []);
}

export function readCachedThreads(projectId: string): ConsoleChatThread[] {
  return readCache<ConsoleChatThread[]>(`plasom_threads_cache_${projectId}`, []);
}

export function readCachedReviews(projectId: string): SatisfactionItem[] {
  return readCache<SatisfactionItem[]>(`plasom_reviews_cache_${projectId}`, []);
}

export function readCachedSummary(projectId: string): any | null {
  return readCache<any | null>(`plasom_summary_cache_${projectId}`, null);
}

export function mapApiProjectToItem(raw: ApiProjectRecord): ProjectItem {
  return {
    id: raw.id,
    name: raw.name,
    branchName: raw.branchName,
    category: raw.category,
    chatbotConnected: Boolean(raw.chatbotConnected),
    botnoiBotId: raw.botnoiBotId || '',
    voicebotConnected: Boolean(raw.voicebotConnected),
    voiceAgentId: raw.voiceAgentId || '',
    greetingMessage: raw.greetingMessage || '',
    requiredFields: Array.isArray(raw.requiredFields) ? raw.requiredFields : [],
    features: {
      ...DEFAULT_FEATURES,
      ...(raw.features && typeof raw.features === 'object' ? raw.features : {}),
    },
    createdAt: raw.createdAt ? raw.createdAt.slice(0, 10) : new Date().toISOString().slice(0, 10),
    updatedAt: raw.updatedAt,
  };
}

export function mapBackendStatusToUi(
  status: string,
  hasTech: boolean
): ConsoleTicket['status'] | 'CANCELLED' {
  if (status === 'COMPLETED') return 'COMPLETED';
  if (status === 'CANCELLED') return 'CANCELLED';
  if (status === 'IN_PROGRESS') return 'IN_PROGRESS';
  if (status === 'RECEIVED' || hasTech) return 'ASSIGNED';
  return 'PENDING';
}

export function mapUiStatusToBackend(
  uiStatus: string
): 'SUBMITTED' | 'RECEIVED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED' {
  if (uiStatus === 'ASSIGNED') return 'RECEIVED';
  if (uiStatus === 'IN_PROGRESS') return 'IN_PROGRESS';
  if (uiStatus === 'COMPLETED') return 'COMPLETED';
  if (uiStatus === 'CANCELLED') return 'CANCELLED';
  return 'SUBMITTED';
}

// ==========================================
// 1. Projects API
// ==========================================
export async function fetchMyProjects(): Promise<ProjectItem[]> {
  const res = await api.get<{ success: boolean; data: ApiProjectRecord[] }>('/projects');
  const list = Array.isArray(res.data?.data) ? res.data.data : [];
  return list.map(mapApiProjectToItem);
}

export async function fetchProjectDetail(projectId: string): Promise<ProjectItem> {
  const res = await api.get<{ success: boolean; data: ApiProjectRecord }>(`/projects/${projectId}`);
  return mapApiProjectToItem(res.data.data);
}

export async function fetchProjectSummaryApi(projectId: string): Promise<any> {
  const res = await api.get(`/projects/${projectId}/summary`);
  const data = res.data?.data ?? null;
  if (data) writeCache(`plasom_summary_cache_${projectId}`, data);
  return data;
}

export async function createProjectApi(payload: CreateProjectPayload): Promise<{
  project: ProjectItem;
  webhookUrl: string;
  webhookSecret: string;
}> {
  const res = await api.post<{ success: boolean; data: ApiProjectRecord }>('/projects', payload);
  const raw = res.data.data;
  const webhookUrl = raw.webhookUrl || `/api/webhooks/${raw.id}`;
  const webhookSecret = raw.webhookSecret || '';

  if (webhookSecret) {
    sessionStorage.setItem(`plasom_webhook_secret_${raw.id}`, webhookSecret);
  }

  return {
    project: mapApiProjectToItem(raw),
    webhookUrl,
    webhookSecret,
  };
}

export async function updateProjectApi(
  projectId: string,
  payload: Partial<CreateProjectPayload>
): Promise<ProjectItem> {
  const res = await api.patch<{ success: boolean; data: ApiProjectRecord }>(
    `/projects/${projectId}`,
    payload
  );
  return mapApiProjectToItem(res.data.data);
}

export async function deleteProjectApi(projectId: string): Promise<void> {
  await api.delete(`/projects/${projectId}`);
}

export async function rotateWebhookSecretApi(projectId: string): Promise<{
  webhookUrl: string;
  webhookSecret: string;
}> {
  const res = await api.post<{
    success: boolean;
    data: { webhookUrl: string; webhookSecret: string };
  }>(`/projects/${projectId}/webhook-secret`);
  const data = res.data.data;
  if (data?.webhookSecret) {
    sessionStorage.setItem(`plasom_webhook_secret_${projectId}`, data.webhookSecret);
  }
  return data;
}

export interface GenerateProjectQuestionsPayload {
  category: string;
  storeName?: string;
  count?: number;
}

export interface GenerateProjectQuestionsResult {
  questions: string[];
  source: 'ai' | 'fallback';
  fallbackReason?: 'AI_NOT_CONFIGURED' | 'AI_TIMEOUT' | 'AI_REQUEST_FAILED' | 'AI_INVALID_OUTPUT';
}

export async function generateProjectQuestionsApi(
  payload: GenerateProjectQuestionsPayload
): Promise<GenerateProjectQuestionsResult> {
  const res = await api.post<{
    success: boolean;
    data: GenerateProjectQuestionsResult;
  }>('/projects/generate-questions', payload);
  return res.data.data;
}

// ==========================================
// 2. Tickets & Messages API (Instant Cache)
// ==========================================
export async function fetchProjectTicketsApi(projectId: string): Promise<any[]> {
  const res = await api.get(`/projects/${projectId}/tickets`);
  const payload = res.data?.data;
  const list = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.tickets)
    ? payload.tickets
    : [];
  writeCache(`plasom_tickets_cache_${projectId}`, list);
  return list;
}

export async function createManualTicketInDb(
  projectId: string,
  input: {
    customerName: string;
    customerPhone: string;
    subject: string;
    symptom: string;
    address: string;
    preferredDate: string;
    channel?: string;
    timeSlot?: string;
    priority?: string;
    extraDetails?: Record<string, string>;
  }
) {
  const res = await api.post(`/projects/${projectId}/tickets`, {
    brand: input.subject || 'แจ้งซ่อมทั่วไป',
    symptom: input.symptom || input.subject,
    address: input.address || 'ระบุในใบงาน',
    preferredDate: input.preferredDate
      ? new Date(input.preferredDate).toISOString()
      : new Date().toISOString(),
    customerName: input.customerName,
    customerPhone: input.customerPhone,
    note: input.timeSlot || '',
    extraFields: {
      ...(input.extraDetails || {}),
      _channel: input.channel || 'LINE OA',
      _priority: input.priority || 'NORMAL',
      _timeSlot: input.timeSlot || '',
    },
  });
  const created = res.data?.data;
  if (created) {
    const prev = readCachedTickets(projectId);
    writeCache(`plasom_tickets_cache_${projectId}`, [created, ...prev]);
  }
  return created;
}

export async function updateProjectTicketApi(
  projectId: string,
  ticketId: string,
  payload: Record<string, unknown>
) {
  const res = await api.patch(`/projects/${projectId}/tickets/${ticketId}`, payload);
  const updated = res.data?.data;
  if (updated) {
    const prev = readCachedTickets(projectId);
    writeCache(
      `plasom_tickets_cache_${projectId}`,
      prev.map((t: any) => (t.id === ticketId ? { ...t, ...updated } : t))
    );
  }
  return updated;
}

export async function fetchTicketMessagesApi(projectId: string, ticketId: string): Promise<any[]> {
  const res = await api.get(`/projects/${projectId}/tickets/${ticketId}/messages`);
  const payload = res.data?.data;
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.messages)) return payload.messages;
  return [];
}

function mapTicketToThread(projectId: string, t: any, msgs: any[]): ConsoleChatThread {
  const extra = (
    t.extraFields && typeof t.extraFields === 'object' ? t.extraFields : {}
  ) as Record<string, any>;
  const channel = resolveTicketChannel(extra, t.botnoiChannel) as ChatThread['channel'];

  const mappedMessages: ConsoleChatMessage[] =
    msgs.length > 0
      ? msgs.map((m: any) => ({
          sender: m.sender === 'STAFF' || m.fromStaff ? 'STAFF' : m.sender === 'BOT' ? 'BOT' : 'USER',
          text: m.text,
          time: m.createdAt
            ? new Date(m.createdAt).toLocaleTimeString('th-TH', {
                hour: '2-digit',
                minute: '2-digit',
              })
            : '',
        }))
      : [
          {
            sender: 'USER',
            text: `${t.brand ? `[${t.brand}] ` : ''}${t.symptom}`,
            time: '10:00',
          },
          {
            sender: 'BOT',
            text: `บันทึกใบงานเรียบร้อยค่ะ รหัสติดตามของคุณลูกค้าคือ ${t.trackingCode}`,
            time: '10:00',
          },
        ];

  const lastMsg = mappedMessages[mappedMessages.length - 1];
  const lastActivity = t.lastActivityAt || t.updatedAt;
  return {
    id: `th-${t.id}`,
    projectId,
    customerName: t.customerName || 'ลูกค้า',
    channel,
    lastMessage: lastMsg?.text || t.symptom || '',
    updatedAt: lastActivity ? new Date(lastActivity).toLocaleDateString('th-TH') : 'วันนี้',
    openedTicketCode: t.trackingCode || undefined,
    pending: Boolean(t.pending),
    messages: mappedMessages,
  };
}

export type ConversationsResult =
  | { changed: false; version: string }
  | { changed: true; version: string; threads: ConsoleChatThread[] };

/**
 * โหลดห้องแชททั้งหมดในคำขอเดียว ส่ง version เดิมไปด้วยเพื่อให้ server ตอบสั้นๆ เมื่อไม่มีอะไรเปลี่ยน
 * (หน้าแชทเรียกซ้ำทุกไม่กี่วินาทีเพื่อแสดงข้อความใหม่แบบเกือบเรียลไทม์)
 */
export async function fetchProjectConversationsApi(
  projectId: string,
  version?: string
): Promise<ConversationsResult> {
  const res = await api.get(`/projects/${projectId}/conversations`, {
    params: version ? { version } : undefined,
  });
  const payload = res.data as any;
  const nextVersion = String(payload?.version ?? '');
  if (payload?.changed === false) return { changed: false, version: nextVersion };

  const rows: any[] = Array.isArray(payload?.data) ? payload.data : [];
  const threads = rows.map((t) => mapTicketToThread(projectId, t, Array.isArray(t.messages) ? t.messages : []));
  writeCache(`plasom_threads_cache_${projectId}`, threads);
  return { changed: true, version: nextVersion, threads };
}

export async function fetchProjectThreadsApi(projectId: string): Promise<ConsoleChatThread[]> {
  const result = await fetchProjectConversationsApi(projectId);
  return result.changed ? result.threads : readCachedThreads(projectId);
}

export async function sendProjectTicketReplyApi(
  projectId: string,
  ticketId: string,
  text: string
): Promise<void> {
  await api.post(`/botnoi/projects/${projectId}/reply`, { ticketId, text });
}

export interface FetchBotnoiBotsResult {
  configured: boolean;
  requiresUserToken?: boolean;
  source?: 'user_token' | 'server_env';
  data?: unknown;
}

export async function fetchBotnoiBotsApi(userBotnoiToken?: string): Promise<FetchBotnoiBotsResult> {
  const cleanToken = userBotnoiToken?.trim() || '';
  const res = await api.get('/botnoi/bots', {
    headers: {
      'x-botnoi-scope': 'user',
      ...(cleanToken ? { 'x-botnoi-token': cleanToken } : {}),
    },
  });
  return {
    configured: Boolean(res.data?.configured),
    requiresUserToken: Boolean(res.data?.requiresUserToken),
    source: res.data?.source,
    data: res.data?.data,
  };
}


// ==========================================
// 3. Technicians API (Instant Cache)
// ==========================================
export async function fetchProjectTechniciansApi(projectId: string): Promise<any[]> {
  const res = await api.get(`/projects/${projectId}/technicians`);
  const payload = res.data?.data;
  const list = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.technicians)
    ? payload.technicians
    : [];
  writeCache(`plasom_techs_cache_${projectId}`, list);
  return list;
}

/** ข้อความ error จาก server (Zod/404) สำหรับแสดงให้ผู้ใช้ ถ้าไม่มีใช้ข้อความสำรอง */
export function getApiErrorMessage(err: unknown, fallback: string): string {
  const data = (err as any)?.response?.data;
  if (typeof data?.error === 'string' && data.error) return data.error;
  if (Array.isArray(data?.details) && data.details[0]?.message) return String(data.details[0].message);
  return fallback;
}

export async function createProjectTechnicianApi(
  projectId: string,
  payload: { name: string; phone: string; area: string; specialty?: string | null }
) {
  const res = await api.post(`/projects/${projectId}/technicians`, payload);
  const created = res.data?.data;
  if (created) {
    const prev = readCachedTechnicians(projectId);
    writeCache(`plasom_techs_cache_${projectId}`, [...prev, created]);
  }
  return created;
}

export async function updateProjectTechnicianApi(
  projectId: string,
  technicianId: string,
  payload: {
    name?: string;
    phone?: string;
    area?: string;
    specialty?: string | null;
    status?: 'AVAILABLE' | 'BUSY' | 'INACTIVE';
  }
) {
  const res = await api.patch(`/projects/${projectId}/technicians/${technicianId}`, payload);
  const updated = res.data?.data;
  if (updated) {
    const prev = readCachedTechnicians(projectId);
    writeCache(
      `plasom_techs_cache_${projectId}`,
      prev.map((t: any) => (t.id === technicianId ? { ...t, ...updated } : t))
    );
  }
  return updated;
}

export async function deleteProjectTechnicianApi(projectId: string, technicianId: string) {
  const res = await api.delete(`/projects/${projectId}/technicians/${technicianId}`);
  const prev = readCachedTechnicians(projectId);
  writeCache(
    `plasom_techs_cache_${projectId}`,
    prev.filter((t: any) => t.id !== technicianId)
  );
  return res.data;
}

// ==========================================
// 4. Reviews (CSAT) API (Instant Cache)
// ==========================================
export async function fetchProjectReviewsApi(projectId: string): Promise<SatisfactionItem[]> {
  const res = await api.get(`/projects/${projectId}/reviews`);
  const payload = res.data?.data;
  const rawList = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.reviews)
    ? payload.reviews
    : [];

  const mapped = rawList.map((rv: any) => ({
    id: rv.id,
    projectId,
    customerName: rv.customerName || 'ลูกค้า',
    ticketCode: rv.ticket?.trackingCode || rv.ticketCode || '-',
    rating: Number(rv.rating) || 5,
    comment: rv.comment || '',
    createdAt: rv.createdAt ? String(rv.createdAt).slice(0, 10) : '',
  }));
  writeCache(`plasom_reviews_cache_${projectId}`, mapped);
  return mapped;
}

export async function createSimulatedReviewApi(
  projectId: string,
  rating = 5
): Promise<SatisfactionItem> {
  const res = await api.post(`/projects/${projectId}/reviews`, { rating });
  const rv = res.data?.data;
  const mapped: SatisfactionItem = {
    id: rv.id,
    projectId,
    customerName: rv.customerName || 'ลูกค้า',
    ticketCode: rv.ticketCode || '-',
    rating: Number(rv.rating) || 5,
    comment: rv.comment || '',
    createdAt: rv.createdAt ? String(rv.createdAt).slice(0, 10) : new Date().toISOString().slice(0, 10),
  };
  const prev = readCachedReviews(projectId);
  writeCache(`plasom_reviews_cache_${projectId}`, [mapped, ...prev]);
  return mapped;
}

// ===========================
// ตารางเวลาช่าง (ตัวทดลอง): ตารางทำงานเป็นข้อมูลจำลองจาก server งานที่ช่างรับไว้มาจากใบงานจริง
// ===========================
export type ScheduleSlotKey = 'morning' | 'afternoon' | 'evening';

export interface TechnicianAvailabilityResult {
  date: string;
  specialty: string | null;
  slot: ScheduleSlotKey | null;
  matchedTechnicians: number;
  available: { technicianId: string; name: string; specialty: string | null; freeSlots: ScheduleSlotKey[] }[];
  nextAvailable: { date: string; slot: ScheduleSlotKey; technicians: { technicianId: string; name: string }[] } | null;
  reply: string;
  isMockSchedule: boolean;
  schedules: {
    technicianId: string;
    name: string;
    status: string;
    templateId: string;
    templateLabel: string;
    workDays: number[];
    slots: ScheduleSlotKey[];
  }[];
}

export async function fetchTechnicianAvailabilityApi(
  projectId: string,
  params: { date: string; specialty?: string; slot?: ScheduleSlotKey | '' }
): Promise<TechnicianAvailabilityResult> {
  const res = await api.get(`/projects/${projectId}/technicians/availability`, {
    params: {
      date: params.date,
      ...(params.specialty ? { specialty: params.specialty } : {}),
      ...(params.slot ? { slot: params.slot } : {}),
    },
  });
  return res.data?.data as TechnicianAvailabilityResult;
}
