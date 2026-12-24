import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Flag, MapPin, Zap } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { SaveTurf } from '../components/save-turf.jsx';
import { hasPhoto, isExample, TurfPicture } from '../components/turf-picture.jsx';
import { Weather } from '../components/weather.jsx';
import { ReportDialog, ReviewDialog } from '../components/dialogs.jsx';
import { PayForm } from '../components/pay-form.jsx';
import { SlotGrid } from '../components/slots.jsx';
import { Empty, Problem, Rating, useTitle } from '../components/ui.jsx';
import { slotsAhead } from '../lib/ahead.js';
import { pic } from '../lib/pictures.js';
import { api, goToPayment, post, PREVIEW } from '../lib/api.js';
import { useUser } from '../lib/auth.js';
import { addDays, day, hour, SPORTS, stamp, taka, today } from '../lib/format.js';

const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const at = (h) => hour(`${h % 24}:00`);

function Prices({ turf }) {
  if (!turf.peak_price && !turf.last_minute_off) return null;
  return (
    <ul className="mt-3 grid gap-1 text-[0.97rem] text-mist">
      {turf.peak_price && <li>{taka(turf.peak_price)} from {at(turf.peak_from)} to {at(turf.peak_to)} on {turf.peak_days.length === 7 ? 'every day' : turf.peak_days.map((d) => WEEK[d]).join(', ')}</li>}
      {turf.last_minute_off > 0 && <li className="flex items-center gap-1.5 text-gold"><Zap className="size-4 flex-none fill-amber" aria-hidden="true" />{turf.last_minute_off}% off any slot still free 6 hours before it starts</li>}
    </ul>
  );
}

/** Slots this player is waiting for, with a way to add and drop them. */
function useAlerts(date) {
  const { user } = useUser(), qc = useQueryClient(), navigate = useNavigate(), on = user?.role === 'player';
  const { data } = useQuery({ queryKey: ['alerts'], queryFn: () => api('/players/me/alerts'), enabled: on });
  const flip = useMutation({
    mutationFn: ({ slot, add }) => (add ? post('/players/me/alerts', { slot_id: slot.slot_id, play_date: date }) : api(`/players/me/alerts/${slot.slot_id}?day=${date}`, { method: 'DELETE' })),
    onSettled: () => { qc.invalidateQueries({ queryKey: ['alerts'] }); qc.invalidateQueries({ queryKey: ['slots'] }); },
  });
  const ids = new Set(data?.filter((a) => a.play_date === date).map((a) => a.slot_id));
  const watch = !user || on ? (slot, add) => (user ? flip.mutate({ slot, add }) : navigate(`/login?next=${encodeURIComponent(location.pathname + location.search)}`)) : undefined;
  return { ids, watch, error: flip.error, added: flip.isSuccess && flip.variables.add ? flip.variables.slot : null, reset: flip.reset };
}

