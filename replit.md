Outlook Webmail Client
A full-featured Outlook webmail interface that proxies Microsoft Graph API calls, with AI email analysis powered by OpenAI.

Run & Operate
pnpm --filter @workspace/api-server run dev — run the API server (port 5000)
pnpm --filter @workspace/webmail run dev — run the frontend (port assigned by Replit)
pnpm run typecheck — full typecheck across all packages
pnpm run build — typecheck + build all packages
pnpm --filter @workspace/api-spec run codegen — regenerate API hooks and Zod schemas from the OpenAPI spec
Required env: DATABASE_URL — Postgres connection string (not yet used)
Optional env: OPENAI_API_KEY — for AI email analysis feature
Stack
pnpm workspaces, Node.js 24, TypeScript 5.9
Frontend: React + Vite + Tailwind CSS + shadcn/ui + Wouter + TanStack Query
API: Express 5 (proxy to Microsoft Graph API)
Validation: Zod (zod/v4), drizzle-zod
API codegen: Orval (from OpenAPI spec)
Build: esbuild (CJS bundle)
Where things live
lib/api-spec/openapi.yaml — OpenAPI spec (source of truth for API contract)
artifacts/webmail/src/ — React frontend
App.tsx — router setup
components/layout/ — sidebar + main layout
components/email/ — MessageList, ReadingPane, ComposeModal, AiAnalysisPanel
pages/ — FolderPage (inbox/sent/drafts/etc), ContactsPage, ConversationsPage
artifacts/api-server/src/routes/email.ts — email proxy routes
artifacts/api-server/src/routes/contacts.ts — contacts proxy routes
Architecture decisions
Token forwarding: The API server reads Authorization: Bearer <token> from each request and forwards it to Microsoft Graph API. Auth is handled externally per the spec.
Contract-first: OpenAPI spec in lib/api-spec/openapi.yaml gates both the Zod server validators and React Query hooks via Orval codegen.
Proxy pattern: The backend is a thin proxy to Graph API — no local DB is needed for core email features. The AI analysis endpoint calls OpenAI.
Folder navigation: All folder views (inbox, sent, drafts, outbox, archive, deleted, junk) use the same FolderPage component, parameterized by folder name.
Product
Email management: View, send, reply, forward, delete, archive, and move emails across all Outlook folders
Reading pane: 3-column layout (sidebar → message list → reading pane)
Compose: Full compose with To/CC/BCC, subject, importance selector
AI Analysis: Per-email analysis panel (summary, sentiment, action items, suggested reply, key topics)
Contacts: View and create contacts
Conversations: Search and browse threaded conversation history
Stats: Sidebar shows live unread counts per folder
User preferences
Populate as you build.

Gotchas
Bearer token must be passed in Authorization header by the client — auth is handled externally (OAuth token storage is outside this app's scope per spec)
OPENAI_API_KEY must be set for AI analysis to work; endpoint returns 502 without it
The /email/messages endpoint uses $search which requires ConsistencyLevel: eventual in some Graph tenants
Body schema naming: never use <OperationIdPascal>Body for component names — causes TS2308 collision in lib/api-zod
Pointers
See the pnpm-workspace skill for workspace structure, TypeScript setup, and package details