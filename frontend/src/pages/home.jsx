import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { motion, useReducedMotion, useScroll, useTransform } from 'motion/react';
import { useRef } from 'react';
import { Link } from 'react-router';
import { GameCard } from '../components/game-card.jsx';
import { TurfCard } from '../components/turf-card.jsx';
import { Reveal, useTitle } from '../components/ui.jsx';
import { pic } from '../lib/pictures.js';
import { api } from '../lib/api.js';
import { plural, SPORTS } from '../lib/format.js';
import { Stage } from '../scene/stage.jsx';

const STEPS = [
  { at: [0.2, 0.27, 0.37, 0.42], title: 'Search nearby turf', text: 'Find the best football or cricket turf in your preferred area in Dhaka.', side: 'left' },
  { at: [0.46, 0.53, 0.62, 0.67], title: 'Select a time slot', text: 'See real-time availability and pick a slot that works for your team.', side: 'right' },
  { at: [0.79, 0.86], title: 'Book instantly', text: 'Pay a small advance online to hold your slot. The rest is paid at the venue.', side: 'left' },
];
const KICK = [0.2, 0.9, 0.25, 1];

function Step({ step, n, progress }) {
  const opacity = useTransform(progress, step.at, [0, 1, 1, 0].slice(0, step.at.length));
  const y = useTransform(progress, step.at, [60, 0, 0, -60].slice(0, step.at.length));
  const visibility = useTransform(opacity, (o) => (o < 0.01 ? 'hidden' : 'visible'));
  const shade = `radial-gradient(60% 75% at ${step.side === 'left' ? '12%' : '88%'} 55%, rgb(var(--veil) / 0.82), transparent)`;
  return (
    <motion.li style={{ opacity, visibility }} className="absolute inset-0"><div className="absolute inset-0 max-sm:bg-[linear-gradient(to_top,rgb(var(--veil)/.92)_20%,transparent_65%)] sm:[background:var(--shade)]" style={{ '--shade': shade }} />
    <motion.div style={{ y }} className={`wrap absolute inset-x-0 bottom-[9svh] flex sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2 ${step.side === 'right' ? 'sm:justify-end' : ''}`}>
      <div className="flex max-w-md gap-5">
        <span className="num text-[clamp(5rem,12vw,9rem)] short:text-[5rem] leading-[0.8] text-gold" aria-hidden="true">{n}</span>
        <div><h3 className="display text-[clamp(2.5rem,5vw,4rem)]">{step.title}</h3><p className="mt-3 text-lg text-chalk/90">{step.text}</p>
          {n === 3 && <Link to="/turfs" className="btn btn-main mt-5">Find a turf<ArrowRight className="go size-5" /></Link>}</div>
      </div>
    </motion.div></motion.li>
  );
}

function HeroCopy() {
  return (
    <><div className="absolute inset-0 bg-[linear-gradient(to_bottom,rgb(var(--veil)/.8),transparent_30%),linear-gradient(100deg,rgb(var(--veil)/.8)_5%,transparent_55%)]" />
    <div className="wrap relative flex h-full flex-col justify-start pt-[16svh] sm:justify-center sm:pt-0 short:justify-center short:pt-16">
      <h1 className="display text-[min(clamp(3.9rem,10.5vw,9.5rem),19svh)] short:text-[13svh]" aria-label="Book your game, anytime in Dhaka">
        {['Book your', 'game, anytime', 'in Dhaka'].map((line, i) => (
          <span key={line} aria-hidden="true" className="-mb-[0.22em] block overflow-hidden pt-[0.08em] pb-[0.14em] last:mb-0">
            <motion.span className="block" initial={{ y: '110%' }} animate={{ y: 0 }} transition={{ duration: 1, delay: 0.1 + i * 0.1, ease: KICK }}>{line}</motion.span>
          </span>
        ))}
      </h1>
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.6, duration: 0.8 }}>
        <p className="mt-6 max-w-md text-lg text-chalk/90 short:mt-2 short:max-w-none short:text-base">Find and reserve football and cricket turfs near you. No calls, no waiting, just play.</p>
        <div className="mt-7 flex flex-wrap gap-3 short:mt-4"><Link to="/turfs" className="btn btn-main">Book a turf<ArrowRight className="go size-5" /></Link><Link to="/events" className="btn btn-line">Join an open game</Link></div>
      </motion.div>
    </div></>
  );
}

