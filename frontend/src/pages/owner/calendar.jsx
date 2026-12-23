import { useMutation, useQueries } from '@tanstack/react-query';
import { Phone, Trophy } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Dialog, Empty, Field, Problem, useTitle } from '../../components/ui.jsx';
import { api, post } from '../../lib/api.js';
import { day, hour, plural, today } from '../../lib/format.js';
import { Head } from '../app/shell.jsx';
import { useBookings, useOwner, useRefresh } from './shell.jsx';

const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Takes slots off the website, or puts them back. */
function SlotDialog({ turf, date, slots, slot, done }) {
  const refresh = useRefresh(), taken = !!slot.block;
  const [kind, setKind] = useState(slot.block ?? 'phone'), [note, setNote] = useState(slot.note ?? ''), [hours, setHours] = useState(1);
  const from = slots.findIndex((s) => s.slot_id === slot.slot_id), run = [];
  for (const s of slots.slice(from)) { if (s.status !== 'available' || (run.length && Number(s.start_time.slice(0, 2)) !== Number(run.at(-1).start_time.slice(0, 2)) + 1)) break; run.push(s); }
  const ids = taken ? [slot.slot_id] : run.slice(0, hours).map((s) => s.slot_id);
  const save = useMutation({ mutationFn: (open) => post(`/owner/turfs/${turf.turf_id}/${open ? 'unblock' : 'blocks'}?day=${date}`, open ? { slot_ids: ids } : { slot_ids: ids, kind, note }), onSuccess: () => { refresh(); done(); }, onError: refresh });
  return (
    <form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); save.mutate(false); }}>
      <p className="text-lg">{turf.name}, {day(date, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
      <fieldset><legend className="mb-2 font-semibold">Why is it taken?</legend><div className="flex flex-wrap gap-2">{[['phone', 'Booked by phone'], ['closed', 'We are closed']].map(([k, v]) => <button type="button" key={k} className="chip" aria-pressed={kind === k} onClick={() => setKind(k)}>{v}</button>)}</div></fieldset>
      {!taken && run.length > 1 && <Field label="For how long" as="select" value={hours} onChange={(e) => setHours(Number(e.target.value))}>{run.map((s, i) => <option key={s.slot_id} value={i + 1}>{plural(i + 1, 'hour')}, until {hour(s.end_time)}</option>)}</Field>}
      <Field label="Note (optional)" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder={kind === 'phone' ? 'Name, phone number, price agreed' : 'Maintenance, private event'} hint="Only you see this. Players just see that the slot is taken." />
      <Problem error={save.error} />
      <div className="flex flex-wrap gap-3"><button className="btn btn-main" disabled={save.isPending}>{taken ? 'Save changes' : 'Take it off the website'}</button>{taken && <button type="button" className="btn btn-line" disabled={save.isPending} onClick={() => save.mutate(true)}>Open it for booking</button>}</div>
    </form>
  );
}

function Day({ date, turfs, bookings }) {
  const [edit, setEdit] = useState(null);
  const all = useQueries({ queries: turfs.map((t) => ({ queryKey: ['owner', 'slots', t.turf_id, date], queryFn: () => api(`/owner/turfs/${t.turf_id}/slots?day=${date}`), staleTime: 10_000 })) });
  return (
    <section aria-live="polite" className="mt-10"><h2 className="title text-3xl">{day(date, { weekday: 'long', day: 'numeric', month: 'long' })}</h2><p className="mt-1 text-mist">Press a free slot to add a phone booking or to close it.</p>
      {turfs.map((t, i) => { const q = all[i]; return (
        <div key={t.turf_id} className="mt-5 rounded-3xl bg-night-2 p-5 sm:p-7"><h3 className="title mb-4 text-2xl">{t.name}</h3>
          {q.error ? <Problem error={q.error} retry={q.refetch} /> : !q.data ? <div className="skeleton h-24" /> : !q.data.length ? <p className="text-mist">No slots are open.</p>
            : <ul className="grid grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-2">{q.data.map((s) => {
              const b = bookings?.find((x) => x.turf_id === t.turf_id && x.play_date === date && x.start_time === s.start_time && ['pending', 'confirmed'].includes(x.status));
              const [text, look] = b ? [b.customer_name, 'bg-chalk text-night'] : ({ booked: ['Held, not paid yet', 'bg-night-3'], phone: [s.note || 'Phone booking', 'bg-night-3 hover:border-line'], closed: [s.note || 'Closed', 'bg-night-3 hover:border-line'], tournament: ['Tournament', 'bg-night-3'], past: ['Over', 'text-mist'] })[s.status] ?? ['Free', 'border-turf bg-turf/20 hover:bg-turf/50'];
              if (!b && ['available', 'phone', 'closed'].includes(s.status)) return <li key={s.slot_id}><button className={`size-full rounded-xl border-[1.5px] border-transparent px-3 py-2 text-left leading-tight transition-colors ${look}`} onClick={() => setEdit({ turf: t, slots: q.data, slot: s })}><span className="flex items-center justify-between font-semibold">{hour(s.start_time)}{s.status === 'phone' && <Phone className="size-4 text-amber" aria-label="Phone booking" />}</span><span className="block truncate text-[0.95rem]">{text}</span></button></li>;
              return <li key={s.slot_id} className={`rounded-xl border-[1.5px] border-transparent px-3 py-2 leading-tight ${look}`}><span className="block font-semibold">{hour(s.start_time)}</span><span className="block truncate text-[0.95rem]">{text}</span>{b?.status === 'pending' && <Link className="link block py-1 text-[0.95rem] font-semibold" to="/owner/bookings?tab=waiting">To approve</Link>}</li>;
            })}</ul>}
        </div>); })}
      <Dialog open={!!edit} onClose={() => setEdit(null)} title={edit ? `${hour(edit.slot.start_time)} slot` : ''}>{edit && <SlotDialog {...edit} date={date} done={() => setEdit(null)} />}</Dialog>
    </section>
  );
}

