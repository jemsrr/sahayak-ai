# Sahayak AI

**An AI customer-support agent for small businesses, built on the MERN stack.**

Businesses teach it with their own PDFs, docs, web pages and FAQs, then add it to their website with one `<script>` tag. It answers visitors in real time, in their language, using only the business's knowledge. With **AI actions** it also does things, such as checking or cancelling an order through the business's own API. When it can't help, it hands the chat to a human teammate in a live inbox. The AI provider is chosen in the dashboard: start free with Google Gemini, then switch to OpenAI, Claude, Groq, Ollama or any OpenAI-compatible server without changing code.

*"Sahayak" (સહાયક / सहायक) means "helper".*

> 🔗 Live app: **https://sahayak-ai-k1hn.onrender.com** (free hosting, so the first visit can take about a minute)
>
> 📖 How to use the product, step by step: **[docs/USER_GUIDE.md](docs/USER_GUIDE.md)**
>
> 📋 Product analysis, architecture, data model, risks and roadmap: **[docs/PROJECT_PLAN.md](docs/PROJECT_PLAN.md)**

---

## Features

**For business owners**
- Several bots per workspace, each with its own knowledge, tone, custom instructions, welcome message, suggested questions and brand colour
- Knowledge from **PDF, DOCX, TXT, Markdown, CSV, JSON, HTML** files, **web pages** and **typed FAQs**, with live indexing status
- **AI provider settings in the UI:** pick the chat and embedding models, paste API keys (verified on save, encrypted at rest), load the live model list and test with one click
- **Team accounts:** invite people with a one-time link, as admins (who set things up) or agents (who answer chats). Role changes and removals take effect at once.
- Analytics: conversations, AI resolution rate, handoffs, reply times of the AI and the team, 👍/👎 ratings, token usage and a daily chart
- A live widget preview inside the dashboard, plus a demo website page
- **Knowledge gaps:** the AI reads recent chats and lists the questions the bot couldn't answer, grouped into FAQ-style questions. If a teammate already answered one in the inbox, it drafts the answer. One click adds it to the knowledge base.
- **AI actions:** connect your own API, and the bot can look things up or make changes during a chat. You choose the request, the details to ask for and the fields the AI may see, then test it in the dashboard. Two ready-made actions with a demo shop let you try it without an API.
- **Suggest from knowledge:** the AI proposes the widget's quick-reply questions from the bot's documents

**For support agents**
- A realtime **inbox** (Socket.IO) with "Needs human", "Mine", "Unassigned", "With AI" and "Resolved" filters and unread counts
- Assign a chat to a teammate, who is told at once. Answering an unassigned chat makes it yours.
- Take over a chat, reply, hand it back to the AI or resolve it. See the sources and model behind every AI answer.
- **AI summary and mood:** when a chat is handed over, the AI summarises what the customer wants, their mood and a suggested next step. Upset customers are flagged in the list.
- **Reply copilot:** *Suggest reply* drafts an answer grounded in the knowledge base. *Polish* fixes grammar and tone of the agent's draft and matches the customer's language. Nothing is sent until the agent presses Send.

**For website visitors**
- Replies stream in word by word (Server-Sent Events) and are grounded in the business's knowledge
- For anything that changes data, a **Confirm** card with the details. The server runs the action only after the visitor presses the button.
- A "Talk to a human" button. The AI can also hand off on its own through a tool call. Visitors can leave an email.

**Under the hood**
- **RAG pipeline:** extract → chunk (paragraph- and sentence-aware) → embed → vector search (in-process cosine or MongoDB Atlas Vector Search)
- **Provider-agnostic LLM layer:** small `fetch`-based adapters for Gemini, OpenAI, Anthropic and Voyage, plus any OpenAI-compatible server. Covers streaming, multi-step tool calling, retries with `retry-after`, and plain-language error messages.
- **Safe model switching:** every chunk stores an embedding signature. Changing the embedding model flags old knowledge as stale, and one click re-indexes it.
- **Safe tool use:** the model picks an action and its inputs, and nothing else. Confirmations are one-time and enforced on the server, requests that change data are never retried, unclear results are reported as unclear, and every run is logged in the Inbox.
- **Sign-in:** 15-minute access tokens kept in memory, renewed with a rotating httpOnly cookie. Using an old copy of the cookie ends that session. Signing out or removing someone works at once, live connections included.
- **Security:** multi-tenant isolation, roles checked on the server, bcrypt, AES-256-GCM key encryption, SSRF guards on URL imports and AI actions, per-bot domain allow-lists, rate limits and zod validation
- **Embeddable widget:** one dependency-free script with Shadow DOM style isolation, floating or inline mode, and a polling fallback

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 19, React Router 7, Vite, Tailwind CSS v4, lucide-react |
| Backend | Node.js 20+, Express 5, Socket.IO, Mongoose 9, zod, multer |
| Database | MongoDB (local or Atlas); Atlas Vector Search optional |
| AI | Google Gemini · OpenAI · Anthropic Claude · Voyage AI · any OpenAI-compatible API (Groq, OpenRouter, Together, DeepSeek, Mistral, Ollama, LM Studio) |
| Parsing | pdf-parse, mammoth, cheerio |
| Testing | `node:test` unit tests, an end-to-end suite with a mock LLM |

