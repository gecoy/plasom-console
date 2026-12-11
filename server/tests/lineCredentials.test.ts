import assert from "node:assert/strict";
import test from "node:test";
import { decryptLineCredential, encryptLineCredential } from "../src/lib/lineCredentials";

const originalKey = process.env.LINE_CREDENTIALS_ENCRYPTION_KEY;
const validKey = "0123456789abcdef".repeat(4);

test("LINE credentials encrypt and decrypt using AES-256-GCM", () => {
  process.env.LINE_CREDENTIALS_ENCRYPTION_KEY = validKey;
  const secret = "line-channel-secret";
  const encrypted = encryptLineCredential(secret);
  assert.notEqual(encrypted, secret);
  assert.equal(decryptLineCredential(encrypted), secret);
  assert.notEqual(encryptLineCredential(secret), encrypted);
});

test("tampered encrypted LINE credentials are rejected", () => {
  process.env.LINE_CREDENTIALS_ENCRYPTION_KEY = validKey;
  const encrypted = encryptLineCredential("sensitive-token");
  const [iv, tag, data] = encrypted.split(".");
  const changed = data.slice(0, -2) + (data.endsWith("AA") ? "BB" : "AA");
  assert.throws(() => decryptLineCredential([iv, tag, changed].join(".")));
});

test("LINE credential encryption requires a 32-byte hex key", () => {
  process.env.LINE_CREDENTIALS_ENCRYPTION_KEY = "not-a-key";
  assert.throws(() => encryptLineCredential("secret"), /32-byte hex key/);
});

test.after(() => {
  if (originalKey === undefined) delete process.env.LINE_CREDENTIALS_ENCRYPTION_KEY;
  else process.env.LINE_CREDENTIALS_ENCRYPTION_KEY = originalKey;
});