export default function Calendar() {
  useTitle('Calendar');
  const [picked, setPicked] = useState(today());
  const { data, error, refetch } = useOwner('calendar'), turfs = useOwner('turfs'), bookings = useBookings();
  const lead = data?.length ? new Date(`${data[0].day}T00:00:00Z`).getUTCDay() : 0;
  const problem = (error && !data && [error, refetch]) || (turfs.error && !turfs.data && [turfs.error, turfs.refetch]);
  return (
    <>
      <Head title="Calendar">How busy the next 30 days are. Pick a day to see its slots and add phone bookings.</Head>
      {problem ? <Problem error={problem[0]} retry={problem[1]} /> : !data || !turfs.data ? <div className="skeleton h-96" />
        : !turfs.data.length ? <Empty title="No turfs yet" action={<Link className="btn btn-main" to="/owner/turfs?edit=new">Add a turf</Link>}>Add your first turf to see its calendar.</Empty> : <>
          <div aria-hidden="true" className="mb-2 grid grid-cols-7 gap-1 text-center text-[0.95rem] text-mist sm:gap-2">{WEEK.map((w) => <span key={w}>{w}</span>)}</div>
          <div className="grid grid-cols-7 gap-1 sm:gap-2">{data.map((d, i) => {
            const share = d.tournament ? 1 : d.total ? Math.min(d.booked / d.total, 1) : 0, on = picked === d.day;
            return (
              <button key={d.day} aria-pressed={on} onClick={() => setPicked(d.day)} style={i === 0 ? { gridColumnStart: lead + 1 } : undefined}
                aria-label={`${day(d.day, { weekday: 'long', day: 'numeric', month: 'long' })}, ${d.tournament ? 'tournament, ' : ''}${d.booked} of ${d.total} slots booked`}
                className="flex min-h-18 flex-col justify-between rounded-xl bg-night-2 p-1.5 text-left transition-colors hover:bg-night-3 aria-pressed:bg-chalk aria-pressed:text-night sm:min-h-24 sm:p-3">
                <span className="flex items-start justify-between"><span className="num text-2xl sm:text-3xl">{Number(d.day.slice(8))}</span>{d.tournament && <Trophy className={`size-4 flex-none sm:size-5 ${on ? '' : 'text-amber'}`} aria-hidden="true" />}</span>
                <span><span className="hidden text-[0.9rem] sm:block">{d.booked ? `${d.booked} booked` : d.tournament ? 'Tournament' : 'Free'}</span><span className={`mt-1 block h-1.5 overflow-hidden rounded-full ${on ? 'bg-night/20' : 'bg-line'}`}><span className={`block h-full rounded-full ${on ? 'bg-turf' : 'bg-lit'}`} style={{ width: `${share * 100}%` }} /></span></span>
              </button>);
          })}</div>
          <Day date={picked} turfs={turfs.data} bookings={bookings.data} /></>}
    </>
  );
}
