import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { api, post } from '../lib/api.js';
import { taka } from '../lib/format.js';
import { Avatar, Dialog, Problem } from './ui.jsx';

function Split({ b }) {
  const qc = useQueryClient(), refresh = () => qc.invalidateQueries({ queryKey: ['bookings'] });
  const friends = useQuery({ queryKey: ['friends'], queryFn: () => api('/friends') });
  const [picked, setPicked] = useState(() => b.guests.map((g) => g.user_id));
  const save = useMutation({ mutationFn: () => api(`/bookings/${b.booking_id}/split`, { method: 'PUT', body: { friend_ids: picked } }), onSettled: refresh });
  const paid = useMutation({ mutationFn: ({ id, on }) => post(`/bookings/${b.booking_id}/split/${id}`, { paid: on }), onSettled: refresh });
  const share = Math.floor(b.total_price / (picked.length + 1)), mine = b.total_price - share * picked.length;
  const changed = picked.length !== b.guests.length || b.guests.some((g) => !picked.includes(g.user_id));
  // Someone who is no longer a friend stays in the list while they are part of the booking.
  const people = [...(friends.data?.friends ?? []), ...b.guests.filter((g) => friends.data && !friends.data.friends.some((f) => f.user_id === g.user_id))];
  if (friends.error) return <Problem error={friends.error} retry={friends.refetch} />;
  if (!friends.data) return <div className="skeleton h-48" />;
  if (!people.length) return <><p className="text-lg">Add friends first, then share the cost of a match with them.</p><Link className="btn btn-main mt-5" to="/app/friends">Find friends</Link></>;
  return (
    <>
      <div className="flex items-end justify-between gap-4 border-b border-line pb-5"><div><p className="display text-6xl">{taka(picked.length ? share : b.total_price)}</p><p className="text-mist">{picked.length ? 'from each friend' : 'all paid by you'}</p></div>{picked.length > 0 && <p className="text-right text-mist">You pay <span className="num block text-2xl text-chalk">{taka(mine)}</span></p>}</div>
      <ul>{people.map((f) => {
        const on = picked.includes(f.user_id), guest = b.guests.find((g) => g.user_id === f.user_id);
        return (
          <li key={f.user_id} className="flex items-center gap-3 border-b border-line py-2.5">
            <label className="flex min-h-12 min-w-0 flex-1 cursor-pointer items-center gap-3"><input type="checkbox" className="size-5 flex-none accent-amber" checked={on} onChange={() => { save.reset(); setPicked(on ? picked.filter((i) => i !== f.user_id) : [...picked, f.user_id]); }} /><Avatar id={f.user_id} name={f.name} className="size-10 text-base" /><span className="min-w-0 font-semibold wrap-anywhere">{f.name}</span></label>
            {guest && on && <button className="chip" aria-pressed={guest.paid} disabled={paid.isPending} onClick={() => paid.mutate({ id: f.user_id, on: !guest.paid })}>{guest.paid && <Check className="size-4" aria-hidden="true" />}{guest.paid ? 'Paid you' : 'Mark as paid'}</button>}
          </li>);
      })}</ul>
      <p className="mt-4 text-[0.97rem] text-mist">Friends see the match and their share in their bookings. They pay you directly, by cash or bKash for example.</p>
      <div className="mt-4 grid gap-4"><Problem error={save.error ?? paid.error} /><button className="btn btn-main" disabled={!changed || save.isPending} onClick={() => save.mutate()}>{save.isPending ? 'Saving' : save.isSuccess && !changed ? 'Saved' : 'Save and tell them'}</button></div>
    </>
  );
}

export function SplitDialog({ booking, onClose }) {
  return <Dialog open={!!booking} onClose={onClose} title="Split the cost">{booking && <Split key={booking.booking_id} b={booking} />}</Dialog>;
}
