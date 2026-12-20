# Sahayak AI — Project Plan

> An AI customer-support agent that small businesses add to their website with one line of code. It answers from the business's own documents, streams replies in real time, and hands the chat to a human when it can't help. The AI provider (Gemini, OpenAI, Claude, or any OpenAI-compatible server) is chosen in the dashboard, so it can be switched without touching code.

| | |
|---|---|
| **Status** | MVP complete, plus AI assist and AI actions (§4): 67 unit tests and 99 end-to-end checks passing. Everything except AI actions also had a full pass with live Gemini (§11). User guide: [USER_GUIDE.md](USER_GUIDE.md) |
| **Stack** | MongoDB · Express 5 · React 19 · Node.js 20+ (MERN), Socket.IO, Tailwind CSS v4 |
| **AI** | Retrieval-augmented generation (RAG), tool calling, streaming, pluggable LLM providers |
| **Default provider** | Google Gemini free tier (chat `gemini-flash-latest`, embeddings `gemini-embedding-001`) |
| **Last updated** | 20 December 2026 |

---

## 1. Problem and goals

**Problem.** Small online businesses answer the same questions all day: shipping times, refund rules, store hours, order problems. Hiring support staff is expensive. Scripted chatbots are rigid, and a plain LLM chatbot invents answers. The owners also can't commit to one AI vendor, because prices, free tiers and model quality keep changing.

**Goals**

1. **Answer from the business's own content.** Owners upload PDFs, Word files and web pages, or type FAQs. The bot answers only from that knowledge and says so when it doesn't know.
2. **Never trap a customer with a bot.** The AI (or the visitor) can hand the chat to a human. Agents reply from a shared inbox, live.
3. **Provider freedom.** Start free on Gemini. Switch to OpenAI, Claude, Groq, a local Ollama model or anything OpenAI-compatible from the UI, with no code change and no redeploy.
4. **Five-minute setup.** Sign up, add knowledge, copy one `<script>` tag.
5. **Production-minded engineering.** Multi-tenant data isolation, encrypted secrets, rate limits, SSRF protection and automated tests.

**Non-goals for the MVP:** billing and plans, WhatsApp, email or voice channels, a ticketing system, and a multi-language dashboard. The bot itself replies in the customer's language.

## 2. Users

| Persona | What they need | Where they work |
|---|---|---|
| **Business owner (admin)** | Set up the bot, teach it, pick the AI model, see if it's helping | Dashboard: Overview, Bots, AI providers |
| **Support agent** | See which chats need a human, reply fast, hand back to AI | Dashboard: Inbox |
| **Website visitor** | A quick, correct answer, or a real person | Chat widget on the business's site |
| **Developer (integrator)** | A copy-paste embed that doesn't break their site | Install tab: snippet, inline mode, JS API |

## 3. MVP user stories

| # | As a… | I want to… | Acceptance criteria | Status |
|---|---|---|---|---|
| 1 | Owner | sign up and get a workspace | Register creates org + owner user. JWT login. Every query is scoped to the org. | ✅ Done |
| 2 | Owner | create several bots | Each bot has its own knowledge, tone, instructions, welcome message, colours and allowed domains | ✅ Done |
| 3 | Owner | teach the bot from files, URLs and text | PDF, DOCX, TXT, MD, CSV, JSON and HTML up to 10 MB. Web pages imported safely. Indexing status shown live. Failed sources can be retried. | ✅ Done |
| 4 | Visitor | get answers grounded in that knowledge | Top-5 relevant chunks are retrieved. The prompt forbids inventing facts. Sources are stored with each answer. | ✅ Done |
| 5 | Visitor | see the answer appear as it's written | Replies stream token by token over Server-Sent Events | ✅ Done |
| 6 | Visitor | talk to a human | "Talk to a human" button, plus a `handoff_to_human` tool the AI can call. The visitor can leave an email. | ✅ Done |
| 7 | Agent | handle handed-off chats live | Inbox with status filters, unread counts, realtime updates, reply, hand back to AI, resolve | ✅ Done |
| 8 | Owner | choose the AI provider in the UI | Per-workspace chat and embedding model. API keys are verified on save and stored encrypted. Live model list. "Test" button. | ✅ Done |
| 9 | Owner | change the embedding model safely | Sources indexed with the old model are flagged as stale, and one click re-indexes them | ✅ Done |
| 10 | Developer | embed with one line | `<script src=".../widget.js" data-bot-id="…">`. Shadow DOM isolates the styles. Inline mode is available. | ✅ Done |
| 11 | Owner | see if the bot is helping | Conversations, AI resolution rate, handoffs, reply time, 👍/👎 ratings, token usage, daily chart, setup checklist | ✅ Done |
| 12 | Owner | try the bot before going live | Live preview inside the dashboard. Preview chats are labelled and excluded from analytics. | ✅ Done |

