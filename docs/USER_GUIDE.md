# Sahayak AI user guide

This guide covers setting up an AI support assistant for your website, answering customers with your team, and helping the bot improve every week.

**Who this guide is for:**
- **Business owners**, who set up bots, knowledge and AI providers.
- **Support teammates**, who answer chats in the Inbox. Open the invite link you were sent and choose a password. Then read sections 8 and 9.

To install and run Sahayak itself, see the [README](../README.md#quick-start).

> **About the screenshots:** they show a made-up shop, "Acme Store". The chat, Inbox and Knowledge gaps pictures show real Google Gemini answers. The **Preview & install** and **Overview** pictures come from the built-in test AI (see [section 16](#16-try-it-without-an-api-key)), so AI text in them starts with "Mock".

## Contents

1. [How Sahayak works](#1-how-sahayak-works)
2. [Get started](#2-get-started)
3. [Create a bot](#3-create-a-bot)
4. [Teach the bot: Knowledge](#4-teach-the-bot-knowledge)
5. [Set how the bot behaves and looks](#5-set-how-the-bot-behaves-and-looks)
6. [Test it and add it to your website](#6-test-it-and-add-it-to-your-website)
7. [What your visitors see](#7-what-your-visitors-see)
8. [Answer chats in the Inbox](#8-answer-chats-in-the-inbox)
9. [AI help in the Inbox: summaries and reply drafts](#9-ai-help-in-the-inbox-summaries-and-reply-drafts)
10. [Find and fill knowledge gaps](#10-find-and-fill-knowledge-gaps)
11. [Let the bot do things: AI actions](#11-let-the-bot-do-things-ai-actions)
12. [Track results on the Overview](#12-track-results-on-the-overview)
13. [Switch AI providers](#13-switch-ai-providers)
14. [Work as a team](#14-work-as-a-team)
15. [A simple routine](#15-a-simple-routine)
16. [Try it without an API key](#16-try-it-without-an-api-key)
17. [Limits](#17-limits)
18. [Troubleshooting](#18-troubleshooting)
19. [Privacy and data](#19-privacy-and-data)
20. [FAQ](#20-faq)

---

## 1. How Sahayak works

1. **You add knowledge:** files, web pages and FAQs about your business.
2. **The bot answers visitors on your website**, using only that knowledge, in the visitor's language.
3. **When it can't help**, the chat moves to your **Inbox**. A teammate replies there, with an AI summary and reply drafts to speed things up.
4. **Sahayak shows you what's missing.** The **Knowledge gaps** tab lists questions the bot couldn't answer. You answer each one once, and the bot knows it from then on.

| Term | Meaning |
|---|---|
| **Workspace** | Your company account. All bots, knowledge, chats, teammates and AI settings belong to it. |
| **Bot** | One AI assistant with its own knowledge, tone, look and install code. Use one per website or brand. |
| **Knowledge source** | One file, web page or text you added. Sahayak splits it into small pieces ("chunks") that the bot can search. |
| **Action** | Something the bot can do through your own API, such as checking an order. |
| **Handoff** | Moving a chat from the AI to your team. |
| **Chat model** | The AI that writes replies, summaries and drafts. |
| **Embedding model** | The AI that makes your knowledge searchable. |

## 2. Get started

### 2.1 Create your account

> **Did a colleague invite you?** Don't create an account. Open the invite link they sent you, and you join their workspace.

1. Open Sahayak. If you run it on your own computer, that's **http://localhost:5173** after `npm run dev`.
2. Click **Create a free account**.
3. Fill in **Your name**, **Company name**, **Work email** and a **Password** of at least 8 characters.
4. Click **Create account**. Sahayak creates your workspace and signs you in.

The **Overview** page shows a **Get started** checklist with four steps: connect an AI provider, create a bot, add knowledge, then test and install. The rest of this section and sections 3–6 walk through them.

### 2.2 Connect an AI provider (free with Google Gemini)

New workspaces already use Google Gemini for both chat and knowledge search. You only need to add a key.

1. Open [Google AI Studio's API key page](https://aistudio.google.com/apikey), sign in with a Google account and create an API key.
2. In Sahayak, click **AI providers** in the sidebar.
3. Under **API keys**, find the **Google Gemini** card, paste the key and click **Save & test**. Sahayak stores the key encrypted and tests it right away. On success you see a message such as "Connected — 50 models available"; otherwise you see the provider's error. The key is never shown again.
4. Optional: click **Test** on the **Chat model** and **Embedding model** cards to confirm both work.

The default models are `gemini-flash-latest` for chat and `gemini-embedding-001` for embeddings.

> ⚠️ **Free tiers** have per-minute and per-day limits, and their terms may let the provider use your prompts to improve its models. They are fine for trying Sahayak out. Before real customer conversations flow through it, move to a paid plan. See [section 13](#13-switch-ai-providers) for other providers.

## 3. Create a bot

1. Click **Bots** in the sidebar, then **New bot**.
2. Enter a **Bot name**. Visitors see it in the chat header, for example "Acme Support".
3. Click **Create bot**.

The bot opens with five tabs: **Knowledge**, **Knowledge gaps**, **Actions**, **Behavior & look** and **Preview & install**.

You can create several bots, for example one per website or brand. Each has its own knowledge, settings and inbox chats.

## 4. Teach the bot: Knowledge

The bot answers **only** from what you add on the **Knowledge** tab. Without knowledge, all it can say is that it doesn't know.

Under **Add knowledge**, pick one of three options:

| Option | Good for | How |
|---|---|---|
| **Upload file** | Policies, price lists, manuals, product sheets, FAQ documents | Drop a file on the box or click to browse. Supported types are PDF, DOCX, TXT, Markdown, CSV, JSON and HTML. Files can be up to 10 MB, one at a time. |
| **Web page** | Public pages such as FAQ, shipping or about pages | Paste the page address. Sahayak imports **that one page**, not the whole site. |
| **Text / FAQ** | Quick answers and details that aren't written down anywhere else | Give it a title, then type or paste the text. |

Every source shows its status:

| Status | Meaning |
|---|---|
| **Queued** | Waiting to be processed. |
| **Indexing** | Being split into chunks and made searchable. |
| **Ready** | The bot can use it. |
| **Failed** | Something went wrong. The source shows the reason and a **Retry** button. |

To remove a source, click its delete button, then click **Delete?** to confirm. To update a document, delete the old source and add the new version.

**Tips for knowledge the bot can use well**
- Write it the way you would answer a customer. Include exact prices, timings, conditions and links.
- Give each source one clear topic and a clear title, such as "Refund policy" or "Shipping outside India". Titles appear in the Inbox as the sources behind each answer.
- Question-and-answer format works very well for FAQs.
- Remove outdated sources. If two sources disagree, the bot can't tell which one is current.
- Scanned PDFs that are only images have no text to read. Upload the original document or paste the text instead.

## 5. Set how the bot behaves and looks

Open the **Behavior & look** tab. When you change something, a bar appears at the bottom of the page. Click **Save changes** to apply your changes, or **Discard** to undo them.

### Conversation

| Setting | What it does |
|---|---|
| **Bot name** | Shown in the chat header. |
| **Welcome message** | The first message visitors see. |
| **Suggested questions** | Up to 6 quick-reply buttons shown before the visitor's first message. Write one per line. |
| **Suggest from knowledge** ✨ | Click it next to Suggested questions. The AI reads your knowledge and proposes four questions that customers are likely to ask. They replace the list in the form: edit them, then save. |
| **Tone** | **Friendly & warm**, **Professional**, or **Short & to the point**. |
| **Custom instructions** | Extra rules for the AI, up to 4,000 characters. For example: "Always mention free shipping over ₹999" or "Never discuss competitors". |

### When the AI can't help

| Setting | What it does |
|---|---|
| **Fallback message** | Used if the AI returns nothing useful. |
| **Human handoff** | **On:** visitors get a "Talk to a human" button, and the AI can move the chat to your team by itself. **Off:** chats always stay with the AI. |
| **Handoff message** | What the bot says when it moves the chat to your team. |

### Look & security

| Setting | What it does |
|---|---|
| **Brand colour** | The colour of the widget header, buttons and visitor messages. |
| **Widget position** | Bottom right or bottom left. |
| **Allowed websites** | The domains allowed to load this bot, one per line, for example `example.com`. Subdomains are included. If you leave it empty, any site can load the bot. **Set this before you go live** so other sites can't use your bot. |
| **Bot is active** | Turn it off to pause the bot. The widget then doesn't load on any website. |

**Delete this bot** permanently removes the bot, its knowledge and all of its conversations. Click **Delete bot**, then **Click again to delete** to confirm.

## 6. Test it and add it to your website

Open the **Preview & install** tab.

![Preview & install tab: the one-line install snippet, the inline embed code and the live widget preview](images/install-and-preview.jpg)

### Test first

- The **Live preview** on the right is the real widget. Ask it the questions your customers ask most often, and check the answers.
- Preview chats are labelled **Preview** in the Inbox. They don't count towards conversations or the AI resolution rate.
- Click ↻ in the preview header to start a fresh chat.
- **Try it on a demo website** (or **Open demo website** at the top) opens a sample store page with the chat bubble on it.

### Add the chat bubble to your website

1. Copy the one-line snippet under **Add the chat bubble to your website**.
2. Paste it just before the closing `</body>` tag on every page where you want the chat. Usually that's a shared footer or layout:
   - **Plain HTML:** in each page, or in your shared footer.
   - **WordPress:** a header-and-footer code plugin, or your theme's footer.
   - **Shopify:** `theme.liquid`, before `</body>`.
   - **React / Next.js:** the root layout or `index.html`.
3. Publish your site and reload it. The chat bubble appears in the corner you chose.

To put the chat inside a page section instead of a floating bubble, for example on a Help page, use the **Embed inline (optional)** code.

You never need to touch the code again after installing. Colour, welcome message, suggested questions and position all come from the dashboard.

> **Going live:** the snippet loads the widget from your Sahayak server. `localhost` addresses only work on your own computer. For a real website, the Sahayak server must run on a public address, and its `PUBLIC_SERVER_URL` setting must point to that address. See [Deployment in the README](../README.md#deployment).

## 7. What your visitors see

![A shop website with the chat window open: the bot answers one question in English and the next one in Gujarati](images/website-widget.jpg)

- A chat bubble in the corner. It opens to your welcome message and suggested questions.
- Answers appear word by word, in the visitor's language.
- A **Confirm** card when the bot is about to change something for them, such as cancelling an order (see [section 11](#11-let-the-bot-do-things-ai-actions)).
- 👍 / 👎 buttons under each AI answer. These ratings feed the **Helpful ratings** figure and **Knowledge gaps**.
- A **Talk to a human** button (the person icon in the header), when human handoff is on.
- While they wait for a person, a yellow box asks for their email, so your team can follow up if they leave.
- The chat is remembered in the same browser, so they can reload the page or come back later and continue.

## 8. Answer chats in the Inbox

Open **Inbox** in the sidebar. New chats and messages appear live, so there's no need to refresh. The number next to **Inbox** shows how many chats are waiting for a person.

### Chat list

Use the filters at the top: **All**, **Needs human**, **With AI** and **Resolved**. Each one shows its count. Teams also see **Mine** and **Unassigned** (see [Share chats with your team](#share-chats-with-your-team)). A red or amber mood badge, such as **Frustrated**, marks upset customers, so you can answer them first (see [section 9](#9-ai-help-in-the-inbox-summaries-and-reply-drafts)).

### Chat statuses

| Status | Who replies | How a chat gets there |
|---|---|---|
| **With AI** | The bot | Every new chat starts here. Also after **Hand back to AI**, or when a visitor writes again in a resolved chat. |
| **Needs human** | Your team. The AI stays quiet. | The visitor clicked **Talk to a human**, the AI handed the chat over, or a teammate clicked **Take over** or replied. |
| **Resolved** | Nobody, because the chat is closed | A teammate clicked **Resolve**. If the visitor writes again, the chat goes back to the AI. |

### Reply to a visitor

1. Click a chat in the list. The header shows the visitor's email (if they left one) and the page they chatted from.
2. A yellow bar, **Why a human is needed**, explains the handoff.
3. Type in the reply box. **Enter** sends the reply and **Shift+Enter** adds a new line. The visitor sees your reply instantly, with your name on it.

If you reply to a chat that is **With AI**, you take it over automatically and the AI stops answering.

### Buttons at the top of a chat

| Button | What it does |
|---|---|
| **Take over** | Stops the AI so you can handle the chat yourself. |
| **Hand back to AI** | The bot answers the visitor's next messages again. |
| **Resolve** | Closes the chat when the issue is sorted. |

### Share chats with your team

When your workspace has two or more people, each chat that needs a human can belong to one of them.

- **Assign a chat:** pick a name in the list at the top of the chat. That person sees a message in their dashboard, if it's open.
- **Make it yours:** reply to an unassigned chat, or click **Take over** on a chat that is with the AI.
- **Find chats:** **Mine** shows the chats assigned to you, and **Unassigned** the ones nobody has picked up yet.
- **Hand back to AI** clears the name.

[Section 14](#14-work-as-a-team) explains how to add people.

### Check how the AI answered

Under each AI answer you can see:
- the **actions** it ran, if any, with their result;
- the **sources** it used, with a match score;
- the model and the response time;
- the visitor's 👍 or 👎, if they rated it.

Wrong sources or low match scores usually mean the knowledge needs improving. [Section 10](#10-find-and-fill-knowledge-gaps) shows how to find those gaps quickly.

## 9. AI help in the Inbox: summaries and reply drafts

![Inbox chat with the AI summary panel at the top and the Suggest reply, Polish and Undo buttons above the reply box](images/inbox-ai-assist.jpg)

### AI summary and mood

When the AI or the visitor hands a chat to your team, the AI writes a short summary at the top of the chat. It includes:
- **what the customer wants**;
- the customer's **mood**: Positive, Neutral, Negative or Frustrated;
- a short **topic**;
- a **suggested next step**.

Read the summary instead of scrolling the whole conversation.

- **Other chats:** click **Summarize** at the top of the chat. This needs at least one visitor message. Taking over a chat yourself doesn't create a summary automatically.
- **"New messages since":** the conversation has moved on since the summary was written. Click **Refresh** to update it.
- In the chat list, chats with a **Negative** or **Frustrated** mood get a coloured badge.

### Draft replies with the AI copilot

The buttons above the reply box:

| Button | What it does |
|---|---|
| **Suggest reply** | The AI drafts the next reply from the conversation and your knowledge, in the bot's tone and the customer's language. **Based on:** shows the knowledge it used. If your knowledge doesn't have the answer, the draft says your team will check and follow up, instead of making something up. |
| **Polish** | Write a quick, rough reply, even with typos or in mixed languages, then click **Polish**. The AI fixes grammar and tone, keeps your facts and numbers, and writes it in the customer's language. |
| **Undo** | Brings back your text from before the last AI change. |

**Nothing is sent until you click Send.** Always read the draft first and check prices, dates and promises. You can edit the draft like any other text.

Each click is one request to your chat model. Each teammate can make up to 20 AI-help requests per minute.

## 10. Find and fill knowledge gaps

The **Knowledge gaps** tab shows you which questions the bot couldn't answer well. Answer each one once, and the bot knows it from then on.

![Knowledge gaps tab listing two unanswered questions, each with Dismiss and Add answer buttons](images/knowledge-gaps.jpg)

1. Open a bot and click the **Knowledge gaps** tab.
2. Choose a period, **7 days**, **30 days** or **90 days**, and click **Analyze chats**.
3. The AI reads recent customer questions and lists the ones the bot didn't answer well, grouped into clear FAQ-style questions. Each one shows:
   - a topic;
   - how often customers asked it ("Asked 3 times");
   - examples of what customers wrote;
   - **Draft answer ready**, if a teammate already answered it in the Inbox.
4. Handle each gap:
   - **Add answer:** check or edit the question and the answer, then click **Add to knowledge**. The answer becomes a new **Text** source on the Knowledge tab, and the bot uses it as soon as it is **Ready**.
   - **Dismiss:** use this for questions that aren't worth answering, such as spam or one-off requests.
5. Answered and dismissed questions move to **Done**. When you analyse again later, those questions are left out, so they don't come back.

**What counts as a gap:**
- the AI said it didn't have the information;
- it answered vaguely or off-topic;
- the chat was handed to a person;
- the visitor rated the answer 👎;
- there was no AI answer.

Greetings, thank-yous, and requests that only a person with account access could handle (for example "where is my order #123") are ignored. An [action](#11-let-the-bot-do-things-ai-actions) can let the bot handle those itself. Your own preview chats are not analysed.

> 🔒 **Check draft answers before saving.** The bot can show this text to **any** visitor. Remove names, order numbers, emails and other personal details that came from the original chat.

Each analysis is one request to your chat model and looks at up to 80 recent customer questions, with warning signs first. Running it again replaces the list.

## 11. Let the bot do things: AI actions

Knowledge lets the bot **answer**. Actions let it **do things** through your own systems while it chats: check an order, cancel it, book a slot or create a ticket.

![Actions tab with two actions: Check order status, marked Looks up, and Cancel order, marked Makes changes and Asks first](images/ai-actions.jpg)

### Try it in two minutes

1. Open a bot, click **Actions**, then **Try with a demo shop**. This adds two actions that use a made-up shop.
2. Go to **Preview & install** and ask: "Where is my order 1042? My email is demo@example.com".
3. Then ask: "Please cancel order 1043". The bot shows a card with the details, and nothing happens until you press **Confirm**.

Order 1043 can be cancelled. Order 1042 has shipped and 1044 is delivered, so the shop refuses to cancel them. Cancelled demo orders reset after 10 minutes.

### Connect your own API

You need the address of an API that answers with JSON. If you don't have a developer, tools such as Make or n8n can give you a webhook address that does this.

1. Click **Add action**.
2. **Name:** customers see it, for example "Check order status".
3. **When should the bot use it?** Write this for the AI, for example "Use when the customer asks where their order is".
4. **Details to ask the customer for:** add each one the API needs, such as `order_number` and `email`. The bot asks for whatever is missing.
5. **Request to your API:** choose the method and enter the URL. Put details in the URL like this: `https://api.yourshop.com/orders/{{order_number}}`. The other details are sent as query parameters (GET, DELETE) or as a JSON body (POST, PUT, PATCH).
6. **Headers:** add your API key here if the API needs one. It's encrypted, it's never shown again, and the AI never sees it. Don't put keys in the URL.
7. **Safety:** see below.
8. Fill in sample values under **Test it** and click **Send test request**. You see exactly what the AI will see.
9. Click **Add action**.

### Keep it safe

- **Ask the customer to confirm first** is on by default for everything except GET. Keep it on for anything that changes data. Typing "yes" isn't enough: only the **Confirm** button runs the action.
- **Let your API check who is asking.** Anyone can type an order number. Also ask for something only the customer knows, such as their email, and have your API answer only when both match.
- **Fields the AI may see:** list only what customers need, such as `status, expectedDelivery`. Everything else is removed before the AI sees it.
- **Tests and previews are real.** They send real requests to your API. Use test data for actions that change something.

### See what happened

In the Inbox, each action appears under the AI's reply with its result. Click it to see the details that were sent and what the AI was told.

| Result | Meaning |
|---|---|
| **done** | Your API accepted the request. |
| **asked the customer to confirm** | Nothing was sent yet. |
| **failed** | It was not done. The reason is shown, for example "already shipped". |
| **no clear answer, please check** | The request was sent, but your API didn't answer properly. Check in your own system whether it went through. The bot tells the customer that your team will check. |

Each chat reply that uses an action makes at least two requests to your chat model, so it takes a little longer than a normal answer.

## 12. Track results on the Overview

![Overview page with six stat cards, a daily conversations chart and the recent conversations list](images/overview.jpg)

Choose **7 days**, **30 days** or **90 days** at the top.

| Card | Meaning |
|---|---|
| **Conversations** | Chats started by visitors. Dashboard previews are not included. |
| **Resolved by AI** | The share of chats that never needed a person. |
| **Handed to a human** | Chats that the AI or the visitor sent to your team. The small text shows how long customers waited for your team's first reply, on average. |
| **Avg AI reply time** | How long the AI takes to write an answer. |
| **Helpful ratings** | The share of rated answers that got a 👍. |
| **Tokens used** | AI usage in tokens (input · output), as reported by the provider. |

Below the cards, **Conversations per day** splits each day into chats resolved by AI and chats handed to your team. **View as table** shows the same numbers as a table. **Recent conversations** links straight into the Inbox.

Previews are left out of the conversation counts. Reply time, ratings and tokens include previews, because previews use real AI requests. Token figures cover chat answers only. AI help in the Inbox, Knowledge gaps and Suggest from knowledge are not counted.

**Reading the numbers:** a rising **Resolved by AI** with high **Helpful ratings** means the bot is learning. Many handoffs about the same topic point to a knowledge gap.

## 13. Switch AI providers

The **AI providers** page has three parts:
- **Chat model:** writes replies and powers the AI help features.
- **Embedding model:** makes your knowledge searchable.
- **API keys:** stores one key per provider.

You can set chat and embeddings to different providers. For example, you can use Claude for answers and keep Gemini for search.

| Provider | Chat | Embeddings | Where to get a key |
|---|:-:|:-:|---|
| Google Gemini (default, free tier) | ✅ | ✅ | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) |
| OpenAI | ✅ | ✅ | [platform.openai.com/api-keys](https://platform.openai.com/api-keys) |
| Anthropic Claude | ✅ | — | [console.anthropic.com](https://console.anthropic.com/settings/keys) |
| OpenAI-compatible (Groq, OpenRouter, Together, DeepSeek, Mistral, Ollama, LM Studio…) | ✅ | ✅ if the server supports it | Your provider's console. Ollama needs no key. |
| Voyage AI | — | ✅ | [dashboard.voyageai.com](https://dashboard.voyageai.com/) |

**To switch:**

1. Under **API keys**, paste the new provider's key and click **Save & test**. For **OpenAI-compatible**, also enter the **Base URL**:
   - Groq: `https://api.groq.com/openai/v1`
   - OpenRouter: `https://openrouter.ai/api/v1`
   - Ollama on the same computer: `http://localhost:11434/v1`
2. In **Chat model**, choose the **Provider**, then a **Model**. Type its id, or click **Load models** to pick from the provider's live list. **Temperature** and **Max reply tokens** are optional; leave them empty to use the model's defaults. Click **Test**, then **Save**.
3. To change search too, do the same in **Embedding model**. Leave **Dimensions** empty to use the model's own size.

**What happens when you switch:**

- **Chat model:** takes effect on the next message, everywhere. That includes bot answers, summaries, reply drafts, knowledge-gap analysis and suggested questions.
- **Gemini backup model:** Google's newest models are sometimes overloaded. If your chosen Gemini model fails or hasn't started answering within 10 seconds, the reply comes from `gemini-flash-lite-latest` on the same key. Sahayak keeps using the backup for 2 minutes, then tries your model again. The Inbox shows which model wrote each answer.
- **Embedding model:** your existing knowledge has to be **re-indexed**, because search vectors from different models can't be compared. A yellow **Knowledge needs re-indexing** banner appears. Click **Re-index now** there, or **Re-index** on a bot's Knowledge tab. Until re-indexing finishes, bots can't search the old sources.
- **API keys:** keys are encrypted before they're stored and are never shown again. To change a key, paste the new one in its place.

## 14. Work as a team

Everyone who answers your customers can have their own login. You decide what they can do, and you share the chats in the Inbox.

![Team page with three people, their roles, and one open invite](images/team.jpg)

### Invite a teammate

1. Click **Team** in the sidebar, then **Invite teammate**.
2. Enter their **Email** and choose a **Role**.
3. Click **Create invite link**, then **Copy link**.
4. Send the link to that person yourself, for example by email or WhatsApp. Sahayak doesn't send it.

Your teammate opens the link, enters their name and chooses a password. From then on, they sign in with the email address you invited.

- A link works **once** and expires after **7 days**. Until then it's listed under **Open invites**: **Show link** shows it again, and **Cancel** stops it from working.
- Whoever has the link can use it, so send it only to that person.
- An email address belongs to one workspace. Someone who already has their own Sahayak account needs another address.

### Roles

| What they can do | Owner | Admin | Agent |
|---|:-:|:-:|:-:|
| Answer chats in the Inbox, with AI help | ✅ | ✅ | ✅ |
| See the Overview and the team list | ✅ | ✅ | ✅ |
| Set up bots, knowledge and actions | ✅ | ✅ | — |
| Change AI providers and API keys | ✅ | ✅ | — |
| Invite and remove agents | ✅ | ✅ | — |
| Invite and remove admins, and change roles | ✅ | — | — |

The person who created the workspace is the owner. There is one owner, and handing the workspace to someone else isn't possible yet.

### Change a role or remove someone

- **Change a role:** the owner picks another role in the list next to the person's name. It takes effect right away.
- **Remove someone:** click **Remove**, then confirm. This deletes their login and signs them out everywhere at once. Their chats go back to **Unassigned**, and their replies keep their name.

### Sign in and out

- You stay signed in on a device until you haven't used Sahayak there for 30 days.
- **Log out** (the icon next to your name) signs out this browser. **Sign out on all devices**, next to your own name on the **Team** page, signs you out everywhere. Use it when you've lost a device.
- **Forgot your password?** There's no reset yet. A teammate can be removed and invited again. The owner can't, so if that's you, keep your password in a password manager.

## 15. A simple routine

| When | Who | What |
|---|---|---|
| Every day | Support team | Pick up **Unassigned** chats, then clear **Mine**, starting with **Frustrated** and **Negative** chats. Use **Suggest reply** to answer faster. **Resolve** finished chats. |
| Every week | Owner | Run **Knowledge gaps** for 7 days and answer the top questions. Look through 👎 answers in the Inbox. Check the trends on the **Overview**. |
| When something changes | Owner | Update knowledge, such as prices, policies, holidays or new products. Delete old sources. Test in the **Live preview**. |

## 16. Try it without an API key

Sahayak includes a small **test AI** (a mock that speaks the OpenAI API), so you can click through every feature offline.

1. In a second terminal, run `npm run mock-llm -w server`. It starts at `http://127.0.0.1:5099/v1`.
2. In **AI providers → API keys → OpenAI-compatible**, set the **Base URL** to `http://127.0.0.1:5099/v1` and click **Save & test**.
3. In **Chat model**, choose **OpenAI-compatible**, enter the model `mock-chat`, and save.
4. In **Embedding model**, choose **OpenAI-compatible**, enter the model `mock-embed`, leave **Dimensions** empty, and save.
5. If you already had knowledge, click **Re-index now**.

How the test AI behaves:
- It answers with the most relevant line from your knowledge.
- It hands the chat to a person whenever a message mentions "human".
- It runs the demo shop actions when a message mentions an order.
- AI help features return simple placeholder text that starts with "Mock".

Switch back to a real provider before you go live.

## 17. Limits

| What | Limit |
|---|---|
| People in a workspace, including open invites | 50 |
| Invite links | Work once, expire after 7 days |
| Staying signed in | 30 days after your last visit |
| Attempts to sign in, sign up or join a team | 30 per 15 minutes per IP address |
| New chats from one visitor | 20 per 10 minutes per IP address |
| Visitor messages | 20 per minute per IP address |
| AI help: Suggest reply, Polish, Summarize, Knowledge gaps, Suggest from knowledge | 20 per minute per teammate |
| Dashboard requests | 600 per minute |
| File upload | 10 MB, one file at a time |
| Actions | 10 per bot, 4 runs per reply, 10 seconds for your API to answer |
| Suggested questions | 6 per bot |
| Visitor message length | 2,000 characters |
| Team reply length | 4,000 characters |
| Custom instructions | 4,000 characters |

Your AI provider also has its own limits, especially on free tiers.

## 18. Troubleshooting

| Problem | What to do |
|---|---|
| "No API key set for …" | Add the key under **AI providers → API keys**. |
| "… error (401)" or "(403)" after **Save & test** | The key is wrong, expired or disabled. Create a new key and paste it again. |
| "… error (404)" or "model not found" | That model id doesn't exist for your key. Click **Load models** and pick one from the list. |
| "… free tiers have per-minute/day limits; wait a bit or upgrade your plan." | You hit the provider's limit. Wait a minute, or until the next day for daily limits, or move to a paid plan. |
| Gemini says the model is overloaded or has "high demand", or replies are slow | Google's servers are busy, and nothing is wrong with your key. Bot replies switch to a backup model by themselves. If it happens often, set the **Chat model** to `gemini-flash-lite-latest`, which is faster. The **Test** button always tests the exact model you chose, so it can still fail. |
| "… did not respond in time" or "Could not reach …" | The provider is slow or down, or the **Base URL** is wrong. Click **Test** again a little later, and check the Base URL for OpenAI-compatible providers. |
| "Too many AI requests. Please wait a minute and try again." | You reached the limit of 20 AI-help requests per minute. Wait a minute. |
| A knowledge source shows **Failed** | Usually there's no key, or the embedding model is wrong. Fix it in **AI providers**, then click **Retry**. "No readable text was found" means the file is a scanned image; upload the original document or paste the text instead. |
| **Knowledge needs re-indexing** banner | You changed the embedding model. Click **Re-index now**. |
| The bot says it doesn't know, but the answer is in a document | Check that the source is **Ready** and not waiting for re-indexing. Make the text clearer, or add a short **Text / FAQ** entry that uses the customers' own words. Then test again in the preview. |
| The widget doesn't appear on your website | Check four things: **Bot is active** is on; your domain is under **Allowed websites** (or the list is empty); the server address in the snippet is reachable from the internet; and the browser console shows no errors. |
| **Suggest from knowledge** shows an error | The bot needs at least one **Ready** knowledge source. |
| A chat has no AI summary | Summaries are only automatic when the chat is handed to your team. Click **Summarize**. A chat with no visitor message can't be summarised. |
| The bot doesn't use an action | Check that it isn't turned off, and make **When should the bot use it?** more specific. Then try it in the preview. |
| An action shows **failed** | Open it in the Inbox to see the reason, then use **Test it** on the Actions tab. "HTTP 401" or "403" means the API key in the headers is wrong. "The API redirected" means you should use the final URL. |
| Knowledge gaps says "No chats in this period yet" | Choose a longer period. Only real visitor chats are analysed, not previews. |
| "This invite link no longer works." | It was already used, cancelled, replaced by a newer invite, or is older than 7 days. Part of the link may also be missing: copy all of it. Otherwise ask for a new invite. |
| "This page is for owners and admins" | Your role is **Agent**. Ask the owner if something needs to change there. |
| You suddenly see the sign-in page | You haven't used Sahayak on this device for 30 days, you clicked **Sign out on all devices**, or you were removed from the team. Sign in again, or ask the owner. |
| "Sign-in is not allowed from this address." | The dashboard runs at an address the server doesn't know. Whoever runs the server adds it to the `CLIENT_URL` setting. |

## 19. Privacy and data

- Your knowledge, chats and visitor emails are stored in your own MongoDB database.
- API keys, including the ones in action headers, are encrypted with AES-256-GCM before they're stored, and they're never sent back to the browser.
- To write answers, summaries and drafts, Sahayak sends parts of the chat, your knowledge and the results of actions to the AI provider you chose. Pick a provider and plan whose data terms suit your business. Free tiers may use your prompts to improve their models.
- **Treat knowledge as public.** The bot can quote anything in it to any visitor. Don't upload internal-only information such as staff details, margins or passwords.
- Deleting a bot permanently deletes its knowledge and conversations.
- Removing a teammate deletes their login and email address. Their name stays next to the replies they wrote.

## 20. FAQ

**Will the bot make things up?**
It is instructed to answer only from your knowledge, and to say so when it doesn't know. If handoff is on, it also offers a person. AI can still make mistakes, so test common questions in the preview and keep an eye on 👎 ratings and Knowledge gaps.

**Which languages does it speak?**
It replies in the visitor's language, including Hindi, Gujarati and mixed messages such as Hinglish, as far as your chosen model supports them. Your knowledge can stay in English.

**Do I need to re-index after changing the chat model?**
No. Only a change of **embedding** model needs re-indexing.

**Can I use one provider for chat and another for search?**
Yes. The Chat model and Embedding model are set separately.

**How do I pause the bot?**
Turn off **Bot is active** in Behavior & look. The widget stops loading on all websites until you turn it back on.

**Can teammates have their own logins?**
Yes. Invite them on the **Team** page as an admin or an agent. See [section 14](#14-work-as-a-team).

**Does the AI send anything to customers by itself from the Inbox?**
No. **Suggest reply** and **Polish** only fill in the reply box. A teammate always reviews the draft and clicks **Send**.
