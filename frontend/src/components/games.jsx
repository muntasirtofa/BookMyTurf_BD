// The details of an open game or a tournament, shared by the public site and the player dashboard.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api, goToPayment, post } from '../lib/api.js';
import { useUser } from '../lib/auth.js';
import { day, hour, plural, SPORTS, taka } from '../lib/format.js';
import { Places } from './game-card.jsx';
import { PayForm } from './pay-form.jsx';
import { Avatar, Dialog, Field, Problem, unplaced } from './ui.jsx';

const LONG = { weekday: 'long', day: 'numeric', month: 'long' };
const AGE = { none: 'Everyone', '18+': '18 and over', 'all-ages': 'All ages' };

function Facts({ rows }) {
  return <dl className="my-5">{rows.map(([k, v]) => <div key={k} className="flex justify-between gap-6 border-t border-line py-2.5"><dt className="text-mist">{k}</dt><dd className="text-right font-medium">{v}</dd></div>)}</dl>;
}

function LogInFirst({ next, what }) {
  return <div className="grid gap-3"><p className="text-mist">Log in as a player to {what}.</p><Link className="btn btn-main" to={`/login?next=${encodeURIComponent(next)}`}>Log in</Link></div>;
}

function InviteFriends({ e }) {
  const { data, error } = useQuery({ queryKey: ['friends'], queryFn: () => api('/friends') });
  const [picked, setPicked] = useState([]);
  const send = useMutation({ mutationFn: () => post(`/events/${e.event_id}/invite`, { friend_ids: picked }), onSuccess: () => setPicked([]) });
  const inside = new Set(e.participants?.map((p) => p.user_id));
  const free = data?.friends.filter((f) => !inside.has(f.user_id));
  if (error) return <Problem error={error} />;
  if (!free) return <div className="skeleton h-14" />;
  if (!free.length) return <p className="text-mist">{data.friends.length ? 'All your friends are already in.' : <>Add friends to invite them here. <Link className="link text-chalk" to="/app/friends?tab=find">Find players</Link></>}</p>;
  return (
    <form className="grid gap-3" onSubmit={(ev) => { ev.preventDefault(); send.mutate(); }}>
      <ul className="max-h-56 overflow-y-auto rounded-xl border border-line">{free.map((f) => (
        <li key={f.user_id} className="border-b border-line last:border-0"><label className="flex min-h-13 cursor-pointer items-center gap-3 px-4 py-2 hover:bg-night-3">
          <input type="checkbox" className="size-5 accent-amber" checked={picked.includes(f.user_id)} onChange={(ev) => { send.reset(); setPicked(ev.target.checked ? [...picked, f.user_id] : picked.filter((i) => i !== f.user_id)); }} /><Avatar id={f.user_id} name={f.name} className="size-8 text-sm" />{f.name}</label></li>))}</ul>
      <Problem error={send.error} />
      {send.isSuccess && <p role="status" className="text-lit">{plural(send.data.invited, 'friend')} invited.</p>}
      <button className="btn btn-line" disabled={!picked.length || send.isPending}>{picked.length ? `Invite ${plural(picked.length, 'friend')}` : 'Choose friends to invite'}</button>
    </form>
  );
}

function CancelGame({ e, act }) {
  const [sure, setSure] = useState(false);
  if (!sure) return <button className="btn btn-line w-full" onClick={() => setSure(true)}>Cancel this game</button>;
  const paid = { pending: 'Your advance is marked for refund.', confirmed: 'The owner has approved this booking, so the venue keeps your advance.' }[e.booking_status];
  return <div className="grid gap-3 rounded-xl border border-line p-4"><p>Cancel for everyone? The players are told and the slot is given up. {paid}</p>
    <div className="grid grid-cols-2 gap-3"><button className="btn btn-bad" disabled={act.isPending} onClick={() => act.mutate({ what: 'cancel' })}>Yes, cancel</button><button className="btn btn-line" onClick={() => setSure(false)}>Keep it</button></div></div>;
}

