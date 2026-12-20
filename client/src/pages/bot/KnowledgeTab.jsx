import { BookOpen, FileText, Globe, RefreshCw, Trash2, Type, Upload } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useToast } from '../../components/Toast.jsx';
import { Alert, Badge, Button, Card, CardHeader, ConfirmButton, cx, EmptyState, Field, Input, PageLoader, SegmentedControl, Spinner, Textarea } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { formatBytes, plural, timeAgo } from '../../lib/format.js';
import { useSocketEvent } from '../../lib/socket.js';

const MODES = [
  { value: 'file', label: 'Upload file', icon: Upload },
  { value: 'url', label: 'Web page', icon: Globe },
  { value: 'text', label: 'Text / FAQ', icon: Type },
];
const ACCEPT = '.pdf,.docx,.txt,.md,.markdown,.csv,.json,.html,.htm';
const TYPE_ICON = { file: FileText, url: Globe, text: Type };
const STATUS = {
  pending: { color: 'gray', label: 'Queued' },
  processing: { color: 'blue', label: 'Indexing' },
  ready: { color: 'green', label: 'Ready' },
  failed: { color: 'red', label: 'Failed' },
};

function AddSource({ botId, onAdded }) {
  const toast = useToast();
  const [mode, setMode] = useState('file');
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [url, setUrl] = useState('');
  const [text, setText] = useState({ title: '', content: '' });
  const fileInput = useRef(null);

  const submit = async (request, reset) => {
    setBusy(true);
    try {
      const { source } = await request();
      onAdded(source);
      reset?.();
      toast.success(`"${source.title}" added — indexing now.`);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const uploadFile = (file) => {
    if (!file) return;
    const form = new FormData();
    form.append('file', file);
    submit(() => api(`/bots/${botId}/knowledge/file`, { method: 'POST', form }), () => {
      if (fileInput.current) fileInput.current.value = '';
    });
  };

  return (
    <Card>
      <CardHeader title="Add knowledge" description="The bot answers only from what you add here." />
      <div className="space-y-4 p-5">
        <SegmentedControl label="Source type" options={MODES} value={mode} onChange={setMode} />

        {mode === 'file' && (
          <label
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              uploadFile(e.dataTransfer.files?.[0]);
            }}
            className={cx(
              'flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors',
              dragging ? 'border-indigo-400 bg-indigo-50' : 'border-slate-300 hover:border-indigo-300 hover:bg-slate-50',
            )}
          >
            {busy ? <Spinner className="size-7 text-indigo-500" /> : <Upload className="size-7 text-slate-400" aria-hidden="true" />}
            <p className="mt-3 text-sm font-medium text-slate-700">{busy ? 'Uploading…' : 'Drop a file here, or click to browse'}</p>
            <p className="mt-1 text-xs text-slate-500">PDF, DOCX, TXT, Markdown, CSV, HTML · max 10 MB</p>
            <input ref={fileInput} type="file" accept={ACCEPT} className="sr-only" disabled={busy} onChange={(e) => uploadFile(e.target.files?.[0])} />
          </label>
        )}

        {mode === 'url' && (
          <form
            className="flex flex-col gap-3 sm:flex-row sm:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              submit(() => api(`/bots/${botId}/knowledge/url`, { method: 'POST', body: { url } }), () => setUrl(''));
            }}
          >
            <Field label="Page URL" htmlFor="kb-url" hint="We read the main text of a single public page (e.g. your FAQ or pricing page)." className="flex-1">
              <Input id="kb-url" type="url" required placeholder="https://example.com/faq" value={url} onChange={(e) => setUrl(e.target.value)} />
            </Field>
            <Button type="submit" loading={busy} className="sm:mb-6">
              Import page
            </Button>
          </form>
        )}

        {mode === 'text' && (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              submit(() => api(`/bots/${botId}/knowledge/text`, { method: 'POST', body: text }), () => setText({ title: '', content: '' }));
            }}
          >
            <Field label="Title" htmlFor="kb-title">
              <Input id="kb-title" required maxLength={200} placeholder="Refund policy" value={text.title} onChange={(e) => setText({ ...text, title: e.target.value })} />
            </Field>
            <Field label="Content" htmlFor="kb-content" hint="Paste policies, FAQs (Q: … A: …), product details — plain text is fine.">
              <Textarea
                id="kb-content"
                required
                rows={7}
                placeholder={'Q: How long does shipping take?\nA: 3–5 business days within India.'}
                value={text.content}
                onChange={(e) => setText({ ...text, content: e.target.value })}
              />
            </Field>
            <div className="flex justify-end">
              <Button type="submit" loading={busy}>
                Add text
              </Button>
            </div>
          </form>
        )}
      </div>
    </Card>
  );
}

