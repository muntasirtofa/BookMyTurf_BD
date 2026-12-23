const DHAKA = 'Asia/Dhaka';
export const taka = (n) => `৳${Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

/** "18:00:00" becomes "6 PM" */
export function hour(t) {
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h % 24 < 12 ? 'AM' : 'PM'}`;
}
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: DHAKA });
export function addDays(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
/** Formats a plain date without shifting it between time zones. */
export const day = (iso, opts = { weekday: 'short', day: 'numeric', month: 'short' }) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { ...opts, timeZone: 'UTC' });
export const stamp = (iso, opts = { day: 'numeric', month: 'short', year: 'numeric' }) =>
  new Date(iso).toLocaleDateString('en-GB', { ...opts, timeZone: DHAKA });
/** "5 min ago" for recent things, then a plain date. */
export function ago(iso) {
  const min = Math.round((Date.now() - new Date(iso)) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  if (min < 1440) return `${Math.floor(min / 60)} h ago`;
  return stamp(iso, { day: 'numeric', month: 'short' });
}
export const clock = (iso) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: DHAKA });
/** "Today", "Tomorrow" or "In 5 days" */
export function until(iso) {
  const n = Math.round((new Date(iso) - new Date(today())) / 86_400_000);
  return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : `In ${n} days`;
}
export const GAME_TYPES = { solo: 'Solo', group: 'Group', corporate: 'Corporate', tournament: 'Tournament', other: 'Other' };
export const SPORTS = { football: 'Football', cricket: 'Cricket', 'box-cricket': 'Box cricket', tennis: 'Tennis', badminton: 'Badminton' };
export const CATEGORIES = { training: 'Training', gear: 'Gear', events: 'Events', health: 'Health', strategy: 'Strategy', reviews: 'Reviews', 'local-guide': 'Local guide' };
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
