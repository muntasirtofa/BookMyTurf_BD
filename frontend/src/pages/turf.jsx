import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Flag, MapPin } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { hasPhoto, TurfPicture } from '../components/turf-picture.jsx';
import { Dialog, Empty, Field, Problem, Rating, StarPicker, useTitle } from '../components/ui.jsx';
import { api, goToPayment, post } from '../lib/api.js';
import { useUser } from '../lib/auth.js';
import { addDays, day, hour, SPORTS, stamp, taka, today } from '../lib/format.js';

const PARTS = [['Morning', 0, 12], ['Afternoon', 12, 17], ['Evening', 17, 24]];
const TAKEN = { booked: 'Booked', tournament: 'Tournament' };

function Booking({ turf }) {
  const [params, setParams] = useSearchParams();
  const { user } = useUser();
  const navigate = useNavigate(), qc = useQueryClient();
  const days = useMemo(() => Array.from({ length: 8 }, (_, i) => addDays(today(), i)), []);
  const date = days.includes(params.get('day')) ? params.get('day') : days[0];
  const slots = useQuery({ queryKey: ['slots', turf.turf_id, date], queryFn: () => api(`/turfs/${turf.turf_id}/slots?day=${date}`), staleTime: 5000, refetchInterval: 30_000 });
  const slot = slots.data?.slots.find((s) => String(s.slot_id) === params.get('slot') && s.status === 'available');
  const [coupon, setCoupon] = useState(''), [deal, setDeal] = useState(null), [advance, setAdvance] = useState('');
  const total = deal?.total ?? turf.price_per_hour, least = Math.min(500, total), amount = advance === '' ? least : Number(advance);
  const pick = (d, s) => { setParams((p) => { p.set('day', d); s ? p.set('slot', s) : p.delete('slot'); return p; }, { replace: true, preventScrollReset: true }); book.reset(); };
  const apply = useMutation({ mutationFn: () => post(`/turfs/${turf.turf_id}/coupon`, { code: coupon.trim() }), onSuccess: setDeal });
  const book = useMutation({
    mutationFn: () => post('/bookings', { turf_id: turf.turf_id, slot_id: slot.slot_id, play_date: date, advance: amount, ...(deal && { coupon: deal.code }) }),
    onSuccess: (r) => goToPayment(r.redirect_url, navigate),
    onError: () => qc.invalidateQueries({ queryKey: ['slots', turf.turf_id] }),
  });
  const summary = useRef(null);
  // Bring the next step into view, which matters most on phones where it sits below a long list of times.
  const choose = (id) => { pick(date, id); setTimeout(() => summary.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 60); };
  const wrongAmount = !(amount >= least && amount <= total);
  const here = encodeURIComponent(`/turfs/${turf.turf_id}?${params}`);
  const free = slots.data?.slots.filter((s) => s.status === 'available').length;

  return (
    <section id="book" aria-labelledby="book-title" className="rounded-3xl bg-night-2 p-5 sm:p-8">
      <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 id="book-title" className="title text-3xl">Pick a slot</h2><p className="text-mist"><span className="num text-3xl text-chalk">{taka(turf.price_per_hour)}</span> per hour</p></div>
      <div className="rail -mx-5 mt-5 !gap-2 scroll-px-5 px-5 sm:mx-0 sm:grid sm:grid-cols-8 sm:px-0" role="group" aria-label="Day">
        {days.map((d, i) => (
          <button key={d} aria-pressed={d === date} onClick={() => pick(d)} className="grid min-w-16 justify-items-center gap-1 rounded-2xl border-[1.5px] border-line px-3 sm:min-w-0 sm:px-0 pt-2.5 pb-2 transition-colors hover:border-[#4b7560] aria-pressed:border-chalk aria-pressed:bg-chalk aria-pressed:text-night">
            <span className="text-[0.95rem] font-medium">{i === 0 ? 'Today' : day(d, { weekday: 'short' })}</span><span className="num text-3xl">{Number(d.slice(8))}</span>
          </button>
        ))}
      </div>
      <p className="mt-5 min-h-7 text-mist" role="status">{slots.isPending ? 'Checking free slots' : slots.data && `${free || 'No'} free ${free === 1 ? 'slot' : 'slots'} on ${day(date)}`}</p>
      {slots.error && <Problem error={slots.error} retry={slots.refetch} />}
      {slots.isPending ? <div className="skeleton mt-3 h-64" /> : slots.data && PARTS.map(([name, from, to]) => {
        const list = slots.data.slots.filter((s) => { const h = Number(s.start_time.slice(0, 2)); return s.status !== 'past' && h >= from && h < to; });
        return list.length > 0 && (
          <fieldset key={name} className="mt-4"><legend className="mb-2 font-semibold">{name}</legend>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">{list.map((s) => (
              <button key={s.slot_id} disabled={s.status !== 'available'} aria-pressed={slot?.slot_id === s.slot_id} onClick={() => choose(s.slot_id)} aria-label={`${hour(s.start_time)} to ${hour(s.end_time)}${TAKEN[s.status] ? `, ${TAKEN[s.status]}` : ''}`}
                className="grid min-h-13 place-content-center rounded-xl border-[1.5px] border-turf bg-turf/20 text-center leading-tight font-semibold transition-colors hover:not-disabled:bg-turf/50 disabled:border-transparent disabled:bg-night-3/50 disabled:font-normal disabled:text-[#8ba094] aria-pressed:border-amber aria-pressed:bg-amber aria-pressed:text-night">
                {hour(s.start_time)}{TAKEN[s.status] && <span className="text-[0.82rem]">{TAKEN[s.status]}</span>}
              </button>))}</div>
          </fieldset>
        );
      })}
      {slot && (
        <div ref={summary} className="mt-7 scroll-mb-6 border-t border-line pt-6">
          <p className="title text-2xl">{day(date, { weekday: 'long', day: 'numeric', month: 'long' })}, {hour(slot.start_time)} to {hour(slot.end_time)}</p>
          {!user ? <div className="mt-4"><p className="mb-4 text-mist">Log in to book this slot. We will bring you straight back here.</p><div className="grid gap-3 sm:grid-cols-2"><Link className="btn btn-main" to={`/login?next=${here}`}>Log in to book</Link><Link className="btn btn-line" to={`/signup?next=${here}`}>Create an account</Link></div></div>
            : user.role !== 'player' ? <p className="mt-3 text-mist">Bookings are made from player accounts. You are logged in as {user.role === 'owner' ? 'a turf owner' : 'an admin'}.</p>
            : <form className="mt-4 grid gap-4" onSubmit={(e) => { e.preventDefault(); if (!wrongAmount && !book.isPending) book.mutate(); }}>
                <div className="grid grid-cols-[1fr_auto] items-end gap-2">
                  <Field label="Coupon (optional)" value={coupon} maxLength={30} autoCapitalize="characters" onChange={(e) => { setCoupon(e.target.value); setDeal(null); apply.reset(); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (coupon.trim().length > 2) apply.mutate(); } }} />
                  <button type="button" className="btn btn-line !min-h-[50px]" disabled={coupon.trim().length < 3 || apply.isPending || !!deal} onClick={() => apply.mutate()}>{deal ? 'Applied' : 'Apply'}</button>
                </div>
                {apply.error && <Problem error={apply.error} />}
                <Field label="Pay now (৳)" type="number" inputMode="numeric" min={least} max={total} step="1" value={advance === '' ? least : advance} onChange={(e) => setAdvance(e.target.value)} error={wrongAmount && `Enter an amount from ${taka(least)} to ${taka(total)}.`} hint="An advance holds the slot. You pay the rest at the venue." />
                <dl className="grid gap-1.5">
                  {deal && <div className="flex justify-between text-lit"><dt>{deal.code}, {Number(deal.percentage)}% off</dt><dd>-{taka(deal.price - deal.total)}</dd></div>}
                  <div className="flex justify-between"><dt>Total</dt><dd className="font-semibold">{taka(total)}</dd></div>
                  <div className="flex justify-between text-mist"><dt>To pay at the venue</dt><dd>{taka(wrongAmount ? 0 : total - amount)}</dd></div>
                </dl>
                {book.error && <Problem error={book.error} />}
                <button className="btn btn-main" disabled={book.isPending || wrongAmount}>{book.isPending ? 'Holding your slot' : `Pay ${wrongAmount ? '' : taka(amount)} and book`}</button>
                <p className="text-[0.95rem] text-mist">Your slot is held for 15 minutes while you pay. If you cancel before the owner approves, the advance is refunded. After approval, the venue keeps it.</p>
              </form>}
        </div>
      )}
    </section>
  );
}

