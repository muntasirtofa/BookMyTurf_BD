import { useMutation } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Avatar, Dialog, Empty, Field, Problem, useTitle } from '../../components/ui.jsx';
import { post } from '../../lib/api.js';
import { plural, stamp } from '../../lib/format.js';
import { Head, Tabs } from '../app/shell.jsx';
import { useAdmin, useRefresh } from './shell.jsx';

function Suspend({ u, done }) {
  const [reason, setReason] = useState(''), refresh = useRefresh(), back = !!u.suspended_at;
  const send = useMutation({ mutationFn: () => post(`/admin/users/${u.user_id}/${back ? 'restore' : 'suspend'}`, back ? undefined : { reason }), onSuccess: () => { refresh(); done(); } });
  return (
    <form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}>
      <p className="text-lg">{back ? `${u.name} can log in again${u.business_name ? ', and their turfs come back to the site' : ''}.` : `${u.name} is logged out and cannot log in.${u.business_name ? ' Their turfs disappear from the site.' : ''} Nothing is deleted, bookings already made stay, and you can undo this at any time.`}</p>
      {back ? <p className="text-mist wrap-anywhere">Suspended {stamp(u.suspended_at)}. Reason: {u.suspend_reason}</p> : <Field label="Reason, shown to them when they try to log in" as="textarea" required minLength={5} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />}
      <Problem error={send.error} /><button className={`btn ${back ? 'btn-main' : 'btn-bad'}`} disabled={send.isPending || (!back && reason.trim().length < 5)}>{send.isPending ? 'Saving' : back ? 'Open the account again' : 'Suspend account'}</button>
    </form>
  );
}

export default function Users() {
  useTitle('Users');
  const [params, setParams] = useSearchParams(), role = params.get('role') === 'owner' ? 'owner' : 'player';
  const { data, error, refetch } = useAdmin(`users?role=${role}`), [text, setText] = useState(''), [who, setWho] = useState(null);
  const list = data?.filter((u) => [u.name, u.email, u.business_name, ...u.turfs].join(' ').toLowerCase().includes(text.trim().toLowerCase()));
  return (
    <>
      <Head title="Users" />
      <Tabs label="Users" value={role} onChange={(r) => setParams(r === 'owner' ? { role: r } : {}, { replace: true, preventScrollReset: true })} tabs={[['player', 'Players'], ['owner', 'Turf owners']]} />
      <label className="relative mt-4 block max-w-lg"><span className="sr-only">Search users</span><Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-mist" aria-hidden="true" /><input type="search" className="field !pl-12" placeholder={role === 'owner' ? 'Name, email, business or turf' : 'Name or email'} value={text} onChange={(e) => setText(e.target.value)} /></label>
      <div className="mt-6">{error && !data ? <Problem error={error} retry={refetch} /> : !list ? <div className="skeleton h-72" /> : !list.length ? <Empty title="No one found">{text ? 'Check the spelling and try again.' : 'New accounts show up here.'}</Empty> : <>
        <p className="mb-3 text-mist">{plural(list.length, role === 'owner' ? 'turf owner' : 'player')}</p>
        <ul className="border-t border-line">{list.map((u) => (
          <li key={u.user_id} className="flex items-center gap-4 border-b border-line py-4"><Avatar id={u.user_id} name={u.business_name ?? u.name} />
            <div className="min-w-0 flex-1 wrap-anywhere"><h2 className="text-lg font-semibold">{u.business_name ?? u.name}{u.suspended_at && <span className="ml-2 rounded-full bg-bad px-2.5 py-0.5 text-sm text-night">Suspended</span>}</h2><p className="text-mist">{u.business_name && `${u.name}, `}{u.email}</p>{role === 'owner' && <p>{u.turfs.length ? u.turfs.join(', ') : 'No turfs yet'}</p>}</div>
            <div className="hidden text-right text-mist sm:block"><p>{plural(u.bookings, 'booking')}{u.reports > 0 && <span className="text-amber">, {plural(u.reports, 'report')}</span>}</p><p>Joined {stamp(u.created_at)}</p></div>
            <button className="btn btn-line btn-small" aria-label={`${u.suspended_at ? 'Restore' : 'Suspend'} ${u.name}`} onClick={() => setWho(u)}>{u.suspended_at ? 'Restore' : 'Suspend'}</button></li>))}</ul></>}</div>
      <Dialog open={!!who} onClose={() => setWho(null)} title={who?.suspended_at ? 'Restore this account?' : 'Suspend this account?'}>{who && <Suspend u={who} done={() => setWho(null)} />}</Dialog>
    </>
  );
}
