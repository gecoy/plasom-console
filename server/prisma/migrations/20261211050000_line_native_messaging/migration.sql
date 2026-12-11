CREATE TYPE "LineMessageDirection" AS ENUM ('INBOUND', 'OUTBOUND');

CREATE TABLE "LineChannel" (
  "id" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "channelId" TEXT NOT NULL,
  "channelSecretEncrypted" TEXT NOT NULL,
  "accessTokenEncrypted" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "LineChannel_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LineConversation" (
  "id" TEXT NOT NULL,
  "channelId" TEXT NOT NULL,
  "lineUserId" TEXT NOT NULL,
  "lastMessageAt" TIMESTAMP(3),
  "lastMessageText" TEXT,
  "lastMessageType" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "LineConversation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LineWebhookEvent" (
  "id" TEXT NOT NULL,
  "channelId" TEXT NOT NULL,
  "webhookEventId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "eventTimestamp" TIMESTAMP(3),
  "processedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LineWebhookEvent_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LineMessage" (
  "id" TEXT NOT NULL,
  "channelId" TEXT NOT NULL,
  "conversationId" TEXT NOT NULL,
  "lineMessageId" TEXT,
  "sourceEventId" TEXT,
  "direction" "LineMessageDirection" NOT NULL,
  "messageType" TEXT NOT NULL,
  "text" TEXT,
  "sentAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LineMessage_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LineChannel_channelId_key" ON "LineChannel"("channelId");
CREATE INDEX "LineChannel_projectId_enabled_idx" ON "LineChannel"("projectId", "enabled");
CREATE UNIQUE INDEX "LineConversation_channelId_lineUserId_key" ON "LineConversation"("channelId", "lineUserId");
CREATE INDEX "LineConversation_channelId_lastMessageAt_idx" ON "LineConversation"("channelId", "lastMessageAt");
CREATE UNIQUE INDEX "LineWebhookEvent_channelId_webhookEventId_key" ON "LineWebhookEvent"("channelId", "webhookEventId");
CREATE INDEX "LineWebhookEvent_channelId_processedAt_idx" ON "LineWebhookEvent"("channelId", "processedAt");
CREATE UNIQUE INDEX "LineMessage_channelId_lineMessageId_key" ON "LineMessage"("channelId", "lineMessageId");
CREATE UNIQUE INDEX "LineMessage_channelId_sourceEventId_key" ON "LineMessage"("channelId", "sourceEventId");
CREATE INDEX "LineMessage_conversationId_sentAt_idx" ON "LineMessage"("conversationId", "sentAt");

ALTER TABLE "LineChannel" ADD CONSTRAINT "LineChannel_projectId_fkey"
  FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LineConversation" ADD CONSTRAINT "LineConversation_channelId_fkey"
  FOREIGN KEY ("channelId") REFERENCES "LineChannel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LineWebhookEvent" ADD CONSTRAINT "LineWebhookEvent_channelId_fkey"
  FOREIGN KEY ("channelId") REFERENCES "LineChannel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LineMessage" ADD CONSTRAINT "LineMessage_channelId_fkey"
  FOREIGN KEY ("channelId") REFERENCES "LineChannel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LineMessage" ADD CONSTRAINT "LineMessage_conversationId_fkey"
  FOREIGN KEY ("conversationId") REFERENCES "LineConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
