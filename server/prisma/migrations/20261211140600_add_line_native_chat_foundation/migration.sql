-- CreateEnum
CREATE TYPE "LineChannelStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "LineConversationType" AS ENUM ('CUSTOMER_1TO1');

-- CreateEnum
CREATE TYPE "LineConversationStatus" AS ENUM ('OPEN', 'RESOLVED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "LineMessageDirection" AS ENUM ('INBOUND', 'OUTBOUND');

-- CreateEnum
CREATE TYPE "LineMessageType" AS ENUM ('TEXT', 'IMAGE', 'VIDEO', 'AUDIO', 'FILE', 'STICKER', 'LOCATION', 'UNSUPPORTED');

-- CreateEnum
CREATE TYPE "LineMessageDeliveryStatus" AS ENUM ('RECEIVED', 'PENDING', 'SENT', 'FAILED');

-- CreateTable
CREATE TABLE "LineChannel" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "lineChannelId" TEXT NOT NULL,
    "lineDestination" TEXT,
    "channelSecretEnc" TEXT,
    "channelAccessTokenEnc" TEXT,
    "status" "LineChannelStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LineChannel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LineCustomer" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "lineUserId" TEXT NOT NULL,
    "displayName" TEXT,
    "pictureUrl" TEXT,
    "statusMessage" TEXT,
    "profileSyncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LineCustomer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LineConversation" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "conversationType" "LineConversationType" NOT NULL DEFAULT 'CUSTOMER_1TO1',
    "status" "LineConversationStatus" NOT NULL DEFAULT 'OPEN',
    "lastMessageId" TEXT,
    "lastMessageText" TEXT,
    "lastMessageType" "LineMessageType",
    "lastMessageDirection" "LineMessageDirection",
    "lastMessageAt" TIMESTAMP(3),
    "unreadCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LineConversation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LineMessage" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "direction" "LineMessageDirection" NOT NULL,
    "messageType" "LineMessageType" NOT NULL,
    "text" TEXT,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "lineMessageId" TEXT,
    "lineWebhookEventId" TEXT,
    "deliveryStatus" "LineMessageDeliveryStatus" NOT NULL DEFAULT 'RECEIVED',
    "deliveryError" TEXT,
    "sentByUserId" TEXT,
    "sentAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LineMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LineChannel_projectId_status_idx" ON "LineChannel"("projectId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "LineChannel_projectId_lineChannelId_key" ON "LineChannel"("projectId", "lineChannelId");

-- CreateIndex
CREATE UNIQUE INDEX "LineChannel_lineDestination_key" ON "LineChannel"("lineDestination");

-- CreateIndex
CREATE INDEX "LineCustomer_projectId_channelId_idx" ON "LineCustomer"("projectId", "channelId");

-- CreateIndex
CREATE UNIQUE INDEX "LineCustomer_projectId_channelId_lineUserId_key" ON "LineCustomer"("projectId", "channelId", "lineUserId");

-- CreateIndex
CREATE INDEX "LineConversation_projectId_lastMessageAt_id_idx" ON "LineConversation"("projectId", "lastMessageAt" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "LineConversation_projectId_channelId_status_lastMessageAt_idx" ON "LineConversation"("projectId", "channelId", "status", "lastMessageAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "LineConversation_projectId_channelId_customerId_key" ON "LineConversation"("projectId", "channelId", "customerId");

-- CreateIndex
CREATE INDEX "LineMessage_conversationId_sentAt_id_idx" ON "LineMessage"("conversationId", "sentAt" ASC, "id" ASC);

-- CreateIndex
CREATE INDEX "LineMessage_projectId_conversationId_sentAt_id_idx" ON "LineMessage"("projectId", "conversationId", "sentAt" DESC, "id" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "LineMessage_channelId_lineMessageId_key" ON "LineMessage"("channelId", "lineMessageId");

-- CreateIndex
CREATE UNIQUE INDEX "LineMessage_channelId_lineWebhookEventId_key" ON "LineMessage"("channelId", "lineWebhookEventId");

-- AddForeignKey
ALTER TABLE "LineChannel" ADD CONSTRAINT "LineChannel_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LineCustomer" ADD CONSTRAINT "LineCustomer_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LineCustomer" ADD CONSTRAINT "LineCustomer_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "LineChannel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LineConversation" ADD CONSTRAINT "LineConversation_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LineConversation" ADD CONSTRAINT "LineConversation_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "LineChannel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LineConversation" ADD CONSTRAINT "LineConversation_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "LineCustomer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LineMessage" ADD CONSTRAINT "LineMessage_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LineMessage" ADD CONSTRAINT "LineMessage_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "LineChannel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LineMessage" ADD CONSTRAINT "LineMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "LineConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LineMessage" ADD CONSTRAINT "LineMessage_sentByUserId_fkey" FOREIGN KEY ("sentByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
