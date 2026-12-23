// Dark and light mode. The choice is kept on this device; index.html applies it before the first paint.
import { useSyncExternalStore } from 'react';

const KEY = 'bmt-theme', PAGE = { dark: '#07100b', light: '#f6f9f4' };
const root = document.documentElement, subs = new Set();
let shown = root.dataset.theme === 'light' ? 'light' : 'dark', wanted = shown, running = false;

export const theme = { get: () => shown, busy: () => running, subscribe: (f) => { subs.add(f); return () => subs.delete(f); } };
/** The mode the page is in, and the one it is heading for while the liquid spreads. */
export const useTheme = () => useSyncExternalStore(theme.subscribe, theme.get);
export const useWanted = () => useSyncExternalStore(theme.subscribe, () => wanted);
const tell = () => subs.forEach((f) => f());

function paint(mode) {
  if (mode === shown) return;
  root.classList.add('swapping');
  shown = mode;
  root.dataset.theme = mode;
  document.querySelector('meta[name=theme-color]').content = PAGE[mode];
  tell();
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('swapping')));
}

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const load = () => import('./venom.js');
/** Gets the liquid ready, so the first press starts at once. */
export const prepare = () => { if (!still()) load().then((v) => v.warm()).catch(() => {}); };

export async function setTheme(mode) {
  wanted = mode;
  try { localStorage.setItem(KEY, mode); } catch { /* private window */ }
  tell();
  if (running) return;   // pressed again halfway: the next wave follows this one
  running = true;
  try {
    while (wanted !== shown) {
      const next = wanted;
      if (!still() && !document.hidden) await load().then((v) => v.spread(PAGE[next], next === 'dark', () => paint(next))).catch(() => {});
      paint(next);   // no 3D graphics, or something went wrong: just switch
    }
  } finally { running = false; tell(); }
}

// Another tab changed it
addEventListener('storage', (e) => { if (e.key === KEY && !running && (e.newValue === 'light' || e.newValue === 'dark')) { wanted = e.newValue; paint(wanted); } });
