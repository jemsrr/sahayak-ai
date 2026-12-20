import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { api, tokenStore } from '../lib/api.js';
import { disconnectSocket } from '../lib/socket.js';

const AuthContext = createContext(null);
const SIGNED_OUT = { user: null, org: null, loading: false };
const RETRY_MS = 3000;

export function AuthProvider({ children }) {
  const [state, setState] = useState({ user: null, org: null, loading: true });

  useEffect(() => {
    let retryTimer;
    let active = true;

    const loadMe = async () => {
      if (!tokenStore.get()) return setState(SIGNED_OUT);
      try {
        const { user, org } = await api('/auth/me');
        if (active) setState({ user, org, loading: false });
      } catch (err) {
        if (!active) return undefined;
        if (err.status === 401) {
          tokenStore.clear();
          return setState(SIGNED_OUT);
        }
        // The server is restarting or unreachable. That says nothing about the session, so keep it and try again.
        setState({ user: null, org: null, loading: true, offline: true });
        retryTimer = setTimeout(loadMe, RETRY_MS);
      }
      return undefined;
    };

    const onForcedLogout = () => {
      disconnectSocket();
      setState(SIGNED_OUT);
    };
    loadMe();
    window.addEventListener('auth:logout', onForcedLogout);
    return () => {
      active = false;
      clearTimeout(retryTimer);
      window.removeEventListener('auth:logout', onForcedLogout);
    };
  }, []);

  const value = useMemo(() => {
    const start = ({ token, user, org }) => {
      disconnectSocket();
      tokenStore.set(token);
      setState({ user, org, loading: false });
    };
    return {
      ...state,
      login: async (email, password) => start(await api('/auth/login', { method: 'POST', body: { email, password } })),
      register: async (payload) => start(await api('/auth/register', { method: 'POST', body: payload })),
      logout: () => {
        tokenStore.clear();
        disconnectSocket();
        setState(SIGNED_OUT);
      },
    };
  }, [state]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
