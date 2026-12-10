import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "crypto";
import {
  BookedJob,
  MOCK_SCHEDULE_TEMPLATES,
  ScheduleTechnician,
  addDays,
  buildAvailabilityReply,
  dayOfWeek,
  findAvailability,
  matchesSpecialty,
  normalizeDateInput,
  slotKeyFromText,
  technicianDay,
  templateForTechnician,
  ticketDateKey,
  todayInBangkok,
} from "../src/lib/technicianSchedule";
import {
  getBotTechnicianAvailability,
  getProjectTechnicianAvailability,
  parseAvailabilityInput,
} from "../src/controllers/schedule.controller";
import { mockRes, stubPrisma } from "./helpers";

function nextSpy() {
  const calls: unknown[] = [];
  const fn = (err?: unknown) => calls.push(err);
  return Object.assign(fn, { calls });
}

/** หา id ที่ได้ตารางจำลองตามที่ต้องการ เพื่อให้เทสต์ไม่ขึ้นกับการสุ่ม */
function idWithTemplate(templateId: string, prefix: string): string {
  for (let i = 0; i < 1000; i++) {
    const id = `${prefix}${i}`;
    if (templateForTechnician(id).id === templateId) return id;
  }
  throw new Error(`no id for ${templateId}`);
}

const MON_SAT = idWithTemplate("mon-sat", "a");
const TUE_SUN = idWithTemplate("tue-sun", "b");
const MON_FRI_DAY = idWithTemplate("mon-fri-day", "c");

// 2030-01-07 เป็นวันจันทร์
const MONDAY = "2030-01-07";
const SUNDAY = "2030-01-13";

const techs: ScheduleTechnician[] = [
  { id: MON_SAT, name: "ช่างเอ", specialty: "ล้างแอร์, ซ่อมแอร์", status: "AVAILABLE" },
  { id: TUE_SUN, name: "ช่างบี", specialty: "ติดตั้งแอร์", status: "AVAILABLE" },
  { id: MON_FRI_DAY, name: "ช่างซี", specialty: "ซ่อมแอร์", status: "BUSY" },
];

test("normalizeDateInput: รับ ISO, วัน/เดือน/ปี ค.ศ. และ พ.ศ. แต่ไม่รับวันที่ไม่มีจริง", () => {
  assert.equal(normalizeDateInput("2030-01-07"), "2030-01-07");
  assert.equal(normalizeDateInput("7/1/2030"), "2030-01-07");
  assert.equal(normalizeDateInput("07/01/2573"), "2030-01-07");
  assert.equal(normalizeDateInput("2030-02-30"), null);
  assert.equal(normalizeDateInput("31/04/2030"), null);
  assert.equal(normalizeDateInput("พรุ่งนี้"), null);
  assert.equal(normalizeDateInput(undefined), null);
  assert.equal(normalizeDateInput(20300107), null);
});

test("dayOfWeek / addDays: ไม่ขึ้นกับเขตเวลา และข้ามเดือน/ปีได้", () => {
  assert.equal(dayOfWeek(MONDAY), 1);
  assert.equal(dayOfWeek(SUNDAY), 0);
  assert.equal(addDays("2030-12-31", 1), "2031-01-01");
  assert.equal(addDays("2028-02-28", 1), "2028-02-29");
});

test("todayInBangkok: ใช้เวลาไทย (UTC+7)", () => {
  assert.equal(todayInBangkok(new Date("2030-01-06T17:30:00.000Z")), "2030-01-07");
  assert.equal(todayInBangkok(new Date("2030-01-06T16:30:00.000Z")), "2030-01-06");
});

test("ticketDateKey: อ่านวันนัดแบบเดียวกับหน้าเว็บ และไม่พังกับค่าว่าง", () => {
  assert.equal(ticketDateKey(new Date("2030-01-07T00:00:00.000Z")), "2030-01-07");
  assert.equal(ticketDateKey("2030-01-07T09:00:00.000Z"), "2030-01-07");
  assert.equal(ticketDateKey(null), null);
  assert.equal(ticketDateKey("ไม่ใช่วันที่"), null);
});