function ReviewDialog({ turf, open, onClose }) {
  const [rating, setRating] = useState(0), [comment, setComment] = useState('');
  const qc = useQueryClient();
  const send = useMutation({ mutationFn: () => post(`/turfs/${turf.turf_id}/reviews`, { rating, comment }), onSuccess: () => { qc.invalidateQueries({ queryKey: ['turf'] }); qc.invalidateQueries({ queryKey: ['turfs'] }); onClose(); } });
  return <Dialog open={open} onClose={onClose} title={`Review ${turf.name}`}><form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}>
    <StarPicker value={rating} onChange={setRating} /><Field label="Your review" as="textarea" required maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} />
    <Problem error={send.error} /><button className="btn btn-main" disabled={!rating || !comment.trim() || send.isPending}>Post review</button></form></Dialog>;
}

function ReportDialog({ turf, open, onClose }) {
  const [reason, setReason] = useState('');
  const { user } = useUser();
  const send = useMutation({ mutationFn: () => post(`/turfs/${turf.turf_id}/report`, { reason }) });
  return <Dialog open={open} onClose={() => { onClose(); send.reset(); setReason(''); }} title="Report this turf">
    {!user ? <><p className="mb-5 text-mist">Please log in first, so our team can follow up with you.</p><Link className="btn btn-main" to={`/login?next=/turfs/${turf.turf_id}`}>Log in</Link></>
      : send.isSuccess ? <p role="status">Thank you. Our team will look into it.</p>
      : <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}><Field label="What is wrong?" as="textarea" required minLength={5} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} /><Problem error={send.error} /><button className="btn btn-main" disabled={reason.trim().length < 5 || send.isPending}>Send report</button></form>}
  </Dialog>;
}

