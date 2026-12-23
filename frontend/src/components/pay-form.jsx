import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { post } from '../lib/api.js';
import { taka } from '../lib/format.js';
import { Field, Problem } from './ui.jsx';

/** Coupon, advance and total. Calls onPay({ advance, coupon }). */
export function PayForm({ turfId, slotId, date, price, verb = '', note, pending, error, onPay }) {
  const [coupon, setCoupon] = useState(''), [deal, setDeal] = useState(null), [advance, setAdvance] = useState('');
  const apply = useMutation({ mutationFn: () => post(`/turfs/${turfId}/coupon`, { code: coupon.trim(), ...(slotId && { slot_id: slotId, play_date: date }) }), onSuccess: setDeal });
  const total = deal?.total ?? price, least = Math.min(500, total), amount = advance === '' ? least : Number(advance);
  const wrong = !(amount >= least && amount <= total);
  return (
    <form className="mt-4 grid gap-4" onSubmit={(e) => { e.preventDefault(); if (!wrong && !pending) onPay({ advance: amount, ...(deal && { coupon: deal.code }) }); }}>
      <div className="grid grid-cols-[1fr_auto] items-end gap-2">
        <Field label="Coupon (optional)" value={coupon} maxLength={30} autoCapitalize="characters" onChange={(e) => { setCoupon(e.target.value); setDeal(null); apply.reset(); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (coupon.trim().length > 2) apply.mutate(); } }} />
        <button type="button" className="btn btn-line !min-h-[50px]" disabled={coupon.trim().length < 3 || apply.isPending || !!deal} onClick={() => apply.mutate()}>{deal ? 'Applied' : 'Apply'}</button>
      </div>
      <Problem error={apply.error} />
      <Field label="Pay now (৳)" type="number" inputMode="numeric" min={least} max={total} step="1" value={advance === '' ? least : advance} onChange={(e) => setAdvance(e.target.value)} error={wrong && `Enter an amount from ${taka(least)} to ${taka(total)}.`} hint="An advance holds the slot. You pay the rest at the venue." />
      <dl className="grid gap-1.5">
        {deal && <div className="flex justify-between text-lit"><dt>{deal.code}, {Number(deal.percentage)}% off</dt><dd>-{taka(deal.price - deal.total)}</dd></div>}
        <div className="flex justify-between"><dt>Total</dt><dd className="font-semibold">{taka(total)}</dd></div>
        <div className="flex justify-between text-mist"><dt>To pay at the venue</dt><dd>{taka(wrong ? 0 : total - amount)}</dd></div>
      </dl>
      <Problem error={error} />
      <button className="btn btn-main" disabled={pending || wrong}>{pending ? 'Holding your slot' : `Pay ${wrong ? '' : taka(amount)} ${verb}`}</button>
      {note && <p className="text-[0.95rem] text-mist">{note}</p>}
    </form>
  );
}