test("slotKeyFromText: อ่านช่วงเวลาในใบงาน ค่าที่อ่านไม่ออกเป็นช่วงเช้า", () => {
  assert.equal(slotKeyFromText("09:00 - 12:00 น. (ช่วงเช้า)"), "morning");
  assert.equal(slotKeyFromText("13:00 - 16:00 น. (ช่วงบ่าย)"), "afternoon");
  assert.equal(slotKeyFromText("16:00 - 19:00 น. (ช่วงเย็น)"), "evening");
  assert.equal(slotKeyFromText(undefined), "morning");
  assert.equal(slotKeyFromText({}), "morning");
});

test("templateForTechnician: ได้ตารางเดิมทุกครั้ง และมีครบทุกแบบ", () => {
  assert.equal(templateForTechnician("abc").id, templateForTechnician("abc").id);
  const ids = new Set(MOCK_SCHEDULE_TEMPLATES.map((t) => t.id));
  assert.equal(ids.size, MOCK_SCHEDULE_TEMPLATES.length);
});

test("matchesSpecialty: จับคำในความถนัด ไม่สนตัวพิมพ์/ช่องว่าง และไม่ระบุ = ทุกคน", () => {
  assert.equal(matchesSpecialty("ล้างแอร์, ซ่อมแอร์", "ซ่อมแอร์"), true);
  assert.equal(matchesSpecialty("ล้างแอร์, ซ่อมแอร์", "ซ่อม แอร์"), true);
  assert.equal(matchesSpecialty("Engine Repair", "engine"), true);
  assert.equal(matchesSpecialty("ติดตั้งแอร์", "ซ่อมแอร์"), false);
  assert.equal(matchesSpecialty(null, "ซ่อมแอร์"), false);
  assert.equal(matchesSpecialty(null, ""), true);
  assert.equal(matchesSpecialty("อะไรก็ได้", undefined), true);
});

test("technicianDay: ตัดช่วงที่มีงานแล้ว และวันหยุดไม่มีช่วงว่าง", () => {
  const jobs: BookedJob[] = [{ technicianId: MON_SAT, date: MONDAY, slot: "morning" }];
  const day = technicianDay(techs[0], jobs, MONDAY);
  assert.deepEqual(day.freeSlots, ["afternoon", "evening"]);
  assert.deepEqual(day.bookedSlots, ["morning"]);
  assert.equal(technicianDay(techs[0], [], SUNDAY).worksThisDay, false);
  assert.deepEqual(technicianDay(techs[1], [], MONDAY).freeSlots, []);
  // ช่างที่ทำงานเฉพาะเช้า-บ่าย ไม่มีช่วงเย็น
  assert.deepEqual(technicianDay(techs[2], [], MONDAY).freeSlots, ["morning", "afternoon"]);
});

test("technicianDay: ช่างที่ปิดรับงานไม่ว่างทุกวัน", () => {
  const day = technicianDay({ ...techs[0], status: "INACTIVE" }, [], MONDAY);
  assert.equal(day.worksThisDay, false);
  assert.deepEqual(day.freeSlots, []);
});

test("findAvailability: เจอช่างที่ถนัดและว่างในวันที่ถาม", () => {
  const result = findAvailability({ technicians: techs, jobs: [], date: MONDAY, specialty: "ซ่อมแอร์" });
  assert.equal(result.matchedTechnicians, 2);
  assert.deepEqual(result.available.map((t) => t.name).sort(), ["ช่างซี", "ช่างเอ"]);
  assert.equal(result.nextAvailable, null);
});

test("findAvailability: ไม่ว่างในช่วงที่ขอ จะเสนอวันและช่วงที่ใกล้ที่สุดถัดไป", () => {
  const jobs: BookedJob[] = [
    { technicianId: MON_SAT, date: MONDAY, slot: "evening" },
  ];
  const result = findAvailability({
    technicians: techs,
    jobs,
    date: MONDAY,
    specialty: "ล้างแอร์",
    slot: "evening",
  });
  assert.equal(result.available.length, 0);
  assert.ok(result.nextAvailable);
  assert.equal(result.nextAvailable?.date, "2030-01-08");
  assert.equal(result.nextAvailable?.slot, "evening");
  assert.deepEqual(result.nextAvailable?.technicians.map((t) => t.name), ["ช่างเอ"]);
});