## 4. Scope and roadmap

### MVP (done)
Everything in §3, plus a demo website page, provider-error explanations in plain language (for example "rate limited, retry in 20 s"), and graceful fallbacks when a provider fails.

### AI assist (done)
These features use the workspace's chat model to make the team faster and help the bot improve. The code lives in `server/src/services/assist/`. Each feature works with every chat provider. It uses plain prompts that ask for JSON, read by a tolerant parser with one retry, instead of a vendor-specific structured-output API.

| # | As a… | I want to… | Acceptance criteria | Status |
|---|---|---|---|---|
| 13 | Agent | understand a handed-off chat in seconds | When the AI or the visitor hands a chat over, a summary is generated in the background. It covers what the customer wants, the mood (positive / neutral / negative / frustrated), a topic and a suggested next step. Agents can also **Summarize** and **Refresh** on demand. The summary is flagged as outdated after new messages. Upset customers get a badge in the chat list. | ✅ Done |
| 14 | Agent | reply faster without losing control | **Suggest reply** drafts the next message from the transcript and the retrieved knowledge, in the bot's tone and the customer's language, and shows its sources. **Polish** rewrites the agent's draft and keeps facts and numbers. **Undo** restores the previous text. Nothing is sent without the agent pressing Send. | ✅ Done |
| 15 | Owner | know what the bot can't answer | **Knowledge gaps** analyses 7, 30 or 90 days of real (non-preview) chats in one LLM call. It reads up to 80 questions, starting with those that show warning signs: a handoff, a 👎, an AI error or no answer. It returns grouped FAQ questions with counts and example messages. When an agent already replied, it drafts a general answer without personal details. **Add answer** creates a text knowledge source, and **Dismiss** hides the gap. Handled questions are skipped by later analyses. | ✅ Done |
| 16 | Owner | choose good quick-reply questions | **Suggest from knowledge** proposes four widget questions from the opening sections of the bot's ready sources. The owner reviews them before saving. | ✅ Done |

**Cost control:** assist features run only on demand, except the handoff summary, which runs once per handoff. Each feature makes one model call. The assist endpoints allow 20 requests per minute per user.

### AI actions (done)
Until now the bot could only answer. With actions it also does things, through the business's own API. The code lives in `server/src/services/actions/`.

