import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell as Icon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { api, post, safeNext } from '../lib/api.js';
import { useUser } from '../lib/auth.js';
import { ago } from '../lib/format.js';
import { Dialog, Problem } from './ui.jsx';

/** Unread notifications and chats, checked every half minute while the page is open. */
export function useBadges() {
  const { user } = useUser();
  return useQuery({ queryKey: ['badges'], queryFn: () => api('/me/badges'), enabled: !!user, refetchInterval: 30_000 }).data ?? { notifications: 0, chats: 0 };
}

export const Count = ({ n, className = '' }) => (n > 0 ? <span className={`num grid h-5.5 min-w-5.5 place-items-center rounded-full bg-amber px-1.5 pt-0.5 text-sm text-night ${className}`}>{n > 99 ? '99+' : n}</span> : null);

function List({ close }) {
  const qc = useQueryClient(), navigate = useNavigate();
  const { data, error, refetch } = useQuery({ queryKey: ['notifications'], queryFn: () => api('/me/notifications'), staleTime: 0 });
  const read = useMutation({ mutationFn: (id) => post(id ? `/me/notifications/${id}/read` : '/me/notifications/read'), onSettled: () => { for (const k of ['notifications', 'badges']) qc.invalidateQueries({ queryKey: [k] }); } });
  const open = (n) => { if (!n.is_read) read.mutate(n.notification_id); const to = safeNext(n.link); if (to) { close(); navigate(to); } };
  if (error) return <Problem error={error} retry={refetch} />;
  if (!data) return <div className="skeleton h-60" />;
  if (!data.length) return <p className="text-mist">Nothing yet. Booking updates, invitations and friend requests show up here.</p>;
  return (
    <>
      {data.some((n) => !n.is_read) && <button className="link mb-3 py-2 text-mist" disabled={read.isPending} onClick={() => read.mutate()}>Mark all as read</button>}
      <ul className="-mx-3">{data.map((n) => (
        <li key={n.notification_id}><button className="flex w-full gap-3 rounded-xl px-3 py-3 text-left hover:bg-night-3" onClick={() => open(n)}>
          <span className={`mt-2 size-2.5 flex-none rounded-full ${n.is_read ? 'bg-line' : 'bg-amber'}`}><span className="sr-only">{n.is_read ? '' : 'Unread'}</span></span>
          <span className="min-w-0"><span className={`block leading-snug wrap-anywhere ${n.is_read ? 'text-mist' : 'font-medium'}`}>{n.message}</span><span className="text-[0.95rem] text-mist">{ago(n.created_at)}</span></span></button></li>))}</ul>
    </>
  );
}

export function Bell() {
  const { user } = useUser(), { notifications } = useBadges();
  const [open, setOpen] = useState(false);
  if (!user) return null;
  return (
    <>
      <button className="relative grid size-12 place-items-center rounded-full hover:bg-white/10" onClick={() => setOpen(true)} aria-label={notifications ? `Notifications, ${notifications} unread` : 'Notifications'}><Icon className="size-5.5" /><Count n={notifications} className="absolute top-0.5 right-0" /></button>
      <Dialog side open={open} onClose={() => setOpen(false)} title="Notifications"><List close={() => setOpen(false)} /></Dialog>
    </>
  );
}
