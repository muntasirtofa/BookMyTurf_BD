import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, LogOut } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Avatar, Field, Problem, unplaced, useTitle } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { SPORTS, stamp } from '../../lib/format.js';
import { Head, useLogout } from './shell.jsx';

const patch = (body) => api('/me', { method: 'PATCH', body });
const basics = (me) => ({ name: me.name, email: me.email, phones: me.phones, gender: me.gender, favorite_sport: me.favorite_sport });
function useSave(body, more) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: () => patch(body()), onSuccess: async () => { await Promise.all(['me', 'session'].map((k) => qc.invalidateQueries({ queryKey: [k] }))); more?.(); } });
}

function Details({ me }) {
  const [f, setF] = useState({ name: me.name, email: me.email, phone: me.phones[0] ?? '', phone2: me.phones[1] ?? '', gender: me.gender ?? '', favorite_sport: me.favorite_sport ?? '', current_password: '' });
  const newEmail = f.email.trim().toLowerCase() !== me.email;
  const save = useSave(() => ({ name: f.name, email: f.email, phones: [f.phone, f.phone2].filter((p) => p.trim()), gender: f.gender || null, favorite_sport: f.favorite_sport || null, ...(newEmail && { current_password: f.current_password }) }), () => setF((o) => ({ ...o, current_password: '' })));
  const errors = save.error?.fields ?? {};
  const bind = (k) => ({ value: f[k], error: errors[k], onChange: (e) => { save.reset(); setF({ ...f, [k]: e.target.value }); } });
  // The server reports phone problems by position in the list.
  const phoneError = (i) => errors[String(f.phone.trim() ? i : i - 1)] ?? (i === 0 ? errors.phones : undefined);
  return (
    <form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <h2 className="title text-3xl">Your details</h2>
      <Field label="Name" required minLength={2} maxLength={100} autoComplete="name" {...bind('name')} />
      <Field label="Email" type="email" required autoComplete="email" {...bind('email')} />
      {newEmail && <Field label="Current password" type="password" required autoComplete="current-password" hint="Needed to change your email." {...bind('current_password')} />}
      <div className="grid gap-5 sm:grid-cols-2"><Field label="Phone" type="tel" required autoComplete="tel" placeholder="01XXXXXXXXX" {...bind('phone')} error={phoneError(0)} /><Field label="Second phone (optional)" type="tel" placeholder="01XXXXXXXXX" {...bind('phone2')} error={phoneError(1)} /></div>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Favourite sport" as="select" {...bind('favorite_sport')}><option value="">None chosen</option>{Object.entries(SPORTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Field>
        <Field label="Gender" as="select" {...bind('gender')}><option value="">Prefer not to say</option><option value="male">Male</option><option value="female">Female</option><option value="other">Other</option></Field></div>
      <Problem error={unplaced(save.error, { ...f, phones: 1, 0: 1, 1: 1 })} />
      <div className="flex items-center gap-4"><button className="btn btn-main" disabled={save.isPending}>{save.isPending ? 'Saving' : 'Save changes'}</button>{save.isSuccess && <p role="status" className="font-semibold text-lit">Saved</p>}</div>
    </form>
  );
}

function Password({ me }) {
  const empty = { current_password: '', new_password: '', again: '' };
  const [f, setF] = useState(empty);
  const save = useSave(() => ({ ...basics(me), current_password: f.current_password, new_password: f.new_password }), () => setF(empty));
  const bind = (k) => ({ type: 'password', required: true, maxLength: 128, value: f[k], error: save.error?.fields?.[k], onChange: (e) => { save.reset(); setF({ ...f, [k]: e.target.value }); } });
  const differ = f.again && f.again !== f.new_password;
  return (
    <form className="grid content-start gap-5" onSubmit={(e) => { e.preventDefault(); if (!differ) save.mutate(); }}>
      <h2 className="title text-3xl">Password</h2>
      <Field label="Current password" autoComplete="current-password" {...bind('current_password')} />
      <Field label="New password" autoComplete="new-password" minLength={8} hint="At least 8 characters. Your other devices are logged out." {...bind('new_password')} />
      <Field label="Repeat new password" autoComplete="new-password" {...bind('again')} error={differ && 'The passwords do not match.'} />
      <Problem error={unplaced(save.error, f)} />
      <div className="flex items-center gap-4"><button className="btn btn-line" disabled={save.isPending || differ}>{save.isPending ? 'Saving' : 'Change password'}</button>{save.isSuccess && <p role="status" className="font-semibold text-lit">Password changed</p>}</div>
    </form>
  );
}

export default function Profile() {
  useTitle('My account');
  const out = useLogout();
  const { data: me, error, refetch } = useQuery({ queryKey: ['me'], queryFn: () => api('/me') });
  if (error && !me) return <><Head title="My account" /><Problem error={error} retry={refetch} /></>;
  if (!me) return <><Head title="My account" /><div className="skeleton h-96" /></>;
  const s = me.stats;
  return (
    <>
      <Head title="My account" />
      <section className="flex flex-wrap items-center gap-6 rounded-3xl bg-night-2 p-6 sm:p-8">
        <Avatar id={me.user_id} name={me.name} className="size-20 text-4xl" />
        <div className="min-w-0 flex-1 basis-48"><p className="title text-3xl wrap-anywhere">{me.name}</p><p className="text-mist wrap-anywhere">{me.email}</p><p className="text-mist">Playing here since {stamp(me.created_at, { month: 'long', year: 'numeric' })}</p></div>
        <dl className="grid grid-cols-2 gap-x-10 gap-y-5 sm:grid-cols-4">{[['Games joined', s.events_joined], ['Matches played', s.matches_played], ['Friends', s.friends], ['Rating', s.rating > 0 ? Number(s.rating).toFixed(1) : 'None yet']].map(([k, v]) => <div key={k} className="flex flex-col-reverse"><dt className="text-[0.95rem] text-mist">{k}</dt><dd className={`num ${typeof v === 'string' && v.length > 4 ? 'py-1.5 text-xl' : 'text-4xl'}`}>{v}</dd></div>)}</dl>
      </section>
      <nav aria-label="More" className="mt-6 lg:hidden">{[['reviews', 'My reviews'], ['posts', 'My articles']].map(([to, l]) => <Link key={to} to={`/app/${to}`} className="flex min-h-14 items-center justify-between border-b border-line text-lg font-semibold">{l}<ChevronRight aria-hidden="true" /></Link>)}</nav>
      <div className="mt-10 grid gap-14 xl:grid-cols-[1.4fr_1fr]"><Details me={me} /><Password me={me} /></div>
      <div className="mt-12 grid gap-3 lg:hidden"><button className="btn btn-line" disabled={out.isPending} onClick={() => out.mutate()}><LogOut className="size-5" />Log out</button><Problem error={out.error} /></div>
    </>
  );
}