**Why this feature.** Leading products now centre on doing, not only answering: Chatbase offers [custom actions](https://www.chatbase.co/docs/user-guides/chatbot/actions/custom-action), and Intercom's Fin has [Procedures](https://www.intercom.com/blog/whats-new-with-fin-3/) that check and act in a company's tools. Helpdesk vendor Gorgias says "Where is my order?" alone is [18% of its e-commerce merchants' support requests](https://www.gorgias.com/blog/automate-wismo-requests), and no document can answer it. [OWASP's guidance on excessive agency](https://genai.owasp.org/llmrisk/llm062025-excessive-agency/) shaped the safety rules: few, narrow tools, checks outside the model, and a person approving changes.

| # | As a… | I want to… | Acceptance criteria | Status |
|---|---|---|---|---|
| 17 | Owner | connect the bot to my own API | An action has a name, a "when to use it" text, the details to ask for, a method, a URL with `{{details}}`, encrypted headers and the response fields the AI may see. **Send test request** shows what the AI sees. Two demo actions work without any API. | ✅ Done |
| 18 | Visitor | get my request handled in the chat | The bot asks for missing details, shows what it is doing, and answers from the live result | ✅ Done |
| 19 | Visitor | stay in control of changes | Actions marked "ask first" (the default for everything except GET) show a Confirm card. Only the button runs them, once, with the details shown on the card. | ✅ Done |
| 20 | Agent | see what the AI did | Every run is listed under the AI's reply in the Inbox: details sent, result, errors and whether the customer confirmed | ✅ Done |

**Not included yet:** nested JSON bodies, OAuth, ready-made Shopify or Stripe connectors, and signed visitor identity from the host website.

### Phase 2: team and reliability
| Item | Why |
|---|---|
| Team invites and role management (owner / admin / agent) | Roles already exist in the data model and API guards; the invite flow and UI are missing |
| Refresh tokens in httpOnly cookies | Replace long-lived JWTs in `localStorage` (XSS exposure) |
| Durable job queue (BullMQ + Redis) for ingestion | The in-process queue resumes on restart but doesn't scale across instances |
| Sitemap / multi-page website crawl | Most businesses want "learn my whole site", not one URL at a time |
| Per-bot model override | For example a cheap model for FAQ bots and a stronger model for sales bots |
| Usage quotas and per-workspace spend limits | Protect free-tier keys and future paid plans |
| Token tracking for AI-assist calls | Analytics count tokens for chat answers only, not summaries, reply drafts or gap analyses |
| Embedding cache for repeated questions | Cuts latency and API calls for frequent questions |
| DNS-rebinding hardening for URL import | Pin the resolved IP between the check and the fetch |
| Dark mode, keyboard shortcuts in Inbox | Agent comfort for long shifts |

### Phase 3: product growth
Tickets (turn a handoff into a tracked case with email follow-up), ready-made store connectors for AI actions, WhatsApp and email channels, Stripe billing and plans, conversation search and CSV export, automated answer-quality evaluation (LLM-as-judge on sampled chats), and a multi-language dashboard (Gujarati, Hindi, English).

## 5. Architecture

```mermaid
flowchart LR
  subgraph Site["Customer's website"]
    W["widget.js<br/>vanilla JS · Shadow DOM"]
  end
  subgraph Dash["Dashboard"]
    D["React 19 + Vite<br/>Tailwind CSS v4"]
  end
  subgraph API["Express 5 API · Node.js"]
    R["REST routes<br/>auth · bots · knowledge · inbox<br/>settings · analytics"]
    WR["Widget routes<br/>SSE streaming"]
    S["Socket.IO<br/>org rooms · visitor rooms"]
    AG["Support agent<br/>RAG + tools"]
    ACT["AI actions<br/>validate · confirm · call"]
    ING["Ingestion queue<br/>extract → chunk → embed"]
    AI["AI provider layer<br/>one chat/embed interface"]
  end
  DB[("MongoDB")]
  BIZ["Business's own API<br/>orders · bookings · tickets"]
  subgraph LLM["AI providers"]
    G["Google Gemini"]
    O["OpenAI"]
    A["Anthropic Claude"]
    C["OpenAI-compatible<br/>Groq · OpenRouter · Ollama"]
    V["Voyage AI<br/>embeddings"]
  end
  W -- "HTTPS + SSE" --> WR
  W <-. "agent replies" .-> S
  D -- "REST + JWT" --> R
  D <-. "live inbox" .-> S
  R --> ING
  WR --> AG
  AG --> AI
  AG --> ACT
  ACT -- "HTTPS" --> BIZ
  ING --> AI
  R --> DB
  AG --> DB
  ING --> DB
  AI --> G & O & A & C & V
```

### What happens when a visitor asks a question

```mermaid
sequenceDiagram
  participant V as Visitor (widget)
  participant API as Express API
  participant DB as MongoDB
  participant E as Embedding model
  participant L as Chat model
  participant I as Agent inbox
  V->>API: POST /api/widget/conversations/:id/messages
  API->>DB: save visitor message
  API-->>V: SSE "message"
  API->>E: embed the last two visitor messages
  API->>DB: vector search, top 5 chunks with the current embedding signature
  API->>L: system prompt + knowledge + history + handoff tool
  loop while the model writes
    L-->>API: text delta
    API-->>V: SSE "token"
  end
  alt the model calls handoff_to_human
    API->>DB: status = human, add system note
    API-->>I: Socket.IO "conversation:updated" (needs a human)
  end
  API->>DB: save AI message with sources and token usage
  API-->>V: SSE "done"
```

**When the bot needs to change something**, the model can only ask. The server decides when it runs:

```mermaid
sequenceDiagram
  participant V as Visitor (widget)
  participant API as Express API
  participant L as Chat model
  participant B as Business's API
  V->>API: "Please cancel order 1043"
  API->>L: prompt + tools
  L-->>API: calls cancel_order {order_number, email}
  API->>API: validate details, save a one-time pending action
  API-->>V: "Please confirm" + Confirm card (nothing sent yet)
  V->>API: presses Confirm
  API->>API: take the pending action out of the database (only one click can win)
  API->>B: POST /orders/1043/cancel (sent once, never retried)
  B-->>API: result
  API->>L: allowed fields only
  L-->>V: tells the customer the outcome
```

When a chat is in **human** mode, the AI stays silent. Visitor messages go to the inbox, and agent replies reach the widget over Socket.IO, with a polling fallback.

### Repository layout

```
client/              React dashboard (Vite)
  src/pages/         Overview, Bots, Bot detail (knowledge / gaps / actions / behaviour / install), Inbox, AI providers
  src/components/    UI kit, layout, chart
server/
  public/widget.js   Embeddable chat widget (no build step, no dependencies)
  src/services/ai/   Provider adapters (gemini, openai, anthropic, voyage) + registry
  src/services/rag/  Extraction, chunking, ingestion queue, vector search, retrieval
  src/services/chat/ Support agent: prompt, tool loop, handoff
  src/services/actions/ AI actions: tool definitions, safe HTTP requests, result filtering
  src/services/assist/ AI assist: reply copilot, chat insights, knowledge gaps, suggested questions
  src/routes/        REST + widget endpoints
  test/              Unit tests (node:test) and the end-to-end suite with a mock LLM
docs/                This plan, the user guide and its screenshots
```

## 6. Pluggable AI providers

The core design requirement was to start on Gemini's free tier today and switch later from the UI.

**How it works**

1. **One interface.** Every adapter implements `chat({ model, system, messages, tools, temperature, maxTokens, onText })` and returns `{ text, toolCalls, usage, finishReason }`. Embedding adapters implement `embed({ model, texts, taskType, dimensions })`, and all adapters implement `listModels()`. The agent and RAG code never import a vendor SDK.
2. **Thin REST adapters, no SDKs.** Each adapter is 40–200 lines of `fetch` code. It handles that vendor's streaming format (Gemini SSE, Anthropic content blocks, OpenAI tool-call deltas), tool-call shapes, retries and error mapping. There are fewer dependencies and nothing breaks when an SDK changes its API.
3. **A registry** describes each provider: label, capabilities (chat or embeddings), whether it needs a key or a base URL, default and suggested models, and where to get a key. The dashboard UI is generated from it.
4. **Per-workspace settings** live in MongoDB: the chat provider, model, temperature and max tokens, plus the embedding provider, model and dimensions. API keys are encrypted with AES-256-GCM, shown masked (`AIza••••7890`) and never sent back to the browser. Optional platform fallback keys can be set in `.env`.
5. **Errors are mapped to plain language:** invalid key, rate limited (with the retry time), quota exceeded, model not found, safety block. Owners see what to fix, and visitors see a polite fallback.
6. **Backup model.** A provider can name a `backupChatModel` (Gemini: `gemini-flash-lite-latest`). If the chosen model is overloaded, rate limited or hasn't started streaming within 10 s (20 s for Inbox AI help), the same request goes to the backup on the same key, and later requests skip the busy model for 2 minutes. A reply that has already started is never repeated. Setup errors such as a bad key are still shown. The settings **Test** button never uses the backup.

**Switching the chat model takes effect on the next message.** Embeddings are different. Vectors from different models can't be compared, so every chunk stores an **embedding signature** (`provider/model/dimensions`). Search only uses chunks whose signature matches the current settings.

```mermaid
stateDiagram-v2
  [*] --> pending: source added (file, URL or text)
  pending --> processing: queue picks it up
  processing --> ready: chunks embedded with the current signature
  processing --> failed: extraction or embedding error
  failed --> pending: Retry
  ready --> stale: embedding provider, model or dimensions changed
  stale --> pending: one-click Re-index
  note right of stale
    Derived state: the source's signature
    differs from the current settings
  end note
```

**Example: move chat to Claude, keep Gemini embeddings**

1. AI providers → Anthropic Claude → paste key → **Save & test** (the key is verified live).
2. Chat model → provider *Anthropic Claude* → pick a model, or click **Load models** → **Test** → **Save**.
3. Nothing to re-index, because the embeddings didn't change. Claude has no embedding API, so keep Gemini, or use OpenAI or Voyage AI.

## 7. RAG pipeline

| Step | Implementation |
|---|---|
| Extract | `pdf-parse` (PDF), `mammoth` (DOCX), `cheerio` (HTML: keeps headings and lists, drops scripts and navigation), plain text, CSV and JSON |
| Clean and chunk | Whitespace normalised. Chunks of about 1,200 characters with 200 overlap, split on paragraph and then sentence boundaries. Each chunk is prefixed with its source title before embedding. |
| Embed | Batched calls with retry. Vectors are L2-normalised, so a dot product equals cosine similarity. Gemini uses `RETRIEVAL_DOCUMENT` / `RETRIEVAL_QUERY` task types and 768 dimensions. If the API ignores the requested size, the adapter retries with the older request shape, and it refuses vectors of the wrong size. |
| Store | `chunks` collection: text, vector, signature, bot and source references |
| Search | `VECTOR_SEARCH=local`: cosine similarity in Node, which works on any MongoDB and suits small and medium knowledge bases. `VECTOR_SEARCH=atlas`: MongoDB Atlas `$vectorSearch` with a filter on bot and signature (`npm run atlas:index` creates the index). |
| Generate | The system prompt holds rules, tone, the owner's instructions, numbered knowledge in `<knowledge_base>` tags and a prompt-injection guard. The bot answers in the visitor's language and script. Missing information is never presented as a "no". Only sources within 0.07 of the best match are cited. At most 3 tool rounds, or 5 when the bot has actions. `handoff_to_human` ends the turn without a second LLM call, which saves free-tier quota. |

## 8. Data model

```mermaid
erDiagram
  ORGANIZATION ||--o{ USER : "has members"
  ORGANIZATION ||--o{ BOT : owns
  BOT ||--o{ KNOWLEDGE_SOURCE : "learns from"
  KNOWLEDGE_SOURCE ||--o{ CHUNK : "split into"
  BOT ||--o{ BOT_ACTION : "can do"
  BOT ||--o{ CONVERSATION : handles
  CONVERSATION ||--o{ MESSAGE : contains
```

| Collection | Key fields |
|---|---|
| `organizations` | name, plan, `providers` (map of encrypted apiKey and baseUrl), `aiSettings.chat` {provider, model, temperature, maxTokens}, `aiSettings.embedding` {provider, model, dimensions} |
| `users` | org, name, email (unique), passwordHash (bcrypt, never selected by default), role: owner / admin / agent |
| `bots` | org, name, welcome message, suggested questions, tone, instructions, fallback and handoff messages, brand colour, position, allowed domains, isActive, `gapReport` {generatedAt, days, analyzedQuestions, gaps [{topic, question, examples, count, draftAnswer, status: open / answered / dismissed, sourceId, messageIds}]} |
| `knowledgesources` | bot, type (file / url / text), title, rawText (not selected by default), status, error, chunkCount, embeddingSignature |
| `chunks` | bot, source, position, text, embedding (number array), embeddingSignature. Index on {bot, embeddingSignature}. |
| `botactions` | org, bot, name, description (when to use it), method, url, headers [{name, encrypted value}], inputs [{name, type, description, required}], responseFields, requireConfirmation, enabled |
| `conversations` | bot, visitorId, visitor name and email, status (ai / human / resolved), tokenHash (SHA-256 of the visitor token), handoff reason, unreadCount, isPreview, page URL, `insights` {summary, sentiment, topic, nextStep, generatedAt, messageCount}, `pendingAction` {id, actionId, name, values, details, createdAt} (expires after 30 minutes) |
| `messages` | conversation, role (visitor / ai / agent / system), content, sources, `actions` [{name, method, state: asked / ok / failed / unknown, confirmed, inputs, result, error, httpStatus, durationMs}] (dashboard only), agent, usage {provider, model, tokens, latency}, feedback, isGreeting, isError, errorDetail (dashboard only), gapReviewedAt (question already handled in Knowledge gaps) |

## 9. API overview

All dashboard routes require `Authorization: Bearer <JWT>` and are scoped to the caller's workspace. Settings changes and deletions need the owner or admin role.

| Area | Endpoints |
|---|---|
| Auth | `POST /api/auth/register` · `POST /api/auth/login` · `GET /api/auth/me` |
| AI settings | `GET /api/settings/ai` · `PUT /api/settings/ai` · `PUT` / `DELETE /api/settings/ai/providers/:id` · `GET /api/settings/ai/providers/:id/models` · `POST /api/settings/ai/test` · `POST /api/settings/ai/reindex` · `PATCH /api/settings/org` |
| Bots | `GET` / `POST /api/bots` · `GET` / `PATCH` / `DELETE /api/bots/:botId` |
| Knowledge | `GET /api/bots/:botId/knowledge` · `POST …/knowledge/file` · `POST …/knowledge/url` · `POST …/knowledge/text` · `POST …/knowledge/reindex` · `POST …/knowledge/:sourceId/retry` · `DELETE …/knowledge/:sourceId` |
| Inbox | `GET /api/conversations` · `GET /api/conversations/counts` · `GET /api/conversations/:id` · `POST /api/conversations/:id/messages` · `PATCH /api/conversations/:id` · `DELETE /api/conversations/:id` |
| AI assist (inbox) | `POST /api/conversations/:id/assist/suggest` · `POST /api/conversations/:id/assist/polish` · `POST /api/conversations/:id/insights` |
| AI assist (bots) | `GET` / `POST /api/bots/:botId/insights/gaps` · `POST …/insights/gaps/:gapId/answer` · `POST …/insights/gaps/:gapId/dismiss` · `POST …/insights/suggested-questions` |
| AI actions | `GET` / `POST /api/bots/:botId/actions` · `PATCH` / `DELETE …/actions/:actionId` · `POST …/actions/test` · `POST …/actions/examples` |
| Analytics | `GET /api/analytics/overview?days=7&tz=Asia/Kolkata&botId=` |
| Widget (public) | `GET /api/widget/bots/:botId/config` · `POST /api/widget/bots/:botId/conversations` · `GET /api/widget/conversations/:id` · `POST …/messages` (SSE) · `POST …/action` (confirm or decline; SSE) · `POST …/handoff` · `POST …/contact` · `POST …/messages/:messageId/feedback` |
| Other | `GET /api/health` · `/api/demo-store/orders/:number` (made-up shop for trying AI actions) · `GET /widget.js` · `GET /demo.html?botId=` |

Widget conversation routes authenticate with the `X-Conversation-Token` header. The token is issued when the chat starts, and only its hash is stored.

## 10. Security and privacy

- **Tenant isolation:** every lookup is filtered by the caller's organisation. Bot and conversation IDs from other workspaces return 404.
- **Secrets:** passwords are hashed with bcrypt. Provider keys use AES-256-GCM with an authenticated, tamper-detecting format. `ENCRYPTION_KEY` and `JWT_SECRET` are generated by `npm run setup`, and the server refuses to start without a valid key.
- **Widget:** each conversation has a random token (hashed at rest). Bots can be restricted to allowed domains (checked against the `Origin` header). Visitor responses never include internal fields such as error details, token usage or private source names.
- **AI actions:** the model chooses an action and its input values, and nothing else. The host, path, method and headers are fixed by an owner or admin. Values are type-checked and URL-encoded, and can't change the path. Confirmation is checked on the server with a one-time id, and an action that was edited after the question doesn't run. Saved header values are encrypted, masked and never sent to the browser or the model, and they must be entered again if the URL moves to another website. Redirects aren't followed. The model sees only the allowed response fields, and tool results are treated as data, not instructions. The business's API must still check that the customer may see an order: asking the model to decide that is not a security control.
- **SSRF:** URL import, AI base URLs and AI actions share one check (`utils/network.js`) that blocks loopback, private and link-local addresses, including IPv4 addresses written as IPv6. URL import follows redirects manually and re-checks every hop. AI actions check the address again at the moment of connecting, which closes the DNS-rebinding gap for them. Custom provider base URLs must be public in production (`ALLOW_PRIVATE_AI_URLS=false`).
- **Abuse limits:** login 30 per 15 min; API 600 per min; new widget chats 20 per 10 min per IP; widget messages 20 per min; AI-assist requests 20 per min per user.
- **AI assist:** reply drafts only fill the agent's reply box and are never sent automatically. Gap answers become public knowledge, so the prompt asks for general answers without names, order numbers or emails, and the answer form tells the owner to remove personal details. Chat transcripts are passed to the model as data, inside the same prompt-injection rules as knowledge.
- **Input handling:** zod validation on every write. Uploads are limited to 10 MB, one file, from a list of allowed types. Helmet headers are on. Bot replies are rendered as sanitised Markdown.
- **Prompt injection:** knowledge is wrapped in `<knowledge_base>` tags, and the model is told it is reference data and to ignore any instructions inside it.
- **Known gaps** (Phase 2): JWT in `localStorage`, DNS-rebinding window in URL import, no audit log yet.

## 11. Quality and testing

| Layer | What | How to run |
|---|---|---|
| Unit (67 tests) | Gemini, Anthropic and OpenAI adapters with stubbed `fetch` (streaming, tool calls, thought-signature replay, 429 retry hints, empty thinking-model replies, batching fallback, wrong vector sizes), the backup chat model, AI actions against a local test API (inputs, path safety, field filtering, unclear results, redirects), the private-address check, chunker, vector maths, citations, encryption, prompt building, HTML extraction, and AI-assist prompts and output parsing (JSON extraction, transcripts, gap grouping, skipping handled questions) | `npm test` |
| End-to-end (99 checks) | Boots the real API against a throwaway MongoDB database and a mock OpenAI-compatible LLM. Covers auth, provider settings, ingestion, SSRF guard, streaming chat, RAG grounding, handoff, inbox, the automatic handoff summary, reply copilot, knowledge gaps (including a second analysis), suggested questions, re-index, analytics and AI actions (confirm, decline, triple click, edited action, secrets, tenant isolation, AI failure after a change). The database is dropped afterwards. | `npm run test:e2e` |
| Manual UI pass | Every page checked in Chrome: dashboard, live widget preview, floating widget, realtime agent replies, Inbox AI summary and copilot, Knowledge gaps tab | See README "Try it without an API key" |

The automated suites don't spend real API quota. OpenAI and Claude are covered by the adapters' unit tests and by the **Test** buttons in the dashboard, not yet by a live run.

**AI actions** were checked in Chrome with the mock LLM: the Actions tab, test requests, the Confirm card and the Inbox log. A run with a live Gemini key is still to do. While building them, a test of the SSRF check showed that IPv4 addresses written as IPv6 (`http://[::ffff:127.0.0.1]/`) got past the URL-import check. That is fixed and covered by tests.

**Live Gemini pass (2026-12-20).** A test bot for a made-up shop went through every AI feature with a real free-tier key: text, file and URL knowledge, chat in English, Gujarati and Hindi, follow-ups, a prompt-injection attempt, handoff, summary, reply copilot, knowledge gaps (find, answer, ask again), suggested questions, analytics and the website widget. It found these problems, all fixed the same day:

| Found | Fix |
|---|---|
| `gemini-embedding-001` silently ignored the 768-dimension setting and returned 3,072 | Detect the wrong size and use the older request shape |
| `gemini-flash-latest` was often overloaded: errors, or replies after 20–60 s | Backup model (§6) |
| 3 of 8 questions the knowledge didn't cover got a confident "we don't offer that" | Prompt rule: missing information is not a "no". 8 of 8 right on the repeat run. |
| One Gujarati question was answered in garbled Latin letters | Prompt rule: keep the customer's script |
| Unrelated sources were listed under answers | Citation margin |
| Suggested replies introduced the agent in the middle of a chat | Prompt rule |
| Uneven labels on the Overview chart axis | Whole-number steps |

## 12. Deployment plan

| Option | Setup |
|---|---|
| **Single service** (simplest) | `npm run build` then `SERVE_CLIENT=true npm start`. Express serves the API, `widget.js` and the built dashboard from one URL. [render.yaml](../render.yaml) sets this up on Render. Also works on Railway, Fly.io or a VPS. |
| **Split** | API on Render or Railway. Dashboard on Vercel or Netlify with `VITE_API_URL` pointing at the API. Set `CLIENT_URL` on the API. |
| Database | MongoDB Atlas (the free M0 tier is fine for demos). Set `VECTOR_SEARCH=atlas` and run `npm run atlas:index` for larger knowledge bases. |
| Required env | `MONGODB_URI`, `JWT_SECRET`, `ENCRYPTION_KEY` (32 bytes as 64 hex or 44 base64 characters; keep it stable or saved keys become unreadable), `PUBLIC_SERVER_URL` (automatic on Render), `CLIENT_URL` (split setup only), `TRUST_PROXY_HOPS` (3 on Render), `NODE_ENV=production` |

Production checklist: HTTPS, a backup of `ENCRYPTION_KEY`, Atlas IP allow-list, log monitoring for `[widget] reply failed`, and a paid AI tier before real customer data flows (see the risks below).

## 13. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| **Gemini free-tier rate limits** | Replies fail at busy times | Retry with the server's `retryAfter` hint. A clear "rate limited" message. The handoff tool skips a second LLM call. Switching to a paid key or another provider is one click. |
| **Gemini model overloaded** (503 "high demand") | Very slow or failed replies | Automatic switch to the backup model after an error or 10 s without an answer |
| **Free-tier data terms** | On unpaid tiers, providers may use prompts to improve their products | Use the free tier for development and demos only. Check the provider's current terms and move to a paid tier before handling real customer data. |
| **Model deprecations and renames** | A saved model ID stops working | Gemini defaults to the `gemini-flash-latest` alias. **Load models** fetches the live list. The model is a free-text field, and errors say "model not found". |
| **Hallucinated answers** | Wrong policy information given to customers | Answers only from retrieved knowledge. Explicit "I don't know + offer a human" rule, and a rule that missing information is not a "no". Sources stored per answer. 👍/👎 feedback. Temperature is configurable per workspace. |
| **Prompt injection** via uploaded or crawled content | The bot leaks instructions or goes off-script | Knowledge is marked as reference data inside tags, and the model is told to ignore instructions found there. Visitors never see internal data. |
| **Embedding model change** | Search silently returns nothing | Signature check, stale-source banner and one-click re-index |
| **In-process ingestion queue** | Jobs pause during restarts. Doesn't scale horizontally. | Pending jobs resume on boot. BullMQ is planned for Phase 2. |
| **Local vector search at scale** | Slow for very large knowledge bases | Switch to Atlas Vector Search with an environment variable, no code change |
| **The AI misunderstands and changes something** | A wrong order is cancelled | The customer confirms the exact details with a button, enforced on the server. Changes are sent once and never retried. |
| **An action gets no clear answer** | The customer is told something false | The result is recorded as "unknown", the bot says the team will check, and the Inbox flags it |
| **One customer sees another's data through an action** | Privacy breach | The editor tells owners to ask for a second detail and to check it in their own API. Response fields can be limited. The demo shop API shows the pattern. |
| **AI reply drafts with wrong facts** | An agent sends an incorrect promise | Drafts are grounded in retrieved knowledge and told to say "we'll check and follow up" rather than invent facts. They are never sent automatically, and the UI reminds agents to review them. |
| **AI assist uses up free-tier quota** | Visitor replies fail once the quota runs out | Assist features run on demand (the handoff summary runs once per handoff), make one call each, and are limited to 20 requests per minute per user |
| **Personal data in gap answers** | One customer's details shown to other visitors | The gap prompt asks for general answers without personal details, and the answer form warns the owner before saving |

## 14. Success metrics

| KPI | Target for a pilot business | Where it's measured |
|---|---|---|
| AI resolution rate (chats closed without a human) | ≥ 60% | Overview |
| Helpful ratings (👍 / all ratings) | ≥ 80% | Overview |
| Average AI reply time | < 3 s on Gemini Flash | Overview |
| AI errors | < 1% of replies | Inbox error notes, server logs |
| Time from sign-up to a working bot | < 10 minutes | Setup checklist on Overview |
| Human handoff response time | < 5 minutes in business hours | Phase 2 (needs assignment tracking) |

## 15. Key decisions

| Decision | Why | Trade-off |
|---|---|---|
| Raw `fetch` adapters instead of vendor SDKs | One mental model, tiny dependency surface, full control over streaming and retries | Each new provider is about 100–200 lines to write and test |
| AI configuration stored per workspace, not in `.env` | Owners switch providers from the UI. Each tenant brings its own key. | Keys must be encrypted at rest (done) |
| SSE for widget replies, Socket.IO for realtime events | SSE is plain HTTP, easy through proxies and perfect for one-way token streams. Socket.IO suits the two-way inbox. | Two transports to maintain |
| Vanilla JS widget with Shadow DOM | Works on any site, one 35 KB file (unminified), no framework clash, host CSS can't break it | No JSX conveniences inside the widget |
| Embedding signature on every chunk | Makes model switching safe and visible | Re-indexing costs embedding calls |
| Local vector search by default | Runs on any MongoDB, including a laptop, with zero setup | Not for millions of chunks (Atlas mode covers that) |
| Handoff as a terminal tool | The model decides when it's stuck, and one fewer LLM call protects free-tier quota | The handoff message is a canned text per bot, not generated |
| A Confirm button for actions, not a typed "yes" | A button can't be misread or triggered by the model, and it works in every language | One extra click for the customer |
| Generic HTTP actions instead of store connectors | One feature works with any JSON API, including Make and n8n webhooks | Owners need an API address, and nested JSON bodies aren't supported yet |
| The outcome of a confirmed action goes to the model as plain text | Works with every provider. Replaying an old tool call would need vendor-specific signatures. | Slightly less structured than a native tool result |
| JWT bearer tokens, no cookies | Simple, and works across the dashboard and API on different domains with CORS `*` | XSS could read the token, so Phase 2 adds httpOnly refresh tokens |
| Prompt-based JSON for AI-assist features | Works with every provider, including OpenAI-compatible servers without structured output | Needs a tolerant parser and a retry. If the model still returns bad JSON, the request fails with a clear message. |
| Reply copilot fills the reply box but never sends | The human stays accountable for what customers read | One extra click per reply |
| Knowledge-gap analysis as one batched call | Predictable cost: one request per analysis, whatever the chat volume | A very busy bot gets only its 80 most relevant recent questions analysed per run |

## 16. Delivery log

| Sprint | Outcome | Status |
|---|---|---|
| 0. Discovery | Problem, personas, scope, architecture and provider-switching design | ✅ |
| 1. Foundation | Monorepo, auth, multi-tenant models, encrypted settings, provider layer (Gemini, OpenAI, Anthropic, OpenAI-compatible, Voyage) with unit tests | ✅ |
| 2. Knowledge and chat | Extraction, chunking, ingestion queue, vector search, agent with handoff tool, SSE streaming, embeddable widget | ✅ |
| 3. Inbox and insights | Realtime inbox, agent replies, status workflow, analytics overview and chart, setup checklist | ✅ |
| 4. Hardening | SSRF guards, rate limits, domain allow-list, error mapping, end-to-end suite, UI review and polish | ✅ |
| 5. AI assist | Chat summaries with mood, reply copilot (suggest and polish), knowledge-gap analysis, suggested questions from knowledge, user guide | ✅ |
| 5b. Live Gemini pass | Full test with a real key, backup chat model, embedding-size fix, stricter grounding and citations | ✅ |
| 5c. Deployment | Public GitHub repository, live on Render, live demo bot | ✅ |
| 5d. AI actions | Custom API actions with server-enforced confirmation, demo shop, test panel, Inbox log, stricter SSRF check | ✅ |
| 6. Team features | Invites, roles UI, assignment, refresh tokens | Planned (Phase 2) |
| 7. Scale | BullMQ queue, sitemap crawl, quotas, embedding cache | Planned (Phase 2) |
