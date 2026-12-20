import { ArrowLeft, CircleCheck, Hand, Headset, Inbox as InboxIcon, RefreshCw, Send, Sparkles, ThumbsDown, ThumbsUp, Undo2, UserRound, WandSparkles, Zap } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router';
import { useToast } from '../components/Toast.jsx';
import { Alert, Badge, Button, cx, EmptyState, PageLoader, Select, Spinner, Textarea } from '../components/ui.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../lib/api.js';
import { formatDateTime, formatDuration, formatTime, plural, timeAgo, visitorLabel } from '../lib/format.js';
import { renderMarkdown } from '../lib/markdown.js';
import { useSocketEvent } from '../lib/socket.js';
import { STATUS_BADGE } from './OverviewPage.jsx';

/** "gemini-flash-latest · 1,240 tokens · 820 ms" — parts the provider didn't report are left out. */
function usageLine(usage) {
  const tokens = (usage.inputTokens || 0) + (usage.outputTokens || 0);
  return [usage.model, tokens > 0 && plural(tokens, 'token'), usage.latencyMs > 0 && formatDuration(usage.latencyMs)].filter(Boolean).join(' · ');
}

// Customer mood from the AI summary.
const SENTIMENT = {
  positive: { color: 'green', label: 'Positive' },
  neutral: { color: 'gray', label: 'Neutral' },
  negative: { color: 'amber', label: 'Negative' },
  frustrated: { color: 'red', label: 'Frustrated' },
};
const isUpset = (c) => c.insights && (c.insights.sentiment === 'negative' || c.insights.sentiment === 'frustrated');

// query: which chats the server sends. matches: whether a chat that just changed belongs in the list.
const FILTERS = [
  { value: 'all', label: 'All', query: '', matches: () => true },
  { value: 'human', label: 'Needs human', query: '?status=human', matches: (c) => c.status === 'human', empty: 'No chats are waiting for a human. Nice!' },
  {
    value: 'mine',
    label: 'Mine',
    teamOnly: true,
    query: '?assigned=me',
    matches: (c, userId) => c.status === 'human' && c.assignedTo?.id === userId,
    empty: 'No open chats are assigned to you.',
  },
  {
    value: 'unassigned',
    label: 'Unassigned',
    teamOnly: true,
    query: '?assigned=nobody',
    matches: (c) => c.status === 'human' && !c.assignedTo,
    empty: 'Every chat that needs a human has someone on it.',
  },
  { value: 'ai', label: 'With AI', query: '?status=ai', matches: (c) => c.status === 'ai' },
  { value: 'resolved', label: 'Resolved', query: '?status=resolved', matches: (c) => c.status === 'resolved' },
];

// What the AI did through the business's API while writing a reply (AI actions).
const ACTION_STATE = {
  asked: { label: 'asked the customer to confirm', className: 'text-slate-500' },
  ok: { label: 'done', className: 'text-emerald-700' },
  failed: { label: 'failed', className: 'text-red-600' },
  unknown: { label: 'no clear answer, please check', className: 'text-amber-700' },
};

function ActionRun({ run }) {
  const state = ACTION_STATE[run.state] || ACTION_STATE.unknown;
  return (
    <details className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-left">
      <summary className="cursor-pointer">
        <Zap className="mr-1 inline size-3.5 text-indigo-500" aria-hidden="true" />
        <span className="font-medium text-slate-700">{run.name}</span>
        <span className={state.className}> · {state.label}</span>
        {run.confirmed && <span> · confirmed by the customer</span>}
        {run.durationMs > 0 && <span> · {formatDuration(run.durationMs)}</span>}
      </summary>
      <dl className="mt-1.5 space-y-1 border-t border-slate-100 pt-1.5">
        {run.inputs?.map((i) => (
          <div key={i.label} className="flex gap-1.5">
            <dt>{i.label}:</dt>
            <dd className="min-w-0 break-words text-slate-700">{i.value}</dd>
          </div>
        ))}
        {run.error && <div className="text-red-600">{run.error}</div>}
        {run.result && (
          <div>
            <dt>What the AI was told:</dt>
            <dd className="font-mono break-words whitespace-pre-wrap text-slate-700">{run.result}</dd>
          </div>
        )}
      </dl>
    </details>
  );
}