export default function Turf() {
  const { id } = useParams();
  const { user } = useUser();
  const { data: turf, error, refetch } = useQuery({ queryKey: ['turf', id, user?.user_id ?? 0], queryFn: () => api(`/turfs/${Number(id) || 0}`) });
  const [dialog, setDialog] = useState(null), [shown, setShown] = useState(0);
  useTitle(turf?.name ?? 'Turf');
  useEffect(() => setShown(0), [id]);
  if (error?.status === 404) return <div className="pt-28"><Empty title="Turf not found" action={<Link className="btn btn-main" to="/turfs">See all turfs</Link>}>It may have been removed by its owner.</Empty></div>;
  if (error) return <div className="wrap pt-32"><Problem error={error} retry={refetch} /></div>;
  if (!turf) return <div className="wrap pt-28"><div className="skeleton h-[55vh]" /></div>;
  return (
    <article>
      <div className="relative h-[clamp(340px,58svh,620px)]">
        <TurfPicture turf={turf} image={turf.images[shown]} className="absolute inset-0" />
        <div className="absolute inset-0 bg-[linear-gradient(to_top,var(--color-night),rgb(7_16_11/.35)_55%,rgb(7_16_11/.6))]" />
        <div className="wrap absolute inset-x-0 bottom-0 pb-6"><h1 className="display max-w-5xl text-[clamp(3rem,8.5vw,7.5rem)]">{turf.name}</h1>
          <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-1"><span className="flex items-start gap-1.5"><MapPin className="mt-1 size-4 flex-none" aria-hidden="true" />{turf.location}</span><Rating value={turf.avg_rating} count={turf.review_count} /></div></div>
      </div>
      <div className="wrap grid gap-12 py-10 lg:grid-cols-[1fr_minmax(420px,520px)] lg:gap-16">
        <div className="order-2 min-w-0 lg:order-1">
          {turf.images.length > 1 && <div className="rail mb-8 !gap-3">{turf.images.map((src, i) => <button key={src} aria-label={`Photo ${i + 1}`} aria-pressed={i === shown} onClick={() => setShown(i)} className="overflow-hidden rounded-xl border-2 border-transparent aria-pressed:border-amber"><img src={src} alt="" className="h-20 w-28 object-cover" /></button>)}</div>}
          <p className="max-w-prose text-xl leading-relaxed">{turf.description || 'The owner has not added a description yet.'}</p>
          <dl className="mt-8 grid gap-x-10 border-t border-line sm:grid-cols-2">
            {[['Sports', turf.sports.map((s) => SPORTS[s]).join(', ')], ['Hours', turf.hours.slots ? `${hour(turf.hours.opens)} to ${hour(`${Number(turf.hours.last_slot.slice(0, 2)) + 1}:00`)}` : 'Closed for now'], ['Run by', turf.business_name], ['Slot length', '1 hour']].map(([k, v]) => <div key={k} className="flex justify-between gap-6 border-b border-line py-3.5"><dt className="text-mist">{k}</dt><dd className="text-right font-medium">{v}</dd></div>)}
          </dl>
          <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-1">
            <a className="link py-2" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${turf.name}, ${turf.location}`)}`} target="_blank" rel="noreferrer">Open in Google Maps</a>
            <button className="link inline-flex items-center gap-1.5 py-2 text-mist" onClick={() => setDialog('report')}><Flag className="size-4" aria-hidden="true" />Report this turf</button>
          </div>
          {!hasPhoto(turf) && <p className="mt-2 text-[0.95rem] text-mist">The picture above is a drawing. This venue has not added photos yet.</p>}
          <section className="mt-14">
            <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="title text-3xl">Reviews</h2>{turf.can_review && <button className="btn btn-line btn-small" onClick={() => setDialog('review')}>Write a review</button>}</div>
            {turf.reviews.length === 0 ? <p className="mt-3 text-mist">No reviews yet. Players can leave one after a match here.</p>
              : <ul className="mt-4">{turf.reviews.map((r) => <li key={r.review_id} className="border-t border-line py-5"><div className="flex flex-wrap justify-between gap-2"><span className="font-semibold">{r.user_name}</span><span className="text-mist">{r.rating} of 5, {stamp(r.created_at)}</span></div><p className="mt-1.5 max-w-prose wrap-anywhere">{r.comment}</p></li>)}</ul>}
          </section>
        </div>
        <div className="order-1 min-w-0 lg:order-2"><div className="lg:sticky lg:top-24"><Booking key={turf.turf_id} turf={turf} /></div></div>
      </div>
      <ReviewDialog turf={turf} open={dialog === 'review'} onClose={() => setDialog(null)} /><ReportDialog turf={turf} open={dialog === 'report'} onClose={() => setDialog(null)} />
    </article>
  );
}
