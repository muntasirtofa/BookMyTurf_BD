import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, post } from './api.js';

export function useUser() {
  const q = useQuery({ queryKey: ['session'], queryFn: () => api('/me/session').then((d) => d.user), staleTime: 60_000 });
  return { user: q.data ?? null, loading: q.isPending };
}

export function useAuthActions() {
  const qc = useQueryClient();
  const enter = (user) => { qc.clear(); qc.setQueryData(['session'], user); return user; };
  return {
    login: async (body) => enter(await post('/auth/login', body)),
    /** With email on, the answer holds a `confirm` token, and the account only exists after `confirm` below. */
    signup: async (body) => { const r = await post('/auth/signup', body); return r.confirm ? r : enter(r); },
    confirm: async (body) => enter(await post('/auth/confirm', body)),
    logout: async () => { await post('/auth/logout'); enter(null); },
  };
}

export const homeFor = (user) => ({ owner: '/owner', admin: '/admin' })[user?.role] ?? '/app';