test("findAvailability: ช่างคิวเต็มทั้งวัน จะเลื่อนไปวันทำงานถัดไป ข้ามวันหยุด", () => {
  const jobs: BookedJob[] = ["morning", "afternoon", "evening"].map((slot) => ({
    technicianId: MON_SAT,
    date: "2030-01-12", // วันเสาร์
    slot: slot as BookedJob["slot"],
  }));
  const result = findAvailability({
    technicians: [techs[0]],
    jobs,
    date: "2030-01-12",
    specialty: "ล้างแอร์",
  });
  assert.equal(result.available.length, 0);
  // วันอาทิตย์ช่างเอหยุด จึงได้วันจันทร์ช่วงเช้า
  assert.equal(result.nextAvailable?.date, "2030-01-14");
  assert.equal(result.nextAvailable?.slot, "morning");
});

test("findAvailability: ไม่มีช่างที่ถนัด ไม่ค้นวันถัดไป", () => {
  const result = findAvailability({ technicians: techs, jobs: [], date: MONDAY, specialty: "ซ่อมรถ" });
  assert.equal(result.matchedTechnicians, 0);
  assert.equal(result.nextAvailable, null);
  assert.match(buildAvailabilityReply(result), /ยังไม่มีช่างสำหรับงาน "ซ่อมรถ"/);
});

test("findAvailability: จำกัดวันที่ค้นหา ไม่วนเกินที่กำหนด", () => {
  const result = findAvailability({
    technicians: [{ ...techs[0] }],
    jobs: [],
    date: SUNDAY,
    specialty: "ล้างแอร์",
    searchDays: 0,
  });
  // searchDays ต่ำสุดคือ 1 วัน วันจันทร์ถัดไปจึงยังหาเจอ
  assert.equal(result.nextAvailable?.date, "2030-01-14");
  const none = findAvailability({
    technicians: [{ ...techs[0] }],
    jobs: [],
    date: SUNDAY,
    specialty: "ล้างแอร์",
    searchDays: 999,
  });
  assert.equal(none.nextAvailable?.date, "2030-01-14");
});

test("buildAvailabilityReply: ไม่บอกชื่อช่าง และบอกช่วงที่ว่าง/วันถัดไป", () => {
  const free = findAvailability({ technicians: techs, jobs: [], date: MONDAY, specialty: "ล้างแอร์" });
  const freeText = buildAvailabilityReply(free);
  assert.match(freeText, /มีช่างว่าง/);
  assert.doesNotMatch(freeText, /ช่างเอ/);

  const busy = findAvailability({
    technicians: techs,
    jobs: [{ technicianId: MON_SAT, date: MONDAY, slot: "morning" }],
    date: MONDAY,
    specialty: "ล้างแอร์",
    slot: "morning",
  });
  assert.match(buildAvailabilityReply(busy), /ช่างไม่ว่าง วันที่ใกล้ที่สุดที่ว่างคือ วันอังคารที่ 8 ม.ค. 2573/);
});

test("parseAvailabilityInput: ตรวจวันที่ วันที่ผ่านมาแล้ว ช่วงเวลา และจำนวนวัน", () => {
  const now = new Date("2030-01-07T03:00:00.000Z");
  assert.equal(parseAvailabilityInput({ date: "2030-01-06" }, now).ok, false);
  assert.equal(parseAvailabilityInput({ date: "ไม่รู้" }, now).ok, false);
  assert.equal(parseAvailabilityInput({ date: MONDAY, slot: "กลางคืน" }, now).ok, false);
  assert.equal(parseAvailabilityInput({ date: MONDAY, days: "99" }, now).ok, false);
  assert.equal(parseAvailabilityInput({ date: MONDAY, specialty: ["x"] }, now).ok, false);
  const ok = parseAvailabilityInput({ date: "08/01/2573", specialty: " ซ่อมแอร์ ", slot: "ช่วงบ่าย", days: "7" }, now);
  assert.deepEqual(ok, {
    ok: true,
    value: { date: "2030-01-08", specialty: "ซ่อมแอร์", slot: "afternoon", searchDays: 7 },
  });
  const blank = parseAvailabilityInput({ date: MONDAY, specialty: "", slot: "" }, now);
  assert.deepEqual(blank, {
    ok: true,
    value: { date: MONDAY, specialty: null, slot: null, searchDays: 14 },
  });
});

