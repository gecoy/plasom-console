# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend enabling type-aware lint rules by installing `oxlint-tsgolint` and editing `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
```

See the [Oxlint rules documentation](https://oxc.rs/docs/guide/usage/linter/rules) for the full list of rules and categories.

## Customer LINE Chat

Open **Customer LINE Chat** in an authenticated live project and select its
LINE OA. It uses the existing project JWT and API client:

- `GET /api/projects/:projectId/line-chat/channels`
- `GET /api/projects/:projectId/line-chat/conversations` with `channelId`, `cursor`, and `limit`
- `GET /api/projects/:projectId/line-chat/conversations/:conversationId/messages` with `before` for history and `after` for new-message polling
- `POST /api/projects/:projectId/line/messages` with `{ "lineUserId": "...", "text": "..." }`

Conversation previews refresh every 30 seconds; an open message thread polls
for new messages every 15 seconds. The composer is enabled only when the
selected conversation belongs to the project's sole active LINE OA. This is
necessary because the current send endpoint selects an enabled channel at
project scope rather than accepting a conversation/channel ID. With multiple
active LINE OAs, sending is intentionally disabled to prevent sending from
the wrong account.

Run `npm run test --workspace=client` and `npm run build --workspace=client`
from the repository root. The backend must include the Work Package 1 read
routes and the Work Package 2 send route, with their database migrations
applied. Verify project owner access, LINE OA and conversation switching,
pagination, polling after webhook delivery, and sending with one active LINE
OA in a test environment.
