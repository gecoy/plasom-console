import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeLatestById, mergeLineConversations, mergeLineHistory, uniqueById } from '../src/console/tabs/lineChatState.ts';

test('overlapping pages preserve server order and newest copy', () => {
  assert.deepEqual(uniqueById([{ id: '2' }, { id: '1' }, { id: '2', stale: true }]), [{ id: '2' }, { id: '1' }]);
});

test('history prepends older pages without reversing messages inside each page', () => {
  const pages = [
    { items: [{ id: '3', text: 'updated' }, { id: '4', text: 'newest' }] },
    { items: [{ id: '1', text: 'oldest' }, { id: '2', text: 'older' }, { id: '3', text: 'stale' }] },
  ];
  assert.deepEqual(mergeLineHistory(pages), [
    { id: '1', text: 'oldest' },
    { id: '2', text: 'older' },
    { id: '3', text: 'updated' },
    { id: '4', text: 'newest' },
  ]);
  assert.equal(pages[0].items[0].id, '3');
});

test('poll updates replace duplicate message data and append new messages once', () => {
  assert.deepEqual(
    mergeLatestById(
      [{ id: 'm1', deliveryStatus: 'PENDING' }],
      [{ id: 'm1', deliveryStatus: 'SENT' }, { id: 'm2', deliveryStatus: 'RECEIVED' }],
    ),
    [{ id: 'm1', deliveryStatus: 'SENT' }, { id: 'm2', deliveryStatus: 'RECEIVED' }],
  );
});

test('conversation refresh replaces stale rows and keeps newest-first ordering', () => {
  const merged = mergeLineConversations(
    [
      { id: 'c1', lastMessageAt: '2026-12-10T10:00:00Z', lastMessageText: 'old' },
      { id: 'c2', lastMessageAt: null, lastMessageText: null },
    ],
    [
      { id: 'c1', lastMessageAt: '2026-12-11T10:00:00Z', lastMessageText: 'new' },
      { id: 'c3', lastMessageAt: '2026-12-11T09:00:00Z', lastMessageText: 'latest other' },
    ],
  );
  assert.deepEqual(merged.map((item) => item.id), ['c1', 'c3', 'c2']);
  assert.equal(merged[0].lastMessageText, 'new');
});
