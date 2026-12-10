import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Check, Copy, Loader2, Pencil, ShieldCheck, Sparkles, X } from 'lucide-react';
import { type BotFeatures, saveNewProject } from './mockConsoleData';
import { useAuth } from '../context/AuthContext';
import { createProjectApi, generateProjectQuestionsApi } from './consoleApi';
import { BotnoiBotPicker } from './BotnoiBotPicker';
import { getDirectApiOrigin } from './tabs/tabUtils';
import { BOTNOI_PROMPT_LIMIT, buildStoreSystemPrompt, isFemaleGreeting } from './botPrompt';

const MAX_FIELD_LENGTH = 80;

const CATEGORY_PRESETS: Record<string, string[]> = {
  'งานแอร์และเครื่องทำความเย็น': ['ยี่ห้อแอร์', 'ขนาด BTU', 'อาการเสีย', 'ที่อยู่หน้างาน', 'วันนัดหมาย'],
  'อู่ซ่อมรถยนต์และเช็กระยะ': ['รุ่นรถยนต์', 'เลขทะเบียน', 'เลขไมล์', 'อาการผิดปกติ', 'วันนัดเข้าอู่'],
  'ซ่อมมือถือและอุปกรณ์ไอที': ['รุ่นอุปกรณ์', 'อาการเสีย', 'สถานะประกัน', 'เบอร์ติดต่อกลับ', 'วันนัดรับเครื่อง'],
  'ซ่อมโซฟาและเฟอร์นิเจอร์': ['ชนิดเฟอร์นิเจอร์', 'วัสดุหุ้ม', 'จุดที่ชำรุด', 'ที่อยู่รับส่งงาน', 'วันนัดประเมิน'],
};

const API_BODY_TEMPLATE = JSON.stringify(
  {
    customer_name: '<<customer_name>>',
    phone: '<<phone>>',
    info: '<<device>> | <<symptom>> | <<address>>',
    date: '<<appointment_date>>',
  },
  null,
  2
);

