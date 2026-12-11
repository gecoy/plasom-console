import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import {
  getLineChannels, getLineConversations, getLineMessages, sendLineTextMessage,
  type LineChannel, type LineConversation, type LineMessagePage,
} from '../lineChatApi';
import { LINE_TEXT_LIMIT, mergeLineConversations, mergeLineHistory, mergeLatestById, uniqueById } from './lineChatState';

const button = 'rounded-lg border border-slate-600 px-3 py-2 text-sm text-slate-200 hover:bg-slate-700 disabled:opacity-50';
const panel = 'min-w-0 space-y-3 rounded-xl border border-slate-700 bg-slate-900 p-4 text-slate-100';

function time(value: string) {
  return new Date(value).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' });
}

function errorMessage(error: unknown, fallback: string) {
  const message = isAxiosError(error) ? error.response?.data?.error : undefined;
  return typeof message === 'string' && message.length ? message : fallback;
}

const conversationStatus = { OPEN: 'เปิด', RESOLVED: 'แก้ไขแล้ว', ARCHIVED: 'เก็บถาวร' };
const deliveryStatus = { RECEIVED: '', PENDING: 'กำลังส่ง', SENT: 'ส่งแล้ว', FAILED: 'ส่งไม่สำเร็จ' };

export function LineCustomerChatTab({ projectId }: { projectId: string }) {
  const [channelId, setChannelId] = useState('');
  const channels = useQuery({
    queryKey: ['customer-line', projectId, 'channels'],
    queryFn: ({ signal }) => getLineChannels(projectId, signal),
    retry: false,
  });
  const channel = channels.data?.find((item) => item.id === channelId) ?? channels.data?.[0];
  const activeChannels = channels.data?.filter((item) => item.status === 'ACTIVE' && item.hasCredentials) ?? [];
  return (
    <section className="space-y-4" aria-labelledby="line-customer-title">
      <h2 id="line-customer-title" className="text-xl font-bold">Customer LINE Chat</h2>
      {channels.isPending && <p role="status">กำลังโหลด LINE OA…</p>}
      {channels.isError && (
        <div className={panel}>
          <p role="alert">{errorMessage(channels.error, 'โหลด LINE OA ไม่สำเร็จ')}</p>
          <button className={button} disabled={channels.isFetching} onClick={() => void channels.refetch()}>ลองใหม่</button>
        </div>
      )}
      {channels.isSuccess && !channel && <p className={panel}>ยังไม่มี LINE OA สำหรับโปรเจกต์นี้</p>}
      {channel && (
        <>
          <label className="flex flex-wrap items-center gap-2">
            <span>LINE OA</span>
            <select className={button + ' max-w-full bg-slate-900'} value={channel.id} onChange={(event) => setChannelId(event.target.value)}>
              {channels.data?.map((item) => <option key={item.id} value={item.id}>
                {item.name}{item.status === 'INACTIVE' ? ' (ปิดใช้งาน)' : !item.hasCredentials ? ' (ยังไม่ได้ตั้งค่าการเชื่อมต่อ)' : ''}
              </option>)}
            </select>
          </label>
          <LineChat key={channel.id} projectId={projectId} channelId={channel.id} activeChannels={activeChannels} />
        </>
      )}
    </section>
  );
}

