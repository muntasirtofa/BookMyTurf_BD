import Lenis from 'lenis';
import { Menu, WifiOff, X } from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigationType } from 'react-router';
import { loading } from '../lib/ahead.js';
import { PREVIEW } from '../lib/api.js';
import { homeFor, useUser } from '../lib/auth.js';
import { Bell } from './bell.jsx';
import { ThemeSwitch } from './theme-switch.jsx';
import { Mark } from './ui.jsx';

const Assistant = lazy(() => import('./assistant.jsx'));
const LINKS = [['/turfs', 'Turfs'], ['/events', 'Events'], ['/services', 'Services'], ['/blog', 'Blog'], ['/about', 'About'], ['/contact', 'Contact']];

function AccountButton({ onClick, className = '' }) {
  const { user, loading } = useUser();
  if (loading) return <span className="w-24" />;
  return user ? <Link to={homeFor(user)} onClick={onClick} className={`btn btn-line btn-small ${className}`}>{user.name.split(' ')[0]}</Link>
    : <Link to="/login" onClick={onClick} className={`btn btn-line btn-small ${className}`}>Log in</Link>;
}

function Header() {
  const [open, setOpen] = useState(false);
  const [solid, setSolid] = useState(false);
  const { pathname } = useLocation();
  const { user } = useUser(), books = !user || user.role === 'player';
  const button = useRef(null);
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    const f = () => setSolid(scrollY > 40);
    f(); addEventListener('scroll', f, { passive: true });
    return () => removeEventListener('scroll', f);
  }, []);
  useEffect(() => {
    if (!open) return;
    document.documentElement.style.overflow = 'hidden';
    const key = (e) => { if (e.key === 'Escape') { setOpen(false); button.current?.focus(); } };
    addEventListener('keydown', key);
    return () => { document.documentElement.style.overflow = ''; removeEventListener('keydown', key); };
  }, [open]);
  return (
    <header className={`fixed inset-x-0 top-0 z-40 transition-colors duration-300 ${solid || open ? 'bg-night' : ''}`}>
      <div className="wrap flex h-18 items-center justify-between gap-2 sm:gap-6">
        <Link to="/" className="flex min-h-11 items-center gap-2.5" aria-label="BookMyTurf BD, home"><Mark /><span className="title pt-1 text-2xl whitespace-nowrap max-[359px]:text-xl">BookMyTurf <span className="text-gold">BD</span></span></Link>
        <nav aria-label="Main" className="hidden items-center gap-7 lg:flex">
          {LINKS.map(([to, label]) => (
            <NavLink key={to} to={to} className={({ isActive }) => `relative py-2 font-medium transition-colors hover:text-chalk ${isActive ? 'text-chalk after:absolute after:inset-x-0 after:bottom-0.5 after:h-0.5 after:bg-amber' : 'text-chalk/80'}`}>{label}</NavLink>
          ))}
          {!user && <Link to="/signup?as=owner" className="hidden py-2 font-medium text-gold hover:text-chalk xl:block">List your turf</Link>}
        </nav>
        <div className="flex items-center sm:gap-2">
          <Bell /><AccountButton className="hidden sm:inline-flex" />
          {books && <Link to="/turfs" className="btn btn-main btn-small hidden whitespace-nowrap sm:inline-flex">Book now</Link>}
          <ThemeSwitch className="lg:-mr-3" />
          <button ref={button} className="-mr-2 grid size-12 max-[359px]:size-10 place-items-center rounded-full lg:hidden" aria-expanded={open} aria-controls="menu" aria-label={open ? 'Close menu' : 'Open menu'} onClick={() => setOpen(!open)}>{open ? <X /> : <Menu />}</button>
        </div>
      </div>
      {open && (
        <nav id="menu" aria-label="Mobile" data-lenis-prevent className="wrap flex h-[calc(100dvh-4.5rem)] flex-col overflow-y-auto pb-8 lg:hidden">
          {LINKS.map(([to, label]) => <NavLink key={to} to={to} className="display border-b border-line/60 pt-4 pb-2 text-5xl aria-[current=page]:text-gold">{label}</NavLink>)}
          {!user && <Link to="/signup?as=owner" className="flex min-h-14 items-center text-lg font-semibold text-gold">Own a turf? List it here</Link>}
          <div className="mt-auto grid grid-cols-2 gap-3 pt-8"><AccountButton onClick={() => setOpen(false)} />{books && <Link to="/turfs" className="btn btn-main btn-small">Book now</Link>}</div>
        </nav>
      )}
    </header>
  );
}

