import { day, hour } from '../lib/format.js';

export const BOOKING_STATUS = { reserved: 'Waiting for players', awaiting_payment: 'Waiting for payment', pending: 'Waiting for approval', confirmed: 'Confirmed', cancelled: 'Cancelled', expired: 'Not paid in time' };

/** A match ticket with a torn edge between the time and the details. `faded` is for past and cancelled ones. */
export function MatchTicket({ date, time, title, venue, faded, stub, children }) {
  return (
    <article className={`grid overflow-hidden rounded-3xl sm:grid-cols-[minmax(170px,auto)_1fr] ${faded ? 'bg-night-2' : 'bg-chalk text-night'}`}>
      <div className="flex items-baseline justify-between gap-x-6 p-6 pb-5 sm:block sm:p-7">
        <p className="display text-6xl whitespace-nowrap">{hour(time)}</p><p className="font-semibold sm:mt-2">{day(date)}</p>{stub}
      </div>
      <div className={`relative border-t-2 border-dashed p-6 pt-5 sm:border-t-0 sm:border-l-2 sm:p-7 ${faded ? 'border-line' : 'border-night/40'} before:absolute before:-top-3 before:-left-3 before:size-6 before:rounded-full before:bg-night after:absolute after:-top-3 after:-right-3 after:size-6 after:rounded-full after:bg-night sm:before:-left-[13px] sm:after:top-auto sm:after:right-auto sm:after:-bottom-3 sm:after:-left-[13px]`}>
        <h3 className="title text-3xl wrap-anywhere">{title}</h3><p className={faded ? 'text-mist' : 'text-night/75'}>{venue}</p>{children}
      </div>
    </article>
  );
}