function MessageBubble({ message: m }) {
  if (m.role === 'system') {
    return (
      <div className="flex justify-center">
        <span className="rounded-full bg-slate-200/70 px-3 py-1 text-center text-xs text-slate-600">{m.content}</span>
      </div>
    );
  }
  const teamSide = m.role !== 'visitor';
  const bubble = {
    visitor: 'rounded-tl-sm border border-slate-200 bg-white text-slate-800',
    ai: m.isError ? 'rounded-tr-sm border border-red-200 bg-red-50 text-red-900' : 'rounded-tr-sm border border-indigo-100 bg-indigo-50 text-slate-800',
    agent: 'rounded-tr-sm bg-indigo-600 text-white',
  }[m.role];

  return (
    <div className={cx('flex flex-col', teamSide ? 'items-end' : 'items-start')}>
      <div className="mb-1 flex items-center gap-1.5 text-xs text-slate-500">
        {m.role === 'visitor' && <UserRound className="size-3.5" aria-hidden="true" />}
        {m.role === 'ai' && <Sparkles className="size-3.5 text-indigo-500" aria-hidden="true" />}
        {m.role === 'agent' && <Headset className="size-3.5" aria-hidden="true" />}
        <span className="font-medium text-slate-600">{m.role === 'visitor' ? 'Visitor' : m.role === 'ai' ? 'AI assistant' : m.agentName}</span>
        <span>· {formatTime(m.createdAt)}</span>
      </div>
      <div className={cx('max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed', bubble)}>
        {m.role === 'visitor' ? (
          <p className="whitespace-pre-wrap">{m.content}</p>
        ) : (
          <div className="chat-md break-words" dangerouslySetInnerHTML={{ __html: renderMarkdown(m.content) }} />
        )}
      </div>
      {m.role === 'ai' && (m.sources?.length > 0 || m.actions?.length > 0 || m.usage || m.feedback || m.errorDetail) && (
        <div className="mt-1.5 max-w-[85%] space-y-0.5 text-right text-xs text-slate-500">
          {m.actions?.map((run, i) => (
            <ActionRun key={i} run={run} />
          ))}
          {m.errorDetail && <p className="text-red-600">{m.errorDetail}</p>}
          {m.sources?.length > 0 && <p>Sources: {m.sources.map((s) => `${s.title} (${Math.round((s.score || 0) * 100)}% match)`).join(' · ')}</p>}
          <p className="flex items-center justify-end gap-2">
            {m.usage && (
              <span>
                {usageLine(m.usage)}
              </span>
            )}
            {m.feedback === 'up' && <ThumbsUp className="size-3.5 text-emerald-600" aria-label="Rated helpful" />}
            {m.feedback === 'down' && <ThumbsDown className="size-3.5 text-red-600" aria-label="Rated not helpful" />}
          </p>
        </div>
      )}
    </div>
  );
}

