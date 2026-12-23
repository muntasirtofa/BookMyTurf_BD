"""Booking rules shared by several parts of the API."""
import secrets
import time as clock
from datetime import date, datetime, time, timedelta, timezone
from decimal import ROUND_HALF_UP, Decimal
from typing import Iterable

from . import mail
from .config import settings
from .db import DB
from .errors import fail

DHAKA = timezone(timedelta(hours=6))   # Bangladesh has no daylight saving time
HOLD_MINUTES = 15          # an unpaid booking keeps its slot this long
BOOKING_DAYS_AHEAD = 7
EVENT_FILL_DAYS = 5        # an event that is not full 5 days before the match is cancelled
EVENT_PAY_HOURS = 24       # a full event must be paid for within 24 hours
MIN_ADVANCE = Decimal(500)
LAST_MINUTE_HOURS = 6     # an owner's last-minute discount starts this long before the match

# A booking that currently occupies its slot (alias b).
LIVE = """(b.status in ('reserved', 'pending', 'confirmed')
           or (b.status = 'awaiting_payment' and b.hold_expires_at > now()))"""
LIVE_REG = """(r.status in ('pending', 'confirmed')
               or (r.status = 'awaiting_payment' and r.hold_expires_at > now()))"""


def now() -> datetime:
    return datetime.now(DHAKA)


def today() -> date:
    return now().date()


def has_started(day: date, start: time) -> bool:
    return datetime.combine(day, start, DHAKA) <= now()


def when(day: date, start: time) -> str:
    return f"{day:%a} {day.day} {day:%b %Y}, {start:%I:%M %p}".replace(", 0", ", ")


def money(v) -> str:
    v = Decimal(v)
    return f"৳{v:,.0f}" if v == v.to_integral() else f"৳{v:,.2f}"


def notify(db: DB, to: Iterable[int], kind: str, message: str, link: str | None = None, sender: int | None = None,
           email: str | None = None) -> None:
    """Shows up under the bell. With `email` as a subject line it is emailed too, unless the person switched that off."""
    ids = [i for i in dict.fromkeys(to) if i and i != sender]
    if ids:
        db.run("""insert into notification (recipient_id, sender_id, type, message, link)
                  select unnest(%s::bigint[]), %s, %s, %s, %s""", ids, sender, kind, message[:1000], link)
        if email and settings.email_enabled:
            for u in db.all("select email, name from users where user_id = any(%s) and email_updates and suspended_at is null", ids):
                mail.queue(db, u["email"], u["name"], email, message, link)


def tell_admins(db: DB, kind: str, message: str, link: str, email: str) -> None:
    notify(db, [a["user_id"] for a in db.all("select user_id from users where role = 'admin'")], kind, message, link, email=email)


def new_code(db: DB) -> str:
    """Six characters, without look-alikes such as O/0 and I/1."""
    while True:
        code = "".join(secrets.choice("ABCDEFGHJKLMNPQRSTUVWXYZ23456789") for _ in range(6))
        if not db.val("""select 1 from booking where booking_code = %s
                         union all select 1 from tournament_registration where reg_code = %s""", code, code):
            return code


def lock_turf_day(db: DB, turf_id: int, day: date) -> None:
    """Bookings and tournaments for the same turf and day take turns."""
    db.run("select pg_advisory_xact_lock(%s::int, %s::int)", turf_id, day.toordinal())


def tournament_on(db: DB, turf_id: int, day: date) -> bool:
    return bool(db.val("select 1 from tournament where turf_id = %s and play_date = %s and cancelled_at is null", turf_id, day))


def slot_price(turf: dict, day: date, start: time) -> dict:
    """The price of one slot: busy hours may cost more, and an empty slot may get cheaper just before it starts."""
    price, tag = turf["price_per_hour"], None
    if turf["peak_price"] and (day.weekday() + 1) % 7 in turf["peak_days"] and turf["peak_from"] <= start.hour < turf["peak_to"]:
        price, tag = turf["peak_price"], "peak"
    usual = price
    if turf["last_minute_off"] and now() < datetime.combine(day, start, DHAKA) <= now() + timedelta(hours=LAST_MINUTE_HOURS):
        price, tag = discounted(price, turf["last_minute_off"]), "deal"
    return {"price": price, "usual_price": usual, "tag": tag}


