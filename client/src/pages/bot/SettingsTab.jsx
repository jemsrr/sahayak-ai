import { WandSparkles } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useToast } from '../../components/Toast.jsx';
import { Button, Card, CardHeader, ConfirmButton, Field, Input, Select, Textarea, Toggle } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';

const toLines = (list) => (list || []).join('\n');
const fromLines = (text) =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

function formFromBot(bot) {
  return {
    name: bot.name,
    isActive: bot.isActive,
    welcomeMessage: bot.welcomeMessage,
    suggestedQuestions: toLines(bot.suggestedQuestions),
    tone: bot.tone,
    instructions: bot.instructions,
    fallbackMessage: bot.fallbackMessage,
    handoffEnabled: bot.handoffEnabled,
    handoffMessage: bot.handoffMessage,
    brandColor: bot.brandColor,
    position: bot.position,
    allowedDomains: toLines(bot.allowedDomains),
  };
}

export default function SettingsTab({ bot, onSaved }) {
  const toast = useToast();
  const navigate = useNavigate();
  const initial = useMemo(() => formFromBot(bot), [bot]);
  const [form, setForm] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value?.target ? value.target.value : value }));

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const body = {
        ...form,
        suggestedQuestions: fromLines(form.suggestedQuestions).slice(0, 6),
        allowedDomains: fromLines(form.allowedDomains),
      };
      const { bot: updated } = await api(`/bots/${bot.id}`, { method: 'PATCH', body });
      onSaved(updated);
      setForm(formFromBot(updated));
      toast.success('Bot settings saved.');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  // AI reads the bot's knowledge and proposes quick-reply questions; the owner reviews them and saves.
  const suggestQuestions = async () => {
    setSuggesting(true);
    try {
      const { questions } = await api(`/bots/${bot.id}/insights/suggested-questions`, { method: 'POST' });
      setForm((f) => ({ ...f, suggestedQuestions: questions.join('\n') }));
      toast.success('Suggestions added. Edit them if you like, then save.');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSuggesting(false);
    }
  };

  const deleteBot = async () => {
    try {
      await api(`/bots/${bot.id}`, { method: 'DELETE' });
      toast.success(`Deleted "${bot.name}".`);
      navigate('/bots');
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <form onSubmit={save} className="space-y-6 pb-20">
      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Conversation" description="What visitors see and how the bot talks." />
          <div className="space-y-4 p-5">
            <Field label="Bot name" htmlFor="name">
              <Input id="name" required maxLength={60} value={form.name} onChange={set('name')} />
            </Field>
            <Field label="Welcome message" htmlFor="welcome">
              <Textarea id="welcome" rows={2} maxLength={500} value={form.welcomeMessage} onChange={set('welcomeMessage')} />
            </Field>
            <Field
              label="Suggested questions"
              htmlFor="suggested"
              hint="One per line (max 6). Shown as quick-reply chips before the first message."
              action={
                <Button size="xs" variant="ghost" onClick={suggestQuestions} loading={suggesting}>
                  {!suggesting && <WandSparkles className="size-3.5" aria-hidden="true" />} Suggest from knowledge
                </Button>
              }
            >
              <Textarea id="suggested" rows={3} value={form.suggestedQuestions} onChange={set('suggestedQuestions')} />
            </Field>
            <Field label="Tone" htmlFor="tone">
              <Select id="tone" value={form.tone} onChange={set('tone')}>
                <option value="friendly">Friendly & warm</option>
                <option value="professional">Professional</option>
                <option value="concise">Short & to the point</option>
              </Select>
            </Field>
            <Field
              label="Custom instructions"
              htmlFor="instructions"
              hint="Extra rules for the AI, e.g. “Always mention free shipping over ₹999” or “Never discuss competitors”."
            >
              <Textarea id="instructions" rows={5} maxLength={4000} value={form.instructions} onChange={set('instructions')} placeholder="Optional" />
            </Field>
          </div>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader title="When the AI can't help" description="Fallbacks and human handoff." />
            <div className="space-y-4 p-5">
              <Field label="Fallback message" htmlFor="fallback" hint="Used if the AI returns nothing useful.">
                <Textarea id="fallback" rows={2} maxLength={500} value={form.fallbackMessage} onChange={set('fallbackMessage')} />
              </Field>
              <Toggle
                label="Human handoff"
                description="Let the AI (or the visitor) transfer the chat to your team in the Inbox."
                checked={form.handoffEnabled}
                onChange={set('handoffEnabled')}
              />
              {form.handoffEnabled && (
                <Field label="Handoff message" htmlFor="handoff">
                  <Textarea id="handoff" rows={2} maxLength={500} value={form.handoffMessage} onChange={set('handoffMessage')} />
                </Field>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title="Look & security" />
            <div className="space-y-4 p-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Brand colour" htmlFor="color">
                  <div className="flex gap-2">
                    <input
                      type="color"
                      aria-label="Pick brand colour"
                      value={form.brandColor}
                      onChange={set('brandColor')}
                      className="h-10 w-12 cursor-pointer rounded-lg border border-slate-300 bg-white p-1"
                    />
                    <Input id="color" value={form.brandColor} onChange={set('brandColor')} pattern="^#[0-9a-fA-F]{6}$" className="font-mono" />
                  </div>
                </Field>
                <Field label="Widget position" htmlFor="position">
                  <Select id="position" value={form.position} onChange={set('position')}>
                    <option value="right">Bottom right</option>
                    <option value="left">Bottom left</option>
                  </Select>
                </Field>
              </div>
              <Field label="Allowed websites" htmlFor="domains" hint="One domain per line, e.g. example.com (subdomains included). Leave empty to allow any site.">
                <Textarea id="domains" rows={3} value={form.allowedDomains} onChange={set('allowedDomains')} placeholder="example.com" className="font-mono" />
              </Field>
              <Toggle label="Bot is active" description="Paused bots don't load on websites." checked={form.isActive} onChange={set('isActive')} />
            </div>
          </Card>

          <Card className="border-red-200">
            <div className="flex flex-wrap items-center justify-between gap-3 p-5">
              <div>
                <p className="text-sm font-medium text-slate-900">Delete this bot</p>
                <p className="text-xs text-slate-500">Removes its knowledge and all conversations. This can't be undone.</p>
              </div>
              <ConfirmButton onConfirm={deleteBot} variant="secondary" confirmLabel="Click again to delete">
                Delete bot
              </ConfirmButton>
            </div>
          </Card>
        </div>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-10 border-t border-slate-200 bg-white/90 backdrop-blur lg:left-64">
        <div className="mx-auto flex max-w-7xl items-center justify-end gap-3 px-4 py-3 sm:px-6 lg:px-8">
          {dirty && <span className="text-sm text-slate-500">You have unsaved changes</span>}
          <Button variant="secondary" disabled={!dirty || saving} onClick={() => setForm(initial)}>
            Discard
          </Button>
          <Button type="submit" loading={saving} disabled={!dirty}>
            Save changes
          </Button>
        </div>
      </div>
    </form>
  );
}
