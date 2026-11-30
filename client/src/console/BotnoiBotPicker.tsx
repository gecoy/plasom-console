import { useEffect, useState } from 'react';
import { Bot, Eye, EyeOff, KeyRound, Loader2, RefreshCw, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { fetchBotnoiBotsApi, getApiErrorMessage } from './consoleApi';

export interface BotnoiBotOption {
    id: string;
    name: string;
}

function extractBotArray(raw: unknown): unknown[] {
    if (Array.isArray(raw)) return raw;
    if (raw && typeof raw === 'object') {
        const obj = raw as Record<string, unknown>;
        for (const key of ['data', 'bots', 'items', 'result', 'list']) {
            if (Array.isArray(obj[key])) return obj[key] as unknown[];
            if (obj[key] && typeof obj[key] === 'object') {
                const nested = obj[key] as Record<string, unknown>;
                for (const subKey of ['bots', 'items', 'data', 'list']) {
                    if (Array.isArray(nested[subKey])) return nested[subKey] as unknown[];
                }
            }
        }
    }
    return [];
}

export function normalizeBotnoiBots(raw: unknown): BotnoiBotOption[] {
    const items = extractBotArray(raw);
    const seen = new Set<string>();
    const result: BotnoiBotOption[] = [];

    for (const item of items) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Record<string, unknown>;
        const id = String(rec.bot_id ?? rec.botId ?? rec.id ?? rec._id ?? '').trim();
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const name = String(
            rec.bot_name ?? rec.botName ?? rec.name ?? rec.title ?? 'บอทไม่มีชื่อ'
        ).trim();
        result.push({ id, name: name || 'บอทไม่มีชื่อ' });
    }

    return result;
}

interface BotnoiBotPickerProps {
    selectedBotId: string;
    onSelect: (botId: string) => void;
}

const botsMemoryCache = new Map<string, { bots: BotnoiBotOption[]; source: 'user_token' | 'server_env' }>();

function getTokenStorageKey(userId: string): string {
    return `plasom_botnoi_token_${userId}`;
}

