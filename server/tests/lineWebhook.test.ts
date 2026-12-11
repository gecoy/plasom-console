import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import {
  isNewerLineEvent,
  normalizeLineCustomerMessage,
  parseLineWebhookPayload,
  verifyLineSignature,
  verifyAndNormalizeLineWebhook,
} from "../src/lib/lineWebhook";

const secret = "line-channel-secret-for-tests";
const raw = Buffer.from(JSON.stringify({ destination: "Ubot", events: [] }));
const signature = createHmac("sha256", secret).update(raw).digest("base64");

test("verifies LINE signature against exact raw request bytes", () => {
  assert.equal(verifyLineSignature(raw, signature, secret), true);
  assert.equal(verifyLineSignature(Buffer.from(raw.toString() + " "), signature, secret), false);
  assert.equal(verifyLineSignature(raw, undefined, secret), false);
  assert.equal(verifyLineSignature(raw, signature, ""), false);
});

test("parses a webhook payload containing multiple events", () => {
  assert.equal(parseLineWebhookPayload(raw).events?.length, 0);
  assert.throws(() => parseLineWebhookPayload(Buffer.from("[]")), /JSON object/);
  assert.throws(() => parseLineWebhookPayload(Buffer.from("{}")), /events array/);
});

test("normalizes only direct 1:1 user message events", () => {
  const event = {
    type: "message",
    webhookEventId: "event-1",
    timestamp: 1_700_000_000_000,
    deliveryContext: { isRedelivery: true },
    source: { type: "user" as const, userId: "Ucustomer" },
    message: { id: "message-1", type: "text", text: "hello" },
  };
  assert.deepEqual(normalizeLineCustomerMessage(event), {
    eventId: "event-1",
    messageId: "message-1",
    userId: "Ucustomer",
    timestamp: new Date(1_700_000_000_000),
    messageType: "text",
    text: "hello",
    isRedelivery: true,
  });
  assert.equal(normalizeLineCustomerMessage({
    ...event, source: { type: "group", groupId: "Cgroup" },
  }), null);
  assert.equal(normalizeLineCustomerMessage({
    ...event, source: { type: "room", roomId: "Rroom" },
  }), null);
  assert.equal(normalizeLineCustomerMessage({
    ...event, source: { type: "user" },
  }), null);
});

test("keeps non-text message metadata without inventing text", () => {
  const result = normalizeLineCustomerMessage({
    type: "message",
    webhookEventId: "event-2",
    timestamp: 1_700_000_000_000,
    source: { type: "user", userId: "Ucustomer" },
    message: { id: "message-2", type: "image" },
  });
  assert.equal(result?.messageType, "image");
  assert.equal(result?.text, null);
});

test("prevents stale events from replacing newer conversation state", () => {
  const current = new Date(2_000);
  assert.equal(isNewerLineEvent(new Date(3_000), current), true);
  assert.equal(isNewerLineEvent(new Date(2_000), current), false);
  assert.equal(isNewerLineEvent(new Date(1_000), current), false);
  assert.equal(isNewerLineEvent(new Date(1_000), null), true);
});

test("verifies raw bytes before parsing and filters non-customer events", () => {
  const payload = Buffer.from(JSON.stringify({
    destination: "Ubot",
    events: [
      {
        type: "message",
        webhookEventId: "direct-event",
        timestamp: 1_700_000_000_000,
        source: { type: "user", userId: "Ucustomer" },
        message: { id: "direct-message", type: "text", text: "hello" },
      },
      {
        type: "message",
        webhookEventId: "group-event",
        timestamp: 1_700_000_000_000,
        source: { type: "group", groupId: "Cgroup" },
        message: { id: "group-message", type: "text", text: "group" },
      },
    ],
  }));
  const sig = createHmac("sha256", secret).update(payload).digest("base64");
  const result = verifyAndNormalizeLineWebhook(payload, sig, secret);
  assert.equal(result.customerMessages.length, 1);
  assert.equal(result.customerMessages[0].eventId, "direct-event");
  assert.equal(result.ignoredEventCount, 1);
  assert.throws(
    () => verifyAndNormalizeLineWebhook(payload, "invalid", secret),
    /INVALID_LINE_SIGNATURE/
  );
});
