// Refreshes the public data used by the GitHub Pages preview. Reads only what any visitor can see, never accounts.
// Usage: npm run snapshot -- https://address-of-a-running-site     (default: the local demo)
import fs from 'node:fs';
import path from 'node:path';

const site = (process.argv[2] ?? 'http://localhost:5173').replace(/\/$/, '');
const get = async (p) => {
  const r = await fetch(`${site}/api${p}`);
  if (!r.ok) throw new Error(`${p} answered ${r.status}`);
  return r.json();
};
const day = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
const later = new Date(Date.parse(`${day}T00:00:00Z`) + 3 * 86_400_000).toISOString().slice(0, 10);   // a day with no slot in the past
const each = (list, f) => Promise.all(list.map(f));
const [turfs, events, tournaments, blogs] = await each(['/turfs', '/events', '/tournaments', '/blogs'], get);
const slim = ({ slot_id, start_time, end_time, price, usual_price, tag }) => ({ slot_id, start_time, end_time, price, usual_price, tag });
const data = {
  day, events, tournaments, blogs: await each(blogs, async (b) => ({ ...b, content: (await get(`/blogs/${b.blog_id}`)).content })),
  turfs: await each(turfs, async (t) => ({ ...(await get(`/turfs/${t.turf_id}`)), slots: (await get(`/turfs/${t.turf_id}/slots?day=${later}`)).slots.map(slim) })),
};
if (/@|password|phone/i.test(JSON.stringify([data.turfs, events, tournaments]))) throw new Error('That looks like contact details. Nothing was saved.');
fs.writeFileSync(path.resolve(import.meta.dirname, '../src/preview/data.json'), `${JSON.stringify(data, null, 1)}\n`);
console.log(`Saved ${turfs.length} turfs, ${events.length} games, ${tournaments.length} tournaments and ${blogs.length} articles.`);
