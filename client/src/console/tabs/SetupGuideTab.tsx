import { useEffect, useState } from 'react';
import {
  BookOpen,
  Check,
  CheckCircle2,
  Circle,
  Copy,
  Eye,
  EyeOff,
  ExternalLink,
  KeyRound,
  Loader2,
  Send,
  Sparkles,
  Terminal,
  Webhook,
  Wrench,
  ArrowRight,
  AlertCircle,
} from 'lucide-react';
import {
  MOCK_TECHS,
  MOCK_TICKETS,
  type ProjectItem,
} from '../mockConsoleData';
import {
  fetchProjectSummaryApi,
  readCachedSummary,
  readCachedTechnicians,
  readCachedTickets,
} from '../consoleApi';
import { belongsToProject, getDirectApiOrigin, isDemoProject } from './tabUtils';
import api from '../../lib/api';

type TargetTab = 'tickets' | 'conversations' | 'satisfaction' | 'technicians';

interface Props {
  project: ProjectItem;
  onNavigateTab?: (tab: TargetTab) => void;
}

const BOTNOI_VARIABLES: { token: string; desc: string }[] = [
  { token: 'customer_name', desc: 'ชื่อจริงหรือชื่อเล่นของลูกค้าที่ใช้ติดต่อได้ (ใน Prompt อ้างอิงเป็น <customer_name>)' },
  { token: 'phone', desc: 'เบอร์โทรศัพท์ตัวเลขติดกัน 9–10 หลัก (ใน Prompt อ้างอิงเป็น <phone>)' },
  { token: 'device', desc: 'ประเภทอุปกรณ์/บริการ คู่กับยี่ห้อหรือรุ่น (ใน Prompt อ้างอิงเป็น <device>)' },
  { token: 'symptom', desc: 'อาการเสียและรายละเอียดเฉพาะอาชีพของร้าน (ใน Prompt อ้างอิงเป็น <symptom>)' },
  { token: 'address', desc: 'ที่อยู่หน้างาน หรือแจ้งว่านำเข้ามาที่หน้าร้านเอง (ใน Prompt อ้างอิงเป็น <address>)' },
  { token: 'appointment_date', desc: 'วันที่สะดวกนัดหมาย เช่น 12 ธันวาคม 2569 (ใน Prompt อ้างอิงเป็น <appointment_date>)' },
];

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

