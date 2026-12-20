/*!
 * Sahayak AI — embeddable support chat widget
 * Floating bubble:  <script src="https://YOUR-API/widget.js" data-bot-id="BOT_ID" async></script>
 * Inline / custom:  SahayakWidget.init({ botId, apiUrl, mode: 'inline', container: element })
 */
(() => {
  'use strict';
  if (window.SahayakWidget) return;

  const currentScript = document.currentScript;
  const VERSION = '1.1.0';

  const svg = (body, size = 20) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  const ICONS = {
    chat: svg('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>', 26),
    close: svg('<path d="M18 6 6 18M6 6l12 12"/>'),
    send: svg('<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>', 18),
    human: svg('<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>', 18),
    reset: svg('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>', 18),
    up: svg('<path d="M7 10v12"/><path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/>', 14),
    down: svg('<path d="M17 14V2"/><path d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z"/>', 14),
  };

  const STYLES = `
    :host { all: initial; }
    * { box-sizing: border-box; }
    .sw { --brand: #4f46e5; --brand-contrast: #ffffff; font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif;
      font-size: 14px; line-height: 1.45; color: #0f172a; -webkit-font-smoothing: antialiased; }
    .sw.floating { position: fixed; bottom: 20px; z-index: 2147483000; }
    .sw.floating.right { right: 20px; }
    .sw.floating.left { left: 20px; }
    .sw.inline { width: 100%; height: 100%; }
    button { font: inherit; }
    .launcher { width: 58px; height: 58px; border-radius: 50%; border: 0; background: var(--brand); color: var(--brand-contrast);
      box-shadow: 0 10px 30px rgba(15,23,42,.28); cursor: pointer; display: grid; place-items: center; position: relative; transition: transform .15s ease; }
    .launcher:hover { transform: scale(1.06); }
    .launcher:focus-visible, .icon-btn:focus-visible, .send:focus-visible, .chip:focus-visible { outline: 3px solid color-mix(in srgb, var(--brand) 45%, white); outline-offset: 2px; }
    .badge { position: absolute; top: -3px; right: -3px; min-width: 20px; height: 20px; padding: 0 6px; border-radius: 10px; background: #ef4444;
      color: #fff; font-size: 11px; font-weight: 700; display: none; align-items: center; justify-content: center; border: 2px solid #fff; }
    .panel { background: #fff; display: flex; flex-direction: column; overflow: hidden; }
    .floating .panel { display: none; position: absolute; bottom: 74px; width: 380px; height: min(640px, calc(100vh - 120px));
      border-radius: 18px; box-shadow: 0 18px 50px rgba(15,23,42,.25); }
    .floating.right .panel { right: 0; }
    .floating.left .panel { left: 0; }
    .floating.open .panel { display: flex; animation: sw-in .18s ease-out; }
    .inline .panel { width: 100%; height: 100%; border-radius: 14px; border: 1px solid #e2e8f0; }
    header { background: var(--brand); color: var(--brand-contrast); padding: 14px 14px 14px 16px; display: flex; align-items: center; gap: 10px; flex-shrink: 0; }
    .avatar { width: 38px; height: 38px; border-radius: 50%; background: color-mix(in srgb, var(--brand-contrast) 22%, transparent);
      display: grid; place-items: center; font-weight: 700; font-size: 16px; flex-shrink: 0; }
    .title { flex: 1; min-width: 0; }
    .title strong { display: block; font-size: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .title span { display: flex; align-items: center; gap: 6px; font-size: 12px; opacity: .9; }
    .title span::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: #4ade80; }
    .icon-btn { background: transparent; border: 0; color: inherit; width: 34px; height: 34px; border-radius: 9px; cursor: pointer;
      display: grid; place-items: center; flex-shrink: 0; }
    .icon-btn:hover { background: color-mix(in srgb, var(--brand-contrast) 16%, transparent); }
    .icon-btn[hidden] { display: none; }
    .messages { flex: 1; overflow-y: auto; padding: 16px 14px; display: flex; flex-direction: column; gap: 10px; background: #f8fafc; scroll-behavior: smooth;
      scrollbar-width: thin; scrollbar-color: #cbd5e1 transparent; }
    .row { display: flex; flex-direction: column; max-width: 86%; }
    .row.visitor { align-self: flex-end; align-items: flex-end; }
    .row.ai, .row.agent { align-self: flex-start; }
    .bubble { padding: 9px 13px; border-radius: 16px; overflow-wrap: anywhere; }
    .visitor .bubble { background: var(--brand); color: var(--brand-contrast); border-bottom-right-radius: 5px; white-space: pre-wrap; }
    .ai .bubble, .agent .bubble { background: #fff; border: 1px solid #e2e8f0; border-bottom-left-radius: 5px; }
    .agent .bubble { border-color: color-mix(in srgb, var(--brand) 55%, white); }
    .bubble p { margin: 0 0 6px; } .bubble p:last-child { margin-bottom: 0; }
    .bubble ul, .bubble ol { margin: 4px 0 6px; padding-left: 20px; } .bubble li { margin: 2px 0; }
    .bubble a { color: var(--brand); text-decoration: underline; } .visitor .bubble a { color: inherit; }
    .bubble code { background: #f1f5f9; padding: 1px 5px; border-radius: 5px; font-size: 12.5px; }
    .meta { font-size: 11px; color: #64748b; margin: 4px 4px 0; display: flex; gap: 6px; align-items: center; }
    .system { align-self: center; font-size: 12px; color: #475569; background: #e9eef5; padding: 5px 12px; border-radius: 999px; text-align: center; max-width: 92%; }
    .sources { margin-top: 6px; display: flex; flex-wrap: wrap; gap: 5px; }
    .sources a { font-size: 11.5px; color: #475569; background: #fff; border: 1px solid #e2e8f0; border-radius: 999px; padding: 2px 9px;
      text-decoration: none; max-width: 230px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .sources a:hover { border-color: var(--brand); color: var(--brand); }
    .fb { background: none; border: 0; cursor: pointer; color: #94a3b8; padding: 2px; border-radius: 6px; display: grid; place-items: center; }
    .fb:hover { color: #475569; background: #eef2f7; } .fb.active { color: var(--brand); }
    .detail { font-size: 11.5px; color: #b91c1c; margin: 4px 4px 0; max-width: 300px; }
    .typing { display: inline-flex; gap: 4px; padding: 13px 15px; }
    .typing i { width: 7px; height: 7px; border-radius: 50%; background: #94a3b8; animation: sw-blink 1.2s infinite ease-in-out; }
    .typing i:nth-child(2) { animation-delay: .15s; } .typing i:nth-child(3) { animation-delay: .3s; }
    .activity { font-style: italic; }
    .confirm { display: none; margin: 0 14px 12px; padding: 12px 14px; border: 1px solid color-mix(in srgb, var(--brand) 45%, white); border-radius: 14px; background: #fff; }
    .confirm strong { display: block; overflow-wrap: anywhere; }
    .confirm dl { margin: 6px 0 0; display: grid; grid-template-columns: auto 1fr; gap: 2px 10px; font-size: 13px; }
    .confirm dt { color: #64748b; } .confirm dd { margin: 0; overflow-wrap: anywhere; }
    .confirm .buttons { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
    .confirm button { border-radius: 10px; padding: 8px 14px; font: inherit; font-weight: 600; cursor: pointer; border: 1px solid #cbd5e1; background: #fff; color: #334155; }
    .confirm button.yes { border-color: var(--brand); background: var(--brand); color: var(--brand-contrast); }
    .confirm-area { background: #f8fafc; flex-shrink: 0; }
    .suggestions { display: flex; flex-wrap: wrap; gap: 6px; padding: 0 14px 12px; background: #f8fafc; }
    .suggestions:empty { display: none; }
    .chip { border: 1px solid color-mix(in srgb, var(--brand) 60%, white); color: var(--brand); background: #fff; border-radius: 999px;
      padding: 6px 12px; font-size: 13px; cursor: pointer; text-align: left; }
    .chip:hover { background: var(--brand); color: var(--brand-contrast); }
    .contact { display: none; flex-direction: column; gap: 6px; padding: 10px 14px; border-top: 1px solid #e2e8f0; background: #fffbeb; font-size: 12.5px; color: #78350f; }
    .contact div { display: flex; gap: 6px; }
    .contact input { flex: 1; min-width: 0; border: 1px solid #fcd34d; border-radius: 9px; padding: 7px 10px; font: inherit; color: #0f172a; background: #fff; }
    .contact button { border: 0; border-radius: 9px; padding: 7px 12px; background: #92400e; color: #fff; cursor: pointer; font-weight: 600; }
    form.composer { display: flex; align-items: flex-end; gap: 8px; padding: 10px 12px; border-top: 1px solid #e2e8f0; background: #fff; flex-shrink: 0; }
    textarea { flex: 1; resize: none; border: 1px solid #cbd5e1; border-radius: 14px; padding: 9px 13px; font: inherit; max-height: 120px; overflow-y: hidden;
      outline: none; color: #0f172a; background: #fff; }
    textarea:focus { border-color: var(--brand); box-shadow: 0 0 0 3px color-mix(in srgb, var(--brand) 18%, transparent); }
    textarea:disabled { background: #f8fafc; }
    .send { width: 40px; height: 40px; border-radius: 50%; border: 0; background: var(--brand); color: var(--brand-contrast); cursor: pointer;
      display: grid; place-items: center; flex-shrink: 0; }
    .send:disabled { opacity: .45; cursor: not-allowed; }
    .footer { text-align: center; font-size: 11px; color: #94a3b8; padding: 0 0 8px; background: #fff; flex-shrink: 0; }
    @keyframes sw-in { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }
    @keyframes sw-blink { 0%, 80%, 100% { opacity: .3; transform: translateY(0); } 40% { opacity: 1; transform: translateY(-2px); } }
    @media (max-width: 480px) {
      .floating.open .panel { position: fixed; inset: 0; width: 100%; height: 100%; border-radius: 0; }
      .floating.open .launcher { display: none; }
    }
    @media (prefers-reduced-motion: reduce) { .floating.open .panel, .typing i { animation: none; } .messages { scroll-behavior: auto; } }
  `;

  // ---------- helpers ----------
  const storage = {
    get(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } },
    set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage blocked */ } },
    remove(key) { try { localStorage.removeItem(key); } catch { /* storage blocked */ } },
  };

  function getVisitorId() {
    let id = storage.get('sahayak:visitor');
    if (!id) {
      id = `v_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
      storage.set('sahayak:visitor', id);
    }
    return id;
  }

  function contrastColor(hex) {
    const n = parseInt(String(hex || '#4f46e5').slice(1), 16);
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62 ? '#0f172a' : '#ffffff';
  }

  const escapeHtml = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  function inlineMarkdown(s) {
    return s
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?![\w*])/g, '$1<em>$2</em>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
      .replace(/(^|[\s(])(https?:\/\/[^\s<)]+[^\s<).,;:!?'"])/g, '$1<a href="$2" target="_blank" rel="noopener noreferrer">$2</a>');
  }

  /** Tiny, safe Markdown renderer: input is HTML-escaped first, then a few patterns are formatted. */
  function renderMarkdown(text) {
    const lines = escapeHtml(text || '').split('\n');
    let html = '';
    let list = null;
    const closeList = () => {
      if (list) html += `</${list}>`;
      list = null;
    };
    for (const line of lines) {
      const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
      const numbered = line.match(/^\s*\d+[.)]\s+(.*)$/);
      const heading = line.match(/^\s*#{1,6}\s+(.*)$/);
      if (bullet || numbered) {
        const type = bullet ? 'ul' : 'ol';
        if (list !== type) {
          closeList();
          html += `<${type}>`;
          list = type;
        }
        html += `<li>${inlineMarkdown((bullet || numbered)[1])}</li>`;
      } else {
        closeList();
        if (heading) html += `<p><strong>${inlineMarkdown(heading[1])}</strong></p>`;
        else if (line.trim()) html += `<p>${inlineMarkdown(line)}</p>`;
      }
    }
    closeList();
    return html;
  }

  /** Parses a text/event-stream fetch() response. */
  async function readSSE(response, onEvent) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const flush = (raw) => {
      let event = 'message';
      let data = '';
      for (const line of raw.split(/\r?\n/)) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) data += line.slice(5).trim();
      }
      if (data) onEvent(event, JSON.parse(data));
    };
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buffer.search(/\r?\n\r?\n/)) !== -1) {
        const raw = buffer.slice(0, idx);
        buffer = buffer.slice(idx).replace(/^\r?\n\r?\n/, '');
        flush(raw);
      }
    }
    if (buffer.trim()) flush(buffer);
  }

  let socketLibrary = null;
  function loadSocketIO(apiUrl) {
    if (window.io) return Promise.resolve(window.io);
    if (!socketLibrary) {
      socketLibrary = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = `${apiUrl}/socket.io/socket.io.min.js`;
        s.async = true;
        s.onload = () => (window.io ? resolve(window.io) : reject(new Error('socket.io unavailable')));
        s.onerror = () => {
          socketLibrary = null;
          reject(new Error('socket.io failed to load'));
        };
        document.head.appendChild(s);
      });
    }
    return socketLibrary;
  }

  // ---------- widget ----------
  function createWidget(options) {
    const opts = { mode: 'floating', preview: false, ...options };
    if (!opts.botId || !opts.apiUrl) {
      console.warn('[Sahayak] botId and apiUrl are required');
      return null;
    }
    if (opts.mode === 'inline' && !opts.container) {
      console.warn('[Sahayak] inline mode needs a container element');
      return null;
    }
    const apiUrl = opts.apiUrl.replace(/\/+$/, '');
    const sessionKey = `sahayak:v1:${opts.botId}${opts.preview ? ':preview' : ''}`;
    const state = {
      config: null,
      session: storage.get(sessionKey),
      messages: [],
      status: 'ai',
      open: opts.mode === 'inline',
      busy: false,
      unread: 0,
      socket: null,
      pollTimer: null,
      contactSaved: false,
      pendingAction: null, // what the AI wants to do once the visitor confirms
      destroyed: false,
    };

    const host = document.createElement('div');
    host.setAttribute('data-sahayak-widget', opts.botId);
    if (opts.mode === 'inline') {
      host.style.cssText = 'display:block;width:100%;height:100%;';
      opts.container.appendChild(host);
    } else {
      document.body.appendChild(host);
    }
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>${STYLES}</style>
      <div class="sw ${opts.mode}" style="display:none">
        <div class="panel" role="dialog" aria-label="Support chat">
          <header>
            <div class="avatar" aria-hidden="true"></div>
            <div class="title"><strong class="name">Support</strong><span class="status">AI assistant · replies instantly</span></div>
            <button class="icon-btn human-btn" type="button" title="Talk to a human" aria-label="Talk to a human" hidden>${ICONS.human}</button>
            ${opts.preview ? `<button class="icon-btn reset-btn" type="button" title="Start a new chat" aria-label="Start a new chat">${ICONS.reset}</button>` : ''}
            ${opts.mode === 'floating' ? `<button class="icon-btn close-btn" type="button" aria-label="Close chat">${ICONS.close}</button>` : ''}
          </header>
          <div class="messages" role="log" aria-live="polite"></div>
          <div class="confirm-area"><div class="confirm" role="group" aria-label="Please confirm"></div></div>
          <div class="suggestions"></div>
          <form class="contact"><span>Leave your email so we can follow up if you have to go:</span>
            <div><input type="email" required placeholder="you@example.com" aria-label="Email" /><button type="submit">Save</button></div>
          </form>
          <form class="composer">
            <textarea rows="1" maxlength="2000" placeholder="Type your message…" aria-label="Message"></textarea>
            <button class="send" type="submit" aria-label="Send message">${ICONS.send}</button>
          </form>
          <div class="footer">Powered by <strong>Sahayak AI</strong></div>
        </div>
        ${opts.mode === 'floating' ? `<button class="launcher" type="button" aria-label="Open chat">${ICONS.chat}<span class="badge"></span></button>` : ''}
      </div>`;

    const $ = (sel) => root.querySelector(sel);
    const el = {
      root: $('.sw'),
      name: $('.name'),
      status: $('.status'),
      avatar: $('.avatar'),
      messages: $('.messages'),
      confirm: $('.confirm'),
      suggestions: $('.suggestions'),
      contact: $('.contact'),
      contactInput: $('.contact input'),
      composer: $('.composer'),
      input: $('textarea'),
      send: $('.send'),
      launcher: $('.launcher'),
      badge: $('.badge'),
      humanBtn: $('.human-btn'),
      resetBtn: $('.reset-btn'),
      closeBtn: $('.close-btn'),
    };

    async function api(path, { method = 'GET', body, raw = false } = {}) {
      const headers = {};
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (state.session?.token) headers['X-Conversation-Token'] = state.session.token;
      const res = await fetch(`${apiUrl}/api/widget${path}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
      if (raw && res.ok) return res;
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(data.error || `Request failed (${res.status})`);
        err.status = res.status;
        throw err;
      }
      return data;
    }

    // ----- rendering -----
    const scrollToBottom = () => {
      el.messages.scrollTop = el.messages.scrollHeight;
    };
    const findNode = (id) => [...el.messages.children].find((n) => n.dataset.id === id);

    function renderMessage(m) {
      if (m.role === 'system') {
        const node = document.createElement('div');
        node.className = 'system';
        node.dataset.id = m.id;
        node.textContent = m.content;
        return node;
      }
      const row = document.createElement('div');
      row.className = `row ${m.role}`;
      row.dataset.id = m.id;
      const bubble = document.createElement('div');
      if (m.pending && !m.content) {
        bubble.className = 'bubble typing';
        bubble.innerHTML = '<i></i><i></i><i></i>';
        bubble.setAttribute('aria-label', 'Typing');
      } else {
        bubble.className = 'bubble';
        if (m.role === 'visitor') bubble.textContent = m.content;
        else bubble.innerHTML = renderMarkdown(m.content);
      }
      row.appendChild(bubble);

      if (m.sources?.length) {
        const sources = document.createElement('div');
        sources.className = 'sources';
        for (const s of m.sources) {
          const a = document.createElement('a');
          a.href = s.url;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          a.textContent = s.title || s.url;
          a.title = s.url;
          sources.appendChild(a);
        }
        row.appendChild(sources);
      }
      if (m.detail) {
        const detail = document.createElement('div');
        detail.className = 'detail';
        detail.textContent = m.detail;
        row.appendChild(detail);
      }

      if (m.pending && m.activity) {
        const activity = document.createElement('div');
        activity.className = 'meta activity';
        activity.textContent = `${m.activity}…`;
        row.appendChild(activity);
      }

      const meta = document.createElement('div');
      meta.className = 'meta';
      if (m.role === 'agent') meta.append(m.agentName || 'Support team');
      const canRate =
        m.role === 'ai' && !m.pending && !m.local && !m.isError && !m.isGreeting && state.session && !String(m.id).startsWith('tmp');
      if (canRate) {
        for (const value of ['up', 'down']) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = `fb${m.feedback === value ? ' active' : ''}`;
          b.innerHTML = ICONS[value];
          b.title = value === 'up' ? 'Helpful' : 'Not helpful';
          b.setAttribute('aria-label', b.title);
          b.setAttribute('aria-pressed', String(m.feedback === value));
          b.addEventListener('click', () => sendFeedback(m.id, value));
          meta.appendChild(b);
        }
      }
      if (meta.childNodes.length) row.appendChild(meta);
      return row;
    }

    function renderAll() {
      el.messages.replaceChildren(...state.messages.map(renderMessage));
      scrollToBottom();
    }

    function upsertMessage(m) {
      const idx = state.messages.findIndex((x) => x.id === m.id);
      if (idx >= 0) {
        state.messages[idx] = { ...state.messages[idx], ...m };
        const node = renderMessage(state.messages[idx]);
        const old = findNode(m.id);
        if (old) old.replaceWith(node);
        else el.messages.appendChild(node);
      } else {
        state.messages.push(m);
        el.messages.appendChild(renderMessage(m));
      }
      scrollToBottom();
    }

    /** Replaces a temporary message (e.g. optimistic or streaming) with the stored one. */
    function swapMessage(oldId, message) {
      const idx = state.messages.findIndex((x) => x.id === oldId);
      if (idx < 0) return upsertMessage(message);
      if (state.messages.some((x) => x.id === message.id && x.id !== oldId)) {
        state.messages.splice(idx, 1);
        findNode(oldId)?.remove();
        return;
      }
      state.messages[idx] = { ...message, pending: false };
      const node = renderMessage(state.messages[idx]);
      const old = findNode(oldId);
      if (old) old.replaceWith(node);
      else el.messages.appendChild(node);
      scrollToBottom();
    }

    function removeMessage(id) {
      state.messages = state.messages.filter((m) => m.id !== id);
      findNode(id)?.remove();
    }

    function renderSuggestions() {
      el.suggestions.replaceChildren();
      const items = state.config?.suggestedQuestions || [];
      if (state.messages.some((m) => m.role === 'visitor')) return;
      for (const q of items) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'chip';
        chip.textContent = q;
        chip.addEventListener('click', () => sendMessage(q));
        el.suggestions.appendChild(chip);
      }
    }

    /** Shows (or hides, with null) the card that asks the visitor to confirm something. */
    function setPendingAction(pending) {
      state.pendingAction = pending || null;
      el.confirm.style.display = pending ? 'block' : 'none';
      el.confirm.replaceChildren();
      if (!pending) return;
      const add = (parent, tag, text, className = '') => {
        const node = document.createElement(tag);
        node.textContent = text;
        node.className = className;
        parent.appendChild(node);
        return node;
      };
      add(el.confirm, 'strong', pending.name);
      const details = add(el.confirm, 'dl', '');
      for (const { label, value } of pending.details || []) {
        add(details, 'dt', label);
        add(details, 'dd', value);
      }
      const buttons = add(el.confirm, 'div', '', 'buttons');
      for (const [text, decision, className] of [['Confirm', 'confirm', 'yes'], ['No, thanks', 'decline', '']]) {
        const button = add(buttons, 'button', text, className);
        button.type = 'button';
        button.addEventListener('click', () => decide(decision));
      }
      scrollToBottom();
    }

    function setStatus(status) {
      if (!status) return;
      state.status = status;
      if (status !== 'ai') setPendingAction(null);
      el.status.textContent =
        status === 'human' ? 'You are chatting with our team' : status === 'resolved' ? 'Conversation resolved' : 'AI assistant · replies instantly';
      el.humanBtn.hidden = !(state.config?.handoffEnabled && status !== 'human');
      el.contact.style.display = status === 'human' && !state.contactSaved ? 'flex' : 'none';
    }

    function updateComposer() {
      el.send.disabled = state.busy || !el.input.value.trim();
      // border-box sizing: scrollHeight excludes the borders, so add them back or the box is 2px short
      // and shows a scrollbar even when empty. Only allow scrolling once the 120px cap is reached.
      const input = el.input;
      input.style.height = 'auto';
      if (!input.offsetHeight) return; // panel hidden (display:none) — measuring now would collapse it to 0px
      const borders = input.offsetHeight - input.clientHeight;
      const wanted = input.scrollHeight + borders;
      input.style.height = `${Math.min(wanted, 120)}px`;
      input.style.overflowY = wanted > 120 ? 'auto' : 'hidden';
    }

    function updateBadge() {
      if (!el.badge) return;
      el.badge.textContent = state.unread > 9 ? '9+' : String(state.unread);
      el.badge.style.display = state.unread ? 'flex' : 'none';
    }

    function setOpen(open) {
      if (opts.mode === 'inline') return;
      state.open = open;
      el.root.classList.toggle('open', open);
      el.launcher?.setAttribute('aria-expanded', String(open));
      if (open) {
        state.unread = 0;
        updateBadge();
        updateComposer(); // re-measure: the textarea can't be sized while the panel is hidden
        scrollToBottom();
        setTimeout(() => el.input.focus(), 60);
      }
    }

    const notifyIncoming = () => {
      if (!state.open) {
        state.unread += 1;
        updateBadge();
      }
    };

    // ----- conversation lifecycle -----
    function showWelcome() {
      state.messages = [];
      renderAll();
      if (state.config?.welcomeMessage) upsertMessage({ id: 'welcome', role: 'ai', content: state.config.welcomeMessage, local: true });
      renderSuggestions();
      setStatus('ai');
      setPendingAction(null);
    }

    function clearSession() {
      state.session = null;
      storage.remove(sessionKey);
      state.socket?.disconnect();
      state.socket = null;
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }

    async function restoreSession() {
      if (!state.session?.conversationId) return false;
      try {
        const data = await api(`/conversations/${state.session.conversationId}`);
        state.messages = data.messages;
        renderAll();
        renderSuggestions();
        setStatus(data.conversation.status);
        setPendingAction(data.pendingAction);
        connectRealtime();
        return true;
      } catch {
        clearSession();
        return false;
      }
    }

    async function ensureConversation() {
      if (state.session?.conversationId) return;
      const data = await api(`/bots/${opts.botId}/conversations`, {
        method: 'POST',
        body: { visitorId: getVisitorId(), pageUrl: location.href.slice(0, 500), preview: Boolean(opts.preview) },
      });
      state.session = { conversationId: data.conversation.id, token: data.token };
      storage.set(sessionKey, state.session);
      const welcome = data.messages?.[0];
      if (welcome && state.messages.some((m) => m.id === 'welcome')) swapMessage('welcome', welcome);
      setStatus(data.conversation.status);
      connectRealtime();
    }

    async function syncMessages() {
      if (!state.session) return;
      const data = await api(`/conversations/${state.session.conversationId}`);
      setStatus(data.conversation.status);
      if (!state.busy && data.pendingAction?.id !== state.pendingAction?.id) setPendingAction(data.pendingAction);
      for (const m of data.messages) {
        if (!state.messages.some((x) => x.id === m.id)) {
          upsertMessage(m);
          if (m.role === 'agent') notifyIncoming();
        }
      }
    }

    function connectRealtime() {
      if (state.socket || state.destroyed || !state.session) return;
      const session = state.session;
      loadSocketIO(apiUrl)
        .then((io) => {
          if (state.destroyed || state.socket || state.session !== session) return;
          const socket = io(`${apiUrl}/widget`, {
            auth: { conversationId: session.conversationId, token: session.token },
            transports: ['websocket', 'polling'],
          });
          state.socket = socket;
          socket.on('message:new', ({ message }) => {
            if (state.messages.some((m) => m.id === message.id)) return;
            upsertMessage(message);
            if (message.role === 'agent') notifyIncoming();
          });
          socket.on('conversation:status', ({ status }) => setStatus(status));
          socket.on('connect', () => syncMessages().catch(() => {})); // catch up after reconnects
        })
        .catch(() => {
          // Fallback: poll every 5s if the realtime library can't load (e.g. strict CSP).
          if (state.pollTimer) return;
          state.pollTimer = setInterval(() => {
            if (!state.busy && !document.hidden) syncMessages().catch(() => {});
          }, 5000);
        });
    }

    // ----- actions -----
    /** Shows an AI reply while it streams in. Returns false if the connection broke before the end. */
    async function showReply(res, tempId) {
      const pendingId = `pending-${Date.now()}`;
      let content = '';
      let finished = false;
      const update = (fields) => {
        const message = state.messages.find((m) => m.id === pendingId);
        if (message) Object.assign(message, fields);
        return message && findNode(pendingId);
      };
      try {
        await readSSE(res, (event, data) => {
          if (event === 'message') {
            if (tempId) swapMessage(tempId, data.message);
            else upsertMessage(data.message);
            upsertMessage({ id: pendingId, role: 'ai', content: '', pending: true });
          } else if (event === 'action') {
            if (update({ activity: data.name })) upsertMessage({ id: pendingId });
          } else if (event === 'token') {
            content += data.text;
            const node = update({ content, activity: '' });
            const bubble = node?.querySelector('.bubble');
            if (bubble) {
              node.querySelector('.activity')?.remove();
              bubble.className = 'bubble';
              bubble.removeAttribute('aria-label');
              bubble.innerHTML = renderMarkdown(content);
            }
            scrollToBottom();
          } else if (event === 'done') {
            finished = true;
            swapMessage(pendingId, data.message);
            setStatus(data.status);
            setPendingAction(data.pendingAction);
          } else if (event === 'error') {
            finished = true;
            const fallback = { id: `err-${Date.now()}`, role: 'ai', content: 'Sorry, something went wrong. Please try again.' };
            swapMessage(pendingId, { ...(data.message || fallback), isError: true, detail: data.detail });
          }
        });
      } finally {
        if (!finished) {
          if (content) swapMessage(pendingId, { id: `local-${Date.now()}`, role: 'ai', content, local: true });
          else removeMessage(pendingId);
        }
      }
      return finished;
    }

    const isStream = (res) => (res.headers.get('content-type') || '').includes('text/event-stream');
    const showProblem = (text) => upsertMessage({ id: `err-${Date.now()}`, role: 'system', content: text });

    async function sendMessage(rawText) {
      const text = String(rawText || '').trim();
      if (!text || state.busy) return;
      state.busy = true;
      el.input.value = '';
      updateComposer();
      el.suggestions.replaceChildren();

      const tempId = `tmp-${Date.now()}`;
      upsertMessage({ id: tempId, role: 'visitor', content: text });

      try {
        await ensureConversation();
        const res = await api(`/conversations/${state.session.conversationId}/messages`, { method: 'POST', body: { content: text }, raw: true });
        if (isStream(res)) await showReply(res, tempId);
        else {
          const data = await res.json();
          swapMessage(tempId, data.message);
          setStatus(data.status);
        }
      } catch (err) {
        if (err.status === 401) clearSession();
        showProblem(err.message || 'Message failed to send. Please try again.');
      } finally {
        state.busy = false;
        updateComposer();
        if (state.open) el.input.focus();
      }
    }

    /** The visitor pressed Confirm or "No, thanks" on the card. */
    async function decide(decision) {
      const pending = state.pendingAction;
      if (!pending || state.busy) return;
      state.busy = true;
      updateComposer();
      setPendingAction(null);
      try {
        const res = await api(`/conversations/${state.session.conversationId}/action`, { method: 'POST', body: { id: pending.id, decision }, raw: true });
        if (isStream(res)) {
          if (!(await showReply(res))) showProblem('The connection was lost. Reload the page to see the result.');
        } else {
          const data = await res.json();
          upsertMessage(data.message);
          setStatus(data.status);
        }
      } catch (err) {
        // 409 = already handled or expired. Otherwise offer the choice again: the server runs it only once.
        if (err.status !== 409 && err.status !== 401) setPendingAction(pending);
        showProblem(err.message || 'That did not work. Please try again.');
      } finally {
        state.busy = false;
        updateComposer();
        if (state.open) el.input.focus();
      }
    }

    async function sendFeedback(messageId, value) {
      const message = state.messages.find((m) => m.id === messageId);
      if (!message || !state.session) return;
      const next = message.feedback === value ? null : value;
      upsertMessage({ ...message, feedback: next });
      try {
        await api(`/conversations/${state.session.conversationId}/messages/${messageId}/feedback`, { method: 'POST', body: { value: next } });
      } catch {
        upsertMessage({ ...message });
      }
    }

    async function requestHuman() {
      if (state.busy) return;
      state.busy = true;
      updateComposer();
      try {
        await ensureConversation();
        const data = await api(`/conversations/${state.session.conversationId}/handoff`, { method: 'POST' });
        setStatus(data.status);
        await syncMessages();
      } catch (err) {
        upsertMessage({ id: `err-${Date.now()}`, role: 'system', content: err.message });
      } finally {
        state.busy = false;
        updateComposer();
      }
    }

    async function saveContact(event) {
      event.preventDefault();
      const email = el.contactInput.value.trim();
      if (!email || !state.session) return;
      try {
        await api(`/conversations/${state.session.conversationId}/contact`, { method: 'POST', body: { email } });
        state.contactSaved = true;
        setStatus(state.status);
        upsertMessage({ id: `contact-${Date.now()}`, role: 'system', content: `Thanks! We'll reach you at ${email} if you leave.` });
      } catch (err) {
        upsertMessage({ id: `err-${Date.now()}`, role: 'system', content: err.message });
      }
    }

    function reset() {
      clearSession();
      state.contactSaved = false;
      showWelcome();
    }

    // ----- events -----
    el.composer.addEventListener('submit', (e) => {
      e.preventDefault();
      sendMessage(el.input.value);
    });
    el.input.addEventListener('input', updateComposer);
    el.input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        sendMessage(el.input.value);
      }
    });
    el.launcher?.addEventListener('click', () => setOpen(!state.open));
    el.closeBtn?.addEventListener('click', () => setOpen(false));
    el.resetBtn?.addEventListener('click', reset);
    el.humanBtn.addEventListener('click', requestHuman);
    el.contact.addEventListener('submit', saveContact);
    root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && opts.mode === 'floating' && state.open) setOpen(false);
    });

    // ----- boot -----
    (async () => {
      try {
        const { bot } = await api(`/bots/${opts.botId}/config`);
        if (state.destroyed) return;
        state.config = bot;
        el.root.style.setProperty('--brand', bot.brandColor);
        el.root.style.setProperty('--brand-contrast', contrastColor(bot.brandColor));
        el.root.classList.add(bot.position === 'left' ? 'left' : 'right');
        el.name.textContent = bot.name;
        el.avatar.textContent = (bot.name || 'A').trim().charAt(0).toUpperCase();
        el.root.style.display = '';
        updateComposer();
        if (!(await restoreSession())) showWelcome();
      } catch (err) {
        console.warn('[Sahayak] chat widget disabled:', err.message);
        if (opts.mode === 'inline') {
          el.root.style.display = '';
          el.messages.replaceChildren(renderMessage({ id: 'boot-error', role: 'system', content: err.message }));
          el.composer.style.display = 'none';
        } else {
          host.remove();
        }
      }
    })();

    const instance = {
      open: () => setOpen(true),
      close: () => setOpen(false),
      reset,
      destroy() {
        state.destroyed = true;
        state.socket?.disconnect();
        clearInterval(state.pollTimer);
        host.remove();
      },
    };
    return instance;
  }

  window.SahayakWidget = { version: VERSION, init: createWidget };

  // Auto-start when loaded with data-bot-id.
  if (currentScript?.dataset.botId) {
    const start = () =>
      createWidget({
        botId: currentScript.dataset.botId,
        apiUrl: currentScript.dataset.apiUrl || new URL(currentScript.src).origin,
        mode: 'floating',
      });
    if (document.body) start();
    else document.addEventListener('DOMContentLoaded', start);
  }
})();
