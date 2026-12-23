import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { GameCard, Places } from '../components/game-card.jsx';
import { Dialog, Empty, Field, PageHead, Problem, unplaced, useTitle } from '../components/ui.jsx';
import { api, goToPayment, post } from '../lib/api.js';
import { useUser } from '../lib/auth.js';
import { day, hour, plural, SPORTS, taka } from '../lib/format.js';

const LONG = { weekday: 'long', day: 'numeric', month: 'long' };
const AGE = { none: 'Everyone', '18+': '18 and over', 'all-ages': 'All ages' };

function Facts({ rows }) {
  return <dl className="my-5">{rows.map(([k, v]) => <div key={k} className="flex justify-between gap-6 border-t border-line py-2.5"><dt className="text-mist">{k}</dt><dd className="text-right font-medium">{v}</dd></div>)}</dl>;
}

function LogInFirst({ next, what }) {
  return <div className="grid gap-3"><p className="text-mist">Log in as a player to {what}.</p><Link className="btn btn-main" to={`/login?next=${encodeURIComponent(next)}`}>Log in</Link></div>;
}

function EventBody({ e, user }) {
  const qc = useQueryClient();
  const act = useMutation({ mutationFn: (what) => post(`/events/${e.event_id}/${what}`), onSettled: () => qc.invalidateQueries({ queryKey: ['events'] }) });
  const open = e.status === 'open' && e.booking_status === 'reserved';
  return (
    <>
      <p className="whitespace-pre-line wrap-anywhere">{e.description || 'No description.'}</p>
      <Facts rows={[['When', `${day(e.play_date, LONG)}, ${hour(e.start_time)} to ${hour(e.end_time)}`], ['Where', <Link key="t" className="link" to={`/turfs/${e.turf_id}`}>{e.turf_name}</Link>], ['Sport', SPORTS[e.sport]], ['Cost', `About ${taka(Math.ceil(e.per_player_cost))} each`], ['Age', AGE[e.age_restriction]], ['Organiser', e.creator_name]]} />
      <div className="mb-5 grid gap-2"><Places taken={e.joined_count} total={e.number_of_players} /><p>{e.joined_count} of {plural(e.number_of_players, 'player')} joined</p></div>
      <Problem error={act.error} />
      <div className="mt-3">
        {!user ? (open && !e.is_full ? <LogInFirst next={`/events?open=${e.event_id}`} what="join this game" /> : null)
          : user.role !== 'player' ? <p className="text-mist">Only player accounts can join games.</p>
          : e.is_creator ? <p className="text-mist">You created this game.</p>
          : e.joined ? <div className="grid gap-3"><p role="status" className="font-semibold text-lit">You are in!</p>{open && <button className="btn btn-line" disabled={act.isPending} onClick={() => act.mutate('leave')}>Leave this game</button>}</div>
          : open && !e.is_full ? <button className="btn btn-main w-full" disabled={act.isPending} onClick={() => act.mutate('join')}>{act.isPending ? 'Joining' : 'Join this game'}</button>
          : <p className="text-mist">This game is no longer taking players.</p>}
      </div>
    </>
  );
}