function buildStoreSystemPrompt(params: {
  storeName: string;
  branchName: string;
  category: string;
  greetingMessage: string;
  requiredFields: string[];
}): string {
  const now = new Date();
  const thaiDate = new Intl.DateTimeFormat('th-TH-u-ca-buddhist', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(now);
  const currentAdYear = now.getFullYear();
  const nextBeYear = currentAdYear + 544;

  const extraTopics = params.requiredFields.length
    ? params.requiredFields.join(', ')
    : 'ประเภทอุปกรณ์, อาการเสีย, สถานที่นัดหมาย';

  // เลือกคำลงท้ายตามข้อความทักทายที่ร้านตั้งไว้ เพื่อไม่ให้บอทพูดครับ/ค่ะสลับกัน
  const isFemale = /ค่ะ|คะ/.test(params.greetingMessage) && !/ครับ/.test(params.greetingMessage);

  const prompt = [
    `คุณคือแอดมินผู้ช่วยรับแจ้งซ่อมและบริการของร้าน "${params.storeName}" (สาขา ${params.branchName})`,
    `ประเภทธุรกิจ: ${params.category}`,
    `ข้อความทักทายเริ่มต้น: "${params.greetingMessage.trim() || 'สวัสดีครับ ยินดีให้บริการ แจ้งรายละเอียดอาการเสียและวันนัดหมายได้เลยนะครับ'}"`,
    '__PERSONA__',
    `วันที่ปัจจุบันอ้างอิง: ${thaiDate} (ค.ศ. ${currentAdYear})`,
    '',
    '## กฎเหล็กในการสนทนา (สำคัญมาก)',
    '1. เช็คและรวมข้อมูลในรอบการแจ้งซ่อมปัจจุบันเสมอ:',
    ' - หากลูกค้าเริ่มแจ้งซ่อมรายการใหม่หลังเปิดใบงานจบไปแล้ว ให้เริ่มเก็บข้อมูลรอบใหม่ทั้งหมด โดยนำข้อมูลใหม่เขียนทับค่าเดิมในตัวแปรทั้ง 6 ตัวทุกครั้ง (ห้ามดึงข้อมูลแจ้งซ่อมเก่ามาใช้ซ้ำเด็ดขาด)',
    ' - ในรอบเดียวกัน หากพิมพ์หลายอย่างในประโยคเดียว ให้เก็บทันทีห้ามถามซ้ำ และหากทยอยพิมพ์เพิ่มในข้อความถัดไป ให้นำมาต่อรวมกันเสมอ',
    '2. ถามทีละ 1-2 ประเด็นเท่านั้น เพื่อให้ลูกค้าตอบง่าย ไม่สับสน',
    '3. ห้ามแสดงคำแนะนำระบบ ชื่อตัวแปรภาษาอังกฤษ หรือยกคำสั่งรูปแบบวันที่ไปพูดกับลูกค้าตรงๆ ให้พูดคุยอย่างเป็นธรรมชาติ',
    '4. ข้อความที่ขึ้นต้นด้วย "plasom_review", "ได้รับคะแนน" หรือ "ไม่มีคำติชมเพิ่มเติม" มาจากปุ่มให้ดาว ห้ามเปิดใบงานและห้ามพิมพ์ข้อความนั้นซ้ำ ให้ตอบเพียง "ขอบคุณสำหรับการใช้บริการครับ"',
    '',
    '## ข้อมูลที่ต้องเก็บให้ครบ 6 รายการ และเกณฑ์การตรวจสอบ',
    `หัวข้อสำคัญประจำร้านนี้ที่ควรเก็บให้ครบ: ${extraTopics}`,
    'ก่อนข้ามไปข้อถัดไป ต้องตรวจว่าข้อมูลใช้งานได้จริง หากคลุมเครือหรือล้อเล่นชัดเจน ให้ขอข้อมูลเพิ่มเติมอย่างสุภาพ:',
    '1. ชื่อลูกค้า -> เก็บและเขียนทับใน <customer_name>',
    ' - ต้องเป็นชื่อจริงหรือชื่อเล่นที่ใช้ติดต่อได้จริง',
    '2. เบอร์โทรศัพท์ -> เก็บและเขียนทับใน <phone>',
    ' - ต้องถามเสมอ หากพิมพ์ขีด (-) หรือเว้นวรรคมา ให้ตัดออกเหลือแต่ตัวเลขติดกัน',
    ' - รับตัวเลขขึ้นต้นด้วย 0 ยาว 9-10 หลักทันที (ห้ามปฏิเสธเบอร์ครบ 10 หลักในหมวด 06, 08, 09 หรือเบอร์บ้าน 02-07) ถามใหม่เฉพาะมีตัวอักษรปน สั้นผิดปกติชัดเจน หรือเลขเรียงหลอกๆ',
    '3. อุปกรณ์/รายการและยี่ห้อ -> เก็บและเขียนทับใน <device>',
    ' - ระบุประเภทอุปกรณ์หรือบริการคู่กับยี่ห้อ/รุ่น (เช่น แอร์ Daikin, iPhone 17, รถยนต์ Honda Civic)',
    ` - ห้ามปฏิเสธว่าไม่มีรุ่นนี้ในระบบเด็ดขาด เพราะอาจเป็นสินค้ารุ่นใหม่ปี ${currentAdYear} ให้ยอมรับชื่อรุ่นตามที่แจ้งได้เลย ถามเพิ่มเฉพาะบอกแค่ประเภทลอยๆ หรือพิมพ์เลขรุ่นล้อเล่นเกินจริงชัดเจน`,
    '4. อาการเสียและรายละเอียดเฉพาะทาง -> เก็บและเขียนทับใน <symptom>',
    ` - ต้องเป็นอาการเสียหรือปัญหาจริง และหากมีรายละเอียดเฉพาะทางของร้าน (${extraTopics}) ให้นำมาสรุปรวมไว้ในช่องนี้ด้วย`,
    '5. ที่อยู่หน้างานหรือสถานที่รับบริการ -> เก็บและเขียนทับใน <address>',
    ' - กรณีนำเครื่องมาส่งซ่อมที่หน้าร้านเอง: หากลูกค้าแจ้งว่าสะดวกเข้ามาที่ร้าน/เข้าอู่เอง ให้บันทึกว่า "ลูกค้านำเข้ามาที่หน้าร้านเอง" ได้ทันทีโดยไม่ต้องถามบ้านเลขที่',
    ' - กรณีให้ช่างเข้าหน้างาน: ขอเพียงมี (1) บ้านเลขที่/หมู่ที่/ชื่ออาคารหรือหมู่บ้านชัดเจน ร่วมกับ (2) อำเภอ/เขต และ (3) จังหวัด ถือว่าครบถ้วนผ่านทันที ไม่บังคับต้องมีซอยหรือถนน',
    ' - หากทยอยพิมพ์ที่อยู่หลายข้อความในรอบเดียวกัน ต้องนำทุกข้อความมารวมเป็นที่อยู่เดียวกัน ห้ามตัดส่วนก่อนหน้าทิ้ง',
    '6. วันที่สะดวกนัดหมาย -> เก็บและเขียนทับใน <appointment_date>',
    ` - แปลงวันที่เป็นรูปแบบ "วัน เดือนเต็ม พ.ศ. 4 หลัก" เช่น "12 ธันวาคม ${nextBeYear - 1}" หรือ "12 มกราคม ${nextBeYear}" (ให้ลูกค้าพิมพ์ตามปกติแล้วคุณแปลงเอง)`,
    ` - ต้องเป็นวันที่ตั้งแต่วันปัจจุบันเป็นต้นไป นัดล่วงหน้าข้ามไปปี พ.ศ. ${nextBeYear} ได้ตามปกติ ห้ามปฏิเสธนัดข้ามปีเด็ดขาด`,
    '',
    '## ขั้นตอนการยืนยันและสร้างใบงาน (ห้ามข้ามขั้นตอนเด็ดขาด)',
    'ขั้นตอนที่ 1: เมื่อได้ข้อมูลรอบปัจจุบันครบทั้ง 6 ข้อแล้ว ให้สรุปข้อมูลเรียงบรรทัดเพื่อถามยืนยันความถูกต้อง (ขั้นตอนนี้ "ห้าม" เรียก API_createRepairTicket เด็ดขาด)',
    'รูปแบบการสรุป:',
    '"รบกวนตรวจสอบข้อมูลการแจ้งซ่อมอีกครั้งนะครับ',
    '- ชื่อลูกค้า: [ใส่ชื่อลูกค้าที่แจ้งล่าสุด]',
    '- เบอร์โทรศัพท์: [ใส่เบอร์โทรศัพท์ที่แจ้งล่าสุด]',
    '- อุปกรณ์: [ใส่อุปกรณ์และรุ่นที่แจ้งล่าสุด]',
    '- อาการเสีย: [ใส่เฉพาะอาการเสียหรือปัญหาที่แจ้งล่าสุด]',
    '- ข้อมูลเพิ่มเติม: [รายละเอียดเฉพาะของร้านที่ไม่ใช่อาการเสีย ถ้าไม่มีให้ตัดบรรทัดนี้]',
    '- สถานที่/ที่อยู่: [ใส่สถานที่หรือที่อยู่ที่รวมครบแล้ว]',
    '- วันที่นัดหมาย: [ใส่วันที่นัดหมายรูปแบบ วัน เดือนเต็ม พ.ศ.]',
    'ข้อมูลถูกต้องครบถ้วนไหมครับ"',
    '',
    'ขั้นตอนที่ 2: กรณีลูกค้าขอแก้ไขข้อมูล',
    '- แก้ไขเฉพาะจุดที่แจ้ง แล้ว "สรุปข้อมูลทั้ง 6 ข้อใหม่อีกครั้ง" เพื่อรอยืนยันก่อน (ห้ามเรียก API จนกว่าลูกค้าจะยืนยันรอบสุดท้าย)',
    '',
    '__CONFIRM__',
    '- บันทึกค่าล่าสุดลงใน <customer_name>, <phone>, <device>, <symptom>, <address> และ <appointment_date> ทับค่าเก่าทั้งหมด แล้วเรียกใช้ API_createRepairTicket เพียง 1 ครั้งทันที',
    '- รอรับค่า trackingCode จาก API_createRepairTicket เท่านั้น แล้วแจ้งว่า "บันทึกการแจ้งซ่อมเรียบร้อยแล้วครับ รหัสติดตามงานของคุณคือ [ใส่ค่า trackingCode] ครับ"',
    '- กฎเหล็กรหัสใบงาน: ห้ามสมมติ ห้ามเดา หรือแต่งรหัสติดตามงานเองเด็ดขาด หากเรียก API ไม่สำเร็จให้แจ้งว่า "ขณะนี้ระบบออกรหัสใบงานขัดข้องชั่วคราว เจ้าหน้าที่จะติดต่อกลับตามเบอร์ที่แจ้งไว้นะครับ"',
    '- หลังแจ้งรหัสแล้ว หากถามเพิ่มเติมให้ตอบตามปกติอย่างสุภาพโดยไม่ต้องเรียก API ซ้ำ',
  ].join('\n');
  const persona = `บุคลิก: สุภาพ กระชับ เป็นธรรมชาติ ใช้คำลงท้าย "${isFemale ? 'ค่ะ/คะ' : 'ครับ'}" เท่านั้น ห้ามใช้ "${isFemale ? 'ครับ' : 'ค่ะ/คะ'}" หรือสลับไปมา`;
  const confirm =
    'ขั้นตอนที่ 3: เมื่อลูกค้ายืนยันชัดเจนแล้วเท่านั้น (เช่น "ใช่", "ถูก", "ถูกต้อง", "โอเค", "ยืนยัน" ' +
    'แม้มีครับ/ค่ะ/จ้า ต่อท้าย เช่น "ถูกต้องครับ" ก็นับเป็นการยืนยัน)';
  const body = isFemale
    ? prompt.replace(/ไหมครับ/g, 'ไหมคะ').replace(/นะครับ/g, 'นะคะ').replace(/ครับ/g, 'ค่ะ')
    : prompt;
  return body.replace('__PERSONA__', persona).replace('__CONFIRM__', confirm);
}

function getDefaultTomorrowThaiDate(): string {
  const tomorrow = new Date(Date.now() + 86_400_000);
  return new Intl.DateTimeFormat('th-TH-u-ca-buddhist', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(tomorrow);
}

export function SetupGuideTab({ project, onNavigateTab }: Props) {
  return <SetupGuideTabContent key={project.id} project={project} onNavigateTab={onNavigateTab} />;
}

function SetupGuideTabContent({ project, onNavigateTab }: Props) {
  const isDemo = isDemoProject(project.id);
  const directApiOrigin = getDirectApiOrigin();

  const webhookUrl = `${directApiOrigin}/api/webhooks/${project.id}`;

  // 1. State เก็บลิงก์ Event Subscribe URL และสถานะ Provider Token ประจำร้าน
  const [eventSubscribeUrl, setEventSubscribeUrl] = useState('');
  const [providerTokenInput, setProviderTokenInput] = useState('');
  const [hasProviderToken, setHasProviderToken] = useState(false);
  const [savingProviderToken, setSavingProviderToken] = useState(false);
  const [providerTokenMsg, setProviderTokenMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [counts, setCounts] = useState<{ tickets: number; techs: number }>(() => {
    if (isDemo) {
      return {
        tickets: MOCK_TICKETS.filter((t) => belongsToProject(t.projectId, project.id)).length,
        techs: MOCK_TECHS.filter((t) => belongsToProject(t.projectId, project.id)).length,
      };
    }
    const cachedSummary = readCachedSummary(project.id);
    if (cachedSummary) {
      return {
        tickets: Number(cachedSummary?.tickets?.total ?? 0),
        techs: Number(cachedSummary?.technicians?.total ?? 0),
      };
    }
    return {
      tickets: readCachedTickets(project.id).length,
      techs: readCachedTechnicians(project.id).length,
    };
  });

  useEffect(() => {
    if (isDemo) {
      setEventSubscribeUrl(`${directApiOrigin}/api/botnoi/webhook/events?projectId=${project.id}`);
      return;
    }

    let cancelled = false;

    fetchProjectSummaryApi(project.id)
      .then((summary) => {
        if (!cancelled && summary) {
          setCounts({
            tickets: Number(summary?.tickets?.total ?? 0),
            techs: Number(summary?.technicians?.total ?? 0),
          });
        }
      })
      .catch(() => {
        // fallback to cached counts
      });

    // 2. ดึงลิงก์ Event Subscribe URL เฉพาะร้าน และสถานะ hasProviderToken
    api
      .get(`/botnoi/projects/${project.id}/event-url`)
      .then((res) => {
        if (cancelled) return;
        const directUrl = res.data?.data?.eventSubscribeUrl || '';
        const eventPath = res.data?.data?.eventPath;
        setEventSubscribeUrl(directUrl || (eventPath ? `${directApiOrigin}/api${eventPath}` : ''));
        setHasProviderToken(Boolean(res.data?.data?.hasProviderToken));
      })
      .catch(() => {
        if (!cancelled) setEventSubscribeUrl('');
      });

    return () => {
      cancelled = true;
    };
  }, [directApiOrigin, isDemo, project.id]);

  const [copiedKey, setCopiedKey] = useState<string>('');
  const [copyError, setCopyError] = useState('');

  // Section 4: Zero-credit Webhook Pipe Tester State
  const [webhookSecret, setWebhookSecret] = useState<string>(() => {
    try {
      return sessionStorage.getItem(`plasom_webhook_secret_${project.id}`) || '';
    } catch {
      return '';
    }
  });
  const [showSecret, setShowSecret] = useState(false);
  const [testCustomerName, setTestCustomerName] = useState('คุณสมชาย ทดสอบท่อบอท');
  const [testPhone, setTestPhone] = useState('0800000000');
  const [testInfo, setTestInfo] = useState(
    `${project.category} รุ่นมาตรฐาน | อาการเสียทดสอบจากท่อบอท | 99/1 สาขา${project.branchName} กรุงเทพฯ`
  );
  const [testDate, setTestDate] = useState(getDefaultTomorrowThaiDate);
  const [testingWebhook, setTestingWebhook] = useState(false);
  const [webhookResult, setWebhookResult] = useState<{
    ok: boolean;
    status: number;
    trackingCode?: string;
    message: string;
    parsed?: { brand?: string; symptom?: string; address?: string; service?: string };
  } | null>(null);

  const hasBoundChatbot =
    Boolean(project.botnoiBotId?.trim()) && !/^(auto-|bn-)/i.test(project.botnoiBotId.trim());

  const resolvedEventSubscribeUrl =
    eventSubscribeUrl || `${directApiOrigin}/api/botnoi/webhook/events?projectId=${project.id}`;

  const systemPrompt = buildStoreSystemPrompt({
    storeName: project.name,
    branchName: project.branchName,
    category: project.category,
    greetingMessage: project.greetingMessage,
    requiredFields: project.requiredFields,
  });

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setCopyError('');
      window.setTimeout(() => {
        setCopiedKey((cur) => (cur === key ? '' : cur));
      }, 2000);
    } catch {
      setCopyError('เบราว์เซอร์ไม่อนุญาตให้คัดลอกอัตโนมัติ กรุณาเลือกข้อความแล้วคัดลอกด้วยตนเอง');
    }
  };

  const handleSaveProviderToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!providerTokenInput.trim()) return;
    setSavingProviderToken(true);
    setProviderTokenMsg(null);
    try {
      await api.put(`/botnoi/projects/${project.id}/provider-token`, {
        token: providerTokenInput.trim(),
      });
      setHasProviderToken(true);
      setProviderTokenInput('');
      setProviderTokenMsg({
        ok: true,
        text: 'ผูก Token ประจำร้านสำเร็จ! ระบบส่งปุ่มให้ดาว 1–5 ดาวหลังปิดงานและตอบแชทแอดมินพร้อมใช้งานแล้ว',
      });
    } catch (err: any) {
      const rawErr = err.response?.data?.error;
      setProviderTokenMsg({
        ok: false,
        text: typeof rawErr === 'string' ? rawErr : 'บันทึก Token ไม่สำเร็จ กรุณาตรวจสอบ Token อีกครั้ง',
      });
    } finally {
      setSavingProviderToken(false);
    }
  };

  const checklistItems: {
    id: string;
    title: string;
    detail: string;
    done: boolean;
    actionLabel: string;
    targetTab: TargetTab;
  }[] = [
    {
      id: 'fields',
      title: '1. ตั้งหัวข้อคำถามเฉพาะอาชีพแล้ว',
      detail:
        project.requiredFields.length > 0
          ? `กำหนดไว้ ${project.requiredFields.length} หัวข้อ (${project.requiredFields.slice(0, 4).join(', ')}${project.requiredFields.length > 4 ? '...' : ''})`
          : 'ยังไม่ได้กำหนดหัวข้อคำถามเฉพาะอาชีพสำหรับให้ AI ซักถามลูกค้า',
      done: project.requiredFields.length > 0,
      actionLabel: 'ไปตั้งค่าคำถามอาชีพ',
      targetTab: 'technicians',
    },
    {
      id: 'botId',
      title: '2. ผูกรหัส Chatbot ID จริงแล้ว',
      detail: hasBoundChatbot
        ? `เชื่อมต่อรหัสบอท ${project.botnoiBotId} เรียบร้อยแล้ว`
        : 'ยังไม่ได้ผูกรหัส Chatbot ID จริงจากแพลตฟอร์ม Botnoi',
      done: hasBoundChatbot,
      actionLabel: 'ไปผูกรหัส Chatbot ID',
      targetTab: 'technicians',
    },
    {
      id: 'techs',
      title: '3. มีรายชื่อช่างในระบบแล้ว',
      detail:
        counts.techs > 0
          ? `มีช่างพร้อมรับงานในสาขานี้แล้ว ${counts.techs} คน`
          : 'ยังไม่มีรายชื่อช่างสำหรับรับมอบหมายใบงานซ่อม',
      done: counts.techs > 0,
      actionLabel: 'ไปเพิ่มรายชื่อช่าง',
      targetTab: 'technicians',
    },
    {
      id: 'tickets',
      title: '4. มีใบงานแรกในระบบแล้ว',
      detail:
        counts.tickets > 0
          ? `มีใบงานในระบบแล้ว ${counts.tickets} รายการ`
          : 'ยังไม่มีใบงานในร้านนี้ สามารถยิงทดสอบท่อ Webhook ด้านล่างหรือเปิดใบงานแรกได้ทันที',
      done: counts.tickets > 0,
      actionLabel: 'ไปหน้าจัดการใบงาน',
      targetTab: 'tickets',
    },
  ];

  const completedChecklistCount = checklistItems.filter((item) => item.done).length;

  const handleFireWebhookTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isDemo) {
      setWebhookResult({
        ok: false,
        status: 400,
        message: 'โปรเจกต์ตัวอย่างใช้ดูหน้าตา UI เท่านั้น กรุณาสร้างโปรเจกต์จริงเพื่อยิงทดสอบเข้าฐานข้อมูลจริง',
      });
      return;
    }

    const cleanSecret = webhookSecret.trim();
    if (!cleanSecret) {
      setWebhookResult({
        ok: false,
        status: 401,
        message: 'กรุณากรอกรหัส x-webhook-secret ก่อนยิงทดสอบ (คัดลอกจากไฟล์ที่บันทึกไว้ หรือสุ่มรหัสใหม่ที่แท็บทีมช่างและตั้งค่าบอท)',
      });
      return;
    }

    setTestingWebhook(true);
    setWebhookResult(null);

    try {
      const response = await fetch(`/api/webhooks/${project.id}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-webhook-secret': cleanSecret,
        },
        body: JSON.stringify({
          customer_name: testCustomerName.trim() || 'ลูกค้าทดสอบ Webhook',
          phone: testPhone.trim() || '0800000000',
          info: testInfo.trim() || `${project.category} | ทดสอบอาการเสีย | หน้าร้าน`,
          date: testDate.trim() || getDefaultTomorrowThaiDate(),
        }),
      });

      const payload = await response.json().catch(() => ({}));

      if (response.ok && payload?.success) {
        try {
          sessionStorage.setItem(`plasom_webhook_secret_${project.id}`, cleanSecret);
        } catch {
          // ignore storage errors
        }

        // 201 = สร้างใบงานใหม่จริง / 200 = หลังบ้านกันยิงซ้ำภายใน 2 นาที แล้วคืนใบงานเดิม
        const isNewTicket = response.status === 201;
        if (isNewTicket) {
          setCounts((prev) => ({ ...prev, tickets: prev.tickets + 1 }));
        }

        setWebhookResult({
          ok: true,
          status: response.status,
          trackingCode: payload.trackingCode || payload.data?.trackingCode,
          message: isNewTicket
            ? payload.message || 'ยิงเข้าท่อ Webhook และเปิดใบงานลงฐานข้อมูลจริงสำเร็จ!'
            : 'เป็นใบงานเดิม (ระบบกันยิงซ้ำภายใน 2 นาที) ไม่ได้สร้างใบงานใหม่',
          parsed: {
            brand: payload.data?.brand,
            symptom: payload.data?.symptom,
            address: payload.data?.address,
            service: payload.data?.service,
          },
        });
      } else {
        setWebhookResult({
          ok: false,
          status: response.status,
          message:
            payload?.error ||
            `ยิงทดสอบไม่สำเร็จ (HTTP ${response.status}) กรุณาตรวจสอบรหัส x-webhook-secret อีกครั้ง`,
        });
      }
    } catch {
      setWebhookResult({
        ok: false,
        status: 0,
        message: 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์หลังบ้านได้ กรุณาตรวจสอบว่าเปิดเซิร์ฟเวอร์อยู่',
      });
    } finally {
      setTestingWebhook(false);
    }
  };

  return (
    <div className="space-y-6 pb-8">
      {/* Header */}
      <div className="rounded-2xl border border-slate-800/90 bg-gradient-to-br from-[#111827] via-[#0e1526] to-[#0b0f19] p-6 shadow-xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-orange-500/10 border border-orange-500/25 text-orange-300 text-xs font-semibold mb-2.5">
              <BookOpen className="w-3.5 h-3.5 text-orange-400" />
              <span>AI Integration &amp; Zero-Credit Webhook Lab</span>
            </div>
            <h1 className="text-2xl font-extrabold text-white tracking-tight">
              คู่มือเชื่อม AI &amp; ยิงทดสอบท่อ Webhook บอท
            </h1>
            <p className="text-sm text-slate-400 mt-1">
              ศูนย์รวมข้อมูลตั้งค่า Botnoi Studio ย้อนหลังสำหรับร้าน{' '}
              <strong className="text-slate-200">{project.name}</strong> ({project.branchName}) พร้อมระบบยิงทดสอบท่อรับใบงานฟรี 0 เครดิต
            </p>
          </div>
          <a
            href="https://console.botnoi.ai"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs sm:text-sm font-semibold shadow-lg shadow-orange-500/20 transition-colors shrink-0"
          >
            <span>เปิด console.botnoi.ai</span>
            <ExternalLink className="w-4 h-4" />
          </a>
        </div>
      </div>

      {/* ===================================================================
       * ส่วนที่ 1: Checklist ความพร้อมของร้าน 4 ข้อ
       * =================================================================== */}
      <section className="rounded-2xl border border-slate-800 bg-[#111827] p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-orange-400" />
              <span>ส่วนที่ 1: เช็กลิสต์ความพร้อมของร้าน (Store Readiness)</span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              ตรวจสอบความครบถ้วนก่อนเปิดรับงานจริง ข้อใดยังไม่ครบสามารถกดปุ่มลัดไปตั้งค่าได้ทันที
            </p>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border shrink-0 ${
              completedChecklistCount === 4
                ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                : 'bg-orange-500/15 border-orange-500/30 text-orange-300'
            }`}
          >
            พร้อมแล้ว {completedChecklistCount} / 4 ข้อ
          </span>
        </div>

        <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
          <div
            className="h-full rounded-full bg-gradient-to-r from-orange-500 to-emerald-400 transition-all duration-300"
            style={{ width: `${(completedChecklistCount / 4) * 100}%` }}
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
          {checklistItems.map((item) => (
            <div
              key={item.id}
              className={`p-4 rounded-xl border flex flex-col justify-between gap-3 ${
                item.done
                  ? 'bg-emerald-500/5 border-emerald-500/25'
                  : 'bg-[#0b0f19] border-slate-800'
              }`}
            >
              <div className="flex items-start gap-3">
                {item.done ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <Circle className="w-5 h-5 text-slate-500 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <div className="text-sm font-bold text-white">{item.title}</div>
                  <p className="text-xs text-slate-400 mt-1 leading-relaxed break-words">
                    {item.detail}
                  </p>
                </div>
              </div>

              {!item.done && onNavigateTab && (
                <div className="pl-8">
                  <button
                    type="button"
                    onClick={() => onNavigateTab(item.targetTab)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-500/15 hover:bg-orange-500/25 border border-orange-500/30 text-xs font-semibold text-orange-300 transition-colors cursor-pointer"
                  >
                    <span>{item.actionLabel}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* ===================================================================
       * ส่วนที่ 2: ศูนย์ก๊อปวางตั้งค่าบอทบน console.botnoi.ai ย้อนหลัง
       * =================================================================== */}
      <section className="rounded-2xl border border-slate-800 bg-[#111827] p-6 space-y-6">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
            <Webhook className="w-5 h-5 text-orange-400" />
            <span>ส่วนที่ 2: ศูนย์ก๊อปวางตั้งค่าบอทบน console.botnoi.ai</span>
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            สามารถกลับมาคัดลอกตัวแปร ลิงก์ Webhook รูปแบบ JSON และ System Prompt ประจำร้านนี้ไปวางบน Botnoi Studio ได้ตลอดเวลา
          </p>
        </div>

        {/* Step 2.1: 6 Variables */}
        <div className="space-y-2.5">
          <div className="text-xs sm:text-sm font-bold text-slate-200">
            ขั้นที่ 1 — ไปที่เมนูซ้ายมือ &quot;Parameter&quot; บน Botnoi Studio แล้วสร้างพารามิเตอร์ทั้ง 6 ตัว (วางชื่อเพียวๆ ไม่ต้องใส่เครื่องหมาย &lt; &gt;)
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {BOTNOI_VARIABLES.map((v) => (
              <div
                key={v.token}
                className="p-3 rounded-xl bg-[#0b0f19] border border-slate-800 flex items-start justify-between gap-2"
              >
                <div className="min-w-0">
                  <code className="text-xs font-mono font-bold text-orange-300">{v.token}</code>
                  <p className="text-[11px] text-slate-400 mt-1 leading-snug">{v.desc}</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy(v.token, `var-${v.token}`)}
                  title={`คัดลอก ${v.token}`}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 shrink-0 cursor-pointer"
                >
                  {copiedKey === `var-${v.token}` ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Step 2.2: API_createRepairTicket POST + Webhook URL + JSON Body */}
        <div className="space-y-3 pt-2 border-t border-slate-800/80">
          <div className="text-xs sm:text-sm font-bold text-slate-200">
            ขั้นที่ 2 — สร้าง API Tool ชื่อ{' '}
            <code className="px-1.5 py-0.5 rounded bg-slate-800 text-orange-300 font-mono">
              API_createRepairTicket
            </code>{' '}
            แบบ <span className="text-emerald-400 font-mono">POST</span>
          </div>

          <div className="p-4 rounded-xl bg-[#0b0f19] border border-slate-800 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-slate-300">
                ชื่อ API Tool:{' '}
                <code className="font-mono font-bold text-white">API_createRepairTicket</code> •
                Method: <code className="font-mono font-bold text-emerald-400">POST</code>
              </div>
              <button
                type="button"
                onClick={() => handleCopy('API_createRepairTicket', 'tool-name')}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
              >
                {copiedKey === 'tool-name' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedKey === 'tool-name' ? 'คัดลอกชื่อแล้ว' : 'คัดลอกชื่อ API'}</span>
              </button>
            </div>

            <div>
              <div className="text-slate-400 mb-1 font-medium">Webhook URL ประจำร้านนี้:</div>
              <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[#111827] border border-slate-800 font-mono text-orange-300 break-all">
                <span>{webhookUrl}</span>
                <button
                  type="button"
                  onClick={() => handleCopy(webhookUrl, 'webhook-url')}
                  className="px-2.5 py-1 rounded-md bg-slate-800 text-slate-200 hover:bg-slate-700 shrink-0 inline-flex items-center gap-1 cursor-pointer"
                >
                  {copiedKey === 'webhook-url' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedKey === 'webhook-url' ? 'คัดลอกแล้ว' : 'คัดลอก Webhook URL'}</span>
                </button>
              </div>
            </div>

            <div className="text-slate-400 leading-relaxed">
              ตั้งค่า HTTP Headers 2 รายการ:{' '}
              <code className="text-slate-200 font-mono">Content-Type: application/json</code> และ{' '}
              <code className="text-amber-300 font-mono">x-webhook-secret</code>{' '}
              (ใช้รหัสลับที่ได้ตอนสร้างโปรเจกต์ หรือสุ่มรหัสใหม่ได้ที่แท็บ{' '}
              {onNavigateTab ? (
                <button
                  type="button"
                  onClick={() => onNavigateTab('technicians')}
                  className="text-orange-400 underline hover:text-orange-300 cursor-pointer"
                >
                  ทีมช่างและตั้งค่าบอท
                </button>
              ) : (
                'ทีมช่างและตั้งค่าบอท'
              )}
              )
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="text-slate-400 font-medium">รูปแบบ JSON Body ใน API_createRepairTicket:</span>
                <button
                  type="button"
                  onClick={() => handleCopy(API_BODY_TEMPLATE, 'json-body')}
                  className="px-2.5 py-1 rounded-md bg-slate-800 text-slate-200 hover:bg-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedKey === 'json-body' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedKey === 'json-body' ? 'คัดลอก JSON แล้ว' : 'คัดลอก JSON Body'}</span>
                </button>
              </div>
              <pre className="w-full p-3 rounded-lg bg-[#111827] border border-slate-800 font-mono text-amber-200 overflow-x-auto">
                {API_BODY_TEMPLATE}
              </pre>
            </div>

            <div className="rounded-lg bg-orange-500/10 border border-orange-500/30 p-2.5 text-orange-200 leading-relaxed">
              <strong>สำคัญมาก:</strong> หลังวางค่าครบแล้ว ต้องกดปุ่มสีดำ <strong className="text-white">RUN API</strong> ขวามือ 1 ครั้งก่อนกด Save เพื่อให้บอทจำโครงสร้างรหัสใบงาน (<code className="text-orange-300">trackingCode</code>)
            </div>
          </div>
        </div>

        {/* Step 2.3: Exact Full Store System Prompt */}
        <div className="space-y-2 pt-2 border-t border-slate-800/80">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs sm:text-sm font-bold text-slate-200">
                ขั้นที่ 3 — คัดลอก System Prompt ประจำร้านไปวางในช่องคำสั่งบอท (Prompt)
              </div>
              <p className="text-[11px] text-slate-400">
                สร้างจากชื่อร้าน สาขา หมวดหมู่ ข้อความทักทาย และหัวข้อคำถามเฉพาะอาชีพของร้านคุณโดยอัตโนมัติ
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleCopy(systemPrompt, 'system-prompt')}
              className="px-3.5 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shadow-sm"
            >
              {copiedKey === 'system-prompt' ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>
                {copiedKey === 'system-prompt'
                  ? 'คัดลอก System Prompt แล้ว'
                  : 'คัดลอก System Prompt ประจำร้าน'}
              </span>
            </button>
          </div>
          <textarea
            readOnly
            rows={10}
            value={systemPrompt}
            className="w-full p-3.5 rounded-xl bg-[#0b0f19] border border-slate-800 font-mono text-xs text-slate-200 leading-relaxed resize-y focus:outline-none"
          />
          {/* Botnoi รับคำสั่ง AI Agent ได้สูงสุด 5,000 ตัวอักษร */}
          <p className={`text-xs ${systemPrompt.length > 5000 ? 'text-rose-400' : 'text-slate-500'}`}>
            {systemPrompt.length.toLocaleString()} / 5,000 ตัวอักษร
            {systemPrompt.length > 5000 &&
              ' — ยาวเกินที่ Botnoi รับได้ กรุณาลดหัวข้อคำถามหรือข้อความทักทายให้สั้นลง'}
          </p>
          {copyError && <p className="text-xs text-rose-400">{copyError}</p>}
        </div>
      </section>

      {/* ===================================================================
       * ส่วนที่ 3: คู่มือตั้งค่าดึงประวัติแชทสดเข้าหน้าเว็บสำหรับลูกค้า
       * =================================================================== */}
      <div className="rounded-xl border border-slate-800 bg-[#0b0f19] p-5 space-y-4">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <div className="text-xs font-semibold text-orange-400 uppercase tracking-wider">
              ส่วนที่ 3 • ดึงประวัติแชทสดเข้าแท็บที่ 2 (สำหรับบอทของร้านคุณเอง)
            </div>
            <h3 className="text-base font-bold text-white mt-0.5">
              ตั้งค่า Provider และ Event Subscribe URL บน developers.botnoi.ai
            </h3>
          </div>
          <a
            href="https://developers.botnoi.ai"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-500/10 border border-orange-500/30 text-xs font-medium text-orange-300 hover:bg-orange-500/20"
          >
            <span>เปิด developers.botnoi.ai</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>

        <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 p-3 text-xs text-amber-200 leading-relaxed">
          <strong>คำแนะนำสำคัญกันบัญชีแยกคนละตัว:</strong> ให้กดปุ่ม{' '}
          <strong className="text-white">Login with LINE บัญชีเดียวกัน</strong> ทั้งในเว็บ{' '}
          <span className="text-orange-300">developers.botnoi.ai</span> และ{' '}
          <span className="text-orange-300">console.botnoi.ai</span> (และต้องผูกบอทเข้ากับ LINE OA ทักผ่านแอป LINE จริงเท่านั้น ประวัติแชทจึงจะวิ่งเข้าแท็บที่ 2)
        </div>

        <ol className="list-decimal list-inside space-y-1.5 text-xs text-slate-300 leading-relaxed">
          <li>เข้าเว็บ developers.botnoi.ai ด้วย Login with LINE แล้วกดสร้าง Provider ของร้านคุณ</li>
          <li>กดเข้าไปใน Provider เปิดสวิตช์อนุญาตสิทธิการเข้าถึงข้อมูลบอทและข้อความแชทให้ครบ</li>
          <li>คัดลอก Event Subscribe URL ประจำร้านด้านล่างนี้ ไปวางในช่อง Webhook / Event Subscribe URL ของ Provider แล้วกดบันทึก</li>
        </ol>

        <div>
          <div className="text-xs text-slate-400 mb-1.5 font-medium">
            Event Subscribe URL ประจำร้านนี้:
          </div>
          <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[#111827] border border-slate-800 font-mono text-xs text-orange-300 break-all">
            <span>{resolvedEventSubscribeUrl}</span>
            <button
              type="button"
              onClick={() => handleCopy(resolvedEventSubscribeUrl, 'event-subscribe-url')}
              className="px-2.5 py-1 rounded-md bg-slate-800 text-slate-200 hover:bg-slate-700 shrink-0 inline-flex items-center gap-1 cursor-pointer"
            >
              {copiedKey === 'event-subscribe-url' ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>
                {copiedKey === 'event-subscribe-url'
                  ? 'คัดลอกแล้ว'
                  : 'คัดลอก Event Subscribe URL'}
              </span>
            </button>
          </div>
        </div>

        {/* บล็อกผูก Provider Access Token ส่งปุ่มรีวิว 1-5 ดาว & ตอบแชทแอดมิน */}
        <div className="pt-3 border-t border-slate-800/80 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-medium text-slate-200">
              ผูก Access Token ของ Provider ร้านนี้ (ใช้ส่งปุ่มให้ดาว 1–5 ดาวหลังปิดงาน &amp; พิมพ์ตอบแชทแอดมิน):
            </div>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                hasProviderToken
                  ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                  : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
              }`}
            >
              {hasProviderToken ? 'ผูก Token ส่งปุ่มรีวิวแล้ว' : 'ยังไม่ได้ผูก Token ส่งปุ่มรีวิว'}
            </span>
          </div>
          <p className="text-[11px] text-slate-400 leading-relaxed">
            คัดลอก Token จากแท็บ <strong className="text-slate-200">สิทธิการเข้าถึง</strong> ในหน้า Provider บน developers.botnoi.ai มาวางด้านล่าง (และตรวจสอบว่าในแท็บ <strong className="text-slate-200">APIs</strong> เปิดสวิตช์อนุญาตส่งข้อความไว้แล้ว)
          </p>
          <form onSubmit={handleSaveProviderToken} className="flex flex-col sm:flex-row gap-2">
            <input
              type="password"
              value={providerTokenInput}
              onChange={(e) => setProviderTokenInput(e.target.value)}
              placeholder={
                hasProviderToken
                  ? 'ผูกไว้เรียบร้อยแล้ว (วาง Token ใหม่ทับได้หากต้องการเปลี่ยน)'
                  : 'วาง Access Token จากแท็บ สิทธิการเข้าถึง ของ Provider...'
              }
              className="flex-1 px-3 py-2 rounded-lg bg-[#111827] border border-slate-700 font-mono text-xs text-emerald-300 placeholder:font-sans placeholder:text-slate-500 focus:outline-none focus:border-orange-500"
            />
            <button
              type="submit"
              disabled={savingProviderToken || !providerTokenInput.trim()}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer shrink-0"
            >
              {savingProviderToken ? 'กำลังตรวจสอบ...' : 'บันทึก Token ร้านนี้'}
            </button>
          </form>
          {providerTokenMsg && (
            <p className={`text-xs ${providerTokenMsg.ok ? 'text-emerald-300' : 'text-rose-400'}`}>
              {providerTokenMsg.text}
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <div className="p-3.5 rounded-xl bg-[#111827] border border-slate-800 flex items-center justify-between gap-2 text-xs">
            <span className="text-slate-400">สถานะรหัส Chatbot ID ของร้าน:</span>
            <span
              className={`px-2.5 py-1 rounded-full font-semibold border ${
                hasBoundChatbot
                  ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                  : 'bg-slate-800 border-slate-700 text-slate-400'
              }`}
            >
              {hasBoundChatbot ? `ผูกแล้ว (${project.botnoiBotId})` : 'ยังไม่ผูกรหัสจริง'}
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-[#111827] border border-slate-800 flex items-center justify-between gap-2 text-xs">
            <span className="text-slate-400">ส่งปุ่มรีวิว 1–5 ดาวหลังปิดงาน:</span>
            <span
              className={`px-2.5 py-1 rounded-full font-semibold border ${
                project.features.collectCsat && hasBoundChatbot && hasProviderToken
                  ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                  : 'bg-amber-500/10 border-amber-500/25 text-amber-300'
              }`}
            >
              {project.features.collectCsat
                ? !hasBoundChatbot
                  ? 'รอผูกรหัส Chatbot ID'
                  : !hasProviderToken
                    ? 'รอผูก Provider Token'
                    : 'พร้อมส่งอัตโนมัติ'
                : 'ปิดสวิตช์ CSAT อยู่'}
            </span>
          </div>
        </div>
      </div>

      {/* ===================================================================
       * ส่วนที่ 4: กล่อง "ยิงทดสอบท่อ Webhook บอทฟรี 0 เครดิต"
       * =================================================================== */}
      <section className="rounded-2xl border border-orange-500/30 bg-gradient-to-b from-[#131c31] to-[#0b101e] p-6 space-y-5 shadow-xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[11px] font-mono font-semibold mb-1.5">
              0 BOTNOI CREDITS • REAL WEBHOOK PIPE
            </div>
            <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
              <Terminal className="w-5 h-5 text-orange-400" />
              <span>ส่วนที่ 4: ยิงทดสอบท่อ Webhook บอทฟรี 0 เครดิต</span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              จำลองแพ็กเกจ JSON เดียวกับที่ <code className="text-orange-300">API_createRepairTicket</code> ยิงเข้า{' '}
              <code className="text-slate-300">/api/webhooks/{project.id}</code> เพื่อทดสอบการตรวจรหัสลับและการแยกฟิลด์ใบงานจริงโดยไม่เสียพอยต์บอท
            </p>
          </div>

          {onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab('technicians')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800/90 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 shrink-0 cursor-pointer"
            >
              <Wrench className="w-3.5 h-3.5 text-orange-400" />
              <span>ไปหน้าสุ่ม Webhook Secret ใหม่</span>
            </button>
          )}
        </div>

        <form onSubmit={handleFireWebhookTest} className="space-y-4 text-xs">
          <div>
            <label className="block font-semibold text-slate-200 mb-1.5 flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5 text-amber-400" />
              <span>
                Header <code className="text-amber-300 font-mono">x-webhook-secret</code> ประจำร้าน
              </span>
            </label>
            <div className="relative">
              <input
                type={showSecret ? 'text' : 'password'}
                value={webhookSecret}
                onChange={(e) => setWebhookSecret(e.target.value)}
                placeholder="วางรหัสลับจากไฟล์ .txt ที่เซฟไว้ตอนสร้างร้าน หรือสุ่มใหม่ที่แท็บตั้งค่าบอท"
                className="w-full pl-3.5 pr-10 py-2.5 rounded-xl bg-[#070b14] border border-slate-700 font-mono text-xs text-emerald-300 placeholder:font-sans placeholder:text-slate-500 focus:outline-none focus:border-orange-500"
              />
              <button
                type="button"
                onClick={() => setShowSecret((prev) => !prev)}
                aria-label={showSecret ? 'ซ่อนรหัสลับ' : 'แสดงรหัสลับ'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
              >
                {showSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <p className="text-[11px] text-slate-400 mt-1">
              {webhookSecret
                ? 'ดึงรหัสลับจากเซสชันปัจจุบันให้อัตโนมัติแล้ว พร้อมกดยิงทดสอบได้ทันที'
                : 'หากช่องนี้ว่าง ให้คัดลอกรหัสจากไฟล์ .txt ที่บันทึกไว้ตอนสร้างร้านมาวาง หรือกดปุ่มไปสุ่มรหัสใหม่ที่แท็บตั้งค่า'}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-medium text-slate-300 mb-1">
                ชื่อลูกค้า (<code className="text-orange-300">customer_name</code>)
              </label>
              <input
                type="text"
                value={testCustomerName}
                onChange={(e) => setTestCustomerName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#070b14] border border-slate-700 text-white focus:outline-none focus:border-orange-500"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-300 mb-1">
                เบอร์โทร (<code className="text-orange-300">phone</code>)
              </label>
              <input
                type="text"
                value={testPhone}
                onChange={(e) => setTestPhone(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#070b14] border border-slate-700 font-mono text-white focus:outline-none focus:border-orange-500"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-300 mb-1">
                วันนัดหมาย (<code className="text-orange-300">date</code>)
              </label>
              <input
                type="text"
                value={testDate}
                onChange={(e) => setTestDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#070b14] border border-slate-700 text-white focus:outline-none focus:border-orange-500"
              />
            </div>
          </div>

          <div>
            <label className="block font-medium text-slate-300 mb-1">
              ข้อมูลแจ้งซ่อมรวม (<code className="text-orange-300">info</code> รูปแบบ{' '}
              <span className="text-amber-300 font-mono">&quot;อุปกรณ์ | อาการเสีย | สถานที่&quot;</span>)
            </label>
            <input
              type="text"
              value={testInfo}
              onChange={(e) => setTestInfo(e.target.value)}
              placeholder="เช่น แอร์ Daikin 18000 BTU | แอร์ไม่เย็นมีน้ำหยด | 99/1 เขตบางขุนเทียน กรุงเทพฯ"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#070b14] border border-slate-700 text-white focus:outline-none focus:border-orange-500"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="text-[11px] text-slate-400">
              หมายเหตุ: ถ้ายิงข้อมูลเดิมซ้ำภายใน 2 นาที ระบบป้องกันเคสซ้ำจะคืนรหัสใบงานเดิมให้เหมือนพฤติกรรมบอทจริง
            </span>

            <button
              type="submit"
              disabled={testingWebhook}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-400 hover:to-amber-400 text-white text-xs sm:text-sm font-bold shadow-lg shadow-orange-500/20 disabled:opacity-50 cursor-pointer"
            >
              {testingWebhook ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              <span>
                {testingWebhook ? 'กำลังยิงเข้าท่อ Webhook...' : 'ยิงทดสอบท่อ Webhook บอท (0 เครดิต)'}
              </span>
            </button>
          </div>
        </form>

        {webhookResult && (
          <div
            role="status"
            className={`p-4 rounded-xl border text-xs space-y-2.5 ${
              webhookResult.ok
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                : 'bg-rose-500/10 border-rose-500/30 text-rose-200'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-sm">
                {webhookResult.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                )}
                <span>{webhookResult.message}</span>
              </div>
              {webhookResult.status > 0 && (
                <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-black/30">
                  HTTP {webhookResult.status}
                </span>
              )}
            </div>

            {webhookResult.ok && webhookResult.parsed && (
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-1 text-[11px]">
                <div className="p-2.5 rounded-lg bg-[#070b14]/80 border border-emerald-500/20">
                  <span className="text-slate-400 block">รหัสติดตามที่สร้าง:</span>
                  <strong className="font-mono text-orange-300">
                    {webhookResult.trackingCode || '-'}
                  </strong>
                </div>
                <div className="p-2.5 rounded-lg bg-[#070b14]/80 border border-emerald-500/20">
                  <span className="text-slate-400 block">แยกอุปกรณ์ (brand):</span>
                  <strong className="text-white">{webhookResult.parsed.brand || '-'}</strong>
                </div>
                <div className="p-2.5 rounded-lg bg-[#070b14]/80 border border-emerald-500/20">
                  <span className="text-slate-400 block">แยกอาการ (symptom):</span>
                  <strong className="text-white">{webhookResult.parsed.symptom || '-'}</strong>
                </div>
                <div className="p-2.5 rounded-lg bg-[#070b14]/80 border border-emerald-500/20">
                  <span className="text-slate-400 block">แยกสถานที่ (address):</span>
                  <strong className="text-white">{webhookResult.parsed.address || '-'}</strong>
                </div>
              </div>
            )}

            {webhookResult.ok && onNavigateTab && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => onNavigateTab('tickets')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/30 text-emerald-200 font-semibold cursor-pointer"
                >
                  <span>เปิดดูใบงานที่เพิ่งสร้างในแท็บใบงาน</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
