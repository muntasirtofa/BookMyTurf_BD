import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowRight, Plus } from 'lucide-react';
import { motion } from 'motion/react';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { BOOKING_STATUS, MatchTicket } from '../../components/booking-ticket.jsx';
import { GameCard } from '../../components/game-card.jsx';
import { CupDialog, EventDialog } from '../../components/games.jsx';
import { Empty, Problem, useTitle } from '../../components/ui.jsx';
import { api, goToPayment, post } from '../../lib/api.js';
import { useUser } from '../../lib/auth.js';
import { GAME_TYPES, plural, until } from '../../lib/format.js';
import { Head, Tabs } from './shell.jsx';

const started = (g) => new Date(`${g.play_date}T${g.start_time}+06:00`) <= Date.now();

function NextMatch({ bookings, games }) {
  const list = [
    ...bookings.filter((b) => b.upcoming && b.status !== 'awaiting_payment').map((b) => ({ ...b, title: b.event_name ?? b.turf_name, label: b.status === 'reserved' && b.event_full ? 'Full, waiting for your payment' : BOOKING_STATUS[b.status], code: b.status === 'confirmed' && b.booking_code, to: b.event_id ? `?event=${b.event_id}` : '/app/bookings' })),
    ...games.filter((g) => !g.is_creator && g.status !== 'cancelled' && !started(g)).map((g) => ({ ...g, title: g.name, label: g.status === 'confirmed' ? 'Confirmed' : g.booking_status === 'pending' ? 'Waiting for approval' : `${g.joined_count} of ${g.number_of_players} players`, to: `?event=${g.event_id}` })),
  ].sort((a, b) => `${a.play_date}${a.start_time}`.localeCompare(`${b.play_date}${b.start_time}`));
  const m = list[0];
  if (!m) return (
    <section className="mown rounded-3xl p-7 sm:p-10"><h2 className="display text-5xl sm:text-6xl">No match planned</h2><p className="mt-3 max-w-md text-lg">Book a turf for your team, or start a game and let other players fill it.</p>
      <div className="mt-6 flex flex-wrap gap-3"><Link to="/turfs" className="btn btn-main">Book a turf</Link><Link to="/app/create" className="btn btn-line">Start a game</Link></div></section>
  );
  return (
    <motion.section aria-label="Next match" initial={{ opacity: 0, y: 40, rotate: -1.2 }} animate={{ opacity: 1, y: 0, rotate: 0 }} transition={{ duration: 0.8, ease: [0.2, 0.9, 0.25, 1] }}>
      <MatchTicket date={m.play_date} time={m.start_time} title={m.title} venue={m.title === m.turf_name ? m.location : m.turf_name} stub={<p className="hidden font-semibold text-[var(--pop)] sm:mt-6 sm:block">{until(m.play_date)}</p>}>
        <div className="mt-5 flex flex-wrap items-end justify-between gap-4"><p className="font-semibold">{m.label}{m.code && <span className="num mt-1 block text-4xl tracking-wider">{m.code}</span>}</p>
          <Link to={m.to} className="btn bg-night text-chalk hover:bg-night-3">{m.event_id ? 'Open game' : 'See booking'}<ArrowRight className="go size-5" /></Link></div>
      </MatchTicket>
      {list.length > 1 && <p className="mt-3 text-mist">{plural(list.length - 1, 'more match', 'more matches')} planned. <Link className="link text-chalk" to="/app/bookings">See bookings</Link></p>}
    </motion.section>
  );
}

function ToDo({ bookings, games }) {
  const navigate = useNavigate();
  const friends = useQuery({ queryKey: ['friends'], queryFn: () => api('/friends') });
  const pay = useMutation({ mutationFn: (id) => post(`/bookings/${id}/pay`), onSuccess: (r) => goToPayment(r.redirect_url, navigate) });
  const waiting = friends.data?.received.length ?? 0;
  const items = [
    ...bookings.filter((b) => b.status === 'awaiting_payment').map((b) => [`b${b.booking_id}`, `Finish paying for ${b.turf_name} to keep your slot`, <button key="p" className="btn btn-main btn-small" disabled={pay.isPending} onClick={() => pay.mutate(b.booking_id)}>Pay now</button>]),
    ...games.filter((g) => g.needs_payment).map((g) => [`g${g.event_id}`, `${g.name} is full. Pay the advance to confirm it`, <Link key="o" className="btn btn-main btn-small" to={`?event=${g.event_id}`}>Pay now</Link>]),
    ...(waiting ? [['f', `${plural(waiting, 'player')} ${waiting === 1 ? 'wants' : 'want'} to be your friend`, <Link key="f" className="btn btn-line btn-small" to="/app/friends">Answer</Link>]] : []),
  ];
  if (!items.length) return null;
  return <section aria-label="To do" className="mt-6"><Problem error={pay.error} /><ul>{items.map(([k, text, action]) => <li key={k} className="flex items-center justify-between gap-4 border-b border-line py-3"><span className="font-medium wrap-anywhere">{text}</span><span className="flex-none">{action}</span></li>)}</ul></section>;
}

