import { CircleCheck, ExternalLink, RefreshCw, Zap } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useToast } from '../components/Toast.jsx';
import { Alert, Badge, Button, Card, CardHeader, ConfirmButton, cx, Field, Input, PageHeader, PageLoader, Select } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { plural } from '../lib/format.js';

const toForm = (s) => ({
  provider: s.provider,
  model: s.model || '',
  temperature: s.temperature ?? '',
  maxTokens: s.maxTokens ?? '',
  dimensions: s.dimensions ?? '',
});
const normalized = (f) => JSON.stringify(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, String(v ?? '')])));
const numberOrNull = (v) => (v === '' || v == null ? null : Number(v));

function ModelCard({ kind, settings, providers, onSaved }) {
  const toast = useToast();
  const isChat = kind === 'chat';
  const savedKey = normalized(toForm(settings));
  const [form, setForm] = useState(() => toForm(settings));
  const [models, setModels] = useState(null);
  const [loadingModels, setLoadingModels] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [saving, setSaving] = useState(false);

  // Re-sync only when the saved values really change (not on every parent re-render).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setForm(toForm(settings)), [savedKey]);

  const provider = providers.find((p) => p.id === form.provider);
  const suggestions = useMemo(() => {
    if (models) return models.filter((m) => (isChat ? m.chat : m.embedding)).map((m) => m.id);
    return (isChat ? provider?.suggestedChatModels : provider?.suggestedEmbeddingModels) || [];
  }, [models, isChat, provider]);
  const dirty = normalized(form) !== savedKey;

  const set = (key) => (e) => {
    setForm((f) => ({ ...f, [key]: e.target.value }));
    setTestResult(null);
  };

  const changeProvider = (id) => {
    const p = providers.find((x) => x.id === id);
    setForm((f) => ({
      ...f,
      provider: id,
      model: (isChat ? p.defaults.chatModel : p.defaults.embeddingModel) || '',
      dimensions: isChat ? f.dimensions : (p.defaults.dimensions ?? ''),
    }));
    setModels(null);
    setTestResult(null);
  };

  const payload = () =>
    isChat
      ? { provider: form.provider, model: form.model.trim(), temperature: numberOrNull(form.temperature), maxTokens: numberOrNull(form.maxTokens) }
      : { provider: form.provider, model: form.model.trim(), dimensions: numberOrNull(form.dimensions) };

  const loadModels = async () => {
    setLoadingModels(true);
    try {
      const { models: list } = await api(`/settings/ai/providers/${form.provider}/models`);
      setModels(list);
      const usable = list.filter((m) => (isChat ? m.chat : m.embedding)).length;
      toast.success(usable ? `Found ${plural(usable, isChat ? 'chat model' : 'embedding model')} — pick one from the Model field.` : 'This provider did not list any models; type a model id instead.');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoadingModels(false);
    }
  };

  const test = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      setTestResult(await api('/settings/ai/test', { method: 'POST', body: { kind, ...payload() } }));
    } catch (err) {
      setTestResult({ ok: false, error: err.message });
    } finally {
      setTesting(false);
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      const next = await api('/settings/ai', { method: 'PUT', body: { [kind]: payload() } });
      onSaved(next);
      toast.success(isChat ? 'Chat model saved — bots use it from the next message.' : 'Embedding model saved.');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const listId = `${kind}-model-options`;
  return (
    <Card>
      <CardHeader
        title={isChat ? 'Chat model' : 'Embedding model'}
        description={isChat ? 'Writes the replies your visitors see, and powers summaries, reply suggestions and knowledge-gap analysis.' : 'Turns your knowledge into vectors so the bot can search it (RAG).'}
      />
      <div className="space-y-4 p-5">
        <Field label="Provider" htmlFor={`${kind}-provider`}>
          <Select id={`${kind}-provider`} value={form.provider} onChange={(e) => changeProvider(e.target.value)}>
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
                {p.configured ? '' : ' — not connected'}
              </option>
            ))}
          </Select>
        </Field>
        {provider && !provider.configured && (
          <Alert tone="warning">
            Connect {provider.label} in the API keys section below before using it.
          </Alert>
        )}

        <Field
          label="Model"
          htmlFor={`${kind}-model`}
          hint={models ? 'Pick from the loaded list or type any model id. Clear the field to see every option.' : 'Type a model id, or click "Load models" to fetch the live list from the provider.'}
        >
          <div className="flex gap-2">
            <Input id={`${kind}-model`} list={listId} value={form.model} onChange={set('model')} placeholder="model-id" className="font-mono" autoComplete="off" />
            <Button variant="secondary" onClick={loadModels} loading={loadingModels} disabled={!provider?.configured}>
              Load models
            </Button>
          </div>
          <datalist id={listId}>
            {suggestions.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        </Field>

        {isChat ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Temperature" htmlFor="temperature" hint="0 = focused, 1 = creative. Empty = model default (recommended for Gemini 3).">
              <Input id="temperature" type="number" step="0.1" min="0" max="2" placeholder="Model default" value={form.temperature} onChange={set('temperature')} />
            </Field>
            <Field label="Max reply tokens" htmlFor="max-tokens" hint="Empty = model default. Thinking models count reasoning tokens here too.">
              <Input id="max-tokens" type="number" min="1" placeholder="Model default" value={form.maxTokens} onChange={set('maxTokens')} />
            </Field>
          </div>
        ) : (
          <>
            <Field label="Dimensions" htmlFor="dimensions" hint="Vector size. Empty = the model's native size. Gemini and OpenAI both support 768.">
              <Input id="dimensions" type="number" min="64" max="8192" placeholder="Native" value={form.dimensions} onChange={set('dimensions')} />
            </Field>
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900">
              Changing the embedding provider, model or dimensions means existing knowledge has to be re-indexed (you'll get a one-click button).
            </p>
          </>
        )}

        {testResult && (
          <div
            className={cx('rounded-lg border px-3 py-2 text-sm', testResult.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-red-200 bg-red-50 text-red-900')}
            role="status"
          >
            {testResult.ok ? (
              <>
                <p className="font-medium">
                  Works · {testResult.latencyMs} ms{testResult.dimensions ? ` · ${testResult.dimensions}-dimension vectors` : ''}
                </p>
                {testResult.reply && <p className="mt-0.5 opacity-90">“{testResult.reply}”</p>}
              </>
            ) : (
              <p>{testResult.error}</p>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={test} loading={testing} disabled={!form.model.trim()}>
            <Zap className="size-4" aria-hidden="true" /> Test
          </Button>
          <Button onClick={save} loading={saving} disabled={!dirty || !form.model.trim()}>
            Save
          </Button>
        </div>
      </div>
    </Card>
  );
}

function ProviderCard({ provider: p, inUse, onChange }) {
  const toast = useToast();
  const [apiKey, setApiKey] = useState('');
  const [baseUrl, setBaseUrl] = useState(p.baseUrl || '');
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState(null);
  useEffect(() => setBaseUrl(p.baseUrl || ''), [p.baseUrl]);

  const formId = `provider-${p.id}`;
  const canSave = p.needsBaseUrl ? Boolean(baseUrl.trim()) : Boolean(apiKey.trim());

  const save = async (e) => {
    e.preventDefault();
    if (!canSave) return;
    setSaving(true);
    setResult(null);
    try {
      const body = {};
      if (apiKey.trim()) body.apiKey = apiKey.trim();
      if (p.needsBaseUrl) body.baseUrl = baseUrl.trim();
      const next = await api(`/settings/ai/providers/${p.id}`, { method: 'PUT', body });
      setApiKey('');
      setResult(next.verification);
      onChange(next);
      if (next.verification?.ok) toast.success(`${p.label} connected.`);
      else toast.error(`Saved, but the connection test failed: ${next.verification?.message}`);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    try {
      onChange(await api(`/settings/ai/providers/${p.id}`, { method: 'DELETE' }));
      setResult(null);
      toast.success(`${p.label} disconnected.`);
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <Card className="flex flex-col">
      <div className="flex-1 space-y-3 p-5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="font-semibold text-slate-900">{p.label}</h3>
            <div className="mt-1.5 flex flex-wrap gap-1">
              {p.chat && <Badge>Chat</Badge>}
              {p.embedding && <Badge>Embeddings</Badge>}
              {inUse.map((u) => (
                <Badge key={u} color="indigo">
                  In use · {u}
                </Badge>
              ))}
            </div>
          </div>
          {p.configured ? (
            <Badge color="green">
              <CircleCheck className="size-3" aria-hidden="true" /> Connected
            </Badge>
          ) : (
            <Badge>Not connected</Badge>
          )}
        </div>
        <p className="text-sm text-slate-500">{p.description}</p>
        {p.keyError && <p className="text-xs text-red-600">{p.keyError}</p>}
        {p.keySource === 'workspace' && <p className="font-mono text-xs text-slate-500">Saved key: {p.maskedKey}</p>}
        {p.keySource === 'server' && <p className="text-xs text-slate-500">Using the server's fallback key from .env. Save your own key to override it.</p>}

        <form id={formId} onSubmit={save} className="space-y-3">
          {p.needsBaseUrl && (
            <Field label="Base URL" htmlFor={`${formId}-url`}>
              <Input id={`${formId}-url`} type="url" placeholder={p.baseUrlPlaceholder} value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} className="font-mono" />
            </Field>
          )}
          <Field label={p.needsKey ? 'API key' : 'API key (optional)'} htmlFor={`${formId}-key`}>
            <Input
              id={`${formId}-key`}
              type="password"
              autoComplete="off"
              placeholder={p.keySource === 'workspace' ? 'Enter a new key to replace it' : 'Paste your API key'}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
            />
          </Field>
        </form>
        {result && <p className={cx('text-xs', result.ok ? 'text-emerald-700' : 'text-red-600')}>{result.message}</p>}
      </div>
      <div className="flex items-center justify-between gap-2 rounded-b-xl border-t border-slate-100 bg-slate-50 px-5 py-3">
        {p.keyUrl ? (
          <a href={p.keyUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-indigo-600 hover:underline">
            Get a key <ExternalLink className="size-3.5" aria-hidden="true" />
          </a>
        ) : (
          <span />
        )}
        <div className="flex gap-2">
          {(p.keySource === 'workspace' || (p.needsBaseUrl && p.baseUrl)) && (
            <ConfirmButton onConfirm={remove} confirmLabel="Remove?">
              Remove
            </ConfirmButton>
          )}
          <Button size="sm" type="submit" form={formId} loading={saving} disabled={!canSave}>
            Save & test
          </Button>
        </div>
      </div>
    </Card>
  );
}

export default function AISettingsPage() {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [reindexing, setReindexing] = useState(false);

  const load = () =>
    api('/settings/ai')
      .then(setData)
      .catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);

  const reindex = async () => {
    setReindexing(true);
    try {
      const { queued } = await api('/settings/ai/reindex', { method: 'POST' });
      toast.success(`Re-indexing ${queued} source${queued === 1 ? '' : 's'} in the background…`);
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setReindexing(false);
    }
  };

  if (error) return <Alert tone="error" title="Could not load AI settings">{error}</Alert>;
  if (!data) return <PageLoader />;

  const gemini = data.providers.find((p) => p.id === 'gemini');
  const usage = (id) => [data.chat.provider === id && 'Chat', data.embedding.provider === id && 'Embeddings'].filter(Boolean);

  return (
    <>
      <PageHeader title="AI providers" description="Choose the models behind your bots. Switch providers any time — no code changes, no redeploy." />

      <div className="mb-6 space-y-3">
        {!gemini.configured && (data.chat.provider === 'gemini' || data.embedding.provider === 'gemini') && (
          <Alert tone="info" title="Quick start: Google Gemini is free to try">
            Create an API key at{' '}
            <a href={gemini.keyUrl} target="_blank" rel="noreferrer" className="font-medium underline">
              Google AI Studio
            </a>{' '}
            and paste it into the Gemini card below. Gemini powers both chat and embeddings by default.
          </Alert>
        )}
        {data.staleSources > 0 && (
          <Alert
            tone="warning"
            title="Knowledge needs re-indexing"
            action={
              <Button size="sm" variant="secondary" loading={reindexing} onClick={reindex}>
                <RefreshCw className="size-4" aria-hidden="true" /> Re-index now
              </Button>
            }
          >
            {data.staleSources} source{data.staleSources === 1 ? ' was' : 's were'} embedded with a different model, so bots can't search {data.staleSources === 1 ? 'it' : 'them'} yet.
          </Alert>
        )}
        {data.failedSources > 0 && data.staleSources === 0 && (
          <Alert
            tone="error"
            title={`${data.failedSources} knowledge source${data.failedSources === 1 ? '' : 's'} failed to index`}
            action={
              <Button size="sm" variant="secondary" loading={reindexing} onClick={reindex}>
                <RefreshCw className="size-4" aria-hidden="true" /> Retry
              </Button>
            }
          >
            Usually a missing key or a wrong embedding model. Fix the settings below, then retry.
          </Alert>
        )}
      </div>

      <div className="mb-10 grid gap-6 xl:grid-cols-2">
        <ModelCard kind="chat" settings={data.chat} providers={data.providers.filter((p) => p.chat)} onSaved={setData} />
        <ModelCard kind="embedding" settings={data.embedding} providers={data.providers.filter((p) => p.embedding)} onSaved={setData} />
      </div>

      <h2 className="text-lg font-semibold text-slate-900">API keys</h2>
      <p className="mt-1 mb-4 text-sm text-slate-500">Keys are encrypted with AES-256-GCM before they're stored, and they're never sent back to the browser.</p>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {data.providers.map((p) => (
          <ProviderCard key={p.id} provider={p} inUse={usage(p.id)} onChange={setData} />
        ))}
      </div>
    </>
  );
}