/** AI summary of the chat: what the customer wants, their mood, the topic and a suggested next step. */
function InsightsPanel({ conversation: c, canSummarize, onUpdated }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const generate = async () => {
    setBusy(true);
    try {
      const { conversation } = await api(`/conversations/${c.id}/insights`, { method: 'POST' });
      onUpdated(conversation);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const i = c.insights;
  if (!i) {
    if (!canSummarize) return null;
    return (
      <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-2">
        <p className="text-sm text-slate-500">Catch up fast: let the AI summarise this chat.</p>
        <Button size="xs" variant="secondary" onClick={generate} loading={busy}>
          {!busy && <Sparkles className="size-3.5" aria-hidden="true" />} Summarize
        </Button>
      </div>
    );
  }
  const mood = SENTIMENT[i.sentiment] || SENTIMENT.neutral;
  return (
    <section aria-label="AI summary" className="border-b border-indigo-100 bg-indigo-50/60 px-4 py-3">
      <div className="mx-auto max-w-3xl">
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-indigo-700 uppercase">
            <Sparkles className="size-3.5" aria-hidden="true" /> AI summary
          </span>
          {i.topic && <Badge color="indigo">{i.topic}</Badge>}
          <Badge color={mood.color}>Mood: {mood.label}</Badge>
          <span className="ml-auto flex items-center gap-1 text-xs text-slate-500">
            {i.outdated ? <span className="font-medium text-amber-700">New messages since</span> : <span>Updated {timeAgo(i.generatedAt)}</span>}
            <Button size="xs" variant="ghost" onClick={generate} loading={busy}>
              {!busy && <RefreshCw className="size-3.5" aria-hidden="true" />} Refresh
            </Button>
          </span>
        </div>
        <p className="mt-1 text-sm leading-relaxed text-slate-800">{i.summary}</p>
        {i.nextStep && (
          <p className="mt-1 text-sm text-slate-600">
            <span className="font-medium text-slate-700">Suggested next step:</span> {i.nextStep}
          </p>
        )}
      </div>
    </section>
  );
}

function ConversationView({ id, members, onBack }) {
  const toast = useToast();
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [reply, setReply] = useState('');
  const [sending, setSending] = useState(false);
  const [changing, setChanging] = useState(null); // the new status, or 'assignee', while it is saved
  const [assisting, setAssisting] = useState(null); // 'suggest' | 'polish' while the AI works
  const [undoDraft, setUndoDraft] = useState(null); // the draft before the last AI change
  const [basedOn, setBasedOn] = useState([]); // knowledge used by the suggested reply
  const bottomRef = useRef(null);
  const replyRef = useRef(null);

  // Grow the reply box with its text (AI drafts are often several lines), up to a limit, then scroll.
  useLayoutEffect(() => {
    const el = replyRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const border = el.offsetHeight - el.clientHeight;
    el.style.height = `${Math.min(el.scrollHeight + border, 240)}px`;
  }, [reply]);

  useEffect(() => {
    api(`/conversations/${id}`)
      .then(setData)
      .catch((e) => setError(e.message));
  }, [id]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end' });
  }, [data?.messages.length]);

  const appendMessage = useCallback((message, conversation) => {
    setData((d) => {
      if (!d) return d;
      const messages = d.messages.some((m) => m.id === message.id) ? d.messages : [...d.messages, message];
      return { conversation: conversation || d.conversation, messages };
    });
  }, []);

  useSocketEvent('message:new', ({ conversation, message }) => {
    if (conversation?.id !== id) return;
    appendMessage(message, conversation);
    if (message.role === 'visitor' && conversation.unreadCount) api(`/conversations/${id}`).catch(() => {}); // mark as read
  });
  useSocketEvent('conversation:updated', ({ conversation }) => {
    if (conversation.id === id) setData((d) => d && { ...d, conversation });
  });

  const send = async (e) => {
    e?.preventDefault();
    const content = reply.trim();
    if (!content || sending) return;
    setSending(true);
    try {
      const { message } = await api(`/conversations/${id}/messages`, { method: 'POST', body: { content } });
      setReply('');
      setUndoDraft(null);
      setBasedOn([]);
      appendMessage(message);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSending(false);
    }
  };

  // Agent copilot: "suggest" drafts a reply from the knowledge base, "polish" rewrites the agent's draft.
  // Nothing reaches the visitor until the agent presses Send.
  const runAssist = async (kind) => {
    setAssisting(kind);
    try {
      const result = await api(`/conversations/${id}/assist/${kind}`, { method: 'POST', body: kind === 'polish' ? { text: reply } : {} });
      setUndoDraft(reply);
      setReply(result.text);
      setBasedOn(kind === 'suggest' ? result.sources || [] : []);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setAssisting(null);
    }
  };

  const change = async (what, path, options) => {
    setChanging(what);
    try {
      const { conversation } = await api(`/conversations/${id}${path}`, options);
      setData((d) => d && { ...d, conversation });
    } catch (err) {
      toast.error(err.message);
    } finally {
      setChanging(null);
    }
  };
  const changeStatus = (status) => change(status, '', { method: 'PATCH', body: { status } });
  const assign = (userId) => change('assignee', '/assignee', { method: 'PUT', body: { userId: userId || null } });

  if (error) {
    return (
      <div className="p-6">
        <Alert tone="error" title="Could not load this conversation">{error}</Alert>
      </div>
    );
  }
  if (!data) return <PageLoader />;
  const c = data.conversation;
  const details = [c.bot?.name, `started ${formatDateTime(c.createdAt)}`, c.visitorEmail, c.meta?.pageUrl].filter(Boolean).join(' · ');

  return (
    <>
      <header className="flex flex-wrap items-center gap-3 border-b border-slate-200 bg-white px-4 py-3">
        <button type="button" onClick={onBack} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 md:hidden" aria-label="Back to conversations">
          <ArrowLeft className="size-5" />
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate font-semibold text-slate-900">{visitorLabel(c)}</h2>
            <Badge color={STATUS_BADGE[c.status].color}>{STATUS_BADGE[c.status].label}</Badge>
            {c.isPreview && <Badge>Preview</Badge>}
          </div>
          <p className="truncate text-xs text-slate-500" title={details}>
            {details}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {c.status === 'human' && members.length > 1 && (
            <Select value={c.assignedTo?.id || ''} onChange={(e) => assign(e.target.value)} disabled={changing === 'assignee'} aria-label="Assigned to" className="h-8! w-40!">
              <option value="">Unassigned</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.id === user.id ? `${m.name} (you)` : m.name}
                </option>
              ))}
            </Select>
          )}
          {c.status !== 'human' && (
            <Button size="sm" onClick={() => changeStatus('human')} loading={changing === 'human'}>
              <Hand className="size-4" aria-hidden="true" /> Take over
            </Button>
          )}
          {c.status === 'human' && (
            <Button size="sm" variant="secondary" onClick={() => changeStatus('ai')} loading={changing === 'ai'}>
              <Sparkles className="size-4" aria-hidden="true" /> Hand back to AI
            </Button>
          )}
          {c.status !== 'resolved' && (
            <Button size="sm" variant="secondary" onClick={() => changeStatus('resolved')} loading={changing === 'resolved'}>
              <CircleCheck className="size-4" aria-hidden="true" /> Resolve
            </Button>
          )}
        </div>
      </header>

      {c.status === 'human' && c.handoffReason && (
        <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">
          <span className="font-medium">Why a human is needed:</span> {c.handoffReason}
        </div>
      )}

      <InsightsPanel
        conversation={c}
        canSummarize={data.messages.some((m) => m.role === 'visitor')}
        onUpdated={(conversation) => setData((d) => d && { ...d, conversation })}
      />

      <div className="flex-1 overflow-y-auto px-4 py-5">
        <div className="mx-auto max-w-3xl space-y-4">
          {data.messages.map((m) => (
            <MessageBubble key={m.id} message={m} />
          ))}
          <div ref={bottomRef} />
        </div>
      </div>

      <form onSubmit={send} className="border-t border-slate-200 bg-white p-3">
        <div className="mx-auto mb-2 flex max-w-3xl flex-wrap items-center gap-2">
          <Button size="xs" variant="secondary" onClick={() => runAssist('suggest')} loading={assisting === 'suggest'} disabled={Boolean(assisting)}>
            {assisting !== 'suggest' && <WandSparkles className="size-3.5" aria-hidden="true" />} Suggest reply
          </Button>
          <Button
            size="xs"
            variant="secondary"
            onClick={() => runAssist('polish')}
            loading={assisting === 'polish'}
            disabled={Boolean(assisting) || !reply.trim()}
            title="Fix grammar and tone, and match the customer's language"
          >
            {assisting !== 'polish' && <Sparkles className="size-3.5" aria-hidden="true" />} Polish
          </Button>
          {undoDraft !== null && (
            <Button
              size="xs"
              variant="ghost"
              onClick={() => {
                setReply(undoDraft);
                setUndoDraft(null);
                setBasedOn([]);
              }}
            >
              <Undo2 className="size-3.5" aria-hidden="true" /> Undo
            </Button>
          )}
          <span className="ml-auto truncate text-xs text-slate-400">
            {basedOn.length > 0 ? `Based on: ${basedOn.map((s) => s.title).join(', ')}` : 'AI drafts are only sent when you press Send.'}
          </span>
        </div>
        <div className="mx-auto flex max-w-3xl items-end gap-2">
          <Textarea
            ref={replyRef}
            rows={2}
            value={reply}
            onChange={(e) => {
              setReply(e.target.value);
              setUndoDraft(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) send(e);
            }}
            placeholder={c.status === 'human' ? 'Reply to the visitor…  (Enter to send, Shift+Enter for a new line)' : 'Reply as a human — this takes the chat over from the AI'}
            aria-label="Reply"
            className="resize-none"
          />
          <Button type="submit" loading={sending} disabled={!reply.trim()}>
            <Send className="size-4" aria-hidden="true" /> Send
          </Button>
        </div>
      </form>
    </>
  );
}