export function BotnoiBotPicker({ selectedBotId, onSelect }: BotnoiBotPickerProps) {
    const { user } = useAuth();
    const userKey = user?.id || 'guest';

    const [tokenInput, setTokenInput] = useState('');
    const [showTokenText, setShowTokenText] = useState(false);
    const [showTokenBox, setShowTokenBox] = useState(false);

    const [bots, setBots] = useState<BotnoiBotOption[]>([]);
    const [sourceType, setSourceType] = useState<'user_token' | 'server_env' | null>(null);
    const [hasLoaded, setHasLoaded] = useState(false);
    const [loading, setLoading] = useState(false);
    const [errorMsg, setErrorMsg] = useState('');

    useEffect(() => {
        let saved = '';
        if (user?.id) {
            try {
                saved = sessionStorage.getItem(getTokenStorageKey(user.id)) || '';
            } catch {
                saved = '';
            }
        }
        setTokenInput(saved);
        const tokenTag = saved ? `custom_${saved.slice(-8)}` : 'default';
        const cacheKey = `${userKey}:${tokenTag}`;
        const cached = botsMemoryCache.get(cacheKey);
        if (cached) {
            setBots(cached.bots);
            setSourceType(cached.source);
            setHasLoaded(true);
            setShowTokenBox(false);
        } else {
            setBots([]);
            setSourceType(null);
            setHasLoaded(false);
            setShowTokenBox(false);
        }
        setErrorMsg('');
    }, [user?.id, userKey]);

    const loadBots = async (overrideToken?: string, forceRefresh = false) => {
        const cleanToken = (overrideToken ?? tokenInput).trim();
        const tokenTag = cleanToken ? `custom_${cleanToken.slice(-8)}` : 'default';
        const cacheKey = `${userKey}:${tokenTag}`;

        if (!forceRefresh && botsMemoryCache.has(cacheKey)) {
            const cached = botsMemoryCache.get(cacheKey)!;
            setBots(cached.bots);
            setSourceType(cached.source);
            setHasLoaded(true);
            setShowTokenBox(false);
            return;
        }

        setLoading(true);
        setErrorMsg('');
        try {
            const res = await fetchBotnoiBotsApi(cleanToken || undefined);
            if (res.requiresUserToken && !cleanToken) {
                setShowTokenBox(true);
                setHasLoaded(false);
                return;
            }
            if (!res.configured) {
                setShowTokenBox(true);
                setErrorMsg('กรุณาวาง Botnoi Access Token ของร้านคุณเพื่อดึงรายชื่อบอท หรือพิมพ์รหัสบอทด้านล่าง');
                return;
            }

            if (cleanToken && user?.id) {
                try {
                    sessionStorage.setItem(getTokenStorageKey(user.id), cleanToken);
                } catch {
                    // ignore storage errors
                }
            }

            const parsed = normalizeBotnoiBots(res.data);
            const resolvedSource = res.source || (cleanToken ? 'user_token' : 'server_env');
            botsMemoryCache.set(cacheKey, { bots: parsed, source: resolvedSource });

            setBots(parsed);
            setSourceType(resolvedSource);
            setHasLoaded(true);
            setShowTokenBox(false);

            if (parsed.length === 0) {
                setErrorMsg('ไม่พบรายชื่อบอทในบัญชีนี้ สามารถพิมพ์รหัส Chatbot ID ด้านล่างได้ตามปกติ');
            }
        } catch (err) {
            setShowTokenBox(true);
            setErrorMsg(
                getApiErrorMessage(err, 'ดึงรายชื่อบอทไม่สำเร็จ กรุณาตรวจสอบ Token หรือวางรหัสบอทเองด้านล่าง')
            );
        } finally {
            setLoading(false);
        }
    };

    const handleClearToken = () => {
        if (user?.id) {
            try {
                sessionStorage.removeItem(getTokenStorageKey(user.id));
            } catch {
                // ignore
            }
        }
        botsMemoryCache.clear();
        setTokenInput('');
        setBots([]);
        setSourceType(null);
        setHasLoaded(false);
        setShowTokenBox(false);
        setErrorMsg('');
    };

    return (
        <div className="mb-2 space-y-2">
            {!hasLoaded && !showTokenBox && (
                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        disabled={loading}
                        onClick={() => loadBots(undefined, false)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-orange-500/10 border border-orange-500/30 text-xs font-medium text-orange-300 hover:bg-orange-500/20 cursor-pointer disabled:opacity-50"
                    >
                        {loading ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                            <Bot className="w-3.5 h-3.5" />
                        )}
                        <span>{loading ? 'กำลังดึงรายชื่อบอท...' : 'ดึงรายชื่อบอทจากบัญชี Botnoi'}</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setShowTokenBox(true)}
                        className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-orange-300 cursor-pointer"
                    >
                        <KeyRound className="w-3 h-3" />
                        <span>ใส่ Token ร้านตัวเอง</span>
                    </button>
                </div>
            )}

            {showTokenBox && (
                <div className="p-2.5 rounded-lg bg-[#111827] border border-slate-700/90 space-y-2">
                    <div className="text-[11px] text-slate-300 leading-relaxed">
                        วาง <strong className="text-orange-300">Botnoi Access Token</strong> ของร้านคุณเพื่อดึงเฉพาะบอทในบัญชีคุณ (ใช้เฉพาะเซสชันนี้ ไม่บันทึกลงฐานข้อมูลกลาง)
                    </div>
                    <div className="flex items-center gap-1.5">
                        <div className="relative flex-1 min-w-0">
                            <input
                                type={showTokenText ? 'text' : 'password'}
                                value={tokenInput}
                                onChange={(e) => setTokenInput(e.target.value)}
                                placeholder="[วาง Token จากหน้า Developers บน Botnoi.ai]"
                                className="w-full pl-2.5 pr-8 py-1.5 rounded-lg bg-[#0b0f19] border border-slate-700 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-orange-500"
                            />
                            <button
                                type="button"
                                onClick={() => setShowTokenText((prev) => !prev)}
                                aria-label={showTokenText ? 'ซ่อน Token' : 'แสดง Token'}
                                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                            >
                                {showTokenText ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                            </button>
                        </div>

                        <button
                            type="button"
                            disabled={loading || !tokenInput.trim()}
                            onClick={() => loadBots(tokenInput, true)}
                            className="px-2.5 py-1.5 rounded-lg bg-orange-500 text-white text-xs font-semibold hover:bg-orange-600 cursor-pointer disabled:opacity-50 shrink-0"
                        >
                            {loading ? 'กำลังดึง...' : 'ดึงบอท'}
                        </button>

                        <button
                            type="button"
                            onClick={() => setShowTokenBox(false)}
                            className="px-2 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs hover:text-white cursor-pointer shrink-0"
                        >
                            ปิด
                        </button>
                    </div>
                </div>
            )}

            {hasLoaded && !showTokenBox && (
                <div className="space-y-1">
                    <div className="flex items-center gap-1.5">
                        <select
                            value={bots.some((b) => b.id === selectedBotId) ? selectedBotId : ''}
                            onChange={(e) => {
                                if (e.target.value) onSelect(e.target.value);
                            }}
                            aria-label="เลือกบอทจากบัญชี Botnoi"
                            className="min-w-0 flex-1 px-2.5 py-1.5 rounded-lg bg-[#111827] border border-orange-500/40 text-xs text-slate-100 focus:outline-none focus:border-orange-500"
                        >
                            <option value="">-- คลิกเลือกบอทที่มีอยู่ ({bots.length} รายการ) --</option>
                            {bots.map((bot) => (
                                <option key={bot.id} value={bot.id}>
                                    {bot.name} ({bot.id.slice(0, 8)}...)
                                </option>
                            ))}
                        </select>

                        <button
                            type="button"
                            disabled={loading}
                            onClick={() => loadBots(undefined, true)}
                            title="โหลดรายชื่อบอทใหม่"
                            className="p-1.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-300 hover:text-white hover:bg-slate-700 cursor-pointer disabled:opacity-50"
                        >
                            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                        </button>

                        <button
                            type="button"
                            onClick={() => setShowTokenBox(true)}
                            title="สลับใช้ Token บัญชีอื่น"
                            className="p-1.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-300 hover:text-orange-300 cursor-pointer"
                        >
                            <KeyRound className="w-3.5 h-3.5" />
                        </button>

                        {sourceType === 'user_token' && (
                            <button
                                type="button"
                                onClick={handleClearToken}
                                title="ล้าง Token ที่จำไว้ในแท็บนี้"
                                className="p-1.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-400 hover:text-rose-400 cursor-pointer"
                            >
                                <Trash2 className="w-3.5 h-3.5" />
                            </button>
                        )}
                    </div>

                    <div className="text-[10px] text-slate-400">
                        แหล่งข้อมูลปัจจุบัน:{' '}
                        <span className="text-emerald-400 font-medium">
                            {sourceType === 'user_token' ? 'Token บัญชีร้านของคุณ' : 'บัญชีหลักของระบบ'}
                        </span>
                    </div>
                </div>
            )}

            {errorMsg && <p className="text-[11px] text-amber-300">{errorMsg}</p>}
        </div>
    );
}
