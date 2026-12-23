import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { SlotGrid } from '../../components/slots.jsx';
import { Field, Problem, unplaced, useTitle } from '../../components/ui.jsx';
import { api, post } from '../../lib/api.js';
import { addDays, day, GAME_TYPES, hour, SPORTS, taka, today } from '../../lib/format.js';
import { Head } from './shell.jsx';

const Options = ({ of }) => Object.entries(of).map(([k, v]) => <option key={k} value={k}>{v}</option>);

export default function CreateGame() {
  useTitle('Start a game');
  const [params] = useSearchParams();
  const first = addDays(today(), 6), last = addDays(today(), 60);   // the same limits the server checks
  const [f, setF] = useState({ name: '', type: 'group', sport: '', number_of_players: 10, turf_id: Number(params.get('turf')) || '', play_date: addDays(today(), 14), slot_id: null, age_restriction: 'none', description: '', image_url: '' });
  const qc = useQueryClient(), navigate = useNavigate(), note = useRef(null);
  const set = (more) => { send.reset(); setF((old) => ({ ...old, ...more })); };
  const turfs = useQuery({ queryKey: ['turfs', 'all'], queryFn: () => api('/turfs') });
  const places = turfs.data?.filter((t) => !f.sport || t.sports.includes(f.sport));
  const turf = places?.find((t) => t.turf_id === f.turf_id);
  const goodDate = f.play_date >= first && f.play_date <= last;
  const slots = useQuery({ queryKey: ['slots', turf?.turf_id, f.play_date], queryFn: () => api(`/turfs/${turf.turf_id}/slots?day=${f.play_date}`), enabled: !!turf && goodDate, staleTime: 5000 });
  const slot = slots.data?.slots.find((s) => s.slot_id === f.slot_id && s.status === 'available');
  const players = Number(f.number_of_players);
  const send = useMutation({
    mutationFn: () => post('/events', { ...f, name: f.name.trim(), number_of_players: players, image_url: f.image_url.trim() || null }),
    onSuccess: (r) => { for (const k of ['events', 'bookings', 'slots']) qc.invalidateQueries({ queryKey: [k] }); navigate(`/app/feed?tab=mine&event=${r.event_id}`, { replace: true }); },
    onError: () => { qc.invalidateQueries({ queryKey: ['slots'] }); setTimeout(() => note.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 50); },
  });
  const bind = (k) => ({ value: f[k], error: send.error?.fields?.[k], onChange: (e) => set({ [k]: e.target.value }) });
  return (
    <>
      <Head title="Start a game">Hold a slot, fill it with players, then pay the advance together.</Head>
      <form className="grid items-start gap-10 xl:grid-cols-[1fr_300px]" onSubmit={(e) => { e.preventDefault(); if (slot && !send.isPending) send.mutate(); }}>
        <div className="grid gap-5">
          <Field label="Name of the game" required minLength={3} maxLength={150} placeholder="Friday Night Football" {...bind('name')} />
          <div className="grid gap-5 sm:grid-cols-3">
            <Field label="Sport" as="select" required {...bind('sport')} onChange={(e) => { const s = e.target.value, keep = turfs.data?.find((t) => t.turf_id === f.turf_id)?.sports.includes(s); set({ sport: s, ...(!keep && { turf_id: '', slot_id: null }) }); }}><option value="" disabled>Choose a sport</option><Options of={SPORTS} /></Field>
            <Field label="Type" as="select" {...bind('type')}><Options of={GAME_TYPES} /></Field>
            <Field label="Players, you included" type="number" inputMode="numeric" min={2} max={100} required {...bind('number_of_players')} />
          </div>
          <div className="grid gap-5 sm:grid-cols-[1.6fr_1fr]">
            <Field label="Turf" as="select" required {...bind('turf_id')} value={turf ? f.turf_id : ''} onChange={(e) => set({ turf_id: Number(e.target.value), slot_id: null })}><option value="" disabled>{turfs.isPending ? 'Loading turfs' : places?.length ? 'Choose a turf' : 'No turf offers this sport'}</option>{places?.map((t) => <option key={t.turf_id} value={t.turf_id}>{t.name}, {taka(t.price_per_hour)} per hour</option>)}</Field>
            <Field label="Date" type="date" required min={first} max={last} {...bind('play_date')} onChange={(e) => set({ play_date: e.target.value, slot_id: null })} error={goodDate ? send.error?.fields?.play_date : `Pick a date from ${day(first)} to ${day(last)}.`} />
          </div>
          {turf && <p className="-mt-2 text-mist">{turf.location}</p>}
          <Problem error={turfs.error} retry={turfs.refetch} /><Problem error={slots.error} retry={slots.refetch} />
          {turf && goodDate && !slots.error && <div className="rounded-3xl bg-night-2 p-5 pt-2 sm:p-7 sm:pt-4">{slots.isPending ? <div className="skeleton mt-4 h-56" /> : <SlotGrid slots={slots.data.slots} value={slot?.slot_id} onPick={(slot_id) => set({ slot_id })} />}</div>}
          <Field label="Description (optional)" as="textarea" maxLength={2000} placeholder="Level, kit colours, where to meet" {...bind('description')} />
          <div className="grid gap-5 sm:grid-cols-2"><Field label="Who can join" as="select" {...bind('age_restriction')}><option value="none">Everyone</option><option value="18+">18 and over</option><option value="all-ages">All ages</option></Field>
            <Field label="Picture link (optional)" type="url" placeholder="https://" maxLength={1000} {...bind('image_url')} /></div>
        </div>
        <aside className="grid gap-4 rounded-3xl bg-night-2 p-6 xl:sticky xl:top-28">
          <div><p className="display text-6xl">{turf && players >= 2 ? taka(Math.ceil((slot?.price ?? turf.price_per_hour) / players)) : '৳0'}</p><p className="text-mist">for each player, about</p></div>
          <p className="border-t border-line pt-4 font-semibold">{slot ? `${day(f.play_date, { weekday: 'long', day: 'numeric', month: 'long' })}, ${hour(slot.start_time)} to ${hour(slot.end_time)}` : 'Choose a turf, a date and a slot'}</p>
          <p className="text-[0.97rem] text-mist">You pay nothing now. Once the game is full, you have 24 hours to pay the advance. If it is not full 5 days before the match, it is cancelled.</p>
          <div ref={note}><Problem error={unplaced(send.error, f)} /></div>
          <button className="btn btn-main" disabled={!slot || !f.name.trim() || !f.sport || send.isPending}>{send.isPending ? 'Creating' : 'Create game'}</button>
        </aside>
      </form>
    </>
  );
}
