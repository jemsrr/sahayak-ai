import { Bot, Cpu, Inbox, LayoutDashboard, LogOut, Menu, Users, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../lib/api.js';
import { visitorLabel } from '../lib/format.js';
import { useSocketEvent } from '../lib/socket.js';
import Logo from './Logo.jsx';
import { useToast } from './Toast.jsx';
import { cx } from './ui.jsx';

const NAV = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/bots', label: 'Bots', icon: Bot, managersOnly: true },
  { to: '/inbox', label: 'Inbox', icon: Inbox, badge: true },
  { to: '/settings/team', label: 'Team', icon: Users },
  { to: '/settings/ai', label: 'AI providers', icon: Cpu, managersOnly: true },
];

export default function AppLayout() {
  const { user, org, canManage, logout } = useAuth();
  const toast = useToast();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [counts, setCounts] = useState(null);
  const [team, setTeam] = useState(null); // { members, invites, grants }
  const debounce = useRef(null);

  const loadCounts = useCallback(() => {
    api('/conversations/counts').then(setCounts).catch(() => {});
  }, []);
  const scheduleCounts = useCallback(() => {
    clearTimeout(debounce.current);
    debounce.current = setTimeout(loadCounts, 400);
  }, [loadCounts]);

  useEffect(() => {
    loadCounts();
    return () => clearTimeout(debounce.current);
  }, [loadCounts]);
  useSocketEvent('message:new', scheduleCounts);
  useSocketEvent('conversation:updated', scheduleCounts);

  const loadTeam = useCallback(() => {
    api('/team').then(setTeam).catch(() => {});
  }, []);
  useEffect(loadTeam, [loadTeam, user?.role]); // what you can see and change depends on your role
  useSocketEvent('team:updated', () => {
    loadTeam();
    scheduleCounts(); // the chats of someone who was removed are unassigned again
  });
  useSocketEvent('conversation:assigned', ({ conversation, by }) => toast.info(`${by} assigned a chat to you: ${visitorLabel(conversation)}`));

  useEffect(() => setMobileOpen(false), [location.pathname]);

  const fullBleed = location.pathname.startsWith('/inbox');
  const needsHuman = counts?.human || 0;
  const context = { counts, refreshCounts: loadCounts, team, setTeam };

  return (
    <div className="min-h-screen lg:flex">
      <aside
        className={cx(
          'fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-slate-200 bg-white transition-transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0',
          mobileOpen ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="flex h-16 items-center justify-between gap-2 border-b border-slate-100 px-5">
          <div className="flex items-center gap-2.5">
            <Logo />
            <span className="text-base font-semibold tracking-tight">Sahayak AI</span>
          </div>
          <button className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 lg:hidden" onClick={() => setMobileOpen(false)} aria-label="Close menu">
            <X className="size-5" />
          </button>
        </div>
        <nav className="flex-1 space-y-1 p-3" aria-label="Main">
          {NAV.filter((item) => canManage || !item.managersOnly).map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                cx(
                  'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                  isActive ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
                )
              }
            >
              <item.icon className="size-[18px]" aria-hidden="true" />
              <span className="flex-1">{item.label}</span>
              {item.badge && needsHuman > 0 && (
                <span className="rounded-full bg-amber-500 px-2 py-0.5 text-xs font-semibold text-white" aria-label={`${needsHuman} need a human`}>
                  {needsHuman}
                </span>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-slate-100 p-3">
          <div className="flex items-center gap-3 rounded-lg px-2 py-2">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-sm font-semibold text-slate-700">
              {user?.name?.charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-slate-900">{user?.name}</p>
              <p className="truncate text-xs text-slate-500">{org?.name}</p>
            </div>
            <button
              onClick={() => logout().catch((err) => toast.error(err.message))}
              className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              title="Log out"
              aria-label="Log out"
            >
              <LogOut className="size-4" />
            </button>
          </div>
        </div>
      </aside>

      {mobileOpen && <div className="fixed inset-0 z-30 bg-slate-900/30 lg:hidden" onClick={() => setMobileOpen(false)} aria-hidden="true" />}

      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-slate-200 bg-white px-4 lg:hidden">
          <button onClick={() => setMobileOpen(true)} className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100" aria-label="Open menu">
            <Menu className="size-5" />
          </button>
          <Logo className="size-7" />
          <span className="font-semibold">Sahayak AI</span>
        </header>
        {fullBleed ? (
          <Outlet context={context} />
        ) : (
          <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
            <Outlet context={context} />
          </main>
        )}
      </div>
    </div>
  );
}