function Footer() {
  return (
    <footer className="border-t border-line/60 bg-night">
      <div className="wrap grid gap-10 py-14 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1.4fr]">
        <div><div className="flex items-center gap-2.5"><Mark /><span className="title pt-1 text-2xl">BookMyTurf BD</span></div><p className="mt-3 text-mist">Your game, your turf, your time.</p>{PREVIEW && <p className="mt-3 max-w-xs text-mist">This is a preview with sample data. Accounts and booking open when the site launches.</p>}</div>
        <nav aria-label="Play" className="grid content-start gap-2"><h2 className="font-semibold">Play</h2>
          {[['/turfs', 'Find a turf'], ['/events', 'Open games'], ['/events?tab=tournaments', 'Tournaments']].map(([to, l]) => <Link key={to} to={to} className="flex min-h-11 items-center text-mist hover:text-chalk">{l}</Link>)}</nav>
        <nav aria-label="Company" className="grid content-start gap-2"><h2 className="font-semibold">BookMyTurf</h2>
          {[['/about', 'About'], ['/signup?as=owner', 'List your turf'], ['/contact', 'Contact']].map(([to, l]) => <Link key={to} to={to} className="flex min-h-11 items-center text-mist hover:text-chalk">{l}</Link>)}</nav>
        <div className="grid content-start gap-2 text-mist"><h2 className="font-semibold text-chalk">Visit or call</h2><p>1st Floor, Tech Park, Gulshan, Dhaka</p><a href="tel:+8801300683080" className="flex min-h-11 items-center hover:text-chalk">+880 1300 683080</a></div>
      </div>
    </footer>
  );
}

/** A thin line at the top while the next page is on its way. Quick pages never show it. */
function Progress() {
  const on = useSyncExternalStore(loading.subscribe, loading.get);
  return on && <div className="progress" role="progressbar" aria-label="Loading page" />;
}

const net = (f) => { addEventListener('online', f); addEventListener('offline', f); return () => { removeEventListener('online', f); removeEventListener('offline', f); }; };
function Offline() {
  const online = useSyncExternalStore(net, () => navigator.onLine);
  return <div role="status" className="pointer-events-none fixed inset-x-4 bottom-24 z-50 flex justify-center lg:bottom-6">{!online && <p className="flex items-center gap-2.5 rounded-full bg-chalk px-5 py-3 font-semibold text-night shadow-[0_10px_40px_rgb(0_0_0/.5)]"><WifiOff className="size-5 flex-none" aria-hidden="true" />You are offline. This page updates when you are back.</p>}</div>;
}

export function Layout() {
  const { pathname } = useLocation();
  const type = useNavigationType();
  const still = useReducedMotion();
  const lenis = useRef(null);
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (still) return;
    lenis.current = new Lenis({ autoRaf: true, lerp: 0.12, anchors: true });
    return () => { lenis.current.destroy(); lenis.current = null; };
  }, [still]);
  useEffect(() => { const t = setTimeout(() => setLate(true), 2500); return () => clearTimeout(t); }, []);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (type !== 'POP') { scrollTo({ top: 0, behavior: 'instant' }); lenis.current?.scrollTo(0, { immediate: true, force: true }); }
    document.getElementById('content')?.focus({ preventScroll: true });
  }, [pathname]);
  const quiet = /^\/(login|signup|forgot|checkout|payment)/.test(pathname), app = /^\/(app|owner|admin)(\/|$)/.test(pathname);
  return (
    <>
      <a href="#content" className="btn btn-main fixed top-3 left-3 z-50 -translate-y-24 focus:translate-y-0">Skip to content</a>
      <Progress /><Header />
      <main id="content" tabIndex={-1} className="min-h-dvh outline-none"><Suspense fallback={<div className="min-h-dvh" />}><Outlet /></Suspense></main>
      {!quiet && !app && <Footer />}
      <Offline />
      {late && !quiet && !/^\/(app\/chat|owner|admin)/.test(pathname) && <div className={/^\/(turfs\/\d|app)/.test(pathname) ? 'max-lg:hidden' : ''}><Suspense><Assistant /></Suspense></div>}
    </>
  );
}