## Quick start

**Prerequisites:** Node.js 20 or newer, and MongoDB running locally (`mongodb://127.0.0.1:27017`) or a MongoDB Atlas connection string.

```bash
npm install
npm run setup   # creates server/.env with a random JWT_SECRET and ENCRYPTION_KEY
npm run dev     # API on http://localhost:5000, dashboard on http://localhost:5173
```

> On Windows, run the npm scripts from PowerShell or Command Prompt.

Then:

1. Open **http://localhost:5173** and create an account. This creates your workspace.
2. Get a free Gemini API key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey).
3. Go to **AI providers → Google Gemini**, paste the key and click **Save & test**. New workspaces already use Gemini for chat (`gemini-flash-latest`) and embeddings (`gemini-embedding-001`).
4. Go to **Bots → New bot → Knowledge** and upload a file, import a page or type an FAQ.
5. Open **Preview & install** and chat with the live preview. Copy the snippet into your site.

To use a database other than the local default, edit `MONGODB_URI` in `server/.env`.

### Try it without an API key

The repo includes a small mock LLM that speaks the OpenAI API, so you can click through every feature offline:

```bash
npm run mock-llm -w server   # http://127.0.0.1:5099/v1
```

In **AI providers**:
1. Under **OpenAI-compatible**, set the base URL to `http://127.0.0.1:5099/v1` and click **Save & test**.
2. Set **Chat model** to provider *OpenAI-compatible*, model `mock-chat`, and save.
3. Set **Embedding model** to provider *OpenAI-compatible*, model `mock-embed`, dimensions empty, and save.

The mock answers with the most relevant line of your knowledge. It hands off to a human when you mention "human", and runs the demo shop actions when you mention an order.

## Add the widget to a website

Floating chat bubble, one line before `</body>`:

```html
<script src="https://YOUR-API-HOST/widget.js" data-bot-id="YOUR_BOT_ID" async></script>
```

Inline, inside a page section:

```html
<div id="support-chat" style="height: 600px"></div>
<script src="https://YOUR-API-HOST/widget.js"></script>
<script>
  const chat = SahayakWidget.init({
    botId: 'YOUR_BOT_ID',
    apiUrl: 'https://YOUR-API-HOST',
    mode: 'inline', // or 'floating'
    container: document.getElementById('support-chat'),
  });
  // chat.open() · chat.close() · chat.reset() · chat.destroy()
</script>
```

The bot's colours, position, welcome message and suggested questions come from the dashboard, so no code changes are needed. To restrict which sites may load a bot, use **Behavior & look → Allowed websites**.

## Switching AI providers

