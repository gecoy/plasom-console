import crypto from "crypto";

const BOTNOI_API_BASE = process.env.BOTNOI_API_BASE || "https://api-gateway.botnoi.ai";
const REQUEST_TIMEOUT_MS = 8000;

export const REVIEW_POSTBACK_PREFIX = "plasom_review";
export const REVIEW_SKIP_COMMENT_PREFIX = "plasom_review_skip";

/**
 * Botnoi ตอบข้อมูลของปุ่ม (postback) กลับเข้าแชท LINE ตรงๆ ลูกค้าจึงเห็นข้อความนี้
 * จึงใช้ข้อความภาษาคนแทนรหัส plasom_review:... (ระบบยังอ่านรูปแบบเดิมได้ สำหรับปุ่มที่ส่งไปก่อนแล้ว)
 */
export function buildReviewPostbackData(trackingCode: string, rating: number): string {
  return `ได้รับคะแนน ${rating} ดาว งาน ${trackingCode}`;
}

export function buildReviewSkipPostbackData(trackingCode: string): string {
  return `ไม่มีคำติชมเพิ่มเติม งาน ${trackingCode}`;
}

export type BotnoiSource = {
  source_channel: string;
  source_type: string;
  source_id: string;
};

export type BotnoiOutgoingMessage =
  | { type: "text"; text: string }
  | {
      type: "quick_reply";
      text: string;
      quick_reply_choices: Array<{ type: "postback"; label: string; data: string }>;
    };

export class BotnoiApiError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = "BotnoiApiError";
  }
}

/** สกัดรหัสบอท 24 ตัวอักษร กรณีผู้ใช้เผลอวาง URL เต็ม เช่น https://console.botnoi.ai/home/<id>/chat */
export function extractBotnoiBotId(raw?: string | null): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const match =
    trimmed.match(/(?:home\/|bot[_-]?id=)([a-f0-9]{24})/i) ||
    trimmed.match(/\b([a-f0-9]{24})\b/i);
  return match?.at(1) ?? trimmed;
}

function getProviderCipherKey(): Buffer | null {
  const secret =
    process.env.JWT_SECRET?.trim() ||
    process.env.BOTNOI_EVENT_TOKEN?.trim() ||
    "";
  if (!secret) return null;
  return crypto.createHash("sha256").update(`plasom-provider-token:${secret}`).digest();
}

/** เข้ารหัส Provider Token ของร้านลูกค้าด้วย AES-256-GCM ก่อนเก็บลง JSON features */
export function encryptProjectBotnoiToken(plainToken: string): string {
  const key = getProviderCipherKey();
  if (!key) throw new Error("ยังไม่ได้ตั้งค่ากุญแจเข้ารหัสบนเซิร์ฟเวอร์");
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plainToken.trim(), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

/** ถอดรหัส Provider Token ประจำร้าน (คืน undefined หากร้านยังไม่ได้ผูก Token เอง) */
export function decryptProjectBotnoiToken(features: unknown): string | undefined {
  if (!features || typeof features !== "object" || Array.isArray(features)) return undefined;
  const raw = (features as Record<string, unknown>).botnoiTokenEnc;
  if (typeof raw !== "string" || !raw.includes(":")) return undefined;
  const [ivHex, tagHex, dataHex] = raw.split(":");
  if (!ivHex || !tagHex || !dataHex) return undefined;
  const key = getProviderCipherKey();
  if (!key) return undefined;
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(ivHex, "hex"));
    decipher.setAuthTag(Buffer.from(tagHex, "hex"));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, "hex")),
      decipher.final(),
    ]);
    const token = decrypted.toString("utf8").trim();
    return token || undefined;
  } catch {
    return undefined;
  }
}

function getToken(overrideToken?: string): string {
  const token = overrideToken?.trim() || process.env.BOTNOI_CHANNEL_ACCESS_TOKEN?.trim();
  if (!token) {
    throw new BotnoiApiError("ยังไม่ได้ตั้งค่า BOTNOI_CHANNEL_ACCESS_TOKEN");
  }
  return token;
}