function Opening() {
  const track = useRef(null);
  const still = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: track, offset: ['start start', 'end end'] });
  const opacity = useTransform(scrollYProgress, [0.05, 0.15], [1, 0]);
  const y = useTransform(scrollYProgress, [0.05, 0.15], [0, -90]);
  const visibility = useTransform(opacity, (o) => (o < 0.01 ? 'hidden' : 'visible'));
  if (still) return (
    <>
      <section ref={track} className="relative h-svh"><Stage track={track} /><HeroCopy /></section>
      <section className="wrap py-20"><h2 className="display text-5xl">How it works</h2>
        <ol className="mt-10 grid gap-10 md:grid-cols-3">{STEPS.map((s, i) => <li key={s.title}><span className="num text-7xl text-gold">{i + 1}</span><h3 className="title mt-2 text-3xl">{s.title}</h3><p className="mt-2 text-mist">{s.text}</p></li>)}</ol></section>
    </>
  );
  return (
    <section ref={track} className="relative h-[520vh]">
      <div className="sticky top-0 h-svh overflow-hidden">
        <Stage track={track} />
        <motion.div style={{ opacity, y, visibility }} className="absolute inset-0"><HeroCopy /></motion.div>
        <h2 className="sr-only">How it works</h2>
        <ol>{STEPS.map((s, i) => <Step key={s.title} step={s} n={i + 1} progress={scrollYProgress} />)}</ol>
      </div>
    </section>
  );
}

function Featured({ turfs }) {
  const rail = useRef(null);
  const move = (d) => rail.current.scrollBy({ left: d * rail.current.clientWidth * 0.7, behavior: 'smooth' });
  if (!turfs?.length) return null;
  return (
    <section className="py-24 sm:py-32">
      <div className="wrap flex items-end justify-between gap-6">
        <h2 className="display text-[clamp(3rem,7vw,5.5rem)]">Pick your pitch</h2>
        <div className="hidden gap-2 sm:flex">
          <button className="btn btn-line !px-3.5" onClick={() => move(-1)} aria-label="Previous turfs"><ArrowLeft className="size-5" /></button>
          <button className="btn btn-line !px-3.5" onClick={() => move(1)} aria-label="More turfs"><ArrowRight className="size-5" /></button>
        </div>
      </div>
      <Reveal>
        <div ref={rail} className="rail mt-10 scroll-px-[max(1.25rem,4vw)] px-[max(1.25rem,4vw)] pb-2 min-[1430px]:scroll-px-[calc((100vw-1320px)/2+4vw)] min-[1430px]:px-[calc((100vw-1320px)/2+4vw)]">
          {turfs.slice(0, 7).map((t) => <TurfCard key={t.turf_id} turf={t} tall className="w-[min(78vw,340px)]" />)}
          <Link to="/turfs" className="group mown grid aspect-[4/5] w-[min(78vw,340px)] content-end self-start rounded-2xl p-7"><span className="display text-5xl">All {turfs.length} turfs</span><span className="mt-3 flex items-center gap-2 font-semibold">Search by area and price<ArrowRight className="size-5 transition-transform group-hover:translate-x-1" /></span></Link>
        </div>
      </Reveal>
    </section>
  );
}