| Provider | Chat | Embeddings | Get a key |
|---|:-:|:-:|---|
| Google Gemini (default, free tier) | ✅ | ✅ | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) |
| OpenAI | ✅ | ✅ | [platform.openai.com/api-keys](https://platform.openai.com/api-keys) |
| Anthropic Claude | ✅ | — | [console.anthropic.com](https://console.anthropic.com/settings/keys) |
| OpenAI-compatible (Groq, OpenRouter, Ollama…) | ✅ | ✅ if the server supports it | Your provider's console (Ollama needs none) |
| Voyage AI | — | ✅ | [dashboard.voyageai.com](https://dashboard.voyageai.com/) |

Chat and embeddings are configured separately. For example, you can run Claude for answers and keep Gemini for search. Changing the **chat** model takes effect on the next message. Changing the **embedding** model marks existing knowledge as stale until you click **Re-index**, because vectors from different models can't be compared. The full design is in [the project plan, section 6](docs/PROJECT_PLAN.md#6-pluggable-ai-providers).

> ⚠️ Free tiers are rate-limited, and their terms may allow the provider to use your prompts to improve its models. Use them for development and demos, and move to a paid tier before real customer data flows.

## Configuration

`npm run setup` creates `server/.env` from [server/.env.example](server/.env.example). The main settings:

| Variable | Purpose | Default |
|---|---|---|
| `PORT` | API port | `5000` |
| `MONGODB_URI` | MongoDB connection string | `mongodb://127.0.0.1:27017/sahayak` |
| `JWT_SECRET` | Signs dashboard logins and invite links. Changing it signs everyone out. | generated |
| `ENCRYPTION_KEY` | 64 hex characters; encrypts saved AI keys. **Keep it stable**: changing it makes saved keys unreadable. | generated |
| `PUBLIC_SERVER_URL` | Public URL of the API, used in the embed snippet | `http://localhost:5000` |
| `CLIENT_URL` | Dashboard origin(s), comma-separated. Signing in works only from these and from the API's own address. | `http://localhost:5173` in development, none in production |
| `SERVE_CLIENT` | `true` to serve the built dashboard from the API | `false` |
| `VECTOR_SEARCH` | `local` (cosine in Node) or `atlas` (Atlas Vector Search) | `local` |
| `ALLOW_PRIVATE_AI_URLS` | Allow AI base URLs (such as a local Ollama) and AI actions on private networks | `true` in development, `false` in production |
| `GEMINI_API_KEY`, `OPENAI_API_KEY`, … | Optional platform fallback keys, used when a workspace hasn't saved its own | empty |

The dashboard reads `VITE_API_URL` (see [client/.env.example](client/.env.example)). It defaults to `http://localhost:5000`.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | API (auto-restart on change) and dashboard (Vite) together |
| `npm run setup` | Create `server/.env` with fresh secrets |
| `npm test` | Unit tests (79): provider adapters, Gemini backup model, AI actions, private-address checks, sign-in tokens and roles, citations, chunker, encryption, prompt building, HTML extraction, AI-assist prompts and output parsing |
| `npm run test:e2e` | End-to-end suite: boots the API on a throwaway database with a mock LLM, runs 153 checks, then cleans up |
| `npm run build` | Production build of the dashboard (`client/dist`) |
| `npm start` | Start the API in production mode |
| `npm run mock-llm -w server` | Run the mock OpenAI-compatible LLM for key-free demos |
| `npm run atlas:index -w server` | Create the Atlas Vector Search index (when `VECTOR_SEARCH=atlas`) |

## Deployment

**On Render, with the included blueprint:**

1. Create a free MongoDB Atlas cluster and copy its connection string. Add the database name at the end of the address: `…mongodb.net/sahayak`.
2. In Render, choose **New > Blueprint** and pick this repository. [render.yaml](render.yaml) sets everything up and generates the secrets.
3. Paste the connection string when Render asks for `MONGODB_URI`.

Keep the generated `ENCRYPTION_KEY`: if it changes, saved AI provider keys can't be read any more. Free Render services sleep after 15 minutes without traffic, so the first visit after that takes about a minute.

**Other hosts:**

- **One service:** run `npm ci --include=dev && npm run build`, then `npm start` with `SERVE_CLIENT=true`, `NODE_ENV=production` and `PUBLIC_SERVER_URL`. If more than one proxy sits in front of the server, set `TRUST_PROXY_HOPS` to how many there are, so rate limits count each visitor separately. The dashboard, API and `widget.js` share one URL. This works on Railway, Fly.io or a VPS.
- **Split:** deploy the API (Render or Railway) and the dashboard (Vercel or Netlify) separately. Set `VITE_API_URL` on the dashboard and `CLIENT_URL` and `PUBLIC_SERVER_URL` on the API. Both need HTTPS, because the sign-in cookie then crosses from one website to the other.
- **Database:** MongoDB Atlas. For large knowledge bases, set `VECTOR_SEARCH=atlas` and run `npm run atlas:index -w server` once.

## Project structure

```
client/                 React dashboard
  src/pages/            Overview, Bots, Bot detail (Knowledge · Knowledge gaps · Actions · Behavior & look · Preview & install), Inbox, Team, AI providers
  src/components/       UI kit, app layout, analytics chart
server/
  public/widget.js      Embeddable chat widget (vanilla JS, no build step)
  public/demo.html      Demo "customer website" for trying the widget
  src/services/ai/      LLM provider adapters + registry
  src/services/rag/     Extraction, chunking, ingestion queue, vector search, retrieval
  src/services/chat/    Support agent: system prompt, tool loop, human handoff
  src/services/actions/ AI actions: tool definitions, safe HTTP requests, result filtering
  src/services/assist/  AI assist: reply copilot, chat summaries, knowledge gaps, suggested questions
  src/routes/           REST, widget and SSE endpoints
  test/                 Unit tests and the end-to-end suite (test/e2e)
docs/USER_GUIDE.md      How to use the product (owners and support agents)
docs/PROJECT_PLAN.md    Product and technical plan
```

## Roadmap

Next up: a durable job queue (BullMQ), whole-site crawling, per-bot model overrides, usage quotas and password reset by email. After that come tickets, WhatsApp and email channels, and billing. Details are in [the project plan](docs/PROJECT_PLAN.md#4-scope-and-roadmap).
