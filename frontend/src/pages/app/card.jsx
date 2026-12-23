import { useQuery } from '@tanstack/react-query';
import { Check, Flame } from 'lucide-react';
import { motion, useMotionTemplate, useReducedMotion, useSpring } from 'motion/react';
import { Link } from 'react-router';
import { BarChart, months } from '../../components/bar-chart.jsx';
import { Mark, Problem, useTitle } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { plural, SPORTS, stamp } from '../../lib/format.js';
import { Head } from './shell.jsx';

const SPRING = { stiffness: 160, damping: 18 };

/** The card leans towards the pointer and catches the light. */
function Card({ c }) {
  const still = useReducedMotion(), rx = useSpring(0, SPRING), ry = useSpring(0, SPRING), x = useSpring(30, SPRING), y = useSpring(10, SPRING);
  const shine = useMotionTemplate`radial-gradient(circle at ${x}% ${y}%, rgb(255 255 255 / 0.32), transparent 55%)`;
  const lean = (e) => {
    if (still || e.pointerType !== 'mouse') return;
    const r = e.currentTarget.getBoundingClientRect(), px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
    ry.set((px - 0.5) * 18); rx.set((0.5 - py) * 14); x.set(px * 100); y.set(py * 100);
  };
  const rest = () => { rx.set(0); ry.set(0); x.set(30); y.set(10); };
  const facts = [['Matches', c.matches], ['Turfs', c.turfs], ['Friends', c.friends], ['Games run', c.organised], ['Cups', c.cups], ['Rating', c.rating > 0 ? Number(c.rating).toFixed(1) : '–']];
  return (
    <motion.section aria-label="Your card" className="mx-auto w-full max-w-[380px] [perspective:1100px]" initial={{ opacity: 0, y: 60, rotate: -4 }} animate={{ opacity: 1, y: 0, rotate: 0 }} transition={{ duration: 0.9, ease: [0.2, 0.9, 0.25, 1] }} onPointerMove={lean} onPointerLeave={rest}>
      <motion.div style={{ rotateX: rx, rotateY: ry }} className="mown relative overflow-hidden rounded-[28px] border-[3px] border-chalk p-6 text-white">
        <svg viewBox="0 0 300 200" className="absolute -right-16 bottom-0 w-[130%] opacity-25" fill="none" stroke="#fff" strokeWidth="2.5" aria-hidden="true"><path d="M0 100h300" /><circle cx="190" cy="100" r="56" /><circle cx="190" cy="100" r="3" fill="#fff" /></svg>
        <motion.div aria-hidden="true" style={{ background: shine }} className="absolute inset-0" />
        <div className="relative">
          <div className="flex items-start justify-between"><p className="display text-[8.5rem] leading-[0.75] text-amber"><span className="sr-only">Level </span>{c.level_number}</p><Mark className="size-10" /></div>
          <p className="title mt-5 text-3xl">{c.level}</p><h2 className="display mt-1 text-5xl wrap-anywhere">{c.name}</h2>
          <p className="mt-2">{c.sport ? `${SPORTS[c.sport]}, ` : ''}{c.home_turf ? `home ground ${c.home_turf}` : `here since ${stamp(c.since, { month: 'long', year: 'numeric' })}`}</p>
          <dl className="mt-6 grid grid-cols-3 gap-y-4 border-t-2 border-white/70 pt-5">{facts.map(([k, v]) => <div key={k} className="flex flex-col-reverse"><dt className="text-[0.95rem]">{k}</dt><dd className="num text-4xl">{v}</dd></div>)}</dl>
        </div>
      </motion.div>
    </motion.section>
  );
}

function Badge({ b, i }) {
  const got = b.have >= b.need;
  return (
    <motion.li initial={{ opacity: 0, scale: 0.8 }} whileInView={{ opacity: 1, scale: 1 }} viewport={{ once: true }} transition={{ delay: i * 0.04, duration: 0.5, ease: [0.2, 0.9, 0.25, 1] }} className="flex items-center gap-4 border-b border-line py-4">
      <span aria-hidden="true" className="grid size-16 flex-none place-items-center rounded-full" style={{ background: got ? 'var(--color-amber)' : `conic-gradient(var(--color-lit) ${(b.have / b.need) * 360}deg, var(--color-night-3) 0)` }}>
        <span className={`num grid size-13 place-items-center rounded-full text-lg ${got ? 'border-2 border-night/40 text-night' : 'bg-night'}`}>{got ? <Check className="size-6" strokeWidth={3} /> : `${b.have}/${b.need}`}</span></span>
      <div><h3 className="text-lg font-semibold">{b.name}{got && <span className="sr-only">, earned</span>}</h3><p className="text-mist">{b.how}{!got && <span className="sr-only">, {b.have} of {b.need} so far</span>}</p></div>
    </motion.li>
  );
}

