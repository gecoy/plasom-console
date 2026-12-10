import { test } from "node:test";
import assert from "node:assert/strict";
import { ZodError } from "zod";
import { generateRepairQuestions } from "../src/services/aiQuestion.service";
import { generateProjectQuestions } from "../src/controllers/project.controller";
import { mockRes } from "./helpers";

const ORIGINAL_FETCH = globalThis.fetch;
const ORIGINAL_ENV = {
  AI_API_BASE_URL: process.env.AI_API_BASE_URL,
  AI_API_KEY: process.env.AI_API_KEY,
  AI_MODEL: process.env.AI_MODEL,
  AI_TIMEOUT_MS: process.env.AI_TIMEOUT_MS,
};

function restoreEnvAndFetch() {
  globalThis.fetch = ORIGINAL_FETCH;
  for (const [key, val] of Object.entries(ORIGINAL_ENV)) {
    if (val === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = val;
    }
  }
}

function setAiEnv(overrides: Partial<Record<keyof typeof ORIGINAL_ENV, string | undefined>> = {}) {
  process.env.AI_API_BASE_URL = "https://mock-llm.example.com/v1/";
  process.env.AI_API_KEY = "test-ai-key";
  process.env.AI_MODEL = "mock-model";
  process.env.AI_TIMEOUT_MS = "8500";
  for (const [key, val] of Object.entries(overrides)) {
    if (val === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = val;
    }
  }
}

test("AI สำเร็จ: ส่ง category/storeName เฉพาะใน user message และคืน source=ai", async (t) => {
  t.after(restoreEnvAndFetch);
  setAiEnv();

  let capturedUrl = "";
  let capturedBody: Record<string, unknown> | null = null;
  let capturedAuth = "";

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    capturedUrl = String(input);
    capturedAuth = String((init?.headers as Record<string, string>)?.Authorization ?? "");
    capturedBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;

    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                questions: [
                  "ยี่ห้อและรุ่นเครื่องชงกาแฟ",
                  "จำนวนหัวชงหรือประเภทเครื่อง",
                  "อาการเสียที่พบ",
                  "รอบการล้างตะกรันล่าสุด",
                  "สถานที่ติดตั้งและวันนัดหมาย",
                ],
              }),
            },
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as typeof fetch;

  const result = await generateRepairQuestions({
    category: "ร้านซ่อมเครื่องชงกาแฟ",
    storeName: "คอฟฟี่ฟิกซ์",
    count: 5,
  });

  assert.equal(result.source, "ai");
  assert.equal(result.fallbackReason, undefined);
  assert.equal(result.questions.length, 5);
  assert.equal(capturedUrl, "https://mock-llm.example.com/v1/chat/completions");
  assert.equal(capturedAuth, "Bearer test-ai-key");
  assert.equal(capturedBody?.model, "mock-model");
  assert.equal(capturedBody?.temperature, 0.25);

  const messages = capturedBody?.messages as Array<{ role: string; content: string }>;
  assert.equal(messages.length, 2);
  assert.equal(messages[0].role, "system");
  assert.equal(messages[1].role, "user");
  // ป้องกัน Prompt Injection: category และ storeName ต้องไม่อยู่ใน system prompt
  assert.equal(messages[0].content.includes("ร้านซ่อมเครื่องชงกาแฟ"), false);
  assert.equal(messages[0].content.includes("คอฟฟี่ฟิกซ์"), false);
  assert.equal(messages[1].content.includes("ร้านซ่อมเครื่องชงกาแฟ"), true);
  assert.equal(messages[1].content.includes("คอฟฟี่ฟิกซ์"), true);
});

test("AI คืน JSON ที่มี markdown fence, เลขข้อนำหน้า และคำซ้ำ → ทำความสะอาดแล้วผ่าน", async (t) => {
  t.after(restoreEnvAndFetch);
  setAiEnv();

  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: [
                "```json",
                JSON.stringify({
                  questions: [
                    "1.   ยี่ห้อและรุ่นอุปกรณ์  ",
                    "2) ยี่ห้อและรุ่นอุปกรณ์",
                    "- อาการเสียที่พบ",
                    "• สถานะประกัน",
                    "5. ที่อยู่หน้างาน",
                    "6. วันนัดหมายที่สะดวก",
                  ],
                }),
                "```",
              ].join("\n"),
            },
          },
        ],
      }),
      { status: 200 }
    )) as typeof fetch;

  const result = await generateRepairQuestions({ category: "ซ่อมเครื่องซักผ้า", count: 5 });

  assert.equal(result.source, "ai");
  assert.deepEqual(result.questions, [
    "ยี่ห้อและรุ่นอุปกรณ์",
    "อาการเสียที่พบ",
    "สถานะประกัน",
    "ที่อยู่หน้างาน",
    "วันนัดหมายที่สะดวก",
  ]);
});

