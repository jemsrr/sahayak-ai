import { Bot, BookOpen, MessagesSquare, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useToast } from '../components/Toast.jsx';
import { Alert, Badge, Button, Card, EmptyState, Field, Input, Modal, PageHeader, PageLoader } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { plural, timeAgo } from '../lib/format.js';

export function BotAvatar({ bot, className = 'size-10 text-base' }) {
  return (
    <div className={`flex shrink-0 items-center justify-center rounded-xl font-semibold text-white ${className}`} style={{ background: bot.brandColor }} aria-hidden="true">
      {bot.name.charAt(0).toUpperCase()}
    </div>
  );
}

export default function BotsPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const [bots, setBots] = useState(null);
  const [error, setError] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    api('/bots')
      .then((d) => setBots(d.bots))
      .catch((e) => setError(e.message));
  }, []);

  const create = async (e) => {
    e.preventDefault();
    setCreating(true);
    try {
      const { bot } = await api('/bots', { method: 'POST', body: { name } });
      toast.success(`"${bot.name}" created — now add some knowledge.`);
      navigate(`/bots/${bot.id}`);
    } catch (err) {
      toast.error(err.message);
      setCreating(false);
    }
  };

  const openModal = () => {
    setName('');
    setModalOpen(true);
  };

  if (error) return <Alert tone="error" title="Could not load bots">{error}</Alert>;
  if (!bots) return <PageLoader />;

  return (
    <>
      <PageHeader
        title="Bots"
        description="Each bot has its own knowledge, personality and chat widget."
        actions={
          bots.length > 0 && (
            <Button onClick={openModal}>
              <Plus className="size-4" aria-hidden="true" /> New bot
            </Button>
          )
        }
      />

      {bots.length === 0 ? (
        <Card>
          <EmptyState
            icon={Bot}
            title="Create your first bot"
            description="A bot answers your customers using the documents and pages you give it."
            action={
              <Button onClick={openModal}>
                <Plus className="size-4" aria-hidden="true" /> New bot
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {bots.map((bot) => (
            <Link key={bot.id} to={`/bots/${bot.id}`} className="group rounded-xl focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:outline-none">
              <Card className="h-full p-5 transition-shadow group-hover:shadow-md">
                <div className="flex items-start gap-3">
                  <BotAvatar bot={bot} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="truncate font-semibold text-slate-900 group-hover:text-indigo-700">{bot.name}</h2>
                      <Badge color={bot.isActive ? 'green' : 'gray'}>{bot.isActive ? 'Active' : 'Paused'}</Badge>
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-sm text-slate-500">{bot.welcomeMessage}</p>
                  </div>
                </div>
                <div className="mt-4 flex items-center gap-4 border-t border-slate-100 pt-3 text-xs text-slate-500">
                  <span className="flex items-center gap-1.5">
                    <BookOpen className="size-3.5" aria-hidden="true" /> {plural(bot.sourceCount, 'source')}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <MessagesSquare className="size-3.5" aria-hidden="true" /> {plural(bot.conversationCount, 'chat')}
                  </span>
                  <span className="ml-auto">Updated {timeAgo(bot.updatedAt)}</span>
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="New bot"
        description="You can change everything later."
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="new-bot-form" loading={creating} disabled={!name.trim()}>
              Create bot
            </Button>
          </>
        }
      >
        <form id="new-bot-form" onSubmit={create}>
          <Field label="Bot name" htmlFor="bot-name" hint='Shown to visitors in the chat header, e.g. "Acme Support".'>
            <Input id="bot-name" autoFocus maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="Acme Support" />
          </Field>
        </form>
      </Modal>
    </>
  );
}