function Table() {
  const { data, error, refetch } = useQuery({ queryKey: ['players', 'table'], queryFn: () => api('/players/me/table') });
  const row = (r) => <li key={r.user_id} className={`grid grid-cols-[2.5rem_1fr_auto] items-center gap-3 border-b border-line py-3 ${r.me ? 'font-semibold text-amber' : ''}`}><span className="num text-2xl">{r.place}</span><span className="min-w-0 truncate">{r.me ? 'You' : r.name}</span><span>{plural(r.matches, 'match', 'matches')}</span></li>;
  return (
    <section><h2 className="title text-3xl">Most active this month</h2>
      {error ? <Problem error={error} retry={refetch} /> : !data ? <div className="skeleton mt-4 h-64" /> : !data.top.length ? <p className="mt-3 text-mist">No one has played yet this month. Be the first on the list.</p>
        : <ol className="mt-4 border-t border-line">{data.top.map(row)}{data.me && !data.top.some((r) => r.me) && row(data.me)}</ol>}</section>
  );
}

export default function PlayerCard() {
  useTitle('Player card');
  const { data: c, error, refetch } = useQuery({ queryKey: ['me', 'card'], queryFn: () => api('/players/me/card') });
  if (!c) return <><Head title="Player card" />{error ? <Problem error={error} retry={refetch} /> : <div className="skeleton h-[34rem]" />}</>;
  const next = c.next_level, got = c.badges.filter((b) => b.have >= b.need).length;
  return (
    <>
      <Head title="Player card">Every match you play moves you up.</Head>
      <div className="grid items-center gap-10 xl:grid-cols-[380px_1fr] xl:gap-16">
        <Card c={c} />
        <div className="grid gap-10">
          <section><h2 className="title text-3xl">{next ? `${next.points - c.points} points to ${next.name}` : 'You reached the top level'}</h2>
            <div className="mt-4 h-4 overflow-hidden rounded-full bg-night-3" role="progressbar" aria-label="Progress to the next level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={next ? Math.round(((c.points - c.level_from) / (next.points - c.level_from)) * 100) : 100}><motion.div className="h-full rounded-full bg-amber" initial={{ width: 0 }} animate={{ width: `${next ? ((c.points - c.level_from) / (next.points - c.level_from)) * 100 : 100}%` }} transition={{ duration: 1.2, delay: 0.4, ease: [0.2, 0.9, 0.25, 1] }} /></div>
            <p className="mt-3 text-mist">A match gives 10 points, filling your own game 15, a tournament 20 and a turf review 5.</p></section>
          <section className="flex items-center gap-5"><Flame className={`size-14 flex-none ${c.streak ? 'fill-amber text-amber' : 'text-line'}`} aria-hidden="true" /><div><h2 className="title text-3xl">{c.streak ? `${plural(c.streak, 'week')} in a row` : 'No streak right now'}</h2><p className="text-mist">{c.best_streak > c.streak ? `Your best is ${plural(c.best_streak, 'week')}. ` : ''}{c.streak ? 'Play at least once a week to keep it going.' : 'Play this week to start one.'}</p>{!c.streak && <Link className="link mt-1 inline-block py-1" to="/turfs">Find a turf</Link>}</div></section>
        </div>
      </div>
      <section className="mt-16"><h2 className="title text-3xl">Badges, {got} of {c.badges.length}</h2><ul className="mt-3 grid gap-x-10 md:grid-cols-2">{c.badges.map((b, i) => <Badge key={b.name} b={b} i={i} />)}</ul></section>
      <div className="mt-16 grid gap-14 xl:grid-cols-2"><section><h2 className="title mb-6 text-3xl">Matches by month</h2><BarChart label="Matches each month" data={months(c.months, 'count')} /></section><div className="mt-6 xl:mt-0"><Table /></div></div>
    </>
  );
}
