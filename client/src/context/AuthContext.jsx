import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onSession, renewSession, signIn, signOut } from '../lib/api.js';
import { disconnectSocket } from '../lib/socket.js';

const AuthContext = createContext(null);
const RETRY_MS = 3000;

// Tabs share one session cookie, so they tell each other when someone signs in or out.
const otherTabs = 'BroadcastChannel' in window ? new BroadcastChannel('sahayak-session') : null;

export function AuthProvider({ children }) {
  const [state, setState] = useState({ user: null, org: null, loading: true });
  const userId = useRef(null);

  useEffect(
    () =>
      onSession((data) => {
        const id = data?.user.id || null;
        // Someone else signed in from another tab. Start over, so nothing of the previous person stays on the screen.
        if (userId.current && id && id !== userId.current) return window.location.replace('/');
        userId.current = id;
        if (!data) disconnectSocket();
        return setState({ user: data?.user || null, org: data?.org || null, loading: false });
      }),
    [],
  );

  useEffect(() => {
    let retryTimer;
    let active = true;
    const resume = () => {
      clearTimeout(retryTimer);
      renewSession().catch((err) => {
        if (!active || err.status === 401) return; // 401: signed out, which onSession has already handled
        // The server is restarting or unreachable. That says nothing about the session, so keep trying.
        setState((s) => (s.user ? s : { ...s, loading: true, offline: true }));
        retryTimer = setTimeout(resume, RETRY_MS);
      });
    };
    resume();
    otherTabs?.addEventListener('message', resume);
    return () => {
      active = false;
      clearTimeout(retryTimer);
      otherTabs?.removeEventListener('message', resume);
    };
  }, []);

  const value = useMemo(() => {
    const thenTellOtherTabs = (action) => async (...args) => {
      await action(...args);
      otherTabs?.postMessage('changed');
    };
    return {
      ...state,
      canManage: state.user?.role === 'owner' || state.user?.role === 'admin', // may set up bots, AI providers and the team
      login: thenTellOtherTabs((email, password) => signIn('/auth/login', { email, password })),
      register: thenTellOtherTabs((details) => signIn('/auth/register', details)),
      acceptInvite: thenTellOtherTabs((details) => signIn('/auth/invites/accept', details)),
      logout: thenTellOtherTabs(signOut),
    };
  }, [state]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
