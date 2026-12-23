import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Flag, MessageCircle, Search, Star, UserMinus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Confirm, ReportDialog, ReviewDialog } from '../../components/dialogs.jsx';
import { Avatar, Empty, Problem, useTitle } from '../../components/ui.jsx';
import { api, post } from '../../lib/api.js';
import { SPORTS } from '../../lib/format.js';
import { Head, Tabs } from './shell.jsx';

function Person({ p, info, children }) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-line py-4">
      <Avatar id={p.user_id} name={p.name} />
      <div className="min-w-40 flex-1"><p className="text-lg font-semibold wrap-anywhere">{p.name}</p><p className="flex items-center gap-1.5 text-mist">{info ?? (p.rating > 0 ? <><Star className="size-4 fill-amber text-amber" aria-hidden="true" />{Number(p.rating).toFixed(1)} from other players</> : 'Not rated yet')}</p></div>
      <div className="flex flex-wrap items-center gap-2 max-sm:w-full">{children}</div>
    </li>
  );
}

function InviteButton({ p }) {
  const send = useMutation({ mutationFn: () => post(`/friends/${p.user_id}/invite`) });
  return <button className="btn btn-line btn-small" title={send.error?.message} disabled={send.isPending || send.isSuccess} onClick={() => send.mutate()}>{send.isSuccess ? 'Invited' : send.isError ? 'Could not invite' : 'Invite to play'}</button>;
}

const IconButton = ({ label, icon: Icon, onClick }) => <button className="grid size-11 place-items-center rounded-full text-mist transition-colors hover:bg-night-3 hover:text-white" aria-label={label} title={label} onClick={onClick}><Icon className="size-5" /></button>;

function useFriendAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, what }) => (what === 'remove' ? api(`/friends/${id}`, { method: 'DELETE' }) : post(`/friends/${id}${what === 'accept' ? '/accept' : ''}`)),
    onSettled: () => { for (const k of ['friends', 'players', 'chats']) qc.invalidateQueries({ queryKey: [k] }); },
  });
}

function Find() {
  const [text, setText] = useState(''), [q, setQ] = useState('');
  useEffect(() => { const t = setTimeout(() => setQ(text.trim()), 300); return () => clearTimeout(t); }, [text]);
  const { data, error, refetch } = useQuery({ queryKey: ['players', q], queryFn: () => api(`/players?q=${encodeURIComponent(q)}`), placeholderData: keepPreviousData });
  const act = useFriendAction();
  return (
    <>
      <label className="relative block"><span className="sr-only">Search players by name</span><Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-mist" aria-hidden="true" /><input type="search" className="field !pl-12" placeholder="Search players by name" maxLength={100} value={text} onChange={(e) => setText(e.target.value)} /></label>
      <div className="mt-4"><Problem error={act.error} /></div>
      {error && !data ? <Problem error={error} retry={refetch} /> : !data ? <div className="skeleton h-60" /> : !data.length ? <Empty title="No players found">{q ? 'Check the spelling, or try a first name.' : 'You are already connected to everyone here.'}</Empty>
        : <ul>{data.map((p) => <Person key={p.user_id} p={p} info={p.favorite_sport && !(p.rating > 0) ? `Likes ${SPORTS[p.favorite_sport].toLowerCase()}` : undefined}><button className="btn btn-main btn-small" disabled={act.isPending} onClick={() => act.mutate({ id: p.user_id, what: 'add' })}>Add friend</button></Person>)}</ul>}
    </>
  );
}

function Mine({ data, find }) {
  const act = useFriendAction(), qc = useQueryClient();
  const [ask, setAsk] = useState({});
  const open = (kind, p) => setAsk({ kind, p }), close = () => setAsk((a) => ({ p: a.p }));
  const { friends, received, sent } = data;
  return (
    <>
      <Problem error={act.error} />
      {received.length > 0 && <section className="mb-10"><h2 className="title text-3xl">Friend requests</h2><ul>{received.map((p) => <Person key={p.user_id} p={p}><button className="btn btn-main btn-small" disabled={act.isPending} onClick={() => act.mutate({ id: p.user_id, what: 'accept' })}>Accept</button><button className="btn btn-line btn-small" disabled={act.isPending} onClick={() => act.mutate({ id: p.user_id, what: 'remove' })}>Decline</button></Person>)}</ul></section>}
      {friends.length ? <ul>{friends.map((p) => (
        <Person key={p.user_id} p={p}>
          <Link className="btn btn-main btn-small" to={`/app/chat?with=${p.user_id}`}><MessageCircle className="size-4.5" aria-hidden="true" />Message</Link><InviteButton p={p} />
          <span className="flex">{!p.reviewed && <IconButton label={`Review ${p.name}`} icon={Star} onClick={() => open('review', p)} />}<IconButton label={`Report ${p.name}`} icon={Flag} onClick={() => open('report', p)} /><IconButton label={`Remove ${p.name}`} icon={UserMinus} onClick={() => open('remove', p)} /></span>
        </Person>))}</ul> : !received.length && <Empty title="No friends yet" action={<button className="btn btn-main" onClick={find}>Find players</button>}>Add the people you play with to chat and invite them to games.</Empty>}
      {sent.length > 0 && <section className="mt-10"><h2 className="title text-3xl">Waiting for an answer</h2><ul>{sent.map((p) => <Person key={p.user_id} p={p}><button className="btn btn-line btn-small" disabled={act.isPending} onClick={() => act.mutate({ id: p.user_id, what: 'remove' })}>Take back</button></Person>)}</ul></section>}
      <ReviewDialog name={ask.p?.name ?? ''} path={`/players/${ask.p?.user_id}/reviews`} open={ask.kind === 'review'} onClose={close} />
      <ReportDialog title={`Report ${ask.p?.name ?? ''}`} path={`/players/${ask.p?.user_id}/report`} next="/app/friends" open={ask.kind === 'report'} onClose={close} />
      <Confirm open={ask.kind === 'remove'} onClose={close} title={`Remove ${ask.p?.name ?? ''}?`} yes="Remove friend" no="Keep"
        run={async () => { await api(`/friends/${ask.p.user_id}`, { method: 'DELETE' }); for (const k of ['friends', 'players', 'chats']) qc.invalidateQueries({ queryKey: [k] }); }}>You can no longer chat with each other. You can send a new request later.</Confirm>
    </>
  );
}

export default function Friends() {
  useTitle('Friends');
  const [params, setParams] = useSearchParams();
  const find = params.get('tab') === 'find';
  const { data, error, refetch } = useQuery({ queryKey: ['friends'], queryFn: () => api('/friends'), staleTime: 5000 });
  const tab = (t) => setParams(t === 'find' ? { tab: t } : {}, { replace: true, preventScrollReset: true });
  return (
    <>
      <Head title="Friends">Build your team and invite them to games.</Head>
      <Tabs label="Friends" value={find ? 'find' : 'mine'} onChange={tab} tabs={[['mine', 'My friends', data?.received.length], ['find', 'Find players']]} />
      <div className="mt-6">{find ? <Find /> : error && !data ? <Problem error={error} retry={refetch} /> : !data ? <div className="skeleton h-60" /> : <Mine data={data} find={() => tab('find')} />}</div>
    </>
  );
}