def day_slots(db: DB, turf_id: int, day: date, for_owner: bool = False) -> list[dict]:
    cup, turf = tournament_on(db, turf_id, day), db.one("select * from turf where turf_id = %s", turf_id)
    rows = db.all(f"""select s.slot_id, s.start_time, s.end_time, k.kind, k.note,
                             exists (select from booking b where b.slot_id = s.slot_id and b.play_date = %s and {LIVE}) as taken
                      from slot s left join slot_block k on k.slot_id = s.slot_id and k.play_date = %s
                      where s.turf_id = %s and s.is_active order by s.start_time""", day, day, turf_id)
    for s in rows:
        taken, kind, note = s.pop("taken"), s.pop("kind"), s.pop("note")
        s["status"] = ("past" if has_started(day, s["start_time"]) else "tournament" if cup else "booked" if taken else
                       kind if kind and for_owner else "booked" if kind == "phone" else kind or "available")
        s |= slot_price(turf, day, s["start_time"])
        if for_owner:
            s |= {"block": kind, "note": note}
    return rows


def blocked(db: DB, slot_id: int, day: date) -> bool:
    return bool(db.val("select 1 from slot_block where slot_id = %s and play_date = %s", slot_id, day))


def claim_slot(db: DB, turf_id: int, slot_id: int, day: date) -> dict:
    """Locks the turf's day and returns the slot if it can really be booked."""
    lock_turf_day(db, turf_id, day)
    slot = db.one("""select t.*, s.slot_id, s.start_time, t.name as turf_name
                     from slot s join turf t using (turf_id) join users u on u.user_id = t.owner_id
                     where s.slot_id = %s and t.turf_id = %s and s.is_active and t.is_active and u.suspended_at is null""", slot_id, turf_id)
    if not slot:
        fail(404, "That slot does not exist.")
    if has_started(day, slot["start_time"]):
        fail(409, "That slot has already started. Please pick a later one.")
    if tournament_on(db, turf_id, day):
        fail(409, "This turf is hosting a tournament that day.")
    if blocked(db, slot_id, day):
        fail(409, "The venue has taken that slot. Please pick another one.")
    # Free the slot if a previous player never finished paying.
    db.run("""update booking set status = 'expired' where slot_id = %s and play_date = %s
              and status = 'awaiting_payment' and hold_expires_at <= now()""", slot_id, day)
    if db.val("""select 1 from booking where slot_id = %s and play_date = %s
                 and status in ('reserved', 'awaiting_payment', 'pending', 'confirmed')""", slot_id, day):
        fail(409, "Sorry, someone just took that slot. Please pick another one.")
    return slot | slot_price(slot, day, slot["start_time"])


def find_coupon(db: DB, code: str, turf_id: int, user_id: int) -> dict:
    """Checks a coupon and locks it, so max_uses holds even with simultaneous bookings."""
    d = db.one("""select d.* from discount d join turf t on t.owner_id = d.owner_id
                  where d.code = %s and t.turf_id = %s for update of d""", code.strip().upper(), turf_id)
    if not d:
        fail(404, "That coupon code is not valid for this turf.")
    if d["expires_on"] < today():
        fail(409, "This coupon has expired.")
    if not db.val("""select not exists (select from discount_turf where discount_id = %s)
                         or exists (select from discount_turf where discount_id = %s and turf_id = %s)""",
                  d["discount_id"], d["discount_id"], turf_id):
        fail(409, "This coupon is not valid for this turf.")
    use = db.one(f"""select count(*) as total, count(*) filter (where b.user_id = %s) as mine
                     from booking b where b.discount_id = %s and {LIVE}""", user_id, d["discount_id"])
    if use["mine"]:
        fail(409, "You have already used this coupon.")
    if use["total"] >= d["max_uses"]:
        fail(409, "This coupon has been fully used.")
    return d


def discounted(price: Decimal, percentage: Decimal) -> Decimal:
    return (price * (100 - percentage) / 100).quantize(Decimal(1), ROUND_HALF_UP)


