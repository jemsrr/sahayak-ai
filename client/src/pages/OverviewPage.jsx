import { ArrowRight, Bot, BookOpen, CircleCheck, KeyRound, MessagesSquare } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import ConversationsChart from '../components/ConversationsChart.jsx';
import { Alert, Badge, Card, CardHeader, cx, EmptyState, PageHeader, PageLoader, SegmentedControl } from '../components/ui.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../lib/api.js';
import { compactNumber, formatDuration, formatNumber, formatWait, percent, timeAgo, visitorLabel } from '../lib/format.js';
import { useSocketEvent } from '../lib/socket.js';

const RANGES = [
  { value: 7, label: '7 days' },
  { value: 30, label: '30 days' },
  { value: 90, label: '90 days' },
];

export const STATUS_BADGE = {
  ai: { color: 'indigo', label: 'AI' },
  human: { color: 'amber', label: 'Needs human' },
  resolved: { color: 'green', label: 'Resolved' },
};

function StatTile({ label, value, detail }) {
  return (
    <Card className="p-4">
      <p className="text-sm text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">{value}</p>
      {detail && <p className="mt-1 text-xs text-slate-500">{detail}</p>}
    </Card>
  );
}

function SetupChecklist({ setup }) {
  const steps = [
    { done: setup.aiConfigured, icon: KeyRound, title: 'Connect an AI provider', text: 'Paste a free Gemini API key.', to: '/settings/ai' },
    { done: setup.hasBot, icon: Bot, title: 'Create a bot', text: 'Give it a name and personality.', to: '/bots' },
    { done: setup.hasKnowledge, icon: BookOpen, title: 'Add knowledge', text: 'Upload docs or import web pages.', to: '/bots' },
    { done: setup.hasConversation, icon: MessagesSquare, title: 'Test & install', text: 'Chat in the preview, then embed it.', to: '/bots' },
  ];
  const doneCount = steps.filter((s) => s.done).length;
  if (doneCount === steps.length) return null;
  return (
    <Card className="mb-6">
      <CardHeader title="Get started" description={`${doneCount} of ${steps.length} steps done — your AI agent is almost ready.`} />
      <ol className="grid gap-px overflow-hidden rounded-b-xl bg-slate-100 sm:grid-cols-2 xl:grid-cols-4">
        {steps.map((s, i) => (
          <li key={s.title} className="bg-white">
            <Link to={s.to} className="group flex h-full items-start gap-3 p-4 hover:bg-slate-50">
              <div className={cx('flex size-9 shrink-0 items-center justify-center rounded-full', s.done ? 'bg-emerald-50 text-emerald-600' : 'bg-indigo-50 text-indigo-600')}>
                {s.done ? <CircleCheck className="size-5" aria-hidden="true" /> : <s.icon className="size-5" aria-hidden="true" />}
              </div>
              <div className="min-w-0">
                <p className={cx('text-sm font-medium', s.done ? 'text-slate-500 line-through' : 'text-slate-900')}>
                  {i + 1}. {s.title}
                </p>
                <p className="mt-0.5 text-xs text-slate-500">{s.text}</p>
              </div>
            </Link>
          </li>
        ))}
      </ol>
    </Card>
  );
}

export default function OverviewPage() {
  const { user, canManage } = useAuth();
  const [days, setDays] = useState(7);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const refreshTimer = useRef(null);
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;

  const load = useCallback(() => {
    setLoading(true);
    api(`/analytics/overview?days=${days}&tz=${encodeURIComponent(tz)}`)
      .then((d) => {
        setData(d);
        setError('');
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [days, tz]);

  useEffect(() => {
    load();
    return () => clearTimeout(refreshTimer.current);
  }, [load]);

  // Live refresh (debounced) when conversations change.
  useSocketEvent('conversation:updated', () => {
    clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(load, 1500);
  });

  if (!data && loading) return <PageLoader />;
  if (!data) return <Alert tone="error" title="Could not load analytics">{error}</Alert>;

  const t = data.totals;
  const rated = t.feedbackUp + t.feedbackDown;

  return (
    <>
      <PageHeader title={`Welcome back, ${user?.name?.split(' ')[0] || 'there'}`} description="Here's how your AI support agent is doing." />
      {canManage && <SetupChecklist setup={data.setup} />}

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SegmentedControl label="Date range" options={RANGES} value={days} onChange={setDays} />
        {error && <span className="text-sm text-red-600">{error}</span>}
      </div>

      <div className={cx('space-y-6 transition-opacity', loading && 'opacity-60')}>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-6">
          <StatTile label="Conversations" value={compactNumber(t.conversations)} detail="Excludes dashboard previews" />
          <StatTile
            label="Resolved by AI"
            value={percent(t.aiResolutionRate)}
            detail={t.conversations ? `${formatNumber(t.conversations - t.handoffs)} of ${formatNumber(t.conversations)} without a human` : 'No conversations yet'}
          />
          <StatTile
            label="Handed to a human"
            value={compactNumber(t.handoffs)}
            detail={t.avgTeamReplyMs == null ? 'AI or visitor asked for help' : `First reply after ${formatWait(t.avgTeamReplyMs)} on average`}
          />
          <StatTile label="Avg AI reply time" value={formatDuration(t.avgLatencyMs)} detail="Time to generate a reply" />
          <StatTile label="Helpful ratings" value={rated ? percent(t.feedbackUp / rated) : '—'} detail={`${formatNumber(t.feedbackUp)} helpful · ${formatNumber(t.feedbackDown)} not helpful`} />
          <StatTile label="Tokens used" value={compactNumber(t.inputTokens + t.outputTokens)} detail={`${compactNumber(t.inputTokens)} in · ${compactNumber(t.outputTokens)} out`} />
        </div>

        <div className="grid gap-6 xl:grid-cols-3">
          <Card className="xl:col-span-2">
            <CardHeader title="Conversations per day" description="How many chats the AI resolved on its own vs. handed to your team." />
            <div className="p-5">
              <ConversationsChart daily={data.daily} />
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Recent conversations"
              actions={
                <Link to="/inbox" className="inline-flex items-center gap-1 text-sm font-medium text-indigo-600 hover:underline">
                  Inbox <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
              }
            />
            {data.recent.length ? (
              <ul className="divide-y divide-slate-100">
                {data.recent.map((c) => (
                  <li key={c.id}>
                    <Link to={`/inbox/${c.id}`} className="flex items-start gap-3 px-5 py-3 hover:bg-slate-50">
                      <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-600">
                        {visitorLabel(c).charAt(0)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-sm font-medium text-slate-900">{visitorLabel(c)}</p>
                          <span className="shrink-0 text-xs text-slate-400">{timeAgo(c.lastMessageAt)}</span>
                        </div>
                        <p className="truncate text-xs text-slate-500">{c.lastMessagePreview || 'No messages yet'}</p>
                        <div className="mt-1 flex items-center gap-1.5">
                          <Badge color={STATUS_BADGE[c.status].color}>{STATUS_BADGE[c.status].label}</Badge>
                          {c.isPreview && <Badge>Preview</Badge>}
                        </div>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState icon={MessagesSquare} title="No conversations yet" description="Chats from your website widget will show up here." />
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
