import { useMutation } from '@tanstack/react-query';
import { ChevronLeft, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Confirm } from '../../components/dialogs.jsx';
import { TurfPicture } from '../../components/turf-picture.jsx';
import { Empty, Field, Problem, Rating, unplaced, useTitle } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { hour, plural, SPORTS, taka } from '../../lib/format.js';
import { Head } from '../app/shell.jsx';
import { useOwner, useRefresh } from './shell.jsx';

const at = (h) => hour(`${h}:00`);
const PRESETS = [['Morning to midnight', 6, 24], ['Afternoon and evening', 15, 24], ['All day and night', 0, 24]];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d, i) => [i, d]);
const BLANK = { peak_price: '', peak_from: 18, peak_to: 22, peak_days: [], last_minute_off: 0, name: '', location: '', price_per_hour: '', description: '', sports: ['football'], hours: Array.from({ length: 18 }, (_, i) => i + 6), images: [''] };
const toggle = (list, v) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

/** Chips that can be switched on and off. */
export function Choices({ legend, options, value, onChange, error, className = 'flex flex-wrap gap-2' }) {
  return <fieldset><legend className="mb-2 font-semibold">{legend}</legend><div className={className}>{options.map(([k, name]) => <button type="button" key={k} className="chip justify-center" aria-pressed={value.includes(k)} onClick={() => onChange(toggle(value, k))}>{name}</button>)}</div>{error && <p className="mt-1.5 text-[0.95rem] text-bad">{error}</p>}</fieldset>;
}

function Form({ turf, done }) {
  const [f, setF] = useState(turf ? { ...Object.fromEntries(Object.keys(BLANK).map((k) => [k, turf[k] ?? ''])), price_per_hour: String(Number(turf.price_per_hour)), peak_price: turf.peak_price ? String(Number(turf.peak_price)) : '', peak_from: turf.peak_from ?? 18, peak_to: turf.peak_to ?? 22, images: turf.images.length ? turf.images : [''] } : BLANK);
  const refresh = useRefresh();
  const [busy, setBusy] = useState(!!turf?.peak_price);
  const links = f.images.map((u) => u.trim()).filter(Boolean);
  const save = useMutation({ mutationFn: () => api(turf ? `/owner/turfs/${turf.turf_id}` : '/owner/turfs', { method: turf ? 'PUT' : 'POST', body: { ...f, images: links, ...(busy ? {} : { peak_price: null, peak_from: null, peak_to: null, peak_days: [] }) } }), onSuccess: () => { refresh(); done(); } });
  const errors = save.error?.fields ?? {};
  const set = (more) => { save.reset(); setF((o) => ({ ...o, ...more })); };
  const bind = (k) => ({ value: f[k], error: errors[k], onChange: (e) => set({ [k]: e.target.value }) });
  const ready = f.sports.length > 0 && f.hours.length > 0 && (!busy || (f.peak_days.length > 0 && Number(f.peak_price) > Number(f.price_per_hour) && f.peak_from < f.peak_to));
  return (
    <form className="grid max-w-3xl gap-6" onSubmit={(e) => { e.preventDefault(); if (ready) save.mutate(); }}>
      <div className="grid gap-5 sm:grid-cols-[2fr_1fr]"><Field label="Name" required minLength={2} maxLength={150} {...bind('name')} /><Field label="Price per hour (৳)" type="number" inputMode="numeric" min={1} max={1000000} step="any" required {...bind('price_per_hour')} /></div>
      <Field label="Full address" required minLength={2} maxLength={255} placeholder="Road, area, Dhaka 1212" {...bind('location')} />
      <Choices legend="Sports" options={Object.entries(SPORTS)} value={f.sports} onChange={(sports) => set({ sports })} error={!f.sports.length && 'Choose at least one sport.'} />
      <div><Choices legend="Open slots, one hour each" className="grid grid-cols-3 gap-2 sm:grid-cols-6" options={BLANK.hours.concat([0, 1, 2, 3, 4, 5]).map((h) => [h, at(h)])} value={f.hours} onChange={(hours) => set({ hours })} error={!f.hours.length && 'Choose at least one slot.'} />
        <div className="mt-3 flex flex-wrap gap-x-5 text-mist">{PRESETS.map(([n, a, b]) => <button type="button" key={n} className="link py-2" onClick={() => set({ hours: Array.from({ length: b - a }, (_, i) => a + i) })}>{n}</button>)}</div>
        {turf && <p className="mt-1 text-[0.95rem] text-mist">Closing a slot stops new bookings. Bookings already made for it stay.</p>}</div>
      <section className="grid gap-5 rounded-3xl bg-night-2 p-5 sm:p-7"><div><h2 className="title text-2xl">Smart prices</h2><p className="mt-1 text-mist">Earn more when everyone wants to play, and fill the slots nobody took.</p></div>
        <label className="flex min-h-11 cursor-pointer items-center gap-3 font-semibold"><input type="checkbox" className="size-5 accent-amber" checked={busy} onChange={() => { save.reset(); setBusy(!busy); if (!busy && !f.peak_days.length) set({ peak_days: [4, 5, 6] }); }} />Charge more in busy hours</label>
        {busy && <><div className="grid gap-5 sm:grid-cols-3"><Field label="Busy price (৳)" type="number" inputMode="numeric" min={1} max={1000000} step="any" required {...bind('peak_price')} error={errors.peak_price ?? (f.peak_price !== '' && Number(f.peak_price) <= Number(f.price_per_hour) ? 'Must be higher than the normal price.' : undefined)} />
          <Field label="From" as="select" {...bind('peak_from')} onChange={(e) => set({ peak_from: Number(e.target.value), peak_to: Math.max(f.peak_to, Number(e.target.value) + 1) })}>{Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{at(h)}</option>)}</Field>
          <Field label="Until" as="select" {...bind('peak_to')} onChange={(e) => set({ peak_to: Number(e.target.value) })}>{Array.from({ length: 24 - f.peak_from }, (_, i) => f.peak_from + i + 1).map((h) => <option key={h} value={h}>{h === 24 ? 'Midnight' : at(h)}</option>)}</Field></div>
          <Choices legend="Busy days" options={DAYS} value={f.peak_days} onChange={(peak_days) => set({ peak_days })} error={!f.peak_days.length && 'Choose at least one day.'} /></>}
        <Field label="Last-minute discount" as="select" value={f.last_minute_off} onChange={(e) => set({ last_minute_off: Number(e.target.value) })} hint="Starts 6 hours before a slot that is still free.">{[0, 10, 15, 20, 25, 30, 40, 50].concat(f.last_minute_off).filter((v, i, l) => l.indexOf(v) === i).map((p) => <option key={p} value={p}>{p ? `${p}% off` : 'No discount'}</option>)}</Field></section>
      <fieldset className="grid gap-3"><legend className="mb-2 font-semibold">Picture links (optional)</legend>
        {f.images.map((u, i) => { const error = u.trim() && errors[String(links.indexOf(u.trim()))]; return <div key={i}><div className="flex gap-2"><input className="field" inputMode="url" aria-label={`Picture link ${i + 1}`} aria-invalid={error ? true : undefined} placeholder="https://" maxLength={1000} value={u} onChange={(e) => set({ images: f.images.with(i, e.target.value) })} />{f.images.length > 1 && <button type="button" className="grid size-12 flex-none place-items-center rounded-full hover:bg-night-3" aria-label={`Remove picture link ${i + 1}`} onClick={() => set({ images: f.images.toSpliced(i, 1) })}><X /></button>}</div>{error && <p className="mt-1.5 text-[0.95rem] text-bad">{error}</p>}</div>; })}
        {f.images.length < 8 && <button type="button" className="btn btn-line btn-small justify-self-start" onClick={() => set({ images: [...f.images, ''] })}><Plus className="size-4" />Another picture</button>}</fieldset>
      <Field label="Description (optional)" as="textarea" maxLength={2000} placeholder="Surface, lights, parking, changing rooms" {...bind('description')} />
      <Problem error={unplaced(save.error, { ...f, ...Object.fromEntries(links.map((_, i) => [i, 1])) })} />
      <div className="flex flex-wrap gap-3"><button className="btn btn-main" disabled={!ready || save.isPending}>{save.isPending ? 'Saving' : turf ? 'Save changes' : 'Add turf'}</button><button type="button" className="btn btn-line" onClick={done}>Go back</button></div>
    </form>
  );
}