export function isBotnoiConfigured(): boolean {
  return Boolean(process.env.BOTNOI_CHANNEL_ACCESS_TOKEN);
}

async function botnoiRequest<T>(
  method: "GET" | "POST" | "PUT" | "DELETE",
  path: string,
  body?: unknown,
  tokenOverride?: string
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(`${BOTNOI_API_BASE}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${getToken(tokenOverride)}`,
        "Content-Type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
    const text = await res.text();
    if (!res.ok) {
      throw new BotnoiApiError(`Botnoi API ${method} ${path} ตอบ ${res.status}`, res.status);
    }
    if (!text) return {} as T;
    try {
      return JSON.parse(text) as T;
    } catch {
      return text as unknown as T;
    }
  } catch (err) {
    if (err instanceof BotnoiApiError) throw err;
    throw new BotnoiApiError(`เรียก Botnoi API ${method} ${path} ไม่สำเร็จ`);
  } finally {
    clearTimeout(timer);
  }
}

/** ส่งข้อความหาลูกค้าในห้องแชท (รองรับทั้ง Token ประจำร้านลูกค้า และ Token กลางของระบบ) */
export async function pushMessages(
  botId: string,
  source: BotnoiSource,
  messages: BotnoiOutgoingMessage[],
  tokenOverride?: string
): Promise<void> {
  await botnoiRequest(
    "POST",
    "/developer/platform-api/push-msgs",
    {
      bot_id: extractBotnoiBotId(botId),
      source,
      messages,
    },
    tokenOverride
  );
}

export async function listMyBots(tokenOverride?: string): Promise<unknown> {
  return botnoiRequest("GET", "/developer/platform-api/bot/my", undefined, tokenOverride);
}

/** ร้านที่ตั้งข้อความทักทายลงท้าย ค่ะ/คะ (และไม่มีคำว่า ครับ) ถือว่าบอทเป็นผู้หญิง */
export function isFemaleGreeting(greeting?: string | null): boolean {
  const g = greeting ?? "";
  return /ค่ะ|คะ/.test(g) && !/ครับ/.test(g);
}

/** ปรับคำลงท้ายของข้อความระบบให้ตรงกับบอทของร้าน เพื่อไม่ให้ลูกค้าเห็นครับ/ค่ะสลับกัน */
export function matchShopParticle(text: string, greeting?: string | null): string {
  if (!isFemaleGreeting(greeting)) return text;
  return text.replace(/ไหมครับ/g, "ไหมคะ").replace(/นะครับ/g, "นะคะ").replace(/ครับ/g, "ค่ะ");
}

export function buildReviewRequestMessage(
  trackingCode: string,
  greeting?: string | null
): BotnoiOutgoingMessage {
  return {
    type: "quick_reply",
    text: matchShopParticle(
      `งานซ่อมรหัส ${trackingCode} เสร็จเรียบร้อยแล้วครับ 🙏\nรบกวนให้คะแนนความพึงพอใจกับบริการครั้งนี้ด้วยครับ`,
      greeting
    ),
    quick_reply_choices: Array.from({ length: 5 }, (_, idx) => 5 - idx).map((star) => ({
      type: "postback" as const,
      label: `${"⭐".repeat(star)} ${star}`,
      data: buildReviewPostbackData(trackingCode, star),
    })),
  };
}

export function buildCommentRequestMessage(
  trackingCode: string,
  rating: number,
  greeting?: string | null
): BotnoiOutgoingMessage {
  return {
    type: "quick_reply",
    text: matchShopParticle(
      `ขอบคุณสำหรับคะแนน ${rating} ดาวครับ 🙏\n` +
        "มีอะไรอยากบอกเพิ่มเติมเกี่ยวกับบริการครั้งนี้ไหมครับ พิมพ์คำติชมส่งมาได้เลย",
      greeting
    ),
    quick_reply_choices: [
      {
        type: "postback",
        label: matchShopParticle("ไม่มีครับ", greeting),
        data: buildReviewSkipPostbackData(trackingCode),
      },
    ],
  };
}