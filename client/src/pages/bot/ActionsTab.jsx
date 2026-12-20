import { ArrowLeft, FlaskConical, Play, Plus, ShieldCheck, Trash2, Zap } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useToast } from '../../components/Toast.jsx';
import { Alert, Badge, Button, Card, CardHeader, ConfirmButton, EmptyState, Field, Input, PageLoader, Select, Textarea, Toggle } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { formatDuration, plural, timeAgo } from '../../lib/format.js';

const METHODS = [
  { value: 'GET', label: 'GET · look something up' },
  { value: 'POST', label: 'POST · create or do something' },
  { value: 'PUT', label: 'PUT · replace' },
  { value: 'PATCH', label: 'PATCH · change' },
  { value: 'DELETE', label: 'DELETE · remove' },
];
const INPUT_TYPES = [
  { value: 'text', label: 'Text' },
  { value: 'email', label: 'Email' },
  { value: 'number', label: 'Number' },
  { value: 'boolean', label: 'Yes / no' },
];
const EMPTY = {
  name: '',
  description: '',
  method: 'GET',
  url: '',
  headers: [],
  inputs: [{ name: 'order_number', type: 'text', description: 'The order number', required: true }],
  responseFields: '',
  requireConfirmation: false,
  enabled: true,
};
const RUN_STATE = {
  ok: { tone: 'success', title: 'It works' },
  failed: { tone: 'error', title: 'The request failed' },
  unknown: { tone: 'warning', title: 'No usable answer came back' },
};

let nextKey = 0;
const withKey = (row) => ({ ...row, key: (nextKey += 1) }); // stable React keys for editable rows

const toForm = (action) => ({
  ...action,
  headers: action.headers.map((h) => withKey({ name: h.name, value: '', masked: h.masked })),
  inputs: action.inputs.map(withKey),
  responseFields: Array.isArray(action.responseFields) ? action.responseFields.join(', ') : action.responseFields,
});

const toBody = (form) => ({
  name: form.name,
  description: form.description,
  method: form.method,
  url: form.url,
  headers: form.headers.filter((h) => h.name.trim() || h.value.trim()).map(({ name, value }) => ({ name, value })),
  inputs: form.inputs.map(({ name, type, description, required }) => ({ name, type, description, required })),
  responseFields: form.responseFields
    .split(/[\s,]+/)
    .map((f) => f.trim())
    .filter(Boolean),
  requireConfirmation: form.requireConfirmation,
  enabled: form.enabled,
});

const prettyJSON = (text) => {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
};

const Output = ({ label, text }) => (
  <div>
    <p className="mb-1 text-xs font-medium text-slate-600">{label}</p>
    <pre className="max-h-56 overflow-auto rounded-lg bg-slate-900 p-3 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap text-slate-100">{prettyJSON(text)}</pre>
  </div>
);

/** Sends one real request with sample values, so the owner sees what the API returns and what the AI gets. */
function TestPanel({ botId, action, form }) {
  const toast = useToast();
  const [values, setValues] = useState({});
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState(null);

  const run = async () => {
    setBusy(true);
    setOutcome(null);
    try {
      const inputs = form.inputs.map((i) => i.name);
      const sample = Object.fromEntries(Object.entries(values).filter(([name, value]) => inputs.includes(name) && value !== ''));
      setOutcome(await api(`/bots/${botId}/actions/test`, { method: 'POST', body: { ...toBody(form), ...(action && { id: action.id }), values: sample } }));
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const named = form.inputs.filter((i) => i.name.trim());
  return (
    <Card className="xl:sticky xl:top-6 xl:max-h-[calc(100dvh-3rem)] xl:overflow-y-auto">
      <CardHeader
        title="Test it"
        description={form.method === 'GET' ? 'Sends one request to your API with these values.' : 'Careful: this sends a real request, so it can change real data.'}
      />
      <div className="space-y-4 p-5">
        {named.map((input) => (
          <Field key={input.key} label={input.name} htmlFor={`test-${input.key}`}>
            <Input
              id={`test-${input.key}`}
              value={values[input.name] || ''}
              placeholder={input.type === 'boolean' ? 'yes or no' : input.description}
              onChange={(e) => setValues((v) => ({ ...v, [input.name]: e.target.value }))}
            />
          </Field>
        ))}
        <Button variant="secondary" onClick={run} loading={busy}>
          {!busy && <Play className="size-4" aria-hidden="true" />} Send test request
        </Button>
        {outcome && (
          <div className="space-y-3" aria-live="polite">
            <Alert tone={RUN_STATE[outcome.state].tone} title={RUN_STATE[outcome.state].title}>
              {outcome.error || `The API answered in ${formatDuration(outcome.durationMs)} (HTTP ${outcome.httpStatus}).`}
            </Alert>
            <Output label="What the AI sees" text={outcome.result} />
            {outcome.raw && outcome.raw !== outcome.result && <Output label="Full answer from your API" text={outcome.raw} />}
          </div>
        )}
      </div>
    </Card>
  );
}

function ActionEditor({ botId, action, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState(() => toForm(action || EMPTY));
  const [confirmTouched, setConfirmTouched] = useState(Boolean(action));
  const [saving, setSaving] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const setRow = (list, key, fields) => setForm((f) => ({ ...f, [list]: f[list].map((row) => (row.key === key ? { ...row, ...fields } : row)) }));
  const addRow = (list, row) => setForm((f) => ({ ...f, [list]: [...f[list], withKey(row)] }));
  const removeRow = (list, key) => setForm((f) => ({ ...f, [list]: f[list].filter((row) => row.key !== key) }));

  // Anything that changes data asks the customer first, unless the owner decides otherwise.
  const changeMethod = (e) => {
    const method = e.target.value;
    setForm((f) => ({ ...f, method, requireConfirmation: confirmTouched ? f.requireConfirmation : method !== 'GET' }));
  };

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      onSaved(await api(`/bots/${botId}/actions${action ? `/${action.id}` : ''}`, { method: action ? 'PATCH' : 'POST', body: toBody(form) }));
      toast.success(action ? 'Action saved.' : 'Action added. The bot can use it from now on.');
      onClose();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <button type="button" onClick={onClose} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
        <ArrowLeft className="size-4" aria-hidden="true" /> All actions
      </button>
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <form onSubmit={save} className="space-y-6">
          <Card>
            <CardHeader title={action ? 'Edit action' : 'New action'} description="Tell the bot what it can do and when." />
            <div className="space-y-4 p-5">
              <Field label="Name" htmlFor="action-name" hint="Customers see this name while it runs and on the Confirm card.">
                <Input id="action-name" required minLength={2} maxLength={60} value={form.name} onChange={set('name')} placeholder="Check order status" />
              </Field>
              <Field label="When should the bot use it?" htmlFor="action-description" hint="The AI reads this to decide. Say when to use it, and when not to.">
                <Textarea
                  id="action-description"
                  rows={2}
                  required
                  minLength={10}
                  maxLength={500}
                  value={form.description}
                  onChange={set('description')}
                  placeholder="Use when the customer asks where their order is or when it will arrive."
                />
              </Field>
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Details to ask the customer for"
              description="The bot asks for what's missing and never runs the action without the required ones."
              actions={
                <Button size="sm" variant="secondary" onClick={() => addRow('inputs', { name: '', type: 'text', description: '', required: true })}>
                  <Plus className="size-4" aria-hidden="true" /> Add detail
                </Button>
              }
            />
            <div className="space-y-3 p-5">
              {form.inputs.length === 0 && <p className="text-sm text-slate-500">No details needed.</p>}
              {form.inputs.map((input) => (
                <div key={input.key} className="flex flex-wrap items-center gap-2">
                  <Input
                    aria-label="Detail name"
                    className="min-w-32 flex-1 font-mono"
                    required
                    maxLength={40}
                    pattern="[A-Za-z][A-Za-z0-9_]*"
                    title='Letters, numbers and "_", starting with a letter'
                    placeholder="order_number"
                    value={input.name}
                    onChange={(e) => setRow('inputs', input.key, { name: e.target.value })}
                  />
                  <div className="w-28">
                    <Select aria-label="Type" value={input.type} onChange={(e) => setRow('inputs', input.key, { type: e.target.value })}>
                      {INPUT_TYPES.map((t) => (
                        <option key={t.value} value={t.value}>
                          {t.label}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <Input
                    aria-label="Explanation for the AI"
                    className="min-w-40 flex-2"
                    maxLength={200}
                    placeholder="The order number, for example 1042"
                    value={input.description}
                    onChange={(e) => setRow('inputs', input.key, { description: e.target.value })}
                  />
                  <label className="flex items-center gap-1.5 text-sm text-slate-600">
                    <input
                      type="checkbox"
                      className="size-4 accent-indigo-600"
                      checked={input.required}
                      onChange={(e) => setRow('inputs', input.key, { required: e.target.checked })}
                    />
                    Required
                  </label>
                  <Button size="sm" variant="ghost" onClick={() => removeRow('inputs', input.key)} aria-label={`Remove ${input.name || 'detail'}`}>
                    <Trash2 className="size-4" aria-hidden="true" />
                  </Button>
                </div>
              ))}
            </div>
          </Card>

          <Card>
            <CardHeader title="Request to your API" description="The bot only fills in the details. It can't change the address, the method or the headers." />
            <div className="space-y-4 p-5">
              <Field label="Method" htmlFor="action-method">
                <Select id="action-method" value={form.method} onChange={changeMethod}>
                  {METHODS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label="URL"
                htmlFor="action-url"
                hint={`Put details in the URL as {{order_number}}. The others are sent ${form.method === 'GET' || form.method === 'DELETE' ? 'as query parameters' : 'as a JSON body'}.`}
              >
                <Input
                  id="action-url"
                  required
                  maxLength={1000}
                  className="font-mono"
                  value={form.url}
                  onChange={set('url')}
                  placeholder="https://api.yourshop.com/orders/{{order_number}}"
                />
              </Field>
              <Field
                label="Headers"
                hint="For your API key, for example. Values are encrypted and never shown again, and the AI never sees them."
                action={
                  <Button size="xs" variant="ghost" onClick={() => addRow('headers', { name: form.headers.length ? '' : 'Authorization', value: '' })}>
                    <Plus className="size-3.5" aria-hidden="true" /> Add header
                  </Button>
                }
              >
                {form.headers.map((header) => (
                  <div key={header.key} className="flex items-center gap-2">
                    <Input
                      aria-label="Header name"
                      className="max-w-44 font-mono"
                      placeholder="Authorization"
                      value={header.name}
                      onChange={(e) => setRow('headers', header.key, { name: e.target.value })}
                    />
                    <Input
                      aria-label="Header value"
                      type="password"
                      autoComplete="new-password"
                      className="font-mono"
                      placeholder={header.masked ? `${header.masked} (leave empty to keep)` : 'Bearer …'}
                      value={header.value}
                      onChange={(e) => setRow('headers', header.key, { value: e.target.value })}
                    />
                    <Button size="sm" variant="ghost" onClick={() => removeRow('headers', header.key)} aria-label={`Remove ${header.name || 'header'}`}>
                      <Trash2 className="size-4" aria-hidden="true" />
                    </Button>
                  </div>
                ))}
              </Field>
            </div>
          </Card>

          <Card>
            <CardHeader title="Safety" />
            <div className="space-y-5 p-5">
              <Toggle
                label="Ask the customer to confirm first"
                description="Shows a Confirm button with the details. The server runs the action only after it's pressed, whatever the AI says. Keep this on for anything that changes data."
                checked={form.requireConfirmation}
                onChange={(requireConfirmation) => {
                  setConfirmTouched(true);
                  setForm((f) => ({ ...f, requireConfirmation }));
                }}
              />
              {form.method !== 'GET' && !form.requireConfirmation && (
                <Alert tone="warning">This action can change data, and the AI could run it on a misunderstanding. Turn this on unless a repeat does no harm.</Alert>
              )}
              <Field
                label="Fields the AI may see (optional)"
                htmlFor="action-fields"
                hint="Comma-separated names from your API's answer, such as status, order.total or items.name. Everything else is removed before the AI sees it. Empty means the whole answer."
              >
                <Input id="action-fields" className="font-mono" value={form.responseFields} onChange={set('responseFields')} placeholder="status, expectedDelivery" />
              </Field>
              <Alert tone="info" title="Let your API check who is asking">
                Anyone can type an order number. For private data, also ask for something only the customer knows, such as their email, and have your API
                return the order only when both match.
              </Alert>
            </div>
          </Card>

          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              {action ? 'Save changes' : 'Add action'}
            </Button>
          </div>
        </form>
        <TestPanel botId={botId} action={action} form={form} />
      </div>
    </div>
  );
}

function ActionCard({ action, statsDays, busy, onToggle, onEdit, onDelete }) {
  const { runs, problems, lastRunAt } = action.stats;
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-medium text-slate-900">{action.name}</h3>
            <Badge color={action.method === 'GET' ? 'blue' : 'amber'}>{action.method === 'GET' ? 'Looks up' : 'Makes changes'}</Badge>
            {action.requireConfirmation && (
              <Badge color="green">
                <ShieldCheck className="size-3" aria-hidden="true" /> Asks first
              </Badge>
            )}
            {!action.enabled && <Badge>Off</Badge>}
          </div>
          <p className="mt-1 text-sm text-slate-600">{action.description}</p>
          <p className="mt-2 truncate font-mono text-xs text-slate-500" title={action.url}>
            {action.method} {action.url}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {runs
              ? `Used ${plural(runs, 'time')} in ${statsDays} days · ${problems ? `${plural(problems, 'problem')}` : 'no problems'} · last ${timeAgo(lastRunAt)}`
              : `Not used in the last ${statsDays} days`}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button size="sm" variant="ghost" onClick={onToggle} loading={busy}>
            {action.enabled ? 'Turn off' : 'Turn on'}
          </Button>
          <Button size="sm" variant="secondary" onClick={onEdit}>
            Edit
          </Button>
          <ConfirmButton onConfirm={onDelete} confirmLabel="Delete?" aria-label={`Delete ${action.name}`}>
            <Trash2 className="size-4" aria-hidden="true" />
          </ConfirmButton>
        </div>
      </div>
    </Card>
  );
}

export default function ActionsTab({ bot }) {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null); // null = list · 'new' · an action
  const [busy, setBusy] = useState(null);

  useEffect(() => {
    api(`/bots/${bot.id}/actions`)
      .then(setData)
      .catch((e) => setError(e.message));
  }, [bot.id]);

  const change = async (id, path, options, message) => {
    setBusy(id);
    try {
      setData(await api(`/bots/${bot.id}/actions${path}`, options));
      if (message) toast.success(message);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(null);
    }
  };
  const addExamples = () => change('examples', '/examples', { method: 'POST' }, 'Demo actions added. Try them in Preview & install.');

  if (error) return <Alert tone="error">{error}</Alert>;
  if (!data) return <PageLoader />;
  if (editing) {
    const action = editing === 'new' ? null : editing;
    return <ActionEditor key={action?.id || 'new'} botId={bot.id} action={action} onClose={() => setEditing(null)} onSaved={setData} />;
  }

  const demoButton = (
    <Button variant="secondary" onClick={addExamples} loading={busy === 'examples'}>
      {busy !== 'examples' && <FlaskConical className="size-4" aria-hidden="true" />} Try with a demo shop
    </Button>
  );
  const hasDemo = data.actions.some((a) => a.url.includes('/api/demo-store/'));

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader
          title="AI actions"
          description="Let the bot do things, not just answer: check an order, cancel it, create a ticket. It calls your own API during the chat."
          actions={
            <Button onClick={() => setEditing('new')} disabled={data.actions.length >= data.maxActions}>
              <Plus className="size-4" aria-hidden="true" /> Add action
            </Button>
          }
        />
        {data.actions.length === 0 ? (
          <EmptyState
            icon={Zap}
            title="Your bot can only answer questions so far"
            description="Add an action for your own API, or start with two ready-made ones that use a made-up shop."
            action={demoButton}
          />
        ) : (
          <p className="px-5 py-3 text-sm text-slate-500">
            {plural(data.actions.length, 'action')} of {data.maxActions}. Every run is recorded under the AI&apos;s reply in the Inbox.
          </p>
        )}
      </Card>

      {hasDemo && (
        <Alert tone="info" title="Demo shop">
          In Preview &amp; install, ask “Where is my order 1042?” or “Cancel order 1043”, and give the email demo@example.com. Order 1044 is already
          delivered. Cancelled demo orders reset after 10 minutes.
        </Alert>
      )}

      {data.actions.length > 0 && (
        <ul className="space-y-3" aria-label="Actions">
          {data.actions.map((action) => (
            <li key={action.id}>
              <ActionCard
                action={action}
                statsDays={data.statsDays}
                busy={busy === action.id}
                onToggle={() => change(action.id, `/${action.id}`, { method: 'PATCH', body: { enabled: !action.enabled } })}
                onEdit={() => setEditing(action)}
                onDelete={() => change(action.id, `/${action.id}`, { method: 'DELETE' }, `Deleted "${action.name}".`)}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