function LineChat({
  projectId, channelId, activeChannels,
}: { projectId: string; channelId: string; activeChannels: LineChannel[] }) {
  const [selectedId, setSelectedId] = useState<string>();
  const queryClient = useQueryClient();
  const listKey = useMemo(() => ['customer-line', projectId, 'conversations', channelId], [projectId, channelId]);
  const query = useInfiniteQuery({
    queryKey: listKey,
    queryFn: ({ pageParam, signal }) => getLineConversations(projectId, channelId, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    retry: false,
  });
  const latest = useQuery({
    queryKey: [...listKey, 'latest'],
    queryFn: ({ signal }) => getLineConversations(projectId, channelId, null, signal),
    enabled: query.isSuccess,
    initialData: query.data?.pages[0],
    refetchInterval: 30_000,
    retry: false,
  });
  useEffect(() => {
    if (!latest.data) return;
    queryClient.setQueryData<InfiniteData<Awaited<ReturnType<typeof getLineConversations>>>>(listKey, (old) => {
      if (!old || old.pages[0] === latest.data) return old;
      const pages = old.pages.slice();
      pages[0] = latest.data;
      return { ...old, pages };
    });
  }, [latest.data, listKey, queryClient]);
  const items = mergeLineConversations(
    uniqueById(query.data?.pages.flatMap((page) => page.items) ?? []),
    latest.data?.items ?? [],
  );
  const selected = items.find((item) => item.id === selectedId);

  return (
      <div className="grid gap-4 lg:grid-cols-[minmax(14rem,1fr)_2fr]">
        <section className={panel} aria-label="รายการบทสนทนา">
          <button className={button} disabled={query.isFetching || latest.isFetching} onClick={() => {
            void query.refetch();
            void latest.refetch();
          }}>
            {query.isError || latest.isError ? 'ลองโหลดรายการอีกครั้ง' : 'รีเฟรชรายการ'}
          </button>
          {query.isPending && <p role="status">กำลังโหลดบทสนทนา…</p>}
          {query.isError && <p role="alert">{errorMessage(query.error, 'โหลดรายการบทสนทนา LINE ไม่สำเร็จ')}</p>}
          {latest.isError && query.isSuccess && <p role="alert">อัปเดตรายการบทสนทนาอัตโนมัติไม่สำเร็จ</p>}
          {query.isSuccess && !items.length && <p>บทสนทนาจะแสดงเมื่อลูกค้าส่งข้อความมาที่ LINE OA ของโปรเจกต์นี้</p>}
          <ul className="max-h-[60vh] space-y-2 overflow-y-auto">
            {items.map((item) => (
              <li key={item.id}>
                <button type="button" aria-pressed={selectedId === item.id}
                  className={'w-full rounded-lg border p-2 text-left [overflow-wrap:anywhere] ' +
                    (selectedId === item.id ? 'border-emerald-400 bg-emerald-950' : 'border-slate-700 hover:bg-slate-800')}
                  onClick={() => setSelectedId(item.id)}>
                  {item.customer.pictureUrl?.startsWith('https://') && (
                    <img src={item.customer.pictureUrl} alt="" referrerPolicy="no-referrer" loading="lazy" className="mb-1 size-8 rounded-full object-cover" />
                  )}
                  <span className="block font-medium">{item.customer.displayName || 'ลูกค้า LINE'}</span>
                  <span className="block text-xs text-slate-300">{conversationStatus[item.status]}</span>
                  {item.lastMessageType && <span className="block truncate text-sm text-slate-300">
                    {item.lastMessageType.toUpperCase() === 'TEXT' && item.lastMessageText
                      ? item.lastMessageText : 'ข้อความชนิดนี้ยังแสดงไม่ได้'}
                  </span>}
                  {item.lastMessageAt && <time className="text-xs text-slate-400" dateTime={item.lastMessageAt}>{time(item.lastMessageAt)}</time>}
                </button>
              </li>
            ))}
          </ul>
          {query.hasNextPage && <button className={button} disabled={query.isFetching} onClick={() => void query.fetchNextPage()}>
            {query.isFetchingNextPage ? 'กำลังโหลด…' : 'โหลดบทสนทนาเพิ่ม'}
          </button>}
        </section>
        {selected ? <LineThread
          key={selected.id}
          projectId={projectId}
          conversation={selected}
          activeChannels={activeChannels}
          onSent={() => {
            void queryClient.invalidateQueries({ queryKey: listKey });
          }}
        />
          : <p className={panel}>เลือกบทสนทนาเพื่อดูประวัติและตอบกลับลูกค้า</p>}
      </div>
  );
}

function LineThread({
  projectId, conversation, activeChannels, onSent,
}: {
  projectId: string;
  conversation: LineConversation;
  activeChannels: LineChannel[];
  onSent: () => void;
}) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState('');
  const sendingRef = useRef(false);
  const key = useMemo(
    () => ['customer-line', projectId, 'messages', conversation.channelId, conversation.id],
    [projectId, conversation.channelId, conversation.id],
  );
  const processedUpdate = useRef<LineMessagePage | undefined>(undefined);
  const query = useInfiniteQuery({
    queryKey: key,
    queryFn: ({ pageParam, signal }) => getLineMessages(projectId, conversation.id, { before: pageParam }, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextBeforeCursor ?? undefined,
    retry: false,
  });
  const afterCursor = query.data?.pages[0]?.nextAfterCursor ?? null;
  const updates = useQuery({
    queryKey: [...key, 'updates'],
    queryFn: ({ signal }) => {
      const cursor = afterCursor;
      if (!cursor) throw new Error('LINE message polling cursor is unavailable');
      return getLineMessages(projectId, conversation.id, { after: cursor }, signal);
    },
    enabled: Boolean(afterCursor),
    refetchInterval: 15_000,
    retry: false,
  });
  useEffect(() => {
    if (!updates.data || !updates.dataUpdatedAt) return;
    if (processedUpdate.current === updates.data) return;
    processedUpdate.current = updates.data;
    if (updates.data.items.length) {
      queryClient.setQueryData<InfiniteData<LineMessagePage>>(key, (old) => {
        if (!old || !old.pages.length) return old;
        const pages = old.pages.slice();
        pages[0] = {
          ...pages[0],
          items: mergeLatestById(pages[0].items, updates.data.items),
          nextAfterCursor: updates.data.nextAfterCursor ?? pages[0].nextAfterCursor,
        };
        return { ...old, pages };
      });
    }
  }, [key, queryClient, updates.data, updates.dataUpdatedAt]);
  const messages = mergeLineHistory(query.data?.pages ?? []);
  const canSend = activeChannels.length === 1 &&
    activeChannels[0].id === conversation.channelId &&
    Boolean(conversation.customer.lineUserId);
  const send = useMutation({
    mutationFn: ({ text }: { text: string }) => sendLineTextMessage(
      projectId, conversation.customer.lineUserId || '', text,
    ),
    onSuccess: async () => {
      setDraft('');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: key }),
      ]);
      onSent();
    },
    onSettled: () => {
      sendingRef.current = false;
    },
  });

  function submitMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || text.length > LINE_TEXT_LIMIT || !canSend || send.isPending || sendingRef.current) return;
    if (send.isError && !window.confirm('การส่งครั้งก่อนอาจสำเร็จแต่ไม่ได้รับการยืนยัน โปรดตรวจประวัติก่อนส่งซ้ำ คุณต้องการส่งอีกครั้งหรือไม่?')) {
      return;
    }
    sendingRef.current = true;
    send.mutate({ text });
  }

  return (
    <section className={panel} aria-label="ประวัติข้อความ">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold [overflow-wrap:anywhere]">{conversation.customer.displayName || 'ลูกค้า LINE'}</h3>
        <button className={button} disabled={query.isFetching || updates.isFetching} onClick={() => {
          void query.refetch();
          void updates.refetch();
        }}>
          {query.isError ? 'ลองโหลดประวัติอีกครั้ง' : 'รีเฟรชประวัติ'}
        </button>
      </div>
      {updates.isError && query.isSuccess && <p role="alert">อัปเดตข้อความใหม่อัตโนมัติไม่สำเร็จ</p>}
      {query.hasNextPage && <button className={button} disabled={query.isFetching} onClick={() => void query.fetchNextPage()}>
        {query.isFetchingNextPage ? 'กำลังโหลด…' : 'โหลดข้อความเก่า'}
      </button>}
      {query.isPending && <p role="status">กำลังโหลดประวัติ…</p>}
      {query.isError && <p role="alert">{errorMessage(query.error, 'โหลดประวัติข้อความไม่สำเร็จ')}</p>}
      {query.isSuccess && !messages.length && <p>ยังไม่มีข้อความในบทสนทนานี้</p>}
      <ol className="max-h-[52vh] space-y-2 overflow-y-auto">
        {messages.map((message) => {
          const outbound = message.direction === 'OUTBOUND';
          return (
            <li key={message.id} className={outbound ? 'flex justify-end' : 'flex justify-start'}>
              <div className={'max-w-[85%] rounded-lg p-3 ' + (outbound ? 'bg-emerald-900' : 'bg-slate-800')}>
                <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{message.messageType.toUpperCase() === 'TEXT' && message.text ? message.text : 'ข้อความชนิดนี้ยังแสดงไม่ได้'}</p>
                <div className="mt-1 text-xs text-slate-300">
                  {outbound ? 'แอดมิน' : 'ลูกค้า'} · <time dateTime={message.sentAt}>{time(message.sentAt)}</time>
                  {outbound && deliveryStatus[message.deliveryStatus] && ' · ' + deliveryStatus[message.deliveryStatus]}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
      <form className="space-y-2" onSubmit={submitMessage}>
        <label className="block text-sm" htmlFor="customer-line-draft">ข้อความตอบกลับ</label>
        <textarea
          id="customer-line-draft"
          className="w-full rounded-lg border border-slate-600 bg-slate-950 p-2 disabled:opacity-60"
          rows={3}
          value={draft}
          maxLength={LINE_TEXT_LIMIT}
          disabled={!canSend || send.isPending}
          aria-describedby="line-reply-help line-send-status"
          onChange={(event) => {
            setDraft(event.target.value);
            if (send.isError || send.isSuccess) send.reset();
          }}
        />
        <div className="flex flex-wrap items-center gap-3">
          <button className={button} type="submit"
            disabled={!canSend || send.isPending || !draft.trim() || draft.trim().length > LINE_TEXT_LIMIT}>
            {send.isPending ? 'กำลังส่ง…' : send.isError ? 'ส่งอีกครั้ง' : 'ส่งข้อความ'}
          </button>
          <span className="text-xs text-slate-400">{draft.length}/{LINE_TEXT_LIMIT}</span>
        </div>
        {!canSend && <p id="line-reply-help" className="text-sm text-amber-300">
          {activeChannels.length > 1
            ? 'ยังส่งไม่ได้อย่างปลอดภัย: ระบบส่งข้อความยังแยก LINE OA ของบทสนทนานี้ไม่ได้'
            : activeChannels.length === 0
              ? 'ยังไม่มี LINE OA ที่เปิดใช้งานและตั้งค่าการเชื่อมต่อ'
              : conversation.channelId !== activeChannels[0].id
                ? 'LINE OA ของบทสนทนานี้ไม่ได้เปิดใช้งาน'
                : 'ไม่มี LINE User ID สำหรับบทสนทนานี้'}
        </p>}
        {canSend && <p id="line-reply-help" className="text-xs text-slate-400">
          หากการเชื่อมต่อขัดข้องหลังส่ง ให้ตรวจประวัติข้อความก่อนกดส่งซ้ำ
        </p>}
        <div id="line-send-status" aria-live="polite">
          {send.isPending && <p role="status">กำลังส่งข้อความ…</p>}
          {send.isSuccess && <p role="status">ส่งข้อความแล้ว</p>}
          {send.isError && <p role="alert">
            {errorMessage(send.error, 'ส่งข้อความไม่สำเร็จ')}. ตรวจประวัติก่อนส่งซ้ำเพื่อหลีกเลี่ยงข้อความซ้ำ
          </p>}
        </div>
      </form>
    </section>
  );
}
