import { BookOpen, Headset, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import Logo from '../components/Logo.jsx';
import { Alert, Button, Field, Input, PageLoader } from '../components/ui.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { publicApi } from '../lib/api.js';
import { ROLES } from '../lib/roles.js';

const FEATURES = [
  { icon: BookOpen, title: 'Answers from your own content', text: 'Upload PDFs, docs or website pages — the bot replies using only your knowledge.' },
  { icon: Headset, title: 'Smooth human handoff', text: 'When the AI is unsure, your team takes over the same chat in real time.' },
  { icon: Sparkles, title: 'Any AI provider', text: 'Start free with Gemini, switch to Claude or GPT later — right from the dashboard.' },
];

function AuthShell({ title, subtitle, children, footer }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-gradient-to-br from-indigo-700 via-indigo-600 to-violet-600 p-12 text-white lg:flex">
        <div className="flex items-center gap-2.5">
          <Logo className="size-9 rounded-lg ring-2 ring-white/30" />
          <span className="text-lg font-semibold">Sahayak AI</span>
        </div>
        <div className="max-w-md">
          <h2 className="text-3xl leading-tight font-semibold">An AI support agent that knows your business.</h2>
          <ul className="mt-8 space-y-6">
            {FEATURES.map((f) => (
              <li key={f.title} className="flex gap-4">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white/15">
                  <f.icon className="size-5" aria-hidden="true" />
                </div>
                <div>
                  <p className="font-medium">{f.title}</p>
                  <p className="mt-0.5 text-sm text-indigo-100">{f.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <p className="text-sm text-indigo-200">MERN · RAG · Pluggable LLM providers</p>
      </div>

      <div className="flex items-center justify-center px-4 py-12 sm:px-8">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <Logo />
            <span className="text-lg font-semibold">Sahayak AI</span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-1 text-sm text-slate-500">{subtitle}</p>
          <div className="mt-8">{children}</div>
          <p className="mt-6 text-center text-sm text-slate-500">{footer}</p>
        </div>
      </div>
    </div>
  );
}

const SignInLink = () => (
  <>
    Already have an account?{' '}
    <Link to="/login" className="font-medium text-indigo-600 hover:underline">
      Sign in
    </Link>
  </>
);

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await login(form.email, form.password);
      navigate(location.state?.from || '/', { replace: true });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <AuthShell
      title="Welcome back"
      subtitle="Sign in to manage your AI support agent."
      footer={
        <>
          New here?{' '}
          <Link to="/register" className="font-medium text-indigo-600 hover:underline">
            Create a free account
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}
        <Field label="Email" htmlFor="email">
          <Input id="email" type="email" autoComplete="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </Field>
        <Field label="Password" htmlFor="password">
          <Input id="password" type="password" autoComplete="current-password" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        </Field>
        <Button type="submit" loading={busy} className="w-full">
          Sign in
        </Button>
      </form>
    </AuthShell>
  );
}

export function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', orgName: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await register(form);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <AuthShell
      title="Create your workspace"
      subtitle="Set up an AI support agent for your business in minutes."
      footer={<SignInLink />}
    >
      <form onSubmit={submit} className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}
        <Field label="Your name" htmlFor="name">
          <Input id="name" autoComplete="name" required minLength={2} value={form.name} onChange={set('name')} />
        </Field>
        <Field label="Company name" htmlFor="orgName">
          <Input id="orgName" autoComplete="organization" required minLength={2} value={form.orgName} onChange={set('orgName')} />
        </Field>
        <Field label="Work email" htmlFor="email">
          <Input id="email" type="email" autoComplete="email" required value={form.email} onChange={set('email')} />
        </Field>
        <Field label="Password" htmlFor="password" hint="At least 8 characters.">
          <Input id="password" type="password" autoComplete="new-password" required minLength={8} value={form.password} onChange={set('password')} />
        </Field>
        <Button type="submit" loading={busy} className="w-full">
          Create account
        </Button>
      </form>
    </AuthShell>
  );
}

/** Opened from an invite link: /invite#<token>. Creates the teammate's account and signs them in. */
export function AcceptInvitePage() {
  const { user, acceptInvite, logout } = useAuth();
  const navigate = useNavigate();
  const token = useLocation().hash.slice(1);
  const [invite, setInvite] = useState(null); // { orgName, email, role, invitedBy }
  const [form, setForm] = useState({ name: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setInvite(null);
    setError('');
    publicApi('/auth/invites/lookup', { token })
      .then(setInvite)
      .catch((err) => setError(err.message));
  }, [token]);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await acceptInvite({ token, ...form });
      navigate('/', { replace: true });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  if (!invite && !error) return <PageLoader />;
  if (!invite) {
    return (
      <AuthShell title="Can't open this invite" footer={<SignInLink />}>
        <Alert tone="error">{error}</Alert>
      </AuthShell>
    );
  }

  const title = `Join ${invite.orgName}`;
  if (user && !busy) {
    return (
      <AuthShell
        title={title}
        subtitle={`This invite is for ${invite.email}.`}
        footer={
          <Link to="/" className="font-medium text-indigo-600 hover:underline">
            Back to your dashboard
          </Link>
        }
      >
        <div className="space-y-4">
          <Alert title={`You're signed in as ${user.email}`}>Sign out to use this invite, or open the link in a private window.</Alert>
          {error && <Alert tone="error">{error}</Alert>}
          <Button variant="secondary" className="w-full" onClick={() => logout().catch((err) => setError(err.message))}>
            Sign out and continue
          </Button>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell title={title} subtitle={`${invite.invitedBy || 'A teammate'} invited you as an ${ROLES[invite.role].label.toLowerCase()}.`} footer={<SignInLink />}>
      <form onSubmit={submit} className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}
        <Field label="Email" htmlFor="email" hint="You will sign in with this address.">
          <Input id="email" type="email" autoComplete="username" readOnly value={invite.email} className="bg-slate-50! text-slate-500!" />
        </Field>
        <Field label="Your name" htmlFor="name" hint="Customers see it when you answer them.">
          <Input id="name" autoComplete="name" autoFocus required minLength={2} maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>
        <Field label="Password" htmlFor="password" hint="At least 8 characters.">
          <Input id="password" type="password" autoComplete="new-password" required minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        </Field>
        <Button type="submit" loading={busy} className="w-full">
          Join the team
        </Button>
      </form>
    </AuthShell>
  );
}