test("ไม่ได้ตั้ง AI_API_KEY → สลับเป็น Fallback ตามหมวดโดยไม่เรียก fetch", async (t) => {
  t.after(restoreEnvAndFetch);
  setAiEnv({ AI_API_KEY: "" });

  let fetchCalled = false;
  globalThis.fetch = (async () => {
    fetchCalled = true;
    throw new Error("should not call fetch");
  }) as typeof fetch;

  const airResult = await generateRepairQuestions({
    category: "งานแอร์และเครื่องทำความเย็น",
    count: 5,
  });
  assert.equal(fetchCalled, false);
  assert.equal(airResult.source, "fallback");
  assert.equal(airResult.fallbackReason, "AI_NOT_CONFIGURED");
  assert.equal(airResult.questions.length, 5);
  assert.equal(airResult.questions[1], "ขนาด BTU ของเครื่อง");

  const customResult = await generateRepairQuestions({
    category: "ซ่อมเครื่องดนตรี",
    count: 5,
  });
  assert.equal(customResult.source, "fallback");
  assert.equal(customResult.fallbackReason, "AI_NOT_CONFIGURED");
  assert.equal(customResult.questions.length, 5);
});

test("LLM คืน HTTP 500 → สลับเป็น Fallback (AI_REQUEST_FAILED)", async (t) => {
  t.after(restoreEnvAndFetch);
  setAiEnv();

  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ error: "Internal error" }), { status: 500 })) as typeof fetch;

  const result = await generateRepairQuestions({ category: "อู่ซ่อมรถยนต์และเช็กระยะ", count: 5 });

  assert.equal(result.source, "fallback");
  assert.equal(result.fallbackReason, "AI_REQUEST_FAILED");
  assert.equal(result.questions.length, 5);
  assert.equal(result.questions[1], "เลขทะเบียนรถ");
});

test("LLM เกิน Timeout (AbortController) → สลับเป็น Fallback (AI_TIMEOUT)", async (t) => {
  t.after(restoreEnvAndFetch);
  setAiEnv({ AI_TIMEOUT_MS: "1000" });

  globalThis.fetch = ((_input: string | URL | Request, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => {
        const err = new Error("The operation was aborted");
        err.name = "AbortError";
        reject(err);
      });
    })) as typeof fetch;

  const result = await generateRepairQuestions({ category: "ซ่อมมือถือและอุปกรณ์ไอที", count: 5 });

  assert.equal(result.source, "fallback");
  assert.equal(result.fallbackReason, "AI_TIMEOUT");
  assert.equal(result.questions.length, 5);
});

test("LLM คืน JSON พังหรือไม่ผ่าน Zod → สลับเป็น Fallback (AI_INVALID_OUTPUT)", async (t) => {
  t.after(restoreEnvAndFetch);
  setAiEnv();

  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ questions: ["ข้อเดียว"] }) } }],
      }),
      { status: 200 }
    )) as typeof fetch;

  const result = await generateRepairQuestions({ category: "ซ่อมปั๊มน้ำ", count: 5 });

  assert.equal(result.source, "fallback");
  assert.equal(result.fallbackReason, "AI_INVALID_OUTPUT");
  assert.equal(result.questions.length, 5);
});

test("Controller generateProjectQuestions: ตรวจสอบ Auth, Zod Validation และ Response", async (t) => {
  t.after(restoreEnvAndFetch);
  setAiEnv({ AI_API_KEY: "" });

  // 1) ไม่มี req.user → 401
  const res401 = mockRes();
  const nextErrors1: unknown[] = [];
  await generateProjectQuestions(
    { body: { category: "ซ่อมแอร์" } } as any,
    res401 as any,
    (err?: unknown) => nextErrors1.push(err)
  );
  assert.equal(res401.statusCode, 401);
  assert.equal(nextErrors1.length, 0);

  // 2) Input validation fail (category สั้นเกินไป) → โยน ZodError ให้ next
  const resInvalid = mockRes();
  const nextErrors2: unknown[] = [];
  await generateProjectQuestions(
    {
      user: { id: "u1", role: "CUSTOMER", name: "Tester", phone: "0812345678" },
      body: { category: "ก" },
    } as any,
    resInvalid as any,
    (err?: unknown) => nextErrors2.push(err)
  );
  assert.equal(nextErrors2.length, 1);
  assert.ok(nextErrors2[0] instanceof ZodError);

  // 3) Input ถูกต้อง → 200 พร้อมมาตรฐาน { success: true, data: { questions, source } }
  const resOk = mockRes();
  const nextErrors3: unknown[] = [];
  await generateProjectQuestions(
    {
      user: { id: "u1", role: "CUSTOMER", name: "Tester", phone: "0812345678" },
      body: { category: "ร้านซ่อมเครื่องชงกาแฟ", storeName: "คอฟฟี่ฟิกซ์" },
    } as any,
    resOk as any,
    (err?: unknown) => nextErrors3.push(err)
  );
  assert.equal(nextErrors3.length, 0);
  assert.equal(resOk.statusCode, 200);
  const body = resOk.body as {
    success: boolean;
    data: { questions: string[]; source: string; fallbackReason?: string };
  };
  assert.equal(body.success, true);
  assert.equal(body.data.source, "fallback");
  assert.equal(body.data.questions.length, 5);
});
