import { Check, Copy, ExternalLink } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Alert, Card, CardHeader } from '../../components/ui.jsx';
import { API_URL } from '../../lib/api.js';

let widgetScript = null;
function loadWidgetScript() {
  if (window.SahayakWidget) return Promise.resolve();
  if (!widgetScript) {
    widgetScript = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = `${API_URL}/widget.js`;
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => {
        widgetScript = null;
        reject(new Error(`Could not load ${API_URL}/widget.js — is the API server running?`));
      };
      document.body.appendChild(s);
    });
  }
  return widgetScript;
}

function CodeBlock({ code }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard blocked */
    }
  };
  return (
    <div className="relative">
      <pre className="rounded-xl bg-slate-900 p-4 pr-14 font-mono text-[13px] leading-relaxed break-all whitespace-pre-wrap text-slate-100">
        <code>{code}</code>
      </pre>
      <button
        type="button"
        onClick={copy}
        className="absolute top-2.5 right-2.5 rounded-lg bg-white/10 p-2 text-slate-200 hover:bg-white/20"
        aria-label={copied ? 'Copied' : 'Copy code'}
      >
        {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
      </button>
    </div>
  );
}

function LivePreview({ bot }) {
  const container = useRef(null);
  const instance = useRef(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    loadWidgetScript()
      .then(() => {
        if (cancelled || !container.current) return;
        instance.current = window.SahayakWidget.init({ botId: bot.id, apiUrl: API_URL, mode: 'inline', container: container.current, preview: true });
      })
      .catch((e) => setError(e.message));
    return () => {
      cancelled = true;
      instance.current?.destroy();
      instance.current = null;
    };
  }, [bot.id, bot.updatedAt]);

  if (error) return <Alert tone="error">{error}</Alert>;
  return <div ref={container} className="h-150" />;
}

export default function InstallTab({ bot }) {
  const snippet = `<script src="${API_URL}/widget.js" data-bot-id="${bot.id}" async></script>`;
  const inlineSnippet = `<div id="support-chat" style="height:600px"></div>
<script src="${API_URL}/widget.js"></script>
<script>
  SahayakWidget.init({
    botId: "${bot.id}",
    apiUrl: "${API_URL}",
    mode: "inline",
    container: document.getElementById("support-chat"),
  });
</script>`;

  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <div className="space-y-6">
        <Card>
          <CardHeader title="Add the chat bubble to your website" description="Paste this one line just before the closing </body> tag." />
          <div className="space-y-4 p-5">
            <CodeBlock code={snippet} />
            <ul className="space-y-1.5 text-sm text-slate-600">
              <li>• Works on any site: HTML, WordPress, Shopify, React, Next.js…</li>
              <li>• Colours, welcome message and position come from the Behavior & look tab — no code changes needed.</li>
              <li>• Restrict which domains can use it under Behavior & look → Allowed websites.</li>
            </ul>
            <a
              href={`${API_URL}/demo.html?botId=${bot.id}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-indigo-600 hover:underline"
            >
              Try it on a demo website <ExternalLink className="size-4" aria-hidden="true" />
            </a>
          </div>
        </Card>
        <Card>
          <CardHeader title="Embed inline (optional)" description="Show the chat inside a page section instead of a floating bubble — e.g. on a Help page." />
          <div className="p-5">
            <CodeBlock code={inlineSnippet} />
          </div>
        </Card>
      </div>

      <Card className="overflow-hidden">
        <CardHeader title="Live preview" description="This is the real widget. Preview chats are marked “Preview” in the Inbox and excluded from analytics." />
        <div className="bg-slate-50 p-4">
          <LivePreview bot={bot} />
        </div>
      </Card>
    </div>
  );
}
