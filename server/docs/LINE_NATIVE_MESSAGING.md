# LINE Native Webhook & Messaging (WP2)

## Scope
This module is separate from BOTNOI Chatbot and BOTNOI Voicebot. It accepts LINE Messaging API webhooks, stores direct user-to-bot messages, and sends text replies through LINE Messaging API.

## Configure a LINE channel
Authenticated project owner endpoint:

`PUT /api/projects/:projectId/line-channel`

JSON body:
- `channelId`: LINE Messaging API channel ID
- `channelSecret`: channel secret
- `accessToken`: channel access token

Credentials are encrypted at rest with AES-256-GCM. The API never returns either credential. Configure `LINE_CREDENTIALS_ENCRYPTION_KEY` as a randomly generated 32-byte key encoded as 64 hexadecimal characters. Keep it in the server secret manager; losing it makes stored channel credentials undecryptable.

## Webhook URL
Set the LINE Developers Console webhook URL to:

`https://<your-api-host>/api/line/webhook/<LINE_CHANNEL_ID>`

The route uses the raw request bytes and verifies `X-Line-Signature` before JSON parsing. Enable webhook delivery in LINE Developers Console. Do not route this path through middleware that parses or rewrites JSON first.

## Send a text message
Authenticated project owner endpoint:

`POST /api/projects/:projectId/line/messages`

JSON body:
```json
{ "lineUserId": "Uxxxxxxxx", "text": "Hello" }
```

The backend resolves the enabled channel through the authenticated owner's project and sends using the stored access token. Tokens are never sent to the client.

## Persistence and ordering
- `LineWebhookEvent` has a unique (channelId, webhookEventId) constraint for redelivery deduplication.
- `LineMessage` has unique channel-scoped LINE message and source event IDs.
- `LineConversation` is unique by (channelId, lineUserId), only for source.type=user.
- Group and room events are logged as received events but never become customer conversations/messages.
- Older events may be stored, but preview fields update only when the incoming timestamp is newer.

## Migration
Run `npx prisma migrate deploy` in the server directory after backing up and confirming the target database. This branch includes the additive migration; it has not been applied to any database by this work.

## Supported events
All event envelopes with a LINE `webhookEventId` are recorded for idempotency. Customer messages are persisted for direct `source.type=user` message events with a message ID and timestamp. Text messages retain text. Non-text message types retain the type and message ID; media binaries/content URLs are not downloaded in this work package. Group/room messages and non-message events do not enter customer conversations.

## Failure behavior
Invalid signature returns 401. Unknown/disabled channel returns 404. Invalid raw-body content returns 400. Database failures return 5xx so LINE can redeliver. Duplicate event IDs are acknowledged without duplicate writes. LINE API errors are returned as gateway errors (or 429 when rate limited); no provider token or secret is included in responses.