const FUTURE = "2099-01-05"; // วันจันทร์

test("getProjectTechnicianAvailability: ตรวจเจ้าของร้าน และนับงานจริงที่นัดไว้", async () => {
  let ticketWhere: any;
  const restore = stubPrisma({
    project: { findFirst: async (args: any) => (args.where.ownerId === "u1" ? { id: "p1" } : null) },
    technician: {
      findMany: async (args: any) => {
        assert.deepEqual(args.where, { projectId: "p1" });
        return [techs[0]];
      },
    },
    ticket: {
      findMany: async (args: any) => {
        ticketWhere = args.where;
        return [
          {
            technicianId: MON_SAT,
            preferredDate: new Date(`${FUTURE}T00:00:00.000Z`),
            note: null,
            extraFields: { _timeSlot: "13:00 - 16:00 น. (ช่วงบ่าย)" },
          },
        ];
      },
    },
  });
  try {
    const res = mockRes();
    const next = nextSpy();
    await getProjectTechnicianAvailability(
      { user: { id: "u1" }, params: { projectId: "p1" }, query: { date: FUTURE } } as any,
      res,
      next as any
    );
    assert.deepEqual(next.calls, []);
    assert.equal(res.statusCode, 200);
    assert.equal(ticketWhere.projectId, "p1");
    assert.deepEqual(ticketWhere.status, { notIn: ["COMPLETED", "CANCELLED"] });
    assert.deepEqual(res.body.data.available[0].freeSlots, ["morning", "evening"]);
    assert.equal(res.body.data.isMockSchedule, true);
    assert.equal(res.body.data.schedules[0].templateId, "mon-sat");

    const other = mockRes();
    await getProjectTechnicianAvailability(
      { user: { id: "u2" }, params: { projectId: "p1" }, query: { date: FUTURE } } as any,
      other,
      nextSpy() as any
    );
    assert.equal(other.statusCode, 404);

    const bad = mockRes();
    await getProjectTechnicianAvailability(
      { user: { id: "u1" }, params: { projectId: "p1" }, query: { date: "2000-01-01" } } as any,
      bad,
      nextSpy() as any
    );
    assert.equal(bad.statusCode, 400);
  } finally {
    restore();
  }
});

test("getBotTechnicianAvailability: ต้องมี secret ถูกต้อง และคืนข้อความให้บอท", async () => {
  const secret = "s".repeat(64);
  const restore = stubPrisma({
    project: {
      findUnique: async () => ({
        webhookSecretHash: createHash("sha256").update(secret).digest("hex"),
      }),
    },
    technician: { findMany: async () => [techs[0]] },
    ticket: { findMany: async () => [] },
  });
  try {
    const denied = mockRes();
    await getBotTechnicianAvailability(
      { params: { projectId: "p1" }, header: () => "wrong", body: { date: FUTURE } } as any,
      denied,
      nextSpy() as any
    );
    assert.equal(denied.statusCode, 401);

    const res = mockRes();
    const next = nextSpy();
    await getBotTechnicianAvailability(
      {
        params: { projectId: "p1" },
        header: () => secret,
        body: { date: FUTURE, specialty: "ล้างแอร์", time_slot: "ช่วงเย็น" },
      } as any,
      res,
      next as any
    );
    assert.deepEqual(next.calls, []);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.data.available, true);
    assert.deepEqual(res.body.data.freeSlots, ["evening"]);
    assert.match(res.body.reply, /มีช่างว่าง/);
    assert.equal(JSON.stringify(res.body).includes("ช่างเอ"), false);

    const bad = mockRes();
    await getBotTechnicianAvailability(
      { params: { projectId: "p1" }, header: () => secret, body: {} } as any,
      bad,
      nextSpy() as any
    );
    assert.equal(bad.statusCode, 400);
    assert.match(bad.body.reply, /กรุณาระบุวันที่/);
  } finally {
    restore();
  }
});
