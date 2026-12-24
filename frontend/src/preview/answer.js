// Stands in for the server on GitHub Pages: answers the public pages from data.json and politely refuses the rest.
import { ApiError } from '../lib/api.js';
import { addDays, today } from '../lib/format.js';
import data from './data.json';

/** Sample games move forward in whole weeks, so they stay ahead of today and on the same weekday. */
const weeks = Math.max(0, Math.floor((Date.parse(today()) - Date.parse(data.day)) / 604_800_000)) * 7;
const move = (g) => ({ ...g, play_date: addDays(g.play_date, weeks), ...(g.reg_deadline && { reg_deadline: addDays(g.reg_deadline, weeks) }) });
const lists = { events: data.events.map(move), tournaments: data.tournaments.map(move), blogs: data.blogs, turfs: data.turfs };
const KEYS = { events: 'event_id', tournaments: 'tournament_id', blogs: 'blog_id', turfs: 'turf_id' };
const SORTS = { price_asc: (a, b) => a.price_per_hour - b.price_per_hour, price_desc: (a, b) => b.price_per_hour - a.price_per_hour, rating_desc: (a, b) => b.avg_rating - a.avg_rating, rating_asc: (a, b) => a.avg_rating - b.avg_rating };
const started = (day, time) => new Date(`${day}T${time}+06:00`) <= new Date();
const has = (text, q) => text.toLowerCase().includes(q);

export function answer(path, method) {
  const url = new URL(path, 'http://preview'), [, kind, id, part] = url.pathname.split('/'), ask = url.searchParams, q = (ask.get('q') ?? '').trim().toLowerCase();
  if (method !== 'GET') throw new ApiError(503, 'This is a preview. Accounts and bookings open when the site launches.');
  if (path === '/me/session') return { user: null };
  if (!lists[kind]) throw new ApiError(401, 'Accounts open when the site launches.');
  if (id) {
    const one = lists[kind].find((x) => String(x[KEYS[kind]]) === id);
    if (!one) throw new ApiError(404, 'Not found.');
    if (part !== 'slots') return one;
    const day = ask.get('day');
    return { day, bookable: true, slots: one.slots.map((s) => ({ ...s, status: started(day, s.start_time) ? 'past' : 'available' })) };
  }
  if (kind === 'blogs') return data.blogs.filter((b) => (has(b.title, q) || has(b.content, q)) && (!ask.get('category') || b.category === ask.get('category')));
  if (kind !== 'turfs') return lists[kind];
  const found = data.turfs.filter((t) => (has(t.name, q) || has(t.location, q)) && (!ask.get('sport') || t.sports.includes(ask.get('sport')))).sort(SORTS[ask.get('sort')] ?? (() => 0));
  if (!ask.get('day')) return found;
  const time = `${ask.get('hour').padStart(2, '0')}:00:00`, day = ask.get('day');
  return started(day, time) ? [] : found.flatMap((t) => { const s = t.slots.find((x) => x.start_time === time); return s ? [{ ...t, slot: { ...s, day } }] : []; });
}