function EventBody({ e, user }) {
  const qc = useQueryClient(), navigate = useNavigate();
  const act = useMutation({ mutationFn: ({ what, body }) => post(`/events/${e.event_id}/${what}`, body),
    onSuccess: (r) => { if (r.redirect_url) goToPayment(r.redirect_url, navigate); },
    onSettled: () => { for (const k of ['events', 'bookings', 'slots']) qc.invalidateQueries({ queryKey: [k] }); } });
  const open = e.status === 'open' && e.booking_status === 'reserved';
  const state = e.status === 'cancelled' ? 'This game was cancelled.' : e.status === 'confirmed' ? 'This game is confirmed.' : e.booking_status === 'pending' ? 'The advance is paid. The turf owner still has to approve it.' : null;
  return (
    <>
      <p className="whitespace-pre-line wrap-anywhere">{e.description || 'No description.'}</p>
      {state && <p role="status" className={`mt-4 rounded-xl px-4 py-3 font-semibold ${e.status === 'cancelled' ? 'bg-bad/12 text-bad' : 'bg-turf/30 text-chalk'}`}>{state}</p>}
      <Facts rows={[['When', `${day(e.play_date, LONG)}, ${hour(e.start_time)} to ${hour(e.end_time)}`], ['Where', <Link key="t" className="link" to={`/turfs/${e.turf_id}`}>{e.turf_name}</Link>], ['Sport', SPORTS[e.sport]], ['Cost', `About ${taka(Math.ceil(e.per_player_cost))} each`], ['Age', AGE[e.age_restriction]], ['Organiser', e.creator_name]]} />
      <div className="mb-5 grid gap-2"><Places taken={e.joined_count} total={e.number_of_players} /><p>{e.joined_count} of {plural(e.number_of_players, 'player')} joined</p>
        {e.participants?.length > 0 && <ul className="mt-1 flex flex-wrap gap-2">{e.participants.map((p) => <li key={p.user_id} className="flex items-center gap-2 rounded-full bg-night-3 py-1 pr-3.5 pl-1 text-[0.95rem]"><Avatar id={p.user_id} name={p.name} className="size-7 text-xs" />{p.name}</li>)}</ul>}</div>
      {!e.needs_payment && <Problem error={act.error} />}
      <div className="mt-3 grid gap-4">
        {!user ? (open && !e.is_full ? <LogInFirst next={`/events?open=${e.event_id}`} what="join this game" /> : null)
          : user.role !== 'player' ? <p className="text-mist">Only player accounts can join games.</p>
          : e.is_creator ? <>
              {e.needs_payment && <section className="rounded-2xl border border-amber p-5"><h3 className="title text-2xl">Everyone is in. Pay to confirm.</h3><PayForm turfId={e.turf_id} slotId={e.slot_id} date={e.play_date} price={e.total_price} verb="and confirm" pending={act.isPending} error={act.error} onPay={(body) => act.mutate({ what: 'pay', body })} note="Pay within 24 hours of the last player joining, or the game is cancelled and the slot opens up." /></section>}
              {open && !e.is_full && <section className="grid gap-3"><h3 className="title text-2xl">Invite friends</h3><InviteFriends e={e} /></section>}
              {e.status !== 'cancelled' && <CancelGame e={e} act={act} />}
            </>
          : e.joined ? <><p role="status" className="font-semibold text-lit">You are in!</p>{open && !e.is_full && <InviteFriends e={e} />}{open && <button className="btn btn-line" disabled={act.isPending} onClick={() => act.mutate({ what: 'leave' })}>Leave this game</button>}</>
          : open && !e.is_full ? <button className="btn btn-main w-full" disabled={act.isPending} onClick={() => act.mutate({ what: 'join' })}>{act.isPending ? 'Joining' : 'Join this game'}</button>
          : e.status !== 'cancelled' && <p className="text-mist">This game is no longer taking players.</p>}
      </div>
    </>
  );
}