function Booking({ turf }) {
  const [params, setParams] = useSearchParams();
  const { user } = useUser();
  const navigate = useNavigate(), qc = useQueryClient();
  const days = useMemo(() => Array.from({ length: 8 }, (_, i) => addDays(today(), i)), []);
  const date = days.includes(params.get('day')) ? params.get('day') : days[0];
  const slots = useQuery({ queryKey: ['slots', turf.turf_id, date], queryFn: () => api(`/turfs/${turf.turf_id}/slots?day=${date}`), staleTime: 5000, refetchInterval: 30_000 });
  const alerts = useAlerts(date);
  const slot = slots.data?.slots.find((s) => String(s.slot_id) === params.get('slot') && s.status === 'available');
  const pick = (d, s) => { setParams((p) => { p.set('day', d); s ? p.set('slot', s) : p.delete('slot'); return p; }, { replace: true, preventScrollReset: true }); book.reset(); alerts.reset(); };
  const book = useMutation({
    mutationFn: (body) => post('/bookings', { turf_id: turf.turf_id, slot_id: slot.slot_id, play_date: date, price: slot.price, ...body }),
    onSuccess: (r) => goToPayment(r.redirect_url, navigate),
    onError: () => qc.invalidateQueries({ queryKey: ['slots', turf.turf_id] }),
  });
  const summary = useRef(null);
  // Bring the next step into view, which matters most on phones where it sits below a long list of times.
  const choose = (id) => { pick(date, id); setTimeout(() => summary.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 60); };
  const here = encodeURIComponent(`/turfs/${turf.turf_id}?${params}`);
  const free = slots.data?.slots.filter((s) => s.status === 'available').length;

  return (
    <section id="book" aria-labelledby="book-title" className="rounded-3xl bg-night-2 p-5 sm:p-8">
      <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 id="book-title" className="title text-3xl">Pick a slot</h2><p className="text-mist"><span className="num text-3xl text-chalk">{taka(turf.price_per_hour)}</span> per hour</p></div>
      <Prices turf={turf} />
      <div className="rail -mx-5 mt-5 !gap-2 scroll-px-5 px-5 sm:mx-0 sm:grid sm:grid-cols-8 sm:px-0" role="group" aria-label="Day">
        {days.map((d, i) => (
          <button key={d} aria-pressed={d === date} onClick={() => pick(d)} className="grid min-w-16 justify-items-center gap-1 rounded-2xl border-[1.5px] border-line px-3 sm:min-w-0 sm:px-0 pt-2.5 pb-2 transition-colors hover:border-edge aria-pressed:border-chalk aria-pressed:bg-chalk aria-pressed:text-night">
            <span className="text-[0.95rem] font-medium">{i === 0 ? 'Today' : day(d, { weekday: 'short' })}</span><span className="num text-3xl">{Number(d.slice(8))}</span>
          </button>
        ))}
      </div>
      <p className="mt-5 min-h-7 text-mist" role="status">{slots.isPending ? 'Checking free slots' : slots.data && `${free || 'No'} free ${free === 1 ? 'slot' : 'slots'} on ${day(date)}${PREVIEW ? '. This is a preview, so the times are examples.' : ''}`}</p>
      {slots.error && <Problem error={slots.error} retry={slots.refetch} />}
      {slots.isPending ? <div className="skeleton mt-3 h-64" /> : slots.data && <SlotGrid slots={slots.data.slots} value={slot?.slot_id} onPick={choose} onWatch={alerts.watch} watched={alerts.ids} />}
      <div role="status">{alerts.added && <p className="mt-4 rounded-xl bg-turf/30 px-4 py-3 font-semibold">We will tell you if the {hour(alerts.added.start_time)} slot opens up.</p>}</div>
      <div className="mt-4 empty:hidden"><Problem error={alerts.error} /></div>
      {slots.data?.slots.some((s) => s.status === 'booked') && !alerts.added && <p className="mt-4 text-[0.95rem] text-mist">Is your time taken? Press it and we will tell you if it opens up.</p>}
      {slot && (
        <div ref={summary} className="mt-7 scroll-mb-6 border-t border-line pt-6">
          <p className="title text-2xl">{day(date, { weekday: 'long', day: 'numeric', month: 'long' })}, {hour(slot.start_time)} to {hour(slot.end_time)}</p>
          <Weather date={date} time={slot.start_time} className="mt-1 text-mist" />
          {PREVIEW ? <div className="mt-4"><p className="mb-4 text-mist">Online booking opens when the site launches.</p><Link className="btn btn-main" to="/contact">Contact us</Link></div>
            : !user ? <div className="mt-4"><p className="mb-4 text-mist">Log in to book this slot. We will bring you straight back here.</p><div className="grid gap-3 sm:grid-cols-2"><Link className="btn btn-main" to={`/login?next=${here}`}>Log in to book</Link><Link className="btn btn-line" to={`/signup?next=${here}`}>Create an account</Link></div></div>
            : user.role !== 'player' ? <p className="mt-3 text-mist">Bookings are made from player accounts. You are logged in as {user.role === 'owner' ? 'a turf owner' : 'an admin'}.</p>
            : <PayForm key={`${slot.slot_id}${slot.price}`} turfId={turf.turf_id} slotId={slot.slot_id} date={date} price={slot.price} verb="and book" pending={book.isPending} error={book.error} onPay={(body) => book.mutate(body)}
                note="Your slot is held for 15 minutes while you pay. If you cancel before the owner approves, the advance is refunded. After approval, the venue keeps it." />}
        </div>
      )}
    </section>
  );
}

/** The big picture. Small photos would look blurry this wide, so on large screens they sit in a frame over a soft copy. */
function Hero({ turf, image }) {
  const [small, setSmall] = useState(false);
  return (
    <div className="absolute inset-0 overflow-hidden" onLoadCapture={(e) => !e.target.srcset && setSmall(e.target.naturalWidth < 700)}>
      <TurfPicture key={image} turf={turf} image={image} first sizes="100vw" className={`absolute inset-0 transition-[filter] ${small ? 'lg:scale-110 lg:blur-2xl' : ''}`} />
      {small && <img src={image} alt="" loading="lazy" className="absolute top-24 right-[4vw] z-1 hidden max-h-[calc(100%-9rem)] w-[min(38vw,520px)] rounded-3xl object-cover lg:block" />}
    </div>
  );
}