export default function Feed() {
  useTitle('My feed');
  const { user } = useUser();
  const [params, setParams] = useSearchParams();
  const tab = ['mine', 'tournaments'].includes(params.get('tab')) ? params.get('tab') : 'open';
  const [type, setType] = useState('');
  const events = useQuery({ queryKey: ['events'], queryFn: () => api('/events') });
  const mine = useQuery({ queryKey: ['events', 'mine'], queryFn: () => api('/events/mine') });
  const cups = useQuery({ queryKey: ['tournaments'], queryFn: () => api('/tournaments') });
  const bookings = useQuery({ queryKey: ['bookings'], queryFn: () => api('/bookings') });
  const set = (k, v) => setParams((p) => { v ? p.set(k, v) : p.delete(k); return p; }, { preventScrollReset: true, replace: !v });
  const q = { open: events, mine, tournaments: cups }[tab];
  const rows = q.data?.filter((g) => tab === 'tournaments' || !type || g.type === type);
  const list = tab !== 'mine' ? rows : rows && [...rows.filter((g) => !started(g)), ...rows.filter(started)];
  const empty = { open: ['No open games', type ? 'Try another type, or start your own.' : 'Be the first to start one.'], mine: ['No games yet', 'Games you join or organise show up here.'], tournaments: ['No tournaments right now', 'Turf owners add new ones regularly.'] }[tab];
  return (
    <>
      <Head title={`Hello, ${user.name.split(' ')[0]}`} action={<Link to="/app/create" className="btn btn-main"><Plus className="size-5" />Start a game</Link>} />
      {bookings.error || mine.error ? <Problem error={bookings.error ?? mine.error} retry={() => { bookings.refetch(); mine.refetch(); }} /> : bookings.data && mine.data ? <><NextMatch bookings={bookings.data} games={mine.data} /><ToDo bookings={bookings.data} games={mine.data} /></> : <div className="skeleton h-52" />}
      <section className="mt-12" aria-label="Games">
        <div className="flex flex-col justify-between gap-4 sm:flex-row"><Tabs label="Games" value={tab} onChange={(t) => setParams(t === 'open' ? {} : { tab: t }, { preventScrollReset: true })} tabs={[['open', 'Open games'], ['mine', 'My games'], ['tournaments', 'Tournaments']]} />
          {tab !== 'tournaments' && <select className="field sm:!w-44" aria-label="Type of game" value={type} onChange={(e) => setType(e.target.value)}><option value="">All types</option>{Object.entries(GAME_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}</div>
        <div className="mt-6">
          {q.error && !q.data ? <Problem error={q.error} retry={q.refetch} /> : !list ? <div className="skeleton h-48" />
            : list.length ? <div className="grid gap-4 xl:grid-cols-2">{list.map((g) => <GameCard key={g.tournament_id ?? g.event_id} kind={tab === 'tournaments' ? 'tournament' : 'event'} game={g} onOpen={() => set(g.tournament_id ? 'tournament' : 'event', g.tournament_id ?? g.event_id)} />)}</div>
            : <Empty title={empty[0]} action={tab !== 'tournaments' && <Link to="/app/create" className="btn btn-main">Start a game</Link>}>{empty[1]}</Empty>}
        </div>
      </section>
      <EventDialog id={Number(params.get('event')) || null} list={[...(mine.data ?? []), ...(events.data ?? [])]} onClose={() => set('event')} />
      <CupDialog id={Number(params.get('tournament')) || null} list={cups.data} onClose={() => set('tournament')} />
    </>
  );
}