function CupBody({ t, user }) {
  const navigate = useNavigate(), qc = useQueryClient();
  const [f, setF] = useState({ team_name: '', captain_name: user?.name ?? '', captain_phone: '', captain_email: user?.email ?? '' });
  const send = useMutation({ mutationFn: () => post(`/tournaments/${t.tournament_id}/register`, f), onSuccess: (r) => { for (const k of ['tournaments', 'teams']) qc.invalidateQueries({ queryKey: [k] }); if (r.redirect_url) goToPayment(r.redirect_url, navigate); } });
  const bind = (k) => ({ value: f[k], required: true, maxLength: 100, error: send.error?.fields?.[k], onChange: (e) => setF({ ...f, [k]: e.target.value }) });
  return (
    <>
      <p className="whitespace-pre-line wrap-anywhere">{t.description}</p>
      <Facts rows={[['Match day', `${day(t.play_date, LONG)}, ${hour(t.start_time)}`], ['Where', <Link key="t" className="link" to={`/turfs/${t.turf_id}`}>{t.turf_name}</Link>], ['Sport', SPORTS[t.sport]], ['Team size', `${plural(t.players_per_team, 'player')}, ${plural(t.substitutes, 'substitute')}`], ['Prize pool', taka(t.prize_pool)], ['Entry fee', `${taka(t.entry_fee)} per team`], ['Pay now', taka(t.advance_fee)], ['Register by', day(t.reg_deadline, LONG)], ['Teams', `${t.team_count} of ${t.num_teams}`]]} />
      {t.cancelled ? <p className="rounded-xl bg-bad/12 px-4 py-3 font-semibold text-bad">This tournament was cancelled.</p>
        : send.isSuccess && !send.data.redirect_url || t.my_status && !send.isPending && !send.data ? <p role="status" className="font-semibold text-lit">{t.my_status === 'confirmed' ? 'Your team is confirmed.' : t.my_status === 'awaiting_payment' ? <>Your place is held. <Link className="link" to="/app/bookings?tab=teams">Finish the payment</Link> to register.</> : 'Your team is registered and waiting for approval.'}</p>
        : !t.is_open ? <p className="text-mist">{t.is_full ? 'All places are taken.' : 'Registration has closed.'}</p>
        : !user ? <LogInFirst next={`/events?tab=tournaments&open=${t.tournament_id}`} what="register your team" />
        : user.role !== 'player' ? <p className="text-mist">Only player accounts can register a team.</p>
        : <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}>
            <h3 className="title text-2xl">Register your team</h3>
            <Field label="Team name" {...bind('team_name')} /><Field label="Captain's name" autoComplete="name" {...bind('captain_name')} />
            <Field label="Captain's phone" type="tel" autoComplete="tel" placeholder="01XXXXXXXXX" {...bind('captain_phone')} /><Field label="Captain's email" type="email" autoComplete="email" {...bind('captain_email')} />
            <Problem error={unplaced(send.error, f)} /><button className="btn btn-main" disabled={send.isPending}>{send.isPending ? 'Registering' : t.advance_fee > 0 ? `Pay ${taka(t.advance_fee)} and register` : 'Register team'}</button>
          </form>}
    </>
  );
}

/** Opens by id, so links from notifications work for games that have left the public list too. */
function Details({ kind, idKey, id, list, onClose, missing, children }) {
  const { user } = useUser();
  const { data, error, refetch } = useQuery({ queryKey: [kind, id], queryFn: () => api(`/${kind}/${id}`), enabled: !!id, staleTime: 5000, placeholderData: () => list?.find((g) => g[idKey] === id) });
  return <Dialog open={!!id} onClose={onClose} title={data?.name ?? (error ? 'Not found' : 'Loading')}>
    {data ? children(data, user) : error?.status === 404 ? <p className="text-mist">{missing}</p> : error ? <Problem error={error} retry={refetch} /> : <div className="skeleton h-72" />}</Dialog>;
}
export const EventDialog = (p) => <Details kind="events" idKey="event_id" missing="This game no longer exists." {...p}>{(e, user) => <EventBody key={e.event_id} e={e} user={user} />}</Details>;
export const CupDialog = (p) => <Details kind="tournaments" idKey="tournament_id" missing="This tournament no longer exists." {...p}>{(t, user) => <CupBody key={t.tournament_id} t={t} user={user} />}</Details>;
