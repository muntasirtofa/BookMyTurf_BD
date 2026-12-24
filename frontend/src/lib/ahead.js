// Gets the next page ready while a finger or the mouse is still on the link.
import { lazy } from 'react';
import { api } from './api.js';
import { today } from './format.js';

let busy = 0;
const watchers = new Set();
const change = (n) => { busy += n; watchers.forEach((f) => f()); };
export const loading = { subscribe: (f) => { watchers.add(f); return () => watchers.delete(f); }, get: () => busy > 0 };

const loaders = [];
/** A page in its own file. `at` is the start of the addresses it serves. */
export function page(at, load, name = 'default') {
  loaders.push([at, load]);
  return lazy(() => { change(1); return load().then((m) => ({ default: m[name] })).finally(() => change(-1)); });
}

export const warm = (path) => { for (const [at, load] of loaders) if (at instanceof RegExp ? at.test(path) : path === at) load().catch(() => {}); };
export const saving = () => navigator.connection?.saveData === true;

/** Asks for a turf and its free slots together, instead of one after the other. */
export function turfAhead(qc, id, date = today()) {
  const user = qc.getQueryData(['session']);
  if (user === undefined || !/^\d{1,9}$/.test(id)) return;
  qc.prefetchQuery({ queryKey: ['turf', id, user?.user_id ?? 0], queryFn: () => api(`/turfs/${id}`) });
  slotsAhead(qc, id, date);
}
export const slotsAhead = (qc, id, date) => qc.prefetchQuery({ queryKey: ['slots', Number(id), date], queryFn: () => api(`/turfs/${id}/slots?day=${date}`), staleTime: 5000 });

export function watchLinks(qc) {
  let timer;
  const go = (e) => {
    const a = e.target.closest?.('a[href^="/"]');
    if (!a) return;
    clearTimeout(timer);
    timer = setTimeout(() => {   // passing over a link is not enough
      const url = new URL(a.href);
      url.pathname = url.pathname.replace(import.meta.env.BASE_URL, '/');
      warm(url.pathname);
      const turf = url.pathname.match(/^\/turfs\/(\d+)$/);
      if (turf && !saving()) turfAhead(qc, turf[1], url.searchParams.get('day') ?? undefined);
    }, e.type === 'pointerover' ? 70 : 0);
  };
  const leave = () => clearTimeout(timer);
  const on = [['pointerover', go], ['pointerdown', go], ['focusin', go], ['pointerout', leave]];
  for (const [type, f] of on) document.addEventListener(type, f, { passive: true });
  return () => { leave(); for (const [type, f] of on) document.removeEventListener(type, f); };
}