def check_advance(advance: Decimal, total: Decimal) -> None:
    low = min(MIN_ADVANCE, total)
    if not low <= advance <= total:
        fail(422, f"The advance must be between {money(low)} and {money(total)}.")


_last_sweep = 0.0


def sweep(db: DB, force: bool = False) -> None:
    """Applies the time-based rules: unpaid holds, unfilled events, unpaid events."""
    global _last_sweep
    if not force and clock.monotonic() - _last_sweep < settings.sweep_seconds:
        return
    _last_sweep = clock.monotonic()
    db.run("""update booking set status = 'expired' where booking_id in (
                select booking_id from booking where status = 'awaiting_payment' and hold_expires_at <= now()
                for update skip locked)""")
    db.run("""update tournament_registration set status = 'expired' where reg_id in (
                select reg_id from tournament_registration where status = 'awaiting_payment' and hold_expires_at <= now()
                for update skip locked)""")
    lost = db.all("""
        with doomed as (
          select b.booking_id, e.event_id, e.name from booking b join event e using (event_id)
          where b.status = 'reserved' and e.status = 'open' and (
            b.play_date < %s
            or (b.play_date <= %s and e.filled_at is null)
            or e.filled_at < now() - make_interval(hours => %s))
          for update of b skip locked
        ), freed as (
          update booking set status = 'cancelled' where booking_id in (select booking_id from doomed)
        ), closed as (
          update event set status = 'cancelled' where event_id in (select event_id from doomed)
        )
        select d.name, array_agg(p.user_id) as players from doomed d join event_participant p using (event_id) group by d.event_id, d.name""",
                  today(), today() + timedelta(days=EVENT_FILL_DAYS), EVENT_PAY_HOURS)
    for e in lost:
        notify(db, e["players"], "event_cancelled", f'The event "{e["name"]}" was cancelled because it was not filled or paid for in time.', "/app/feed", email="Your game was cancelled")
    # People waiting for a slot hear about it once it is really free again.
    db.run("delete from slot_alert where play_date < %s", today())
    free = db.all(f"""
          delete from slot_alert a using slot s, turf t
          where s.slot_id = a.slot_id and t.turf_id = s.turf_id and s.is_active and t.is_active and a.play_date + s.start_time > %s
            and not exists (select from booking b where b.slot_id = a.slot_id and b.play_date = a.play_date and {LIVE})
            and not exists (select from slot_block k where k.slot_id = a.slot_id and k.play_date = a.play_date)
            and not exists (select from tournament o where o.turf_id = t.turf_id and o.play_date = a.play_date and o.cancelled_at is null)
          returning a.user_id, a.slot_id, a.play_date, s.start_time, t.turf_id, t.name""", now().replace(tzinfo=None))
    for a in free:
        notify(db, [a["user_id"]], "slot_open", f'A slot you wanted is free: "{a["name"]}" on {when(a["play_date"], a["start_time"])}. Book it before someone else does.',
               f"/turfs/{a['turf_id']}?day={a['play_date']}&slot={a['slot_id']}", email="A slot you wanted is free")
    # One reminder in the last 24 hours before a match, for everyone playing. Not for matches booked at such short notice.
    local = now().replace(tzinfo=None)
    soon = db.all("""
        update booking b set reminded_at = now() from slot s, turf t
        where s.slot_id = b.slot_id and t.turf_id = b.turf_id and b.status = 'confirmed' and b.reminded_at is null
          and b.play_date + s.start_time > %s and b.play_date + s.start_time <= %s + interval '24 hours'
          and b.created_at at time zone 'Asia/Dhaka' < b.play_date + s.start_time - interval '24 hours'
        returning b.play_date, s.start_time, t.name, t.location, b.booking_code,
                  array(select b.user_id union select user_id from booking_guest g where g.booking_id = b.booking_id
                        union select user_id from event_participant p where p.event_id = b.event_id) as players""", local, local)
    for m in soon:
        notify(db, m["players"], "reminder", f'You play at "{m["name"]}", {m["location"]} on {when(m["play_date"], m["start_time"])}. The booking code is {m["booking_code"]}.',
               "/app/bookings", email="Your match is coming up")
    if settings.email_enabled and db.val("select exists (select from email_queue where send_after <= now())"):
        mail.waiting.set()
