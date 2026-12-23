import { Search } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Avatar, Empty, Problem, useTitle } from '../../components/ui.jsx';
import { plural, stamp } from '../../lib/format.js';
import { Head, Tabs } from '../app/shell.jsx';
import { useAdmin } from './shell.jsx';

export default function Users() {
  useTitle('Users');
  const [params, setParams] = useSearchParams(), role = params.get('role') === 'owner' ? 'owner' : 'player';
  const { data, error, refetch } = useAdmin(`users?role=${role}`), [text, setText] = useState('');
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
            <div className="min-w-0 flex-1 wrap-anywhere"><h2 className="text-lg font-semibold">{u.business_name ?? u.name}</h2><p className="text-mist">{u.business_name && `${u.name}, `}{u.email}</p>{role === 'owner' && <p>{u.turfs.length ? u.turfs.join(', ') : 'No turfs yet'}</p>}</div>
            <p className="hidden text-mist sm:block">Joined {stamp(u.created_at)}</p></li>))}</ul></>}</div>
    </>
  );
}
