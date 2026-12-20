import { ArrowLeft, BookOpen, Code, ExternalLink, SearchCheck, SlidersHorizontal, Zap } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { Alert, Badge, PageHeader, PageLoader, Tabs } from '../components/ui.jsx';
import { api, API_URL } from '../lib/api.js';
import ActionsTab from './bot/ActionsTab.jsx';
import GapsTab from './bot/GapsTab.jsx';
import InstallTab from './bot/InstallTab.jsx';
import KnowledgeTab from './bot/KnowledgeTab.jsx';
import SettingsTab from './bot/SettingsTab.jsx';
import { BotAvatar } from './BotsPage.jsx';

const TABS = [
  { value: 'knowledge', label: 'Knowledge', icon: BookOpen },
  { value: 'gaps', label: 'Knowledge gaps', icon: SearchCheck },
  { value: 'actions', label: 'Actions', icon: Zap },
  { value: 'settings', label: 'Behavior & look', icon: SlidersHorizontal },
  { value: 'install', label: 'Preview & install', icon: Code },
];

export default function BotDetailPage() {
  const { botId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = TABS.some((t) => t.value === searchParams.get('tab')) ? searchParams.get('tab') : 'knowledge';
  const [bot, setBot] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setBot(null);
    api(`/bots/${botId}`)
      .then((d) => setBot(d.bot))
      .catch((e) => setError(e.message));
  }, [botId]);

  if (error) return <Alert tone="error" title="Could not load this bot">{error}</Alert>;
  if (!bot) return <PageLoader />;

  return (
    <>
      <PageHeader
        title={
          <span className="flex items-center gap-3">
            <BotAvatar bot={bot} className="size-9 text-sm" />
            <span className="truncate">{bot.name}</span>
            <Badge color={bot.isActive ? 'green' : 'gray'}>{bot.isActive ? 'Active' : 'Paused'}</Badge>
          </span>
        }
        actions={
          <a
            href={`${API_URL}/demo.html?botId=${bot.id}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50"
          >
            Open demo website <ExternalLink className="size-4" aria-hidden="true" />
          </a>
        }
      >
        <Link to="/bots" className="mb-2 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
          <ArrowLeft className="size-4" aria-hidden="true" /> All bots
        </Link>
      </PageHeader>

      <Tabs tabs={TABS} value={tab} onChange={(value) => setSearchParams({ tab: value }, { replace: true })} className="mb-6" />

      {tab === 'knowledge' && <KnowledgeTab bot={bot} />}
      {tab === 'gaps' && <GapsTab bot={bot} />}
      {tab === 'actions' && <ActionsTab bot={bot} />}
      {tab === 'settings' && <SettingsTab bot={bot} onSaved={setBot} />}
      {tab === 'install' && <InstallTab bot={bot} />}
    </>
  );
}