export default function OwnerTurfs() {
  const [params, setParams] = useSearchParams(), edit = params.get('edit');
  useTitle(edit === 'new' ? 'Add a turf' : 'My turfs');
  const { data, error, refetch } = useOwner('turfs'), refresh = useRefresh();
  const [gone, setGone] = useState(null);
  const turf = data?.find((t) => String(t.turf_id) === edit);
  if (edit === 'new' || turf) return <><button className="link mb-4 flex min-h-11 items-center gap-1 text-mist" onClick={() => setParams({})}><ChevronLeft className="size-5" aria-hidden="true" />All turfs</button><Head title={turf ? `Edit ${turf.name}` : 'Add a turf'} /><Form key={edit} turf={turf} done={() => setParams({})} /></>;
  return (
    <>
      <Head title="My turfs" action={<button className="btn btn-main" onClick={() => setParams({ edit: 'new' })}><Plus className="size-5" />Add a turf</button>} />
      {error && !data ? <Problem error={error} retry={refetch} /> : !data ? <div className="skeleton h-80" /> : !data.length ? <Empty title="No turfs yet">Add your first turf, choose its open slots, and players can book it right away.</Empty>
        : <ul className="grid gap-x-8 gap-y-12 md:grid-cols-2">{data.map((t) => (
          <li key={t.turf_id} className="flex flex-col"><TurfPicture turf={t} className="aspect-[16/9] rounded-2xl" />
            <div className="mt-4 flex items-start justify-between gap-4"><h2 className="title text-3xl wrap-anywhere">{t.name}</h2><p className="num pt-1 text-2xl whitespace-nowrap">{taka(t.price_per_hour)}</p></div>
            <p className="text-mist">{t.location}</p><p className="mt-2">{t.sports.map((s) => SPORTS[s]).join(', ')}, {plural(t.hours.length, 'open slot')} a day</p>{(t.peak_price || t.last_minute_off > 0) && <p className="text-mist">{[t.peak_price && `${taka(t.peak_price)} in busy hours`, t.last_minute_off > 0 && `${t.last_minute_off}% off last minute`].filter(Boolean).join(', ')}</p>}<Rating value={t.avg_rating} count={t.review_count} />
            <div className="mt-4 flex flex-wrap items-center gap-2"><button className="btn btn-main btn-small" onClick={() => setParams({ edit: String(t.turf_id) })}>Edit</button><Link className="btn btn-line btn-small" to={`/turfs/${t.turf_id}`}>See its page</Link><button className="btn btn-small text-mist hover:text-white" onClick={() => setGone(t)}>Remove</button></div></li>))}</ul>}
      <Confirm open={!!gone} onClose={() => setGone(null)} title={`Remove ${gone?.name ?? ''}?`} yes="Remove turf" no="Keep it" run={async () => { await api(`/owner/turfs/${gone.turf_id}`, { method: 'DELETE' }); refresh(); }}>Players can no longer find or book it. Your past bookings and payments stay in your records.</Confirm>
    </>
  );
}
