import { CircleCheckBig, Lightbulb, SearchCheck, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useToast } from '../../components/Toast.jsx';
import { Alert, Badge, Button, Card, CardHeader, EmptyState, Field, Input, Modal, PageLoader, SegmentedControl, Textarea } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { plural, timeAgo } from '../../lib/format.js';

const RANGES = [
  { value: 7, label: '7 days' },
  { value: 30, label: '30 days' },
  { value: 90, label: '90 days' },
];

function AnswerModal({ botId, gap, onClose, onSaved }) {
  const toast = useToast();
  const [question, setQuestion] = useState(gap.question);
  const [answer, setAnswer] = useState(gap.draftAnswer || '');
  const [saving, setSaving] = useState(false);

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { report } = await api(`/bots/${botId}/insights/gaps/${gap.id}/answer`, { method: 'POST', body: { question, answer } });
      onSaved(report);
      toast.success('Added to the knowledge base. The bot will use it as soon as it is indexed.');
      onClose();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Answer this question"
      description="Your answer is added to the bot's knowledge, so it can answer this question itself from now on."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="gap-answer" loading={saving}>
            Add to knowledge
          </Button>
        </>
      }
    >
      <form id="gap-answer" onSubmit={save} className="space-y-4">
        <Field label="Question" htmlFor="gap-question">
          <Input id="gap-question" required minLength={3} maxLength={200} value={question} onChange={(e) => setQuestion(e.target.value)} />
        </Field>
        <Field
          label="Answer"
          htmlFor="gap-answer-text"
          hint={
            gap.draftAnswer
              ? "Drafted by the AI from your teammate's reply in the inbox. Check it before saving: the bot can show it to any visitor, so remove names or order details."
              : 'Write it the way you would explain it to a customer. Facts, prices, timings and links all help.'
          }
        >
          <Textarea id="gap-answer-text" rows={6} required minLength={5} maxLength={20000} value={answer} onChange={(e) => setAnswer(e.target.value)} autoFocus />
        </Field>
      </form>
    </Modal>
  );
}

function GapCard({ gap, onAnswer, onDismiss, dismissing }) {
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {gap.topic && <Badge color="indigo">{gap.topic}</Badge>}
            <Badge color="amber">Asked {gap.count === 1 ? 'once' : `${gap.count} times`}</Badge>
            {gap.draftAnswer && <Badge color="green">Draft answer ready</Badge>}
          </div>
          <h3 className="mt-2 font-medium text-slate-900">{gap.question}</h3>
          {gap.examples.length > 0 && (
            <ul className="mt-2 space-y-1" aria-label="What customers wrote">
              {gap.examples.map((example) => (
                <li key={example} className="truncate text-sm text-slate-500" title={example}>
                  “{example}”
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="flex shrink-0 gap-2">
          <Button size="sm" variant="ghost" onClick={onDismiss} loading={dismissing}>
            Dismiss
          </Button>
          <Button size="sm" onClick={onAnswer}>
            <Lightbulb className="size-4" aria-hidden="true" /> Add answer
          </Button>
        </div>
      </div>
    </Card>
  );
}

export default function GapsTab({ bot }) {
  const toast = useToast();
  const [report, setReport] = useState(undefined); // undefined = loading · null = never analysed
  const [error, setError] = useState('');
  const [days, setDays] = useState(30);
  const [running, setRunning] = useState(false);
  const [answering, setAnswering] = useState(null);
  const [dismissing, setDismissing] = useState(null);

  useEffect(() => {
    api(`/bots/${bot.id}/insights/gaps`)
      .then((d) => {
        setReport(d.report);
        if (d.report?.days) setDays(d.report.days);
      })
      .catch((e) => setError(e.message));
  }, [bot.id]);

  const analyze = async () => {
    setRunning(true);
    try {
      const { report: fresh } = await api(`/bots/${bot.id}/insights/gaps`, { method: 'POST', body: { days } });
      setReport(fresh);
      const open = fresh.gaps.filter((g) => g.status === 'open').length;
      if (open) toast.success(`Found ${plural(open, 'question')} your bot couldn't answer well.`);
      else toast.success(fresh.analyzedQuestions ? 'No gaps found in this period.' : 'No customer questions in this period yet.');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setRunning(false);
    }
  };

  const dismiss = async (gap) => {
    setDismissing(gap.id);
    try {
      const { report: fresh } = await api(`/bots/${bot.id}/insights/gaps/${gap.id}/dismiss`, { method: 'POST' });
      setReport(fresh);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDismissing(null);
    }
  };

  if (error) return <Alert tone="error">{error}</Alert>;
  if (report === undefined) return <PageLoader />;

  const open = report?.gaps.filter((g) => g.status === 'open') || [];
  const done = report?.gaps.filter((g) => g.status !== 'open') || [];

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader
          title="Knowledge gaps"
          description="The AI reads recent chats and finds questions your bot couldn't answer. Answer each one once, and the bot knows it from then on."
          actions={
            <>
              <SegmentedControl label="Period to analyse" options={RANGES} value={days} onChange={setDays} />
              <Button onClick={analyze} loading={running}>
                {!running && <Sparkles className="size-4" aria-hidden="true" />} {report ? 'Analyze again' : 'Analyze chats'}
              </Button>
            </>
          }
        />
        {report ? (
          <p className="px-5 py-3 text-sm text-slate-500">
            Last analysed {timeAgo(report.generatedAt)} · {plural(report.analyzedQuestions, 'customer question')} from the last {report.days} days. Uses
            one request to your chat model.
          </p>
        ) : (
          <EmptyState
            icon={SearchCheck}
            title="Find what your bot doesn't know yet"
            description="Run an analysis to list the questions customers asked that weren't answered well. If a teammate already answered one in the inbox, you get a draft answer too."
          />
        )}
      </Card>

      {report && open.length === 0 && (
        <Alert tone="success" title={done.length ? 'All caught up' : report.analyzedQuestions ? 'No open gaps' : 'No chats in this period yet'}>
          {done.length
            ? 'Every question from this analysis is answered or dismissed. Run it again after more chats.'
            : report.analyzedQuestions
              ? 'Your bot handled the questions in this period. Run the analysis again after more chats.'
              : 'Once visitors start chatting, run the analysis to see what they ask.'}
        </Alert>
      )}

      {open.length > 0 && (
        <ul className="space-y-3" aria-label="Open knowledge gaps">
          {open.map((gap) => (
            <li key={gap.id}>
              <GapCard gap={gap} onAnswer={() => setAnswering(gap)} onDismiss={() => dismiss(gap)} dismissing={dismissing === gap.id} />
            </li>
          ))}
        </ul>
      )}

      {done.length > 0 && (
        <Card>
          <CardHeader title="Done" description="Answered questions are now part of the bot's knowledge." />
          <ul className="divide-y divide-slate-100">
            {done.map((gap) => (
              <li key={gap.id} className="flex items-center justify-between gap-3 px-5 py-3">
                <span className="min-w-0 truncate text-sm text-slate-600">{gap.question}</span>
                {gap.status === 'answered' ? (
                  <Badge color="green">
                    <CircleCheckBig className="size-3" aria-hidden="true" /> Answered
                  </Badge>
                ) : (
                  <Badge>Dismissed</Badge>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {answering && <AnswerModal botId={bot.id} gap={answering} onClose={() => setAnswering(null)} onSaved={setReport} />}
    </div>
  );
}