export default function KnowledgeTab({ bot }) {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [reindexing, setReindexing] = useState(false);
  const reloadTimer = useRef(null);

  const load = useCallback(() => {
    api(`/bots/${bot.id}/knowledge`)
      .then(setData)
      .catch((e) => setError(e.message));
  }, [bot.id]);

  useEffect(() => {
    load();
    return () => clearTimeout(reloadTimer.current);
  }, [load]);

  const upsert = useCallback((source) => {
    setData((d) => {
      if (!d) return d;
      const exists = d.sources.some((s) => s.id === source.id);
      return { ...d, sources: exists ? d.sources.map((s) => (s.id === source.id ? source : s)) : [source, ...d.sources] };
    });
  }, []);

  useSocketEvent('knowledge:updated', ({ botId, source }) => {
    if (botId !== bot.id) return;
    upsert(source);
    if (source.status === 'ready' || source.status === 'failed') {
      clearTimeout(reloadTimer.current);
      reloadTimer.current = setTimeout(load, 800); // refresh stale counts
    }
  });

  const remove = async (source) => {
    try {
      await api(`/bots/${bot.id}/knowledge/${source.id}`, { method: 'DELETE' });
      setData((d) => ({ ...d, sources: d.sources.filter((s) => s.id !== source.id) }));
      toast.success(`Removed "${source.title}".`);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const retry = async (source) => {
    try {
      await api(`/bots/${bot.id}/knowledge/${source.id}/retry`, { method: 'POST' });
    } catch (err) {
      toast.error(err.message);
    }
  };

  const reindexAll = async () => {
    setReindexing(true);
    try {
      const { queued } = await api(`/bots/${bot.id}/knowledge/reindex`, { method: 'POST' });
      toast.success(`Re-indexing ${queued} source${queued === 1 ? '' : 's'}…`);
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setReindexing(false);
    }
  };

  if (error) return <Alert tone="error" title="Could not load knowledge">{error}</Alert>;
  if (!data) return <PageLoader />;

  const failed = data.sources.filter((s) => s.status === 'failed').length;
  const totalChunks = data.sources.reduce((sum, s) => sum + (s.status === 'ready' ? s.chunkCount : 0), 0);

  return (
    <div className="grid gap-6 xl:grid-cols-5">
      <div className="xl:col-span-2">
        <AddSource botId={bot.id} onAdded={upsert} />
      </div>

      <div className="space-y-4 xl:col-span-3">
        {data.staleCount > 0 && (
          <Alert
            tone="warning"
            title="Embedding settings changed"
            action={
              <Button size="sm" variant="secondary" loading={reindexing} onClick={reindexAll}>
                <RefreshCw className="size-4" aria-hidden="true" /> Re-index
              </Button>
            }
          >
            {data.staleCount} source{data.staleCount === 1 ? ' was' : 's were'} indexed with a different embedding model and won't be searched until re-indexed.
          </Alert>
        )}
        {failed > 0 && data.staleCount === 0 && (
          <Alert
            tone="error"
            title={`${failed} source${failed === 1 ? '' : 's'} failed to index`}
            action={
              <Button size="sm" variant="secondary" loading={reindexing} onClick={reindexAll}>
                <RefreshCw className="size-4" aria-hidden="true" /> Retry all
              </Button>
            }
          >
            Usually a missing or invalid API key — check Settings → AI providers, then retry.
          </Alert>
        )}

        <Card>
          <CardHeader title="Sources" description={`${plural(data.sources.length, 'source')} · ${plural(totalChunks, 'searchable chunk')}`} />
          {data.sources.length === 0 ? (
            <EmptyState icon={BookOpen} title="No knowledge yet" description="Add a document, web page or FAQ text. Without knowledge the bot can only say it doesn't know." />
          ) : (
            <ul className="divide-y divide-slate-100">
              {data.sources.map((s) => {
                const Icon = TYPE_ICON[s.type] || FileText;
                const stale = s.status === 'ready' && s.embeddingSignature !== data.embeddingSignature;
                return (
                  <li key={s.id} className="flex items-start gap-3 px-5 py-3.5">
                    <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
                      <Icon className="size-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-sm font-medium text-slate-900">{s.title}</p>
                        <Badge color={stale ? 'amber' : STATUS[s.status].color}>
                          {(s.status === 'processing' || s.status === 'pending') && <Spinner className="size-3 text-current" />}
                          {stale ? 'Needs re-index' : STATUS[s.status].label}
                        </Badge>
                      </div>
                      <p className="mt-0.5 truncate text-xs text-slate-500">
                        {s.type === 'url' ? s.url : s.fileName || 'Text'}
                        {s.size ? ` · ${formatBytes(s.size)}` : ''}
                        {s.status === 'ready' ? ` · ${plural(s.chunkCount, 'chunk')}` : ''} · added {timeAgo(s.createdAt)}
                      </p>
                      {s.status === 'failed' && s.error && <p className="mt-1 text-xs text-red-600">{s.error}</p>}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {(s.status === 'failed' || stale) && (
                        <Button size="xs" variant="ghost" onClick={() => retry(s)} title="Index again">
                          <RefreshCw className="size-3.5" aria-hidden="true" /> Retry
                        </Button>
                      )}
                      <ConfirmButton size="xs" onConfirm={() => remove(s)} confirmLabel="Delete?" aria-label={`Delete ${s.title}`}>
                        <Trash2 className="size-3.5" aria-hidden="true" />
                      </ConfirmButton>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
