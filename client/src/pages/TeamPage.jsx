import { Check, Copy, UserPlus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useOutletContext } from 'react-router';
import { useToast } from '../components/Toast.jsx';
import { Alert, Badge, Button, Card, CardHeader, ConfirmButton, Field, Input, Modal, PageHeader, PageLoader, Select } from '../components/ui.jsx';
import { useCopy } from '../components/useCopy.js';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../lib/api.js';
import { timeAgo, timeLeft } from '../lib/format.js';
import { ROLES } from '../lib/roles.js';

const RoleOptions = ({ roles }) =>
  roles.map((role) => (
    <option key={role} value={role}>
      {ROLES[role].label}
    </option>
  ));

/** Asks who to invite. onCreated gets the new state of the team and the new invite. */
function InviteModal({ grants, onClose, onCreated }) {
  const [form, setForm] = useState({ email: '', role: 'agent' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const team = await api('/team/invites', { method: 'POST', body: form });
      onCreated(team, team.invites.find((i) => i.email === form.email.trim().toLowerCase()));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Invite a teammate"
      description="You get a link to send them. They choose their own password."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="invite-form" loading={busy}>
            Create invite link
          </Button>
        </>
      }
    >
      <form id="invite-form" onSubmit={submit} className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}
        <Field label="Email" htmlFor="invite-email" hint="They will sign in with this address.">
          <Input
            id="invite-email"
            type="email"
            autoFocus
            required
            maxLength={120}
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            placeholder="name@company.com"
          />
        </Field>
        <Field label="Role" htmlFor="invite-role" hint={ROLES[form.role].can}>
          <Select id="invite-role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} disabled={grants.length < 2}>
            <RoleOptions roles={grants} />
          </Select>
        </Field>
      </form>
    </Modal>
  );
}

function InviteLinkModal({ invite, onClose }) {
  // The token comes after "#", so browsers never send it to a server and it stays out of access logs.
  const link = `${window.location.origin}/invite#${invite.token}`;
  const [copied, copy] = useCopy(link);
  return (
    <Modal
      open
      onClose={onClose}
      title="Invite link"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button onClick={copy}>
            {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />} {copied ? 'Copied' : 'Copy link'}
          </Button>
        </>
      }
    >
      <p className="text-sm text-slate-600">
        Send this link to <span className="font-medium break-all text-slate-900">{invite.email}</span> yourself, for example by email or WhatsApp. Sahayak doesn&apos;t send it.
      </p>
      <Input readOnly value={link} onFocus={(e) => e.target.select()} aria-label="Invite link" className="mt-4 font-mono text-xs" />
      <p className="mt-3 text-xs leading-relaxed text-slate-500">
        It works once and expires {timeLeft(invite.expiresAt)}. Whoever has the link can use it, so send it only to this person.
      </p>
    </Modal>
  );
}

function MemberRow({ member: m, isMe, grants, onChange, onSignOut }) {
  const [savingRole, setSavingRole] = useState(null);
  const changeRole = async (role) => {
    setSavingRole(role);
    await onChange(`/team/members/${m.id}`, { method: 'PATCH', body: { role } }, `${m.name} is now an ${role}.`);
    setSavingRole(null);
  };
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5">
      <div className="flex min-w-0 flex-1 basis-56 items-center gap-3">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-sm font-semibold text-slate-700" aria-hidden="true">
          {m.name.charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-medium text-slate-900">
            <span className="truncate">{m.name}</span>
            {isMe && <Badge>You</Badge>}
          </p>
          <p className="truncate text-xs text-slate-500">
            {m.email}
            {m.lastActiveAt && !isMe && ` · active ${timeAgo(m.lastActiveAt)}`}
          </p>
        </div>
      </div>
      {m.canManage && grants.length > 1 ? (
        <Select value={savingRole || m.role} disabled={Boolean(savingRole)} onChange={(e) => changeRole(e.target.value)} aria-label={`Role of ${m.name}`} className="h-8! w-28!">
          <RoleOptions roles={grants} />
        </Select>
      ) : (
        <Badge color={ROLES[m.role].color}>{ROLES[m.role].label}</Badge>
      )}
      {m.canManage && (
        <ConfirmButton
          confirmLabel={`Remove ${m.name.split(' ')[0]}?`}
          onConfirm={() => onChange(`/team/members/${m.id}`, { method: 'DELETE' }, `${m.name} was removed and signed out.`)}
        >
          Remove
        </ConfirmButton>
      )}
      {isMe && (
        <ConfirmButton variant="ghost" confirmLabel="Sign out everywhere?" onConfirm={onSignOut} title="Signs you out on every device, including this one">
          Sign out on all devices
        </ConfirmButton>
      )}
    </li>
  );
}