function Sports({ turfs }) {
  return (
    <section className="bg-chalk py-24 text-night sm:py-32">
      <div className="wrap">
        <h2 className="title text-3xl">What are you playing?</h2>
        <ul className="mt-6 border-t-2 border-night">
          {Object.entries(SPORTS).map(([key, name]) => {
            const n = turfs?.filter((t) => t.sports.includes(key)).length;
            return (
              <li key={key} className="border-b-2 border-night">
                <Link to={`/turfs?sport=${key}`} className="sport-row flex items-center justify-between gap-4 overflow-hidden pt-[0.35em] pb-1 text-[clamp(3.1rem,11vw,9.5rem)]">
                  <span className="display word whitespace-nowrap">{name}</span>
                  <span className="flex flex-none items-center gap-3 text-base font-semibold sm:text-lg">{n != null && <span className="hidden sm:inline">{plural(n, 'turf')}</span>}<ArrowRight className="size-6 sm:size-8" aria-hidden="true" /></span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

function Games() {
  const { data: events } = useQuery({ queryKey: ['events'], queryFn: () => api('/events') });
  const { data: cups } = useQuery({ queryKey: ['tournaments'], queryFn: () => api('/tournaments') });
  const items = [...(events ?? []).filter((e) => e.status === 'open' && !e.is_full).slice(0, 2).map((e) => ['event', e]), ...(cups ?? []).filter((t) => t.is_open).slice(0, 2).map((t) => ['tournament', t])];
  if (!items.length) return null;
  return (
    <section className="wrap py-24 sm:py-32">
      <div className="grid gap-x-16 gap-y-10 lg:grid-cols-[1fr_1.7fr]">
        <div className="lg:sticky lg:top-32 lg:self-start"><h2 className="display text-[clamp(3rem,7vw,5.5rem)]">Short of players?</h2>
          <p className="mt-5 max-w-sm text-lg text-mist">Join a game that still needs people, or bring your whole team to a tournament.</p><Link to="/events" className="btn btn-line mt-7">See all games<ArrowRight className="go size-5" /></Link></div>
        <Reveal className="grid gap-4">{items.map(([kind, g]) => <GameCard key={`${kind}${g.event_id ?? g.tournament_id}`} kind={kind} game={g} link />)}</Reveal>
      </div>
    </section>
  );
}

const SERVICES = [
  ['Turf booking', 'Book premium 5v5, 7v7 or box cricket turf across Dhaka, with free slots shown live.', '/turfs', 'Browse turfs'],
  ['Membership plans', 'Regular player? Monthly plans with discounted rates and guaranteed slots are coming soon.', '/services', 'View plans'],
  ['Event booking', 'Organising a tournament or a corporate sports day? Talk to us and we will help you plan it.', '/contact', 'Contact us'],
];
function Services() {
  return (
    <section className="mown py-24 sm:py-32">
      <div className="wrap"><h2 className="display max-w-3xl text-[clamp(3rem,7vw,5.5rem)]">Everything you need to keep playing</h2>
        <div className="mt-14 grid gap-12 md:grid-cols-3 md:gap-0 md:divide-x-2 md:divide-white/80">
          {SERVICES.map(([title, text, to, cta]) => <div key={title} className="flex flex-col items-start md:px-8 md:first:pl-0 md:last:pr-0"><h3 className="title text-3xl">{title}</h3><p className="mt-3 mb-6 flex-1">{text}</p><Link to={to} className="btn btn-line btn-small">{cta}</Link></div>)}
        </div></div>
    </section>
  );
}

const QUOTES = [
  ['BookMyTurf BD is a lifesaver. Used to call 5 different places to find a slot. Now it takes 30 seconds online.', 'Sazidul Alam', 'Weekend footballer'],
  ['Booked a turf for our office cricket tournament. The process was incredibly smooth and the facility was top-notch.', 'Abdul Baten', 'Corporate organiser'],
  ['The student discounts and membership plans make it super affordable for our group to play every week.', 'Mohammad Rabbani', 'College student'],
];
function Quotes() {
  const [lead, ...rest] = QUOTES;
  const by = ([, name, role]) => <figcaption className="mt-5"><span className="font-semibold">{name}</span><span className="text-mist">, {role}</span></figcaption>;
  return (
    <section className="wrap py-24 sm:py-32">
      <h2 className="title text-3xl">What players say</h2>
      <div className="mt-8 grid gap-x-16 gap-y-14 lg:grid-cols-[1.5fr_1fr]">
        <figure><blockquote className="title text-[clamp(2.1rem,4.6vw,3.9rem)] leading-[1.08]">“{lead[0]}”</blockquote>{by(lead)}</figure>
        <div className="grid content-start gap-10">{rest.map((q) => <figure key={q[1]} className="border-t border-line pt-6"><blockquote className="text-lg">“{q[0]}”</blockquote>{by(q)}</figure>)}</div>
      </div>
    </section>
  );
}

function Closing() {
  const ref = useRef(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start end', 'end start'] });
  const y = useTransform(scrollYProgress, [0, 1], ['-12%', '12%']);
  return (
    <section ref={ref} className="night relative grid min-h-[92svh] place-items-center overflow-hidden text-center">
      <motion.img {...pic('/img/chalk-line.webp', '100vw')} alt="" loading="lazy" style={{ y }} className="absolute inset-x-0 -top-[14%] h-[128%] w-full max-w-none object-cover" />
      <div className="absolute inset-0 bg-night/55" />
      <div className="wrap relative py-24">
        <p lang="bn" style={{ fontFamily: "Chalo, 'Anek Bangla Variable', sans-serif", letterSpacing: 0 }} className="display text-[clamp(5rem,18vw,16rem)] leading-[1.05] text-white">চলো খেলি</p>
        <p className="mx-auto mt-2 max-w-md text-xl text-white">Let's play. Reserve your turf now and get the team together.</p>
        <Link to="/turfs" className="btn btn-main mt-8">Reserve your turf<ArrowRight className="go size-5" /></Link>
      </div>
    </section>
  );
}

export default function Home() {
  useTitle();
  const { data: turfs } = useQuery({ queryKey: ['turfs', { q: '', sport: '', sort: 'rating_desc' }], queryFn: () => api('/turfs?sort=rating_desc') });
  return <><Opening /><Featured turfs={turfs} /><Sports turfs={turfs} /><Games /><Services /><Quotes /><Closing /></>;
}
