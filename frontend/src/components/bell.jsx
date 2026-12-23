import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell as Icon, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router';
import { api, post, safeNext } from '../lib/api.js';
import { useUser } from '../lib/auth.js';
import { ago } from '../lib/format.js';
import { Dialog, Problem } from './ui.jsx';

/** Unread notifications and chats, checked every half minute while the page is open. */
export function useBadges() {
  const { user } = useUser();
  return useQuery({ queryKey: ['badges', user?.user_id], queryFn: () => api('/me/badges'), enabled: !!user, refetchInterval: 20_000, refetchOnWindowFocus: 'always' }).data ?? { notifications: 0, chats: 0, waiting: true };
}

export const Count = ({ n, className = '' }) => (n > 0 ? <span className={`num grid h-5.5 min-w-5.5 place-items-center rounded-full bg-amber px-1.5 pt-0.5 text-sm text-ink ${className}`}>{n > 99 ? '99+' : n}</span> : null);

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

/** Slides in when something new arrives while the page is open, and brings the page itself up to date. */
function Toast({ count, show }) {
  const qc = useQueryClient(), last = useRef(null), [news, setNews] = useState(null);
  useEffect(() => {
    if (count === undefined) return undefined;
    const before = last.current;
    last.current = count;
    if (before === null || count <= before) return undefined;
    let on = true;
    api('/me/notifications').then((list) => {
      if (!on) return;
      qc.setQueryData(['notifications'], list);
      setNews(list.find((n) => !n.is_read) ?? null);
      qc.invalidateQueries({ predicate: (q) => !['badges', 'notifications', 'session', 'weather'].includes(q.queryKey[0]) });
    }).catch(() => {});
    return () => { on = false; };
  }, [count, qc]);
  useEffect(() => { if (!news) return undefined; const t = setTimeout(() => setNews(null), 9000); return () => clearTimeout(t); }, [news]);
  return createPortal(
    <div role="status" className="pointer-events-none fixed inset-x-4 top-20 z-50 flex justify-end sm:left-auto sm:right-6">{news && (
      <div key={news.notification_id} className="pointer-events-auto flex w-full max-w-sm animate-[rise_.4s_var(--ease-kick)] items-start gap-1 rounded-2xl bg-chalk p-2 text-night shadow-[0_10px_40px_rgb(0_0_0/.5)]">
        <button className="flex min-h-11 min-w-0 flex-1 items-start gap-3 rounded-xl p-2 text-left" onClick={() => { setNews(null); show(news); }}><Icon className="mt-0.5 size-5 flex-none" aria-hidden="true" /><span className="line-clamp-4 leading-snug font-medium wrap-anywhere">{news.message}</span></button>
        <button className="grid size-11 flex-none place-items-center rounded-full hover:bg-night/10" aria-label="Close" onClick={() => setNews(null)}><X className="size-5" /></button></div>)}</div>, document.body);
}

export function Bell() {
  const { user } = useUser(), { notifications, waiting } = useBadges(), qc = useQueryClient(), navigate = useNavigate();
  const [open, setOpen] = useState(false);
  if (!user) return null;
  const show = (n) => {
    const to = safeNext(n.link);
    if (!to) { setOpen(true); return; }
    post(`/me/notifications/${n.notification_id}/read`).catch(() => {}).finally(() => { for (const k of ['notifications', 'badges']) qc.invalidateQueries({ queryKey: [k] }); });
    navigate(to);
  };
  return (
    <>
      <Toast key={user.user_id} count={waiting ? undefined : notifications} show={show} />
      <button className="relative grid size-12 max-[359px]:size-10 place-items-center rounded-full hover:bg-chalk/10" onClick={() => setOpen(true)} aria-label={notifications ? `Notifications, ${notifications} unread` : 'Notifications'}><Icon className="size-5.5" /><Count n={notifications} className="absolute top-0.5 right-0" /></button>
      <Dialog side open={open} onClose={() => setOpen(false)} title="Notifications"><List close={() => setOpen(false)} /></Dialog>
    </>
  );
}
