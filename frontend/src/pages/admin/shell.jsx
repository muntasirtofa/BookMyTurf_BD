import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Flag, Inbox, Newspaper, UserRound, UsersRound } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useUser } from '../../lib/auth.js';
import { Panel } from '../app/shell.jsx';

export function useAdmin(path, more) {
  const { user } = useUser();
  return useQuery({ queryKey: ['admin', path], queryFn: () => api(`/admin/${path}`), enabled: user?.role === 'admin', staleTime: 10_000, ...more });
}
export function useRefresh() {
  const qc = useQueryClient();
  return () => Promise.all(['admin', 'blogs', 'events', 'tournaments'].map((k) => qc.invalidateQueries({ queryKey: [k] })));
}
export const open = (reports) => reports?.filter((r) => r.status === 'pending').length ?? 0;

export default function AdminShell() {
  const players = useAdmin('reports?type=user'), turfs = useAdmin('reports?type=turf'), mail = useAdmin('queries');
  return <Panel role="admin" base="/admin" nav={[
    ['content', 'Content', Newspaper], ['users', 'Users', UsersRound], ['reports', 'Reports', Flag, undefined, open(players.data) + open(turfs.data)],
    ['messages', 'Messages', Inbox, undefined, mail.data?.filter((m) => !m.replied_at).length], ['account', 'Account', UserRound]]} />;
}