export function CreateProjectWizardPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [step, setStep] = useState<1 | 2 | 3>(1);

  const [name, setName] = useState('');
  const [branchName, setBranchName] = useState('');
  const [category, setCategory] = useState('งานแอร์และเครื่องทำความเย็น');
  const [requiredFields, setRequiredFields] = useState<string[]>(
    CATEGORY_PRESETS['งานแอร์และเครื่องทำความเย็น']
  );
  const [newField, setNewField] = useState('');
  const [nameError, setNameError] = useState('');
  const [branchError, setBranchError] = useState('');

  const [botMode, setBotMode] = useState<'LATER' | 'EXISTING'>('LATER');
  const [botnoiBotId, setBotnoiBotId] = useState('');
  const [voiceAgentId, setVoiceAgentId] = useState('');
  const [botConnectionError, setBotConnectionError] = useState('');
  const [greetingMessage, setGreetingMessage] = useState(
    'สวัสดีค่ะ ยินดีให้บริการ แจ้งรายละเอียดอาการเสียและวันนัดหมายได้เลยนะคะ'
  );
  const [features, setFeatures] = useState<BotFeatures>({
    createTicket: true,
    trackStatus: true,
    priceEstimate: true,
    faqAutoReply: true,
    collectCsat: true,
    humanHandover: false,
  });

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [createdResult, setCreatedResult] = useState<{
    projectId: string;
    webhookUrl: string;
    webhookSecret: string;
    systemPrompt: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<'url' | 'secret' | 'prompt' | 'body' | null>(null);
  const [copyError, setCopyError] = useState('');
  const [hasCopiedSecret, setHasCopiedSecret] = useState(false);
  const [confirmSavedSecret, setConfirmSavedSecret] = useState(false);
  const [showBotIdHelp, setShowBotIdHelp] = useState(false);
  const [fieldWarning, setFieldWarning] = useState('');
  const [isGeneratingQuestions, setIsGeneratingQuestions] = useState(false);
  const [aiNotice, setAiNotice] = useState<{ tone: 'ai' | 'fallback' | 'error'; text: string } | null>(null);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editingValue, setEditingValue] = useState('');

  const handleCategoryChange = (newCategory: string) => {
    setCategory(newCategory);
    setAiNotice(null);
    if (CATEGORY_PRESETS[newCategory]) {
      setRequiredFields(CATEGORY_PRESETS[newCategory]);
      setEditingIndex(null);
      setEditingValue('');
    }
  };

  const handleGenerateQuestions = async () => {
    const trimmedCategory = category.trim();
    if (trimmedCategory.length < 2) {
      setAiNotice({
        tone: 'error',
        text: 'กรุณาระบุหมวดหมู่ธุรกิจอย่างน้อย 2 ตัวอักษรเพื่อให้ AI แนะนำคำถาม',
      });
      return;
    }

    setIsGeneratingQuestions(true);
    setAiNotice(null);
    setFieldWarning('');
    setEditingIndex(null);
    setEditingValue('');

    try {
      const result = await generateProjectQuestionsApi({
        category: trimmedCategory,
        storeName: name.trim() || undefined,
        count: 5,
      });

      if (Array.isArray(result.questions) && result.questions.length > 0) {
        setRequiredFields(result.questions);
      }

      if (result.source === 'ai') {
        setAiNotice({
          tone: 'ai',
          text: 'AI สร้างชุดคำถามแนะนำให้แล้ว คุณสามารถคลิกแก้ไข เพิ่ม หรือลบได้ตามต้องการ',
        });
      } else {
        setAiNotice({
          tone: 'fallback',
          text: 'แสดงชุดคำถามแนะนำตั้งต้น (AI ไม่พร้อมใช้งานชั่วคราว) คุณสามารถแก้ไข เพิ่ม หรือลบได้ตามต้องการ',
        });
      }
    } catch (err: unknown) {
      const serverMsg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      setAiNotice({
        tone: 'error',
        text: serverMsg || 'ไม่สามารถเรียก AI สร้างคำถามได้ในขณะนี้ กรุณาลองใหม่หรือแก้ไขคำถามเองด้านล่าง',
      });
    } finally {
      setIsGeneratingQuestions(false);
    }
  };

  const addRequiredField = () => {
    const field = newField.trim();
    if (!field) return;
    if (field.length > MAX_FIELD_LENGTH) { setFieldWarning(`หัวข้อยาวเกิน ${MAX_FIELD_LENGTH} ตัวอักษร`); return; }
    if (requiredFields.some((item) => item.toLowerCase() === field.toLowerCase())) { setFieldWarning('หัวข้อนี้มีอยู่แล้ว'); return; }
    if (requiredFields.length >= 12) { setFieldWarning('เพิ่มหัวข้อได้สูงสุด 12 รายการ'); return; }
    setFieldWarning('');
    setRequiredFields((prev) => [...prev, field]);
    setNewField('');
  };

  const startEditField = (index: number) => {
    setEditingIndex(index);
    setEditingValue(requiredFields[index] ?? '');
    setFieldWarning('');
  };

  const cancelEditField = () => {
    setEditingIndex(null);
    setEditingValue('');
    setFieldWarning('');
  };

  const saveEditField = () => {
    if (editingIndex === null) return;
    const trimmed = editingValue.trim();
    if (!trimmed) {
      setFieldWarning('กรุณากรอกข้อความคำถามก่อนบันทึก');
      return;
    }
    if (trimmed.length > MAX_FIELD_LENGTH) {
      setFieldWarning(`หัวข้อยาวเกิน ${MAX_FIELD_LENGTH} ตัวอักษร`);
      return;
    }
    if (
      requiredFields.some(
        (item, idx) => idx !== editingIndex && item.toLowerCase() === trimmed.toLowerCase()
      )
    ) {
      setFieldWarning('หัวข้อนี้มีอยู่แล้ว');
      return;
    }
    setRequiredFields((prev) => prev.map((item, idx) => (idx === editingIndex ? trimmed : item)));
    setEditingIndex(null);
    setEditingValue('');
    setFieldWarning('');
  };

  const removeRequiredField = (index: number) => {
    setRequiredFields((prev) => prev.filter((_, i) => i !== index));
    if (editingIndex === index) {
      setEditingIndex(null);
      setEditingValue('');
    } else if (editingIndex !== null && index < editingIndex) {
      setEditingIndex(editingIndex - 1);
    }
  };

  const handleProceedToBotSettings = () => {
    const nextNameError = name.trim().length < 2 ? 'กรุณากรอกชื่อร้านอย่างน้อย 2 ตัวอักษร' : '';
    const nextBranchError =
      branchName.trim().length < 2 ? 'กรุณากรอกชื่อสาขาอย่างน้อย 2 ตัวอักษร' : '';
    setNameError(nextNameError);
    setBranchError(nextBranchError);
    if (nextNameError || nextBranchError) return;
    setStep(2);
  };

  const toggleFeature = (key: keyof BotFeatures) => {
    setFeatures((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleCopy = async (text: string, key: 'url' | 'secret' | 'prompt' | 'body') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      if (key === 'secret') setHasCopiedSecret(true);
      setCopyError('');
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      setCopyError('คัดลอกไม่สำเร็จ กรุณาเลือกข้อความแล้วคัดลอกด้วยตนเอง');
    }
  };

  const handleCreateFinish = async () => {
    const finalName = name.trim();
    const finalBranch = branchName.trim();
    const nextNameError = finalName.length < 2 ? 'กรุณากรอกชื่อร้านอย่างน้อย 2 ตัวอักษร' : '';
    const nextBranchError =
      finalBranch.length < 2 ? 'กรุณากรอกชื่อสาขาอย่างน้อย 2 ตัวอักษร' : '';
    setNameError(nextNameError);
    setBranchError(nextBranchError);
    if (nextNameError || nextBranchError) {
      setStep(1);
      return;
    }

    const finalBotId = botMode === 'EXISTING' ? botnoiBotId.trim() || null : null;
    const finalVoiceId = botMode === 'EXISTING' ? voiceAgentId.trim() || null : null;
    if (botMode === 'EXISTING' && !finalBotId && !finalVoiceId) {
      setBotConnectionError('กรุณากรอกรหัส Chatbot ID หรือ Voicebot Agent ID จริง หรือเลือกข้ามไปผูกภายหลัง');
      setStep(2);
      return;
    }

    setIsSubmitting(true);
    setSubmitError(null);

    try {
      const { project, webhookUrl, webhookSecret } = await createProjectApi({
        name: finalName,
        branchName: finalBranch,
        category,
        chatbotConnected: botMode === 'EXISTING' && Boolean(finalBotId),
        botnoiBotId: finalBotId,
        voicebotConnected: botMode === 'EXISTING' && Boolean(finalVoiceId),
        voiceAgentId: finalVoiceId,
        greetingMessage,
        requiredFields,
        features,
      });

      // ซิงก์เข้า local cache ด้วยเพื่อให้ ConsoleLayout เปิดต่อได้ไร้รอยต่อ
      saveNewProject(project, user?.id);
      if (webhookSecret) sessionStorage.setItem(`plasom_webhook_secret_${project.id}`, webhookSecret);

      const fullWebhookUrl = webhookUrl?.startsWith('http')
        ? webhookUrl
        : `${getDirectApiOrigin()}${webhookUrl || `/api/webhooks/${project.id}`}`;

      setCreatedResult({
        projectId: project.id,
        webhookUrl: fullWebhookUrl,
        webhookSecret,
        systemPrompt: buildStoreSystemPrompt({
          storeName: finalName,
          branchName: finalBranch,
          category,
          greetingMessage,
          requiredFields,
        }),
      });
    } catch (err: any) {
      const msg =
        err?.response?.data?.error ||
        err?.message ||
        'ไม่สามารถบันทึกโปรเจกต์ลงฐานข้อมูลได้ กรุณาลองใหม่อีกครั้ง';
      setSubmitError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0b0f19] text-slate-100 font-sans">
      <header className="bg-[#111827] border-b border-slate-800">
        <div className="max-w-4xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="font-bold text-white">สร้างโปรเจกต์ใหม่ (Onboarding Wizard)</div>
          <Link to="/projects" className="text-sm text-slate-400 hover:text-white">
            ยกเลิกและกลับหน้ารวม
          </Link>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-6 py-10">
        <div className="grid grid-cols-3 gap-3 mb-8">
          {[
            { num: 1, label: '1. ข้อมูลธุรกิจและฟิลด์ข้อมูล' },
            { num: 2, label: '2. ตั้งค่าบอท AI และบริการ' },
            { num: 3, label: '3. พร้อมเริ่มใช้งาน' },
          ].map((item) => (
            <div
              key={item.num}
              className={`p-3 rounded-xl border text-center text-xs sm:text-sm font-semibold ${
                step === item.num
                  ? 'bg-orange-500 text-white border-orange-500'
                  : step > item.num
                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                  : 'bg-[#111827] text-slate-500 border-slate-800'
              }`}
            >
              {item.label}
            </div>
          ))}
        </div>

        {step === 1 && (
          <div className="bg-[#111827] p-8 rounded-2xl border border-slate-800 space-y-6">
            <h2 className="text-xl font-bold text-white">ข้อมูลร้านค้าและสิ่งที่ให้บอทเก็บข้อมูล</h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1.5">
                  ชื่อร้าน / ชื่อโปรเจกต์
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (e.target.value.trim().length >= 2) setNameError('');
                  }}
                  placeholder="เช่น ร้านซ่อมมือถือ ไอฟิกซ์"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0b0f19] border border-slate-700 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-orange-500"
                  aria-invalid={Boolean(nameError)}
                />
                {nameError && <p className="text-xs text-rose-400 mt-1.5">{nameError}</p>}
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1.5">
                  ชื่อสาขา
                </label>
                <input
                  type="text"
                  value={branchName}
                  onChange={(e) => {
                    setBranchName(e.target.value);
                    if (e.target.value.trim().length >= 2) setBranchError('');
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0b0f19] border border-slate-700 text-sm text-slate-100 focus:outline-none focus:border-orange-500"
                  aria-invalid={Boolean(branchError)}
                />
                {branchError && <p className="text-xs text-rose-400 mt-1.5">{branchError}</p>}
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-300 mb-1.5">
                หมวดหมู่ธุรกิจ
              </label>
              <input
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="เช่น ร้านซ่อมเครื่องชงกาแฟ"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0b0f19] border border-slate-700 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-orange-500"
              />
              <p className="text-xs text-slate-400 mt-2">
                หมวดยอดนิยม — กดเพื่อเลือกหมวดและเติมชุดคำถามแนะนำ
              </p>
              <div className="flex flex-wrap gap-2 mt-2">
                {Object.keys(CATEGORY_PRESETS).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => handleCategoryChange(cat)}
                    aria-pressed={category === cat}
                    className={`px-3 py-1.5 rounded-full border text-xs cursor-pointer ${
                      category === cat
                        ? 'border-orange-500 text-orange-300 bg-orange-500/10'
                        : 'border-slate-700 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <label className="block text-sm font-medium text-slate-300">
                  หัวข้อข้อมูลเฉพาะทางที่ต้องการให้ AI ถามลูกค้า
                </label>
                <button
                  type="button"
                  onClick={handleGenerateQuestions}
                  disabled={isGeneratingQuestions}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-orange-500/15 border border-orange-500/40 text-xs font-medium text-orange-300 hover:bg-orange-500/25 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  {isGeneratingQuestions ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      กำลังให้ AI สร้างคำถาม...
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5" />
                      ให้ AI แนะนำคำถาม (5 ข้อ)
                    </>
                  )}
                </button>
              </div>
              {aiNotice && (
                <p
                  role="status"
                  className={`text-xs mb-3 px-3 py-2 rounded-xl border ${
                    aiNotice.tone === 'ai'
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                      : aiNotice.tone === 'fallback'
                      ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                      : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                  }`}
                >
                  {aiNotice.text}
                </p>
              )}
              <div className="flex flex-wrap gap-2 mb-3">
                {requiredFields.map((field, index) =>
                  editingIndex === index ? (
                    <span
                      key={`edit-${index}`}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[#0b0f19] border border-orange-500 text-xs"
                    >
                      <input
                        type="text"
                        value={editingValue}
                        maxLength={MAX_FIELD_LENGTH}
                        autoFocus
                        onChange={(e) => setEditingValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            saveEditField();
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            cancelEditField();
                          }
                        }}
                        aria-label="แก้ไขข้อความคำถาม"
                        className="w-48 sm:w-64 bg-transparent text-slate-100 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={saveEditField}
                        aria-label="บันทึกการแก้ไข"
                        className="text-emerald-400 hover:text-emerald-300 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={cancelEditField}
                        aria-label="ยกเลิกการแก้ไข"
                        className="text-slate-400 hover:text-white cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </span>
                  ) : (
                    <span
                      key={`${field}-${index}`}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-orange-500/10 border border-orange-500/30 text-orange-200 text-xs"
                    >
                      <span>{field}</span>
                      <button
                        type="button"
                        onClick={() => startEditField(index)}
                        aria-label={`แก้ไขหัวข้อ ${field}`}
                        title="แก้ไขคำถาม"
                        className="text-orange-200/80 hover:text-white cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeRequiredField(index)}
                        aria-label={`ลบหัวข้อ ${field}`}
                        title="ลบคำถาม"
                        className="text-orange-200 hover:text-white cursor-pointer"
                      >
                        ×
                      </button>
                    </span>
                  )
                )}
                {fieldWarning && <p className="w-full text-xs text-amber-400">{fieldWarning}</p>}
                {requiredFields.length === 0 && (
                  <span className="text-xs text-slate-500">ยังไม่มีหัวข้อคำถาม</span>
                )}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newField}
                  maxLength={MAX_FIELD_LENGTH}
                  onChange={(e) => {
                    setNewField(e.target.value);
                    if (e.target.value.length >= MAX_FIELD_LENGTH) {
                      setFieldWarning(`จำกัด ${MAX_FIELD_LENGTH} ตัวอักษรต่อหัวข้อ`);
                    } else {
                      setFieldWarning('');
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addRequiredField();
                    }
                  }}
                  placeholder="พิมพ์หัวข้อใหม่แล้วกด Enter"
                  className="min-w-0 flex-1 px-3.5 py-2.5 rounded-xl bg-[#0b0f19] border border-slate-700 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-orange-500"
                />
                <button
                  type="button"
                  onClick={addRequiredField}
                  className="px-4 rounded-xl bg-slate-800 text-sm text-slate-100 hover:bg-slate-700 cursor-pointer"
                >
                  เพิ่ม
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRequiredFields(CATEGORY_PRESETS[category] || []);
                    setEditingIndex(null);
                    setEditingValue('');
                    setAiNotice(null);
                  }}
                  className="px-3 rounded-xl border border-slate-700 text-xs text-slate-300 hover:border-slate-500 cursor-pointer"
                >
                  เติมค่าเริ่มต้นตามหมวด
                </button>
              </div>
              {/* ตัวอย่างบทสนทนาแบบ LINE (อัปเดตสดตามชื่อร้าน ข้อความทักทาย และหัวข้อคำถาม) */}
              <div className="mt-4 rounded-2xl border border-slate-800 bg-[#0b0f19] overflow-hidden">
                <div className="px-4 py-2.5 bg-[#06c755]/15 border-b border-slate-800 flex items-center gap-2">
                  <span className="w-7 h-7 rounded-full bg-[#06c755] text-white text-xs font-bold flex items-center justify-center shrink-0">
                    {(name.trim() || 'ร').charAt(0)}
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white truncate">{name.trim() || 'ชื่อร้านของคุณ'}</div>
                    <div className="text-[10px] text-slate-400">ตัวอย่างบทสนทนา AI ของร้านคุณ (Live Preview)</div>
                  </div>
                </div>
                <div className="p-4 space-y-2 text-xs">
                  <div className="flex justify-end">
                    <div className="max-w-[80%] px-3 py-2 rounded-2xl rounded-br-sm bg-[#06c755] text-white">สวัสดีครับ อยากแจ้งซ่อม</div>
                  </div>
                  <div className="flex justify-start">
                    <div className="max-w-[80%] px-3 py-2 rounded-2xl rounded-bl-sm bg-slate-800 text-slate-100 whitespace-pre-line">
                      {greetingMessage.trim() || 'สวัสดีครับ ยินดีให้บริการครับ'}
                    </div>
                  </div>
                  {requiredFields.slice(0, 6).map((f, i) => (
                    <div key={`${f}-${i}`} className="flex justify-start">
                      <div className="max-w-[80%] px-3 py-2 rounded-2xl rounded-bl-sm bg-slate-800 text-slate-100">
                        รบกวนแจ้ง{f}ด้วยนะ{isFemaleGreeting(greetingMessage) ? 'คะ' : 'ครับ'}
                      </div>
                    </div>
                  ))}
                  {requiredFields.length > 6 && (
                    <div className="text-[10px] text-slate-500 pl-1">…และอีก {requiredFields.length - 6} คำถาม</div>
                  )}
                  {requiredFields.length === 0 && (
                    <div className="text-[10px] text-slate-500 pl-1">เพิ่มหัวข้อคำถามด้านบน เพื่อดูว่าบอทจะถามลูกค้าอย่างไร</div>
                  )}
                </div>
              </div>
              <p className="text-xs text-slate-400 mt-1.5">
                ข้อมูลส่วนนี้จะถูกเก็บแบบยืดหยุ่น (JSON / Free Text) ทำให้รองรับงานซ่อมได้ทุกประเภทโดยไม่ต้องแก้ฐานข้อมูล
              </p>
            </div>

            <div className="pt-4 flex justify-end">
              <button
                type="button"
                onClick={handleProceedToBotSettings}
                className="px-6 py-2.5 rounded-xl bg-orange-500 text-white text-sm font-semibold hover:bg-orange-600 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                ถัดไป: ตั้งค่าบอท AI
              </button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="bg-[#111827] p-8 rounded-2xl border border-slate-800 space-y-6">
            <h2 className="text-xl font-bold text-white">เชื่อมต่อ Chatbot / Voicebot และเปิดฟีเจอร์</h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  setBotMode('EXISTING');
                  setBotConnectionError('');
                }}
                className={`p-4 rounded-xl border text-left cursor-pointer ${
                  botMode === 'EXISTING'
                    ? 'border-orange-500 bg-orange-500/10'
                    : 'border-slate-700 bg-[#0b0f19]'
                }`}
              >
                <div className="font-semibold text-sm text-white">ผูกรหัสบอทจริงตอนนี้</div>
                <div className="text-xs text-slate-400 mt-1">
                  นำรหัสจากแพลตฟอร์ม Botnoi มาผูกเข้ากับโปรเจกต์นี้
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  setBotMode('LATER');
                  setBotConnectionError('');
                }}
                className={`p-4 rounded-xl border text-left cursor-pointer ${
                  botMode === 'LATER'
                    ? 'border-orange-500 bg-orange-500/10'
                    : 'border-slate-700 bg-[#0b0f19]'
                }`}
              >
                <div className="font-semibold text-sm text-white">ข้ามไปผูกบอทภายหลัง</div>
                <div className="text-xs text-slate-400 mt-1">
                  บันทึกโดยไม่สร้างรหัสบอทปลอม สามารถเพิ่มรหัสจริงภายหลังได้
                </div>
              </button>
            </div>

            {botMode === 'EXISTING' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl bg-[#0b0f19] border border-slate-800">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    รหัส Chatbot ID
                  </label>
                  <button type="button" onClick={() => setShowBotIdHelp(v => !v)} className="mb-2 text-xs text-sky-300 underline">ดูวิธีหารหัส Chatbot ID ใน 10 วินาที</button>
                  {showBotIdHelp && <p className="mb-3 text-xs text-slate-300">1. เปิดบอทใน console.botnoi.ai  2. ดู URL หลัง /bot/ หรือวาง URL ทั้งหมดในช่องนี้  3. ระบบจะแยก Chatbot ID ให้อัตโนมัติ หรือเลือกจาก Botnoi Bot Picker</p>}
                  <BotnoiBotPicker
                    selectedBotId={botnoiBotId}
                    onSelect={(id) => {
                      setBotnoiBotId(id);
                      setBotConnectionError('');
                    }}
                  />
                  <input
                    type="text"
                    value={botnoiBotId}
                    onChange={(e) => {
                      const raw = e.target.value;
                      // ตัดรหัสเฉพาะตอนวางลิงก์เว็บ ถ้าพิมพ์รหัสเอง (เช่น bot_abc123) ให้คงไว้ตามที่พิมพ์
                      const isUrl = /:\/\/|botnoi\./i.test(raw);
                      const match = isUrl
                        ? raw.match(/[?&](?:botnoiBotId|botId|chatbotId|id)=([A-Za-z0-9_-]+)/i) || raw.match(/\/(?:bot|chatbot)\/([A-Za-z0-9_-]+)/i)
                        : null;
                      setBotnoiBotId(match ? match[1] : raw);
                      if (raw.trim() || voiceAgentId.trim()) setBotConnectionError('');
                    }}
                    placeholder="[ใส่รหัส Chatbot ID หรือ URL]"
                    className="w-full px-3 py-2 rounded-lg bg-[#111827] border border-slate-700 text-sm text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    รหัส Voicebot Agent ID
                  </label>
                  <input
                    type="text"
                    value={voiceAgentId}
                    onChange={(e) => {
                      setVoiceAgentId(e.target.value);
                      if (e.target.value.trim() || botnoiBotId.trim()) setBotConnectionError('');
                    }}
                    placeholder="[ใส่รหัส Voice Agent ID]"
                    className="w-full px-3 py-2 rounded-lg bg-[#111827] border border-slate-700 text-sm text-slate-100"
                  />
                </div>
              </div>
            )}
            {botConnectionError && (
              <p className="text-xs text-rose-400">{botConnectionError}</p>
            )}

            <div>
              <label className="block text-sm font-medium text-slate-300 mb-1.5">
                ข้อความทักทายเริ่มต้นของบอท
              </label>
              <input
                type="text"
                value={greetingMessage}
                onChange={(e) => setGreetingMessage(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0b0f19] border border-slate-700 text-sm text-slate-100"
              />
            </div>

            <div>
              <div className="text-sm font-medium text-slate-300 mb-3">
                สวิตช์เปิด-ปิดความสามารถของ AI ประจำร้าน
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  { key: 'createTicket', label: 'รับแจ้งซ่อมและเปิด Ticket อัตโนมัติ' },
                  { key: 'trackStatus', label: 'ตอบสถานะงานซ่อมตามรหัสใบงาน' },
                  { key: 'priceEstimate', label: 'แจ้งราคาประเมินเบื้องต้น' },
                  { key: 'faqAutoReply', label: 'ตอบคำถามพบบ่อยของร้าน (FAQ)' },
                  { key: 'collectCsat', label: 'เก็บคะแนนความพึงพอใจหลังจบงาน' },
                  { key: 'humanHandover', label: 'ส่งต่อให้แอดมินร้านเมื่อเคสซับซ้อน' },
                ].map((item) => {
                  const k = item.key as keyof BotFeatures;
                  const enabled = features[k];
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => toggleFeature(k)}
                      className="flex items-center justify-between p-3.5 rounded-xl bg-[#0b0f19] border border-slate-800 hover:border-slate-600 text-left cursor-pointer"
                    >
                      <span className="text-sm text-slate-200 font-medium">{item.label}</span>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                          enabled
                            ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                            : 'bg-slate-800 text-slate-500'
                        }`}
                      >
                        {enabled ? 'เปิด' : 'ปิด'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-4 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="px-4 py-2 text-sm text-slate-400 hover:text-white cursor-pointer"
              >
                ย้อนกลับ
              </button>
              <button
                type="button"
                onClick={() => setStep(3)}
                className="px-6 py-2.5 rounded-xl bg-orange-500 text-white text-sm font-semibold hover:bg-orange-600 cursor-pointer"
              >
                ถัดไป: ตรวจสอบและเริ่มใช้งาน
              </button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="bg-[#111827] p-8 rounded-2xl border border-slate-800 space-y-6">
            {!createdResult ? (
              <>
                <h2 className="text-xl font-bold text-white">พร้อมเปิดใช้งานโปรเจกต์ของคุณแล้ว!</h2>
                <p className="text-sm text-slate-400">
                  เมื่อกดยืนยัน ระบบจะบันทึกโปรเจกต์ลงฐานข้อมูลจริงและสร้าง Webhook URL พร้อม Secret ประจำร้านสำหรับเชื่อมต่อกับ Botnoi ทันที
                </p>

                <div className="p-4 rounded-xl bg-[#0b0f19] border border-slate-800 space-y-2 text-sm">
                  <div>
                    <span className="font-semibold text-slate-300">ชื่อโปรเจกต์: </span>
                    <span className="text-white">
                      {name.trim()} ({branchName.trim()})
                    </span>
                  </div>
                  <div>
                    <span className="font-semibold text-slate-300">หมวดหมู่: </span>
                    <span className="text-white">{category}</span>
                  </div>
                  <div>
                    <span className="font-semibold text-slate-300">รูปแบบ Webhook ประจำร้าน: </span>
                    <span className="text-orange-400 font-mono text-xs">
                      {getDirectApiOrigin()}/api/webhooks/[projectId]
                    </span>
                  </div>
                </div>

                {submitError && (
                  <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                    {submitError}
                  </div>
                )}

                <div className="pt-4 flex items-center justify-between">
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => setStep(2)}
                    className="px-4 py-2 text-sm text-slate-400 hover:text-white cursor-pointer disabled:opacity-50"
                  >
                    ย้อนกลับ
                  </button>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={handleCreateFinish}
                    className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-orange-500 text-white text-sm font-semibold hover:bg-orange-600 cursor-pointer disabled:opacity-60"
                  >
                    {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{isSubmitting ? 'กำลังสร้างโปรเจกต์...' : 'ยืนยันสร้างโปรเจกต์จริง'}</span>
                  </button>
                </div>
              </>
            ) : (
              <div className="space-y-6">
                <div className="flex items-center gap-3 text-emerald-400">
                  <ShieldCheck className="w-7 h-7 shrink-0" />
                  <div>
                    <h2 className="text-xl font-bold text-white">สร้างโปรเจกต์ลงฐานข้อมูลสำเร็จ!</h2>
                    <p className="text-xs text-slate-400 mt-0.5">
                      คัดลอกข้อมูล Webhook และแม่แบบ Prompt ด้านล่างไปตั้งค่าใน Botnoi Studio
                    </p>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-[#0b0f19] border border-slate-800 space-y-4 text-xs">
                  <div>
                    <div className="text-slate-400 mb-1 font-medium">Webhook URL (รับใบงานแจ้งซ่อม):</div>
                    <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[#111827] border border-slate-800 font-mono text-orange-300 break-all">
                      <span>{createdResult.webhookUrl}</span>
                      <button
                        type="button"
                        onClick={() => handleCopy(createdResult.webhookUrl, 'url')}
                        className="px-2.5 py-1 rounded-md bg-slate-800 text-slate-200 hover:bg-slate-700 shrink-0 inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedKey === 'url' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedKey === 'url' ? 'คัดลอกแล้ว' : 'คัดลอก'}</span>
                      </button>
                    </div>
                  </div>

                  {createdResult.webhookSecret && (
                    <div>
                      <div className="text-slate-400 mb-1 font-medium">
                        Header <code className="text-amber-300">x-webhook-secret</code> (บันทึกเก็บไว้ก่อนปิดหน้านี้):
                      </div>
                      <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[#111827] border border-slate-800 font-mono text-emerald-300 break-all">
                        <span>{createdResult.webhookSecret}</span>
                        <button
                          type="button"
                          onClick={() => handleCopy(createdResult.webhookSecret, 'secret')}
                          className="px-2.5 py-1 rounded-md bg-slate-800 text-slate-200 hover:bg-slate-700 shrink-0 inline-flex items-center gap-1 cursor-pointer"
                        >
                          {copiedKey === 'secret' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                          <span>{copiedKey === 'secret' ? 'คัดลอกแล้ว' : 'คัดลอก'}</span>
                        </button>
                      </div>
                    </div>
                  )}

                  <div>
                    <div className="text-slate-400 mb-1 font-medium">แม่แบบ System Prompt ประจำร้าน:</div>
                    <textarea
                      readOnly
                      rows={9}
                      value={createdResult.systemPrompt}
                      className="w-full p-3 rounded-lg bg-[#111827] border border-slate-800 font-mono text-slate-200 leading-relaxed resize-y"
                    />
                    {/* Botnoi รับคำสั่ง AI Agent ได้สูงสุด 5,000 ตัวอักษร */}
                    <p className={`mt-1 text-xs ${createdResult.systemPrompt.length > BOTNOI_PROMPT_LIMIT ? 'text-rose-400' : 'text-slate-500'}`}>
                      {createdResult.systemPrompt.length.toLocaleString()} / 5,000 ตัวอักษร
                      {createdResult.systemPrompt.length > BOTNOI_PROMPT_LIMIT &&
                        ' — ยาวเกินที่ Botnoi รับได้ กรุณาลดหัวข้อคำถามหรือข้อความทักทายให้สั้นลง'}
                    </p>
                    <button
                      type="button"
                      onClick={() => handleCopy(createdResult.systemPrompt, 'prompt')}
                      className="mt-2 px-3 py-1.5 rounded-md bg-slate-800 text-slate-200 hover:bg-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {copiedKey === 'prompt' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedKey === 'prompt' ? 'คัดลอกแม่แบบแล้ว' : 'คัดลอกแม่แบบ Prompt'}
                    </button>
                    {copyError && <p className="text-xs text-rose-400 mt-2">{copyError}</p>}
                  </div>

                  <div>
                    <div className="text-slate-400 mb-1 font-medium">
                      รูปแบบ JSON Body ใน API_createRepairTicket (บน Botnoi Studio):
                    </div>
                    <pre className="w-full p-3 rounded-lg bg-[#111827] border border-slate-800 font-mono text-amber-200 overflow-x-auto">
                      {API_BODY_TEMPLATE}
                    </pre>
                    <button
                      type="button"
                      onClick={() => handleCopy(API_BODY_TEMPLATE, 'body')}
                      className="mt-2 px-3 py-1.5 rounded-md bg-slate-800 text-slate-200 hover:bg-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {copiedKey === 'body' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedKey === 'body' ? 'คัดลอก JSON แล้ว' : 'คัดลอก JSON Body'}</span>
                    </button>
                  </div>
                </div>

                <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 space-y-3">
                  <p className="text-sm font-semibold text-amber-200">สำคัญ: Webhook Secret แสดงเพียงครั้งเดียวเพื่อความปลอดภัย</p>
                  <p className="text-xs text-amber-100/80">Secret ใช้ยืนยันคำขอจาก Botnoi กรุณาเก็บไว้ในที่ปลอดภัย</p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => handleCopy(createdResult.webhookSecret, 'secret')} className="px-3 py-2 rounded-lg bg-slate-800 text-xs text-white">คัดลอก Secret</button>
                    <button type="button" onClick={() => { const content = ["ร้าน: "+name,"สาขา: "+branchName,"Project ID: "+createdResult.projectId,"Chatbot ID: "+botnoiBotId,"Webhook URL: "+createdResult.webhookUrl,"Webhook Secret: "+createdResult.webhookSecret,"Header: x-webhook-secret","API_BODY_TEMPLATE:",API_BODY_TEMPLATE,"SYSTEM PROMPT:",createdResult.systemPrompt].join("\n\n"); const blob=new Blob([content],{type:"text/plain;charset=utf-8"}); const url=URL.createObjectURL(blob); const a=document.createElement("a"); a.href=url; a.download="plasom-bot-setup-"+createdResult.projectId+".txt"; a.click(); URL.revokeObjectURL(url); setHasCopiedSecret(true); }} className="px-3 py-2 rounded-lg bg-slate-800 text-xs text-white">ดาวน์โหลดชุดตั้งค่าบอท (.txt)</button>
                    <button type="button" onClick={() => handleCopy(["ร้าน: "+name,"สาขา: "+branchName,"Project ID: "+createdResult.projectId,"Chatbot ID: "+botnoiBotId,"Webhook URL: "+createdResult.webhookUrl,"Webhook Secret: "+createdResult.webhookSecret,"API_BODY_TEMPLATE:",API_BODY_TEMPLATE,"SYSTEM PROMPT:",createdResult.systemPrompt].join("\n\n"),"prompt")} className="px-3 py-2 rounded-lg bg-slate-800 text-xs text-white">คัดลอกชุดตั้งค่าทั้งหมดในคลิกเดียว</button>
                  </div>
                  <label className="flex items-start gap-2 text-xs text-slate-200"><input type="checkbox" checked={confirmSavedSecret} onChange={(e) => setConfirmSavedSecret(e.target.checked)} className="mt-0.5"/>ฉันได้คัดลอกและเก็บรหัสลับ x-webhook-secret ไว้ในที่ปลอดภัยเรียบร้อยแล้ว</label>
                  {!confirmSavedSecret && <p className="text-xs text-rose-300">{hasCopiedSecret ? 'คัดลอกแล้ว ติ๊กช่องด้านบนเพื่อยืนยันก่อนเข้าสู่ Dashboard' : 'กรุณาคัดลอกหรือดาวน์โหลด Secret แล้วติ๊กช่องด้านบนก่อนเข้าสู่ Dashboard'}</p>}
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => navigate(`/projects/${createdResult.projectId}`)}
                    disabled={!confirmSavedSecret}
                    className="w-full sm:w-auto px-8 py-3.5 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 text-white text-base font-bold shadow-lg shadow-orange-500/30 transition-all hover:-translate-y-0.5 hover:shadow-orange-500/50 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:shadow-none disabled:hover:translate-y-0"
                  >
                    เข้าสู่ Dashboard ของร้านนี้ →
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
