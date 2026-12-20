import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, tokenStore } from '../lib/api.js';
import { disconnectSocket } from '../lib/socket.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [state, setState] = useState({ user: null, org: null, loading: true });

  const loadMe = useCallback(async () => {
    if (!tokenStore.get()) return setState({ user: null, org: null, loading: false });
    try {
      const { user, org } = await api('/auth/me');
      setState({ user, org, loading: false });
    } catch {
      tokenStore.clear();
      setState({ user: null, org: null, loading: false });
    }
  }, []);

  useEffect(() => {
    loadMe();
    const onForcedLogout = () => {
      disconnectSocket();
      setState({ user: null, org: null, loading: false });
    };
    window.addEventListener('auth:logout', onForcedLogout);
    return () => window.removeEventListener('auth:logout', onForcedLogout);
  }, [loadMe]);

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
        setState({ user: null, org: null, loading: false });
      },
    };
  }, [state]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