export default function Turf() {
  const { id } = useParams();
  const { user } = useUser();
  const { data: turf, error, refetch } = useQuery({ queryKey: ['turf', id, user?.user_id ?? 0], queryFn: () => api(`/turfs/${Number(id) || 0}`) });
  const qc = useQueryClient(), [params] = useSearchParams();
  useEffect(() => { const d = params.get('day'); if (/^\d{1,9}$/.test(id)) slotsAhead(qc, id, d >= today() && d <= addDays(today(), 7) ? d : today()); }, [id]);   // together with the turf, not after it
  const [dialog, setDialog] = useState(null), [shown, setShown] = useState(0);
  useTitle(turf?.name ?? 'Turf');
  useEffect(() => setShown(0), [id]);
  if (error?.status === 404) return <div className="pt-28"><Empty title="Turf not found" action={<Link className="btn btn-main" to="/turfs">See all turfs</Link>}>It may have been removed by its owner.</Empty></div>;
  if (error) return <div className="wrap pt-32"><Problem error={error} retry={refetch} /></div>;
  if (!turf) return <div className="wrap grid gap-12 pt-28 pb-10 lg:grid-cols-[1fr_minmax(420px,520px)] lg:gap-16" aria-busy="true"><div className="skeleton h-[40svh]" /><div className="skeleton h-[420px]" /></div>;
  return (
    <article>
      <div className="relative h-[clamp(340px,58svh,620px)]">
        <Hero turf={turf} image={turf.images[shown]} />
        <div className="absolute inset-0 bg-[linear-gradient(to_top,var(--color-night),rgb(var(--veil)/var(--mid))_55%,rgb(var(--veil)/var(--top)))]" />
        <div className="wrap absolute inset-x-0 bottom-0 z-2 pb-6"><SaveTurf turf={turf} className="mb-4" /><h1 className="display max-w-5xl text-[clamp(3rem,8.5vw,7.5rem)]">{turf.name}</h1>
          <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-1"><span className="flex items-start gap-1.5"><MapPin className="mt-1 size-4 flex-none" aria-hidden="true" />{turf.location}</span><Rating value={turf.avg_rating} count={turf.review_count} /></div></div>
      </div>
      <div className="wrap grid gap-12 py-10 lg:grid-cols-[1fr_minmax(420px,520px)] lg:gap-16">
        <div className="order-2 min-w-0 lg:order-1">
          {turf.images.length > 1 && <div className="rail mb-8 !gap-3">{turf.images.map((src, i) => <button key={src} aria-label={`Photo ${i + 1}`} aria-pressed={i === shown} onClick={() => setShown(i)} className="overflow-hidden rounded-xl border-2 border-transparent aria-pressed:border-amber"><img {...pic(src, '112px')} alt="" loading="lazy" className="h-20 w-28 object-cover" /></button>)}</div>}
          <p className="max-w-prose text-xl leading-relaxed">{turf.description || 'The owner has not added a description yet.'}</p>
          <dl className="mt-8 grid gap-x-10 border-t border-line sm:grid-cols-2">
            {[['Sports', turf.sports.map((s) => SPORTS[s]).join(', ')], ['Hours', turf.hours.slots ? `${hour(turf.hours.opens)} to ${hour(`${Number(turf.hours.last_slot.slice(0, 2)) + 1}:00`)}` : 'Closed for now'], ['Run by', turf.business_name], ['Slot length', '1 hour']].map(([k, v]) => <div key={k} className="flex justify-between gap-6 border-b border-line py-3.5"><dt className="text-mist">{k}</dt><dd className="text-right font-medium">{v}</dd></div>)}
          </dl>
          <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-1">
            <a className="link py-2" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${turf.name}, ${turf.location}`)}`} target="_blank" rel="noreferrer">Open in Google Maps</a>
            <button className="link inline-flex items-center gap-1.5 py-2 text-mist" onClick={() => setDialog('report')}><Flag className="size-4" aria-hidden="true" />Report this turf</button>
          </div>
          {(!hasPhoto(turf) || isExample(turf.images[shown])) && <p className="mt-2 text-[0.95rem] text-mist">{hasPhoto(turf) ? 'This is an example picture, not a photo of this venue.' : 'The picture above is a drawing. This venue has not added photos yet.'}</p>}
          <section className="mt-14">
            <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="title text-3xl">Reviews</h2>{turf.can_review && <button className="btn btn-line btn-small" onClick={() => setDialog('review')}>Write a review</button>}</div>
            {turf.reviews.length === 0 ? <p className="mt-3 text-mist">No reviews yet. Players can leave one after a match here.</p>
              : <ul className="mt-4">{turf.reviews.map((r) => <li key={r.review_id} className="border-t border-line py-5"><div className="flex flex-wrap justify-between gap-2"><span className="font-semibold">{r.user_name}</span><span className="text-mist">{r.rating} of 5, {stamp(r.created_at)}</span></div><p className="mt-1.5 max-w-prose wrap-anywhere">{r.comment}</p>{r.owner_reply && <p className="mt-3 max-w-prose rounded-xl bg-night-2 px-4 py-3 wrap-anywhere"><span className="font-semibold">{turf.business_name}:</span> {r.owner_reply}</p>}</li>)}</ul>}
          </section>
        </div>
        <div className="order-1 min-w-0 lg:order-2"><div className="lg:sticky lg:top-24"><Booking key={turf.turf_id} turf={turf} /></div></div>
      </div>
      <ReviewDialog name={turf.name} path={`/turfs/${turf.turf_id}/reviews`} open={dialog === 'review'} onClose={() => setDialog(null)} />
      <ReportDialog title="Report this turf" path={`/turfs/${turf.turf_id}/report`} next={`/turfs/${turf.turf_id}`} open={dialog === 'report'} onClose={() => setDialog(null)} />
    </article>
  );
}