export default function InboxPage() {
  const { conversationId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { counts, team } = useOutletContext();
  const members = team?.members || [];
  const hasTeam = members.length > 1; // alone, there is nobody to share chats with
  const filters = FILTERS.filter((f) => hasTeam || !f.teamOnly);
  const [filterValue, setFilterValue] = useState('all');
  const filter = filters.find((f) => f.value === filterValue) || filters[0];
  const [list, setList] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    api(`/conversations${filter.query}`)
      .then((d) => {
        setList(d.conversations);
        setError('');
      })
      .catch((e) => setError(e.message));
  }, [filter]);

  useEffect(() => {
    setList(null);
    load();
  }, [load]);

  const upsert = useCallback(
    (conversation) => {
      if (!conversation) return;
      setList((items) => {
        if (!items) return items;
        const rest = items.filter((c) => c.id !== conversation.id);
        if (!filter.matches(conversation, user.id)) return rest;
        return [conversation, ...rest].sort((a, b) => new Date(b.lastMessageAt) - new Date(a.lastMessageAt));
      });
    },
    [filter, user.id],
  );
  useSocketEvent('message:new', ({ conversation }) => upsert(conversation));
  useSocketEvent('conversation:updated', ({ conversation }) => upsert(conversation));
  useSocketEvent('team:updated', load); // the chats of someone who was removed are unassigned again

  return (
    <div className="flex h-[calc(100dvh-3.5rem)] lg:h-dvh">
      <section className={cx('w-full flex-col border-r border-slate-200 bg-white md:flex md:w-80 xl:w-96', conversationId ? 'hidden' : 'flex')} aria-label="Conversations">
        <div className="border-b border-slate-200 px-4 pt-4">
          <h1 className="text-lg font-semibold">Inbox</h1>
          <div className="mt-3 flex flex-wrap gap-1 pb-3" role="tablist" aria-label="Filter conversations">
            {filters.map((f) => (
              <button
                key={f.value}
                type="button"
                role="tab"
                aria-selected={filter === f}
                onClick={() => setFilterValue(f.value)}
                className={cx(
                  'flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-medium transition-colors',
                  filter === f ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100',
                )}
              >
                {f.label}
                {counts && <span className={cx('text-xs', filter === f ? 'text-slate-300' : 'text-slate-400')}>{counts[f.value]}</span>}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          {error && (
            <div className="p-4">
              <Alert tone="error">{error}</Alert>
            </div>
          )}
          {!list && !error && (
            <div className="flex justify-center p-8">
              <Spinner />
            </div>
          )}
          {list?.length === 0 && (
            <EmptyState icon={InboxIcon} title="Nothing here" description={filter.empty || 'Conversations from your widget appear here.'} />
          )}
          <ul className="divide-y divide-slate-100">
            {list?.map((c) => (
              <li key={c.id}>
                <Link
                  to={`/inbox/${c.id}`}
                  className={cx('flex gap-3 px-4 py-3 transition-colors', c.id === conversationId ? 'bg-indigo-50' : 'hover:bg-slate-50')}
                  aria-current={c.id === conversationId ? 'page' : undefined}
                >
                  <div className="relative flex size-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-sm font-semibold text-slate-600">
                    {visitorLabel(c).charAt(0)}
                    {c.unreadCount > 0 && <span className="absolute -top-0.5 -right-0.5 size-3 rounded-full border-2 border-white bg-amber-500" aria-label="Unread" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className={cx('truncate text-sm', c.unreadCount ? 'font-semibold text-slate-900' : 'font-medium text-slate-800')}>{visitorLabel(c)}</p>
                      <span className="shrink-0 text-xs text-slate-400">{timeAgo(c.lastMessageAt)}</span>
                    </div>
                    <p className="truncate text-xs text-slate-500">{c.lastMessagePreview || 'No messages yet'}</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <Badge color={STATUS_BADGE[c.status].color}>{STATUS_BADGE[c.status].label}</Badge>
                      {hasTeam && c.status === 'human' && (
                        <span className="flex min-w-0 items-center gap-1 text-xs text-slate-500">
                          <UserRound className="size-3 shrink-0" aria-hidden="true" />
                          <span className="truncate">{!c.assignedTo ? 'Unassigned' : c.assignedTo.id === user.id ? 'You' : c.assignedTo.name}</span>
                        </span>
                      )}
                      {isUpset(c) && <Badge color={SENTIMENT[c.insights.sentiment].color}>{SENTIMENT[c.insights.sentiment].label}</Badge>}
                      {c.bot?.name && <span className="truncate text-xs text-slate-400">{c.bot.name}</span>}
                      {c.isPreview && <Badge>Preview</Badge>}
                    </div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className={cx('min-w-0 flex-1 flex-col bg-slate-50 md:flex', conversationId ? 'flex' : 'hidden')} aria-label="Conversation">
        {conversationId ? (
          <ConversationView key={conversationId} id={conversationId} members={members} onBack={() => navigate('/inbox')} />
        ) : (
          <div className="flex flex-1 items-center justify-center">
            <EmptyState icon={InboxIcon} title="Select a conversation" description="Pick a chat on the left to read the transcript, take over from the AI or reply." />
          </div>
        )}
      </section>
    </div>
  );
}
