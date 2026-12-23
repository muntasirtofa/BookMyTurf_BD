import { useMutation } from '@tanstack/react-query';
import { CalendarCheck, LogOut, MessageCircle, Newspaper, Star, Trophy, UserRound, UsersRound } from 'lucide-react';
import { Suspense } from 'react';
import { Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { Count, useBadges } from '../../components/bell.jsx';
import { Problem } from '../../components/ui.jsx';
import { homeFor, useAuthActions, useUser } from '../../lib/auth.js';

const NAV = [['feed', 'My feed', Trophy, 'Feed'], ['bookings', 'Bookings', CalendarCheck], ['friends', 'Friends', UsersRound], ['chat', 'Chat', MessageCircle], ['reviews', 'Reviews', Star, null], ['posts', 'My articles', Newspaper, null], ['account', 'Account', UserRound]];

export function useLogout() {
  const { logout } = useAuthActions(), navigate = useNavigate();
  return useMutation({ mutationFn: logout, onSuccess: () => navigate('/') });
}

export function Head({ title, children, action }) {
  return <header className="mb-8 flex flex-wrap items-end justify-between gap-x-6 gap-y-4"><div><h1 className="display text-[clamp(2.8rem,6vw,4.6rem)]">{title}</h1>{children && <p className="mt-2 text-lg text-mist">{children}</p>}</div>{action}</header>;
}

export function Tabs({ tabs, value, onChange, label }) {
  return <div className="rail -mx-5 !gap-2 scroll-px-5 px-5 sm:mx-0 sm:flex-wrap sm:px-0" role="group" aria-label={label}>{tabs.map(([k, name, n]) => <button key={k} className="chip" aria-pressed={value === k} onClick={() => onChange(k)}>{name}<Count n={n} /></button>)}</div>;
}

export default function Shell() {
  const { user, loading } = useUser(), { chats } = useBadges();
  const { pathname, search } = useLocation();
  const out = useLogout();
  if (loading) return <div className="wrap pt-32"><div className="skeleton h-96" /></div>;
  if (!user) return out.isPending || out.isSuccess ? null : <Navigate to={`/login?next=${encodeURIComponent(pathname + search)}`} replace />;
  if (user.role !== 'player') return <Navigate to={homeFor(user)} replace />;
  const talking = pathname === '/app/chat' && new URLSearchParams(search).has('with');
  return (
    <div className="wrap grid gap-10 pt-26 pb-32 lg:grid-cols-[210px_minmax(0,1fr)] lg:gap-14 lg:pt-32 lg:pb-16">
      <aside className="hidden lg:block"><nav aria-label="My account" className="sticky top-28 grid gap-1">
        {NAV.map(([to, name, Icon]) => <NavLink key={to} to={`/app/${to}`} className="flex min-h-12 items-center gap-3 rounded-full px-4 font-semibold text-chalk/85 transition-colors hover:bg-night-3 aria-[current=page]:bg-chalk aria-[current=page]:text-night"><Icon className="size-5" aria-hidden="true" />{name}{to === 'chat' && <Count n={chats} className="ml-auto" />}</NavLink>)}
        <button className="mt-4 flex min-h-12 items-center gap-3 rounded-full px-4 text-left text-mist transition-colors hover:text-white" disabled={out.isPending} onClick={() => out.mutate()}><LogOut className="size-5" aria-hidden="true" />Log out</button>
        <Problem error={out.error} />
      </nav></aside>
      <div className="min-w-0"><Suspense fallback={<div className="skeleton h-96" />}><Outlet /></Suspense></div>
      {!talking && <nav aria-label="My account" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-night pb-[env(safe-area-inset-bottom)] lg:hidden">
        {NAV.filter((n) => n[3] !== null).map(([to, name, Icon, short]) => <NavLink key={to} to={`/app/${to}`} className="relative grid min-h-16 place-content-center justify-items-center gap-1 text-[0.82rem] font-medium text-mist aria-[current=page]:text-amber"><Icon className="size-5.5" aria-hidden="true" />{short ?? name}{to === 'chat' && <Count n={chats} className="absolute top-1.5 left-1/2 ml-1.5" />}</NavLink>)}
      </nav>}
    </div>
  );
}