export default function TeamPage() {
  const { user, logout } = useAuth();
  const toast = useToast();
  const { team, setTeam } = useOutletContext(); // AppLayout keeps it up to date
  const [error, setError] = useState('');
  const [dialog, setDialog] = useState(null); // 'invite', or the invite whose link is shown

  // Nobody is told when a teammate was last active, so ask on every visit.
  useEffect(() => {
    api('/team')
      .then(setTeam)
      .catch((e) => setError(e.message));
  }, [setTeam]);

  /** Sends one change. The answer is the new state of the team. */
  const change = async (path, options, done) => {
    try {
      setTeam(await api(path, options));
      toast.success(done);
    } catch (err) {
      toast.error(err.message);
    }
  };

  if (!team) return error ? <Alert tone="error" title="Could not load your team">{error}</Alert> : <PageLoader />;
  const { members, invites, grants } = team;

  return (
    <>
      <PageHeader
        title="Team"
        description="The people who answer chats and set up your bots."
        actions={
          grants.length > 0 && (
            <Button onClick={() => setDialog('invite')}>
              <UserPlus className="size-4" aria-hidden="true" /> Invite teammate
            </Button>
          )
        }
      />

      <div className="space-y-6">
        <Card>
          <CardHeader title="People" description={members.length === 1 ? 'Only you so far. Invite someone to share the Inbox with.' : `${members.length} people share this workspace.`} />
          <ul className="divide-y divide-slate-100">
            {members.map((m) => (
              <MemberRow
                key={m.id}
                member={m}
                isMe={m.id === user.id}
                grants={grants}
                onChange={change}
                onSignOut={() => logout({ everywhere: true }).catch((err) => toast.error(err.message))}
              />
            ))}
          </ul>
        </Card>

        {invites.length > 0 && (
          <Card>
            <CardHeader title="Open invites" description="These people haven't joined yet." />
            <ul className="divide-y divide-slate-100">
              {invites.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5">
                  <div className="min-w-0 flex-1 basis-56">
                    <p className="truncate text-sm font-medium text-slate-900">{i.email}</p>
                    <p className="text-xs text-slate-500">Expires {timeLeft(i.expiresAt)}</p>
                  </div>
                  <Badge color={ROLES[i.role].color}>{ROLES[i.role].label}</Badge>
                  {i.token && (
                    <>
                      <Button size="sm" variant="secondary" onClick={() => setDialog(i)}>
                        Show link
                      </Button>
                      <ConfirmButton
                        confirmLabel="Cancel this invite?"
                        onConfirm={() => change(`/team/invites/${i.id}`, { method: 'DELETE' }, `The invite for ${i.email} was cancelled.`)}
                      >
                        Cancel
                      </ConfirmButton>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        )}

        <Card>
          <CardHeader title="What each role can do" />
          <dl className="divide-y divide-slate-100">
            {Object.entries(ROLES).map(([id, role]) => (
              <div key={id} className="flex gap-4 px-5 py-3 text-sm">
                <dt className="w-16 shrink-0">
                  <Badge color={role.color}>{role.label}</Badge>
                </dt>
                <dd className="text-slate-600">{role.can}</dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>

      {dialog === 'invite' && (
        <InviteModal
          grants={grants}
          onClose={() => setDialog(null)}
          onCreated={(newTeam, invite) => {
            setTeam(newTeam);
            setDialog(invite);
          }}
        />
      )}
      {dialog?.token && <InviteLinkModal invite={dialog} onClose={() => setDialog(null)} />}
    </>
  );
}