function CupBody({ t, user }) {
  const navigate = useNavigate(), qc = useQueryClient();
  const [f, setF] = useState({ team_name: '', captain_name: user?.name ?? '', captain_phone: '', captain_email: user?.email ?? '' });
  const send = useMutation({ mutationFn: () => post(`/tournaments/${t.tournament_id}/register`, f), onSuccess: (r) => { qc.invalidateQueries({ queryKey: ['tournaments'] }); if (r.redirect_url) goToPayment(r.redirect_url, navigate); } });
  const bind = (k) => ({ value: f[k], required: true, maxLength: 100, error: send.error?.fields?.[k], onChange: (e) => setF({ ...f, [k]: e.target.value }) });
  return (
    <>
      <p className="whitespace-pre-line wrap-anywhere">{t.description}</p>
      <Facts rows={[['Match day', `${day(t.play_date, LONG)}, ${hour(t.start_time)}`], ['Where', <Link key="t" className="link" to={`/turfs/${t.turf_id}`}>{t.turf_name}</Link>], ['Sport', SPORTS[t.sport]], ['Team size', `${plural(t.players_per_team, 'player')}, ${plural(t.substitutes, 'substitute')}`], ['Prize pool', taka(t.prize_pool)], ['Entry fee', `${taka(t.entry_fee)} per team`], ['Pay now', taka(t.advance_fee)], ['Register by', day(t.reg_deadline, LONG)], ['Teams', `${t.team_count} of ${t.num_teams}`]]} />
      {send.isSuccess && !send.data.redirect_url || t.my_status && !send.isPending && !send.data ? <p role="status" className="font-semibold text-lit">{t.my_status === 'confirmed' ? 'Your team is confirmed.' : t.my_status === 'awaiting_payment' ? 'Your place is held. Finish the payment to register.' : 'Your team is registered and waiting for approval.'}</p>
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

export default function Events() {
  const [params, setParams] = useSearchParams();
  const cups = params.get('tab') === 'tournaments', openId = Number(params.get('open')) || null;
  const [sport, setSport] = useState('');
  const { user } = useUser();
  const events = useQuery({ queryKey: ['events'], queryFn: () => api('/events') }), tournaments = useQuery({ queryKey: ['tournaments'], queryFn: () => api('/tournaments') });
  useTitle(cups ? 'Tournaments' : 'Open games');
  const q = cups ? tournaments : events, idOf = (g) => (cups ? g.tournament_id : g.event_id);
  const list = q.data?.filter((g) => !sport || g.sport === sport), current = openId && q.data?.find((g) => idOf(g) === openId);
  const show = (id) => setParams((p) => { id ? p.set('open', id) : p.delete('open'); return p; }, { preventScrollReset: true, replace: !id });
  const tab = (t) => setParams(t ? { tab: t } : {}, { preventScrollReset: true });
  return (
    <>
      <PageHead title={cups ? 'Tournaments' : 'Open games'}>{cups ? 'Bring your team, win the prize pool.' : 'These matches still need players. Join one, split the cost, and turn up.'}</PageHead>
      <section className="wrap pb-28">
        <div className="flex flex-col justify-between gap-4 sm:flex-row">
          <div className="flex gap-2" role="group" aria-label="Type"><button className="chip" aria-pressed={!cups} onClick={() => tab()}>Open games</button><button className="chip" aria-pressed={cups} onClick={() => tab('tournaments')}>Tournaments</button></div>
          <select className="field sm:!w-52" aria-label="Sport" value={sport} onChange={(e) => setSport(e.target.value)}><option value="">All sports</option>{Object.entries(SPORTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </div>
        <div className="mt-8">
          {q.error && !q.data ? <Problem error={q.error} retry={q.refetch} /> : !list ? <div className="grid gap-4 lg:grid-cols-2">{[1, 2, 3, 4].map((i) => <div key={i} className="skeleton h-48" />)}</div>
            : list.length ? <div className="grid gap-4 lg:grid-cols-2">{list.map((g) => <GameCard key={idOf(g)} kind={cups ? 'tournament' : 'event'} game={g} onOpen={() => show(idOf(g))} />)}</div>
            : <Empty title={cups ? 'No tournaments right now' : 'No open games right now'} action={<Link to="/turfs" className="btn btn-main">Book a turf instead</Link>}>{sport ? 'Try another sport, or check back soon.' : 'Check back soon, or get your own team together.'}</Empty>}
        </div>
      </section>
      <Dialog open={!!current} onClose={() => show(null)} title={current?.name}>{current && (cups ? <CupBody key={openId} t={current} user={user} /> : <EventBody key={openId} e={current} user={user} />)}</Dialog>
    </>
  );
}
