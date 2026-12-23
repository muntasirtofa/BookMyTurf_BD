import { Link } from 'react-router';
import { day, hour, plural, SPORTS, taka } from '../lib/format.js';

/** One dot per place: filled ones are taken. */
export function Places({ taken, total }) {
  return (
    <span className="flex flex-wrap gap-1.5" aria-hidden="true">
      {total <= 30 ? Array.from({ length: total }, (_, i) => <span key={i} className={`size-3 rounded-full ${i < taken ? 'bg-amber' : 'border-2 border-[#4b7560]'}`} />)
        : <span className="h-3 w-44 overflow-hidden rounded-full bg-night-3"><span className="block h-full bg-amber" style={{ width: `${(taken / total) * 100}%` }} /></span>}
    </span>
  );
}

export function GameCard({ kind, game: g, onOpen, link }) {
  const cup = kind === 'tournament';
  const taken = cup ? g.team_count : g.joined_count, total = cup ? g.num_teams : g.number_of_players, left = Math.max(0, total - taken);
  const [date, month] = day(g.play_date, { day: 'numeric', month: 'short' }).split(' ');
  const inner = (
    <>
      <span className="grid w-16 flex-none content-start text-center sm:w-20"><span className="num text-5xl sm:text-6xl">{date}</span><span className="font-semibold text-mist">{month}</span></span>
      <span className="grid min-w-0 flex-1 gap-1">
        {(g.is_creator || g.joined) && <span className="font-semibold text-lit">{g.is_creator ? 'You are organising' : 'You are in'}</span>}
        <span className="title text-2xl wrap-anywhere transition-colors group-hover:text-lit sm:text-3xl">{g.name}</span>
        <span className="text-mist">{SPORTS[g.sport]} at {g.turf_name}, {hour(g.start_time)}</span>
        <span className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2"><Places taken={taken} total={total} />
          <span className="font-semibold">{g.status === 'cancelled' ? 'Cancelled' : g.status === 'confirmed' ? 'Confirmed' : g.booking_status === 'pending' ? 'Waiting for approval' : left ? `${plural(left, cup ? 'team place' : 'place')} left` : 'Full'}</span></span>
        <span className="mt-1 text-[0.97rem]">{cup ? <>{taka(g.prize_pool)} prize, {taka(g.entry_fee)} per team</> : <>About {taka(Math.ceil(g.per_player_cost))} each</>}</span>
      </span>
    </>
  );
  const cls = 'group flex w-full gap-5 rounded-2xl bg-night-2 p-5 text-left transition-colors hover:bg-night-3 sm:gap-7 sm:p-7';
  return link ? <Link className={cls} to={cup ? `/events?tab=tournaments&open=${g.tournament_id}` : `/events?open=${g.event_id}`}>{inner}</Link>
    : <button className={cls} onClick={onOpen}>{inner}</button>;
}
