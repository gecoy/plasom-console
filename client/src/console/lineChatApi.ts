import api from '../lib/api';

export interface LineChannel {
  id: string;
  name: string;
  status: 'ACTIVE' | 'INACTIVE';
  hasCredentials: boolean;
}

export interface LineConversation {
  id: string;
  channelId: string;
  status: 'OPEN' | 'RESOLVED' | 'ARCHIVED';
  lastMessageText: string | null;
  lastMessageType: string | null;
  lastMessageAt: string | null;
  customer: { lineUserId: string | null; displayName: string | null; pictureUrl: string | null };
}

export interface LineMessage {
  id: string;
  direction: 'INBOUND' | 'OUTBOUND';
  messageType: string;
  text: string | null;
  deliveryStatus: 'RECEIVED' | 'PENDING' | 'SENT' | 'FAILED';
  sentAt: string;
}

export interface LineMessagePage {
  items: LineMessage[];
  nextBeforeCursor: string | null;
  nextAfterCursor: string | null;
}

function path(projectId: string) {
  return '/projects/' + encodeURIComponent(projectId) + '/line-chat';
}

export async function getLineChannels(projectId: string, signal: AbortSignal) {
  const { data } = await api.get<{ success: true; data: LineChannel[] }>(path(projectId) + '/channels', { signal });
  if (data?.success !== true || !Array.isArray(data.data)) throw new Error('Invalid LINE channel response');
  return data.data;
}

export async function getLineConversations(
  projectId: string, channelId: string, cursor: string | null, signal: AbortSignal, limit = 20,
) {
  const { data } = await api.get<{
    success: true;
    data: LineConversation[];
    pagination: { nextCursor: string | null };
  }>(path(projectId) + '/conversations', { params: { channelId, cursor, limit }, signal });
  if (data?.success !== true || !Array.isArray(data.data) || !data.pagination) {
    throw new Error('Invalid LINE conversation response');
  }
  return { items: data.data, nextCursor: data.pagination.nextCursor };
}

export async function getLineMessages(
  projectId: string,
  conversationId: string,
  cursor: { before?: string | null; after?: string | null },
  signal: AbortSignal,
) {
  const { data } = await api.get<{
    success: true;
    data: LineMessage[];
    pagination: { nextBeforeCursor: string | null; nextAfterCursor: string | null };
  }>(path(projectId) + '/conversations/' + encodeURIComponent(conversationId) + '/messages', {
    params: cursor, signal,
  });
  if (data?.success !== true || !Array.isArray(data.data) || !data.pagination) {
    throw new Error('Invalid LINE message response');
  }
  return {
    items: data.data,
    nextBeforeCursor: data.pagination.nextBeforeCursor,
    nextAfterCursor: data.pagination.nextAfterCursor,
  };
}

export async function sendLineTextMessage(projectId: string, lineUserId: string, text: string) {
  const { data } = await api.post<{
    success: true;
    data: { conversationId: string; sentAt: string };
  }>('/projects/' + encodeURIComponent(projectId) + '/line/messages', { lineUserId, text });
  if (
    data?.success !== true ||
    typeof data.data?.conversationId !== 'string' ||
    typeof data.data?.sentAt !== 'string'
  ) {
    throw new Error('Invalid LINE send response');
  }
  return data.data;
}
