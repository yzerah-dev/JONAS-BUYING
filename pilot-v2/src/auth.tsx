import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, setBearer, setUnauthorizedHandler } from './api';

export interface Me {
  id: string;
  name: string;
  email: string;
  locale: 'fr' | 'en' | 'zh';
  org: { id: string; kind: string; name: string };
  supplierId: string | null;
  forwarderId: string | null;
  roles: string[];
  roleLabels: string[];
  perms: string[];
  external: boolean;
  isDemo: boolean;
}
export interface AuthConfig {
  env: string;
  demo: boolean;
  google: boolean;
  passwordLogin: boolean;
}
interface AuthState {
  me: Me | null;
  config: AuthConfig | null;
  ready: boolean;
  can: (perm: string) => boolean;
  refresh: () => Promise<void>;
  loginDemo: (userId: string) => Promise<void>;
  logout: () => Promise<void>;
}
const Ctx = createContext<AuthState>(null as never);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [config, setConfig] = useState<AuthConfig | null>(null);
  const [ready, setReady] = useState(false);
  const refresh = useCallback(async () => {
    try {
      setMe(await api.get<Me>('/auth/me'));
    } catch {
      setMe(null);
    }
  }, []);
  useEffect(() => {
    setUnauthorizedHandler(() => setMe(null));
    Promise.all([api.get<AuthConfig>('/auth/config').then(setConfig).catch(() => setConfig(null)), refresh()]).finally(() => setReady(true));
  }, [refresh]);
  const loginDemo = useCallback(
    async (userId: string) => {
      const r = await api.post<{ token: string }>('/auth/demo', { userId });
      if (__PILOT_PREVIEW__) setBearer(r.token);
      await refresh();
    },
    [refresh],
  );
  const logout = useCallback(async () => {
    await api.post('/auth/logout').catch(() => undefined);
    setBearer(null);
    setMe(null);
  }, []);
  const can = useCallback((perm: string) => !!me?.perms.includes(perm), [me]);
  return <Ctx.Provider value={{ me, config, ready, can, refresh, loginDemo, logout }}>{children}</Ctx.Provider>;
}
