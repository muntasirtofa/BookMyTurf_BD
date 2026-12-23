import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { GameCard } from '../components/game-card.jsx';
import { CupDialog, EventDialog } from '../components/games.jsx';
import { Empty, PageHead, Problem, useTitle } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { SPORTS } from '../lib/format.js';

export default function Events() {
  const [params, setParams] = useSearchParams();
  const cups = params.get('tab') === 'tournaments', openId = Number(params.get('open')) || null;
  const [sport, setSport] = useState('');
  const events = useQuery({ queryKey: ['events'], queryFn: () => api('/events') }), tournaments = useQuery({ queryKey: ['tournaments'], queryFn: () => api('/tournaments') });
  useTitle(cups ? 'Tournaments' : 'Open games');
  const q = cups ? tournaments : events, idOf = (g) => (cups ? g.tournament_id : g.event_id);
  const list = q.data?.filter((g) => !sport || g.sport === sport);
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
      {cups ? <CupDialog id={openId} list={q.data} onClose={() => show(null)} /> : <EventDialog id={openId} list={q.data} onClose={() => show(null)} />}
    </>
  );
}
