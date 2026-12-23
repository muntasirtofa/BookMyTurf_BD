"""Everything in the turf owner's panel. Every query is limited to the owner's own data."""
import secrets
from datetime import date, time, timedelta
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import APIRouter
from pydantic import AfterValidator, Field, model_validator

from .. import mail
from ..db import DB, Database
from ..domain import LIVE, LIVE_REG, day_slots, has_started, lock_turf_day, money, new_code, notify, sweep, today, when
from ..errors import fail
from ..fields import ImageUrl, Input, line, text
from ..security import Owner, limit
from .auth import Sport

router = APIRouter(prefix="/owner", tags=["owner"])
Price = Annotated[Decimal, Field(ge=0, le=10_000_000, max_digits=10, decimal_places=2)]


def _turf(db: DB, user: dict, turf_id: int) -> dict:
    return db.one("select * from turf where turf_id = %s and owner_id = %s and is_active", turf_id, user["user_id"]) or fail(404, "Turf not found.")


# ───────────── Turfs ─────────────
class Turf(Input):
    name: line(2, 150)
    location: line(2, 255)
    price_per_hour: Annotated[Decimal, Field(gt=0, le=1_000_000, max_digits=9, decimal_places=2)]
    description: text(0, 2000) = ""
    sports: Annotated[list[Sport], Field(min_length=1, max_length=5)]
    hours: Annotated[list[Annotated[int, Field(ge=0, le=23)]], Field(min_length=1, max_length=24)]   # 18 = the 6 PM to 7 PM slot
    images: Annotated[list[ImageUrl], Field(max_length=8)] = []
    peak_price: Annotated[Decimal, Field(gt=0, le=1_000_000, max_digits=9, decimal_places=2)] | None = None
    peak_from: Annotated[int, Field(ge=0, le=23)] | None = None
    peak_to: Annotated[int, Field(ge=1, le=24)] | None = None
    peak_days: Annotated[list[Annotated[int, Field(ge=0, le=6)]], Field(max_length=7)] = []   # 0 = Sunday
    last_minute_off: Annotated[int, Field(ge=0, le=50)] = 0

    @model_validator(mode="after")
    def whole_peak(self):
        if self.peak_price is None:
            self.peak_from = self.peak_to = None
            self.peak_days = []
        elif self.peak_from is None or self.peak_to is None or self.peak_from >= self.peak_to or not self.peak_days:
            raise ValueError("Choose the days and hours for the busy-hours price.")
        elif self.peak_price <= self.price_per_hour:
            raise ValueError("The busy-hours price must be higher than the normal price.")
        return self


PRICING = "peak_price = %s, peak_from = %s, peak_to = %s, peak_days = %s::smallint[], last_minute_off = %s"


def _pricing(b: Turf) -> tuple:
    return b.peak_price, b.peak_from, b.peak_to, sorted(set(b.peak_days)), b.last_minute_off


def _save_details(db: DB, turf_id: int, body: Turf) -> None:
    db.run("delete from turf_image where turf_id = %s", turf_id)
    for i, url in enumerate(dict.fromkeys(u for u in body.images if u)):
        db.run("insert into turf_image (turf_id, image_url, position) values (%s, %s, %s)", turf_id, url, i)
    db.run("delete from turf_sport where turf_id = %s", turf_id)
    db.run("insert into turf_sport (turf_id, sport_id) select %s, sport_id from sport where name = any(%s)", turf_id, body.sports)
    # Slots are switched on and off, never deleted, so existing bookings survive.
    hours = [time(h) for h in set(body.hours)]
    db.run("update slot set is_active = start_time = any(%s) where turf_id = %s", hours, turf_id)
    db.run("insert into slot (turf_id, start_time) select %s, unnest(%s::time[]) on conflict (turf_id, start_time) do nothing", turf_id, hours)


@router.get("/turfs")
def turfs(user: Owner, db: Database):
    return db.all("""select c.*, (select coalesce(array_agg(extract(hour from start_time)::int order by start_time), '{}')
                                  from slot s where s.turf_id = c.turf_id and s.is_active) as hours
                     from turf_card c where owner_id = %s and is_active order by turf_id""", user["user_id"])


@router.post("/turfs", status_code=201)
def add_turf(body: Turf, user: Owner, db: Database):
    limit(db, f"turf:{user['user_id']}", 20, 60)
    turf_id = db.val("insert into turf (owner_id, name, location, price_per_hour, description) values (%s, %s, %s, %s, %s) returning turf_id",
                     user["user_id"], body.name, body.location, body.price_per_hour, body.description)
    db.run(f"update turf set {PRICING} where turf_id = %s", *_pricing(body), turf_id)
    _save_details(db, turf_id, body)
    return {"turf_id": turf_id}


@router.put("/turfs/{turf_id}")
def edit_turf(turf_id: int, body: Turf, user: Owner, db: Database):
    _turf(db, user, turf_id)
    db.run(f"update turf set name = %s, location = %s, price_per_hour = %s, description = %s, {PRICING} where turf_id = %s",
           body.name, body.location, body.price_per_hour, body.description, *_pricing(body), turf_id)
    _save_details(db, turf_id, body)
    return {"ok": True}


@router.delete("/turfs/{turf_id}")
def remove_turf(turf_id: int, user: Owner, db: Database):
    _turf(db, user, turf_id)
    upcoming = db.val(f"select count(*) from booking b where b.turf_id = %s and b.play_date >= %s and {LIVE}", turf_id, today())
    planned = db.val("select count(*) from tournament where turf_id = %s and play_date >= %s and cancelled_at is null", turf_id, today())
    if upcoming or planned:
        fail(409, f"This turf still has {upcoming} upcoming booking(s) and {planned} tournament(s). Finish or cancel them first.")
    db.run("update turf set is_active = false where turf_id = %s", turf_id)
    return {"ok": True}


# ───────────── Bookings ─────────────
class Collect(Input):
    method: Literal["cash", "bkash", "nagad", "rocket", "card"]


@router.get("/bookings")
def bookings(user: Owner, db: Database, code: str = ""):
    sweep(db)
    rows = db.all("""
        select b.booking_id, b.play_date, s.start_time, s.end_time, b.total_price, b.status::text as status, b.booking_code, b.fully_paid,
               b.event_id, e.name as event_name, u.name as customer_name,
               (select phone_number from user_phone ph where ph.user_id = u.user_id order by phone_id limit 1) as customer_phone,
               t.turf_id, t.name as turf_name, coalesce(p.paid, 0) as paid, coalesce(p.refund_due, 0) as refund_due, coalesce(p.refunded, 0) as refunded,
               b.checked_in_at is not null as checked_in
        from booking b join slot s using (slot_id) join turf t on t.turf_id = b.turf_id join users u on u.user_id = b.user_id
        left join event e on e.event_id = b.event_id
        left join lateral (select sum(amount) filter (where status = 'completed') as paid, sum(amount) filter (where status = 'refund_due') as refund_due,
                                  sum(amount) filter (where status = 'refunded') as refunded
                           from payment where booking_id = b.booking_id) p on true
        where t.owner_id = %s and (b.status in ('pending', 'confirmed') or p.paid is not null or p.refund_due is not null or p.refunded is not null)
          and (%s = '' or b.booking_code = upper(%s))
        order by b.status = 'pending' desc, b.play_date desc, s.start_time desc limit 300""", user["user_id"], code.strip(), code.strip())
    for b in rows:
        b["remaining"] = max(b["total_price"] - b["paid"], Decimal(0)) if b["status"] in ("pending", "confirmed") else Decimal(0)
    return rows


def _booking(db: DB, user: dict, booking_id: int) -> dict:
    return db.one("""select b.*, b.status::text as status, s.start_time, t.name as turf_name, u.name as customer_name, u.email as customer_email, e.name as event_name,
                            (select coalesce(sum(amount), 0) from payment p where p.booking_id = b.booking_id and p.status = 'completed') as paid
                     from booking b join slot s using (slot_id) join turf t on t.turf_id = b.turf_id join users u on u.user_id = b.user_id
                     left join event e on e.event_id = b.event_id
                     where b.booking_id = %s and t.owner_id = %s for update of b""", booking_id, user["user_id"]) or fail(404, "Booking not found.")


@router.post("/bookings/{booking_id}/approve")
def approve(booking_id: int, user: Owner, db: Database):
    b = _booking(db, user, booking_id)
    if b["status"] != "pending":
        fail(409, "Only bookings waiting for approval can be approved.")
    if has_started(b["play_date"], b["start_time"]):
        fail(409, "This time has already passed. Decline the booking instead.")
    code = new_code(db)
    db.run("update booking set status = 'confirmed', booking_code = %s, fully_paid = %s where booking_id = %s",
           code, b["paid"] >= b["total_price"], booking_id)
    at, rest = when(b["play_date"], b["start_time"]), b["total_price"] - b["paid"]
    notify(db, [b["user_id"]], "booking_confirmed", f'Your booking for "{b["turf_name"]}" on {at} is confirmed. Your code is {code}.', "/app/bookings", user["user_id"])
    if b["event_id"]:
        db.run("update event set status = 'confirmed' where event_id = %s", b["event_id"])
        players = db.all("select user_id from event_participant where event_id = %s", b["event_id"])
        notify(db, [p["user_id"] for p in players if p["user_id"] != b["user_id"]], "event_confirmed",
               f'"{b["event_name"]}" is confirmed for {at}. See you there!', f"/app/feed?event={b['event_id']}", email="Your game is confirmed")
    emailed = mail.queue(db, b["customer_email"], b["customer_name"], f"Booking confirmed, code {code}",
                        f'Your booking for {b["turf_name"]} is confirmed.\n\nTime: {at}\nBooking code: {code}\n'
                        f'Paid: {money(b["paid"])}\nTo pay at the venue: {money(rest)}\n\nShow your match pass or this code at the venue.', "/app/bookings")
    return {"booking_code": code, "emailed": emailed}


@router.post("/bookings/{booking_id}/decline")
def decline(booking_id: int, user: Owner, db: Database):
    b = _booking(db, user, booking_id)
    if b["status"] != "pending":
        fail(409, "Only bookings waiting for approval can be declined.")
    db.run("update booking set status = 'cancelled' where booking_id = %s", booking_id)
    db.run("update payment set status = 'refund_due' where booking_id = %s and status = 'completed'", booking_id)
    at = when(b["play_date"], b["start_time"])
    notify(db, [b["user_id"]], "booking_declined",
           f'"{b["turf_name"]}" could not accept your booking on {at}. A refund of {money(b["paid"])} is due.', "/app/bookings", user["user_id"], email="Your booking was not accepted")
    if b["event_id"]:
        db.run("update event set status = 'cancelled' where event_id = %s", b["event_id"])
        players = db.all("select user_id from event_participant where event_id = %s", b["event_id"])
        notify(db, [p["user_id"] for p in players if p["user_id"] != b["user_id"]], "event_cancelled",
               f'"{b["event_name"]}" was cancelled because the venue declined it.', "/app/feed", email="Your game was cancelled")
    return {"ok": True}


@router.post("/bookings/{booking_id}/collect")
def collect(booking_id: int, body: Collect, user: Owner, db: Database):
    """Records the rest of the money, paid at the venue."""
    b = _booking(db, user, booking_id)
    if b["status"] != "confirmed" or b["fully_paid"]:
        fail(409, "This booking has nothing left to pay." if b["fully_paid"] else "Approve the booking first.")
    rest = b["total_price"] - b["paid"]
    db.run("""insert into payment (booking_id, amount, purpose, method, status, tran_id, completed_at)
              values (%s, %s, 'final', %s, 'completed', %s, now())""", booking_id, rest, body.method, "VENUE" + secrets.token_hex(12).upper())
    db.run("update booking set fully_paid = true where booking_id = %s", booking_id)
    notify(db, [b["user_id"]], "payment", f'"{b["turf_name"]}" received {money(rest)} from you. Your booking on {when(b["play_date"], b["start_time"])} is fully paid.', "/app/bookings", user["user_id"])
    return {"collected": rest}


@router.post("/bookings/{booking_id}/checkin")
def check_in(booking_id: int, user: Owner, db: Database):
    b = _booking(db, user, booking_id)
    if b["status"] != "confirmed":
        fail(409, "Only confirmed bookings can be checked in.")
    if b["play_date"] != today():
        fail(409, "Players can be checked in on match day.")
    if b["checked_in_at"]:
        fail(409, "These players are already checked in.")
    db.run("update booking set checked_in_at = now() where booking_id = %s", booking_id)
    return {"ok": True}


@router.get("/calendar")
def calendar(user: Owner, db: Database):
    """How busy each of the next 30 days is, across all turfs."""
    return db.all(f"""
        select d::date as day,
               (select count(*) from slot s join turf t using (turf_id) where t.owner_id = %s and t.is_active and s.is_active) as total,
               (select count(*) from booking b join turf t using (turf_id) where t.owner_id = %s and b.play_date = d::date and {LIVE})
               + (select count(*) from slot_block k join slot s using (slot_id) join turf t using (turf_id) where t.owner_id = %s and k.play_date = d::date and s.is_active) as booked,
               exists (select from tournament o join turf t using (turf_id) where t.owner_id = %s and o.play_date = d::date and o.cancelled_at is null) as tournament
        from generate_series(%s::date, %s::date, interval '1 day') d order by d""",
        *[user["user_id"]] * 4, today(), today() + timedelta(days=29))


@router.get("/turfs/{turf_id}/slots")
def slots(turf_id: int, day: date, user: Owner, db: Database):
    _turf(db, user, turf_id)
    return day_slots(db, turf_id, day, for_owner=True)


class Block(Input):
    slot_ids: Annotated[list[int], Field(min_length=1, max_length=24)]
    kind: Literal["phone", "closed"]
    note: line(0, 200) = ""


class Unblock(Input):
    slot_ids: Annotated[list[int], Field(min_length=1, max_length=24)]


@router.post("/turfs/{turf_id}/blocks", status_code=201)
def block(turf_id: int, day: date, body: Block, user: Owner, db: Database):
    """Takes slots off the website: a booking made by phone, or time the venue is closed."""
    _turf(db, user, turf_id)
    if not today() <= day <= today() + timedelta(days=60):
        fail(422, "Please pick a date within the next 60 days.")
    lock_turf_day(db, turf_id, day)
    free = {s["slot_id"] for s in day_slots(db, turf_id, day, for_owner=True) if s["status"] in ("available", "phone", "closed")}
    if not set(body.slot_ids) <= free:
        fail(409, "One of those slots was just booked or has already started. Please check the calendar again.")
    for slot_id in set(body.slot_ids):
        db.run("""insert into slot_block (slot_id, play_date, kind, note) values (%s, %s, %s, %s)
                  on conflict (slot_id, play_date) do update set kind = excluded.kind, note = excluded.note""", slot_id, day, body.kind, body.note)
    return {"ok": True}


@router.post("/turfs/{turf_id}/unblock")
def unblock(turf_id: int, day: date, body: Unblock, user: Owner, db: Database):
    _turf(db, user, turf_id)
    n = db.run("delete from slot_block where play_date = %s and slot_id in (select slot_id from slot where turf_id = %s and slot_id = any(%s))", day, turf_id, body.slot_ids)
    return {"opened": n}


# ───────────── Money and statistics ─────────────
_INCOME = """from payment p
    left join booking b using (booking_id) left join turf bt on bt.turf_id = b.turf_id
    left join tournament_registration r on r.reg_id = p.reg_id left join tournament o on o.tournament_id = r.tournament_id
    left join turf ot on ot.turf_id = o.turf_id
    join users u on u.user_id = coalesce(b.user_id, r.user_id)
    where p.status = 'completed' and coalesce(bt.owner_id, o.creator_id) = %s """
_MONTHS = """generate_series(date_trunc('month', %s::date::timestamp) - interval '5 months', date_trunc('month', %s::date::timestamp), interval '1 month') m"""
_LOCAL = "(p.completed_at at time zone 'Asia/Dhaka')"


@router.get("/payments")
def payment_history(user: Owner, db: Database):
    uid, day = user["user_id"], today()
    stats = db.one(f"""select coalesce(sum(p.amount), 0) as total,
          coalesce(sum(p.amount) filter (where {_LOCAL} >= date_trunc('month', %s::date::timestamp)), 0) as this_month,
          coalesce(sum(p.amount) filter (where {_LOCAL} >= date_trunc('week', %s::date::timestamp)), 0) as this_week,
          coalesce(sum(p.amount) filter (where {_LOCAL}::date = %s), 0) as today {_INCOME}""", day, day, day, uid)
    monthly = db.all(f"""select to_char(m, 'YYYY-MM') as month, coalesce(x.amount, 0) as amount from {_MONTHS}
          left join (select date_trunc('month', {_LOCAL}) as mm, sum(p.amount) as amount {_INCOME} group by 1) x on x.mm = m order by m""", day, day, uid)
    recent = db.all(f"""select p.payment_id, p.amount, p.method, p.purpose::text as purpose, p.completed_at, u.name as customer_name,
          coalesce(bt.name, ot.name) as turf_name, o.name as tournament_name {_INCOME} order by p.completed_at desc limit 50""", uid)
    owed = _INCOME.replace("'completed'", "'refund_due'")
    refunds = db.val(f"select coalesce(sum(p.amount), 0) {owed}", uid)
    owed_to = db.all(f"""select p.payment_id, p.amount, u.name as customer_name, coalesce(b.play_date, o.play_date) as play_date,
          (select phone_number from user_phone ph where ph.user_id = u.user_id order by phone_id limit 1) as customer_phone,
          coalesce(bt.name, ot.name) as turf_name, o.name as tournament_name {owed} order by p.payment_id desc limit 200""", uid)
    return {"stats": stats | {"refunds_due": refunds}, "monthly": monthly, "recent": recent, "refunds": owed_to}


@router.post("/payments/{payment_id}/refund")
def refund(payment_id: int, body: Collect, user: Owner, db: Database):
    """The owner has sent the money back and records how."""
    p = db.one("""select p.payment_id, p.amount, p.status::text as status, coalesce(b.user_id, r.user_id) as user_id, coalesce(bt.name, o.name) as place
                  from payment p left join booking b using (booking_id) left join turf bt on bt.turf_id = b.turf_id
                  left join tournament_registration r on r.reg_id = p.reg_id left join tournament o on o.tournament_id = r.tournament_id
                  where p.payment_id = %s and coalesce(bt.owner_id, o.creator_id) = %s for update of p""", payment_id, user["user_id"]) or fail(404, "Payment not found.")
    if p["status"] != "refund_due":
        fail(409, "This payment has no refund waiting.")
    db.run("update payment set status = 'refunded', refunded_at = now(), refund_method = %s where payment_id = %s", body.method, payment_id)
    how = {"cash": "in cash", "bkash": "by bKash", "nagad": "by Nagad", "rocket": "by Rocket", "card": "to your card"}[body.method]
    notify(db, [p["user_id"]], "refund", f'{money(p["amount"])} for "{p["place"]}" was refunded {how}. Tell the venue if you have not received it.', "/app/bookings", user["user_id"], email="Your refund was sent")
    return {"ok": True}


@router.get("/export")
def export(user: Owner, db: Database):
    """The last 12 months of payments, for a spreadsheet."""
    return db.all(f"""select to_char({_LOCAL}, 'YYYY-MM-DD HH24:MI') as paid_at, u.name as customer, coalesce(bt.name, ot.name) as turf, o.name as tournament,
          coalesce(b.play_date, o.play_date) as match_date, p.purpose::text as purpose, p.method, p.amount {_INCOME}
          and p.completed_at > now() - interval '1 year' order by p.completed_at desc limit 20000""", user["user_id"])


@router.get("/insights")
def insights(user: Owner, db: Database, turf_id: int | None = None):
    """The last 90 days: which hours fill up, how many slots are used, and who comes back."""
    if turf_id:
        _turf(db, user, turf_id)
    args, end = (user["user_id"], turf_id, turf_id), today()
    start = end - timedelta(days=89)
    mine = "t.owner_id = %s and t.is_active and (%s::bigint is null or t.turf_id = %s)"
    out = {"heat": db.all(f"""
        select x.dow, x.hour, count(*) as used from (
          select extract(dow from b.play_date)::int as dow, extract(hour from s.start_time)::int as hour
          from booking b join slot s using (slot_id) join turf t on t.turf_id = b.turf_id where {mine} and b.status in ('pending', 'confirmed') and b.play_date between %s and %s
          union all
          select extract(dow from k.play_date)::int, extract(hour from s.start_time)::int
          from slot_block k join slot s using (slot_id) join turf t using (turf_id) where {mine} and k.kind = 'phone' and k.play_date between %s and %s
        ) x group by 1, 2""", *args, start, end, *args, start, end)}
    out["hours"] = [r["hour"] for r in db.all(f"select distinct extract(hour from s.start_time)::int as hour from slot s join turf t using (turf_id) where {mine} and s.is_active order by 1", *args)]
    out |= db.one(f"""select count(*) filter (where b.status = 'confirmed') as matches,
          count(*) filter (where b.status = 'cancelled' and exists (select from payment p where p.booking_id = b.booking_id and p.status <> 'failed' and p.status <> 'initiated')) as cancelled,
          count(*) filter (where b.checked_in_at is not null) as checked_in
        from booking b join turf t using (turf_id) where {mine} and b.play_date between %s and %s""", *args, start, end)
    out |= db.one(f"""select count(*) as customers, count(*) filter (where n > 1) as returning_customers from (
          select b.user_id, count(*) as n from booking b join turf t using (turf_id) where {mine} and b.status = 'confirmed' group by 1) x""", *args)
    out |= db.one(f"""select count(*) as next_week, coalesce(sum(b.total_price), 0) as next_week_value from booking b join turf t using (turf_id)
        where {mine} and b.status in ('pending', 'confirmed') and b.play_date between %s and %s""", *args, end, end + timedelta(days=6))
    # Slots on offer since the turf was listed, or for the whole period if it is older.
    offered = db.val(f"""select coalesce(sum(n * least(90, %s::date - (t.created_at at time zone 'Asia/Dhaka')::date + 1)), 0) from turf t
        join lateral (select count(*) as n from slot s where s.turf_id = t.turf_id and s.is_active) x on true where {mine}""", end, *args)
    used = sum(h["used"] for h in out["heat"])
    out["occupancy"] = min(100, round(100 * used / offered)) if offered else 0
    return out


@router.get("/stats")
def statistics(user: Owner, db: Database, turf_id: int | None = None):
    uid, day = user["user_id"], today()
    if turf_id:
        _turf(db, user, turf_id)
    mine = "t.owner_id = %s and (%s::bigint is null or t.turf_id = %s)"
    args = (uid, turf_id, turf_id)
    out = db.one(f"""select coalesce(round(avg(r.rating), 1), 0) as average_rating, count(*) as review_count,
                            coalesce(round(100.0 * count(*) filter (where r.rating >= 4) / nullif(count(*), 0)), 0) as satisfaction
                     from turf_review r join turf t using (turf_id) where {mine}""", *args)
    out |= db.one(f"""select count(*) as total_bookings, count(distinct b.user_id) as active_customers
                      from booking b join turf t using (turf_id) where {mine} and b.status in ('pending', 'confirmed')""", *args)
    out["booking_trend"] = db.all(f"""select to_char(m, 'YYYY-MM') as month, coalesce(x.n, 0) as count from {_MONTHS}
          left join (select date_trunc('month', b.play_date::timestamp) as mm, count(*) as n from booking b join turf t using (turf_id)
                     where {mine} and b.status in ('pending', 'confirmed') group by 1) x on x.mm = m order by m""", day, day, *args)
    out["rating_distribution"] = db.all(f"""select g as stars, count(x.rating) as count from generate_series(1, 5) g
          left join (select r.rating from turf_review r join turf t using (turf_id) where {mine}) x on x.rating = g group by g order by g""", *args)
    out["recent_reviews"] = db.all(f"""select r.review_id, r.rating, r.comment, r.created_at, r.owner_reply, u.name as user_name, t.name as turf_name
          from turf_review r join turf t using (turf_id) join users u on u.user_id = r.user_id where {mine} order by r.created_at desc limit 10""", *args)
    return out


class Reply(Input):
    reply: text(1, 1000)


@router.put("/reviews/{review_id}/reply")
def reply(review_id: int, body: Reply, user: Owner, db: Database):
    r = db.one("""update turf_review r set owner_reply = %s, replied_at = now() from turf t
                  where t.turf_id = r.turf_id and r.review_id = %s and t.owner_id = %s returning r.user_id, r.turf_id, t.name""",
               body.reply, review_id, user["user_id"]) or fail(404, "Review not found.")
    notify(db, [r["user_id"]], "review", f'"{r["name"]}" replied to your review.', f"/turfs/{r['turf_id']}", user["user_id"])
    return {"ok": True}


@router.get("/customers")
def customers(user: Owner, db: Database):
    """People with confirmed bookings at the owner's turfs."""
    return db.all("""select u.user_id, u.name, u.email, count(*) as total_bookings, max(b.play_date) as last_booking,
                            coalesce(sum((select sum(amount) from payment p where p.booking_id = b.booking_id and p.status = 'completed')), 0) as total_spent
                     from booking b join turf t using (turf_id) join users u on u.user_id = b.user_id
                     where t.owner_id = %s and b.status = 'confirmed'
                     group by u.user_id order by total_bookings desc, total_spent desc limit 500""", user["user_id"])


# ───────────── Discounts ─────────────
def _code(v: str) -> str:
    v = v.upper()
    if not v.isascii() or not v.replace("-", "").replace("_", "").isalnum():
        raise ValueError("Use only letters, numbers, - and _.")
    return v


class Discount(Input):
    code: Annotated[line(3, 30), AfterValidator(_code)]
    percentage: Annotated[Decimal, Field(gt=0, le=90, max_digits=4, decimal_places=2)]
    expires_on: date
    max_uses: Annotated[int, Field(ge=1, le=100_000)]
    turf_ids: Annotated[list[int], Field(max_length=100)] = []   # empty = all of the owner's turfs


def _save_discount_turfs(db: DB, user: dict, discount_id: int, turf_ids: list[int]) -> None:
    wanted = set(turf_ids)
    db.run("delete from discount_turf where discount_id = %s", discount_id)
    if wanted and db.run("insert into discount_turf select %s, turf_id from turf where turf_id = any(%s) and owner_id = %s and is_active",
                         discount_id, list(wanted), user["user_id"]) != len(wanted):
        fail(422, "One of those turfs is not yours.")


@router.get("/discounts")
def discounts(user: Owner, db: Database):
    return db.all(f"""select d.discount_id, d.code, d.percentage, d.expires_on, d.max_uses,
                             (select count(*) from booking b where b.discount_id = d.discount_id and {LIVE}) as current_uses,
                             coalesce((select array_agg(turf_id) from discount_turf x where x.discount_id = d.discount_id), '{{}}') as turf_ids,
                             d.expires_on < %s as expired
                      from discount d where owner_id = %s order by expires_on desc, discount_id desc""", today(), user["user_id"])


@router.post("/discounts", status_code=201)
def add_discount(body: Discount, user: Owner, db: Database):
    if body.expires_on < today():
        fail(422, "The expiry date is in the past.")
    did = db.val("insert into discount (owner_id, code, percentage, expires_on, max_uses) values (%s, %s, %s, %s, %s) returning discount_id",
                 user["user_id"], body.code, body.percentage, body.expires_on, body.max_uses)
    _save_discount_turfs(db, user, did, body.turf_ids)
    return {"discount_id": did}


@router.put("/discounts/{discount_id}")
def edit_discount(discount_id: int, body: Discount, user: Owner, db: Database):
    if not db.run("update discount set code = %s, percentage = %s, expires_on = %s, max_uses = %s where discount_id = %s and owner_id = %s",
                  body.code, body.percentage, body.expires_on, body.max_uses, discount_id, user["user_id"]):
        fail(404, "Discount not found.")
    _save_discount_turfs(db, user, discount_id, body.turf_ids)
    return {"ok": True}


@router.delete("/discounts/{discount_id}")
def remove_discount(discount_id: int, user: Owner, db: Database):
    if not db.run("delete from discount where discount_id = %s and owner_id = %s", discount_id, user["user_id"]):
        fail(404, "Discount not found.")
    return {"ok": True}


# ───────────── Tournaments ─────────────
class Tournament(Input):
    turf_id: int
    name: line(3, 150)
    sport: Sport
    play_date: date
    start_time: time
    reg_deadline: date
    num_teams: Annotated[int, Field(ge=2, le=128)]
    players_per_team: Annotated[int, Field(ge=1, le=30)]
    substitutes: Annotated[int, Field(ge=0, le=15)] = 0
    prize_pool: Price = Decimal(0)
    entry_fee: Price = Decimal(0)
    advance_fee: Price = Decimal(0)
    description: text(0, 2000) = ""
    image_url: ImageUrl = None

    @model_validator(mode="after")
    def consistent(self):
        if self.reg_deadline > self.play_date:
            raise ValueError("Registration must close on or before match day.")
        if self.advance_fee > self.entry_fee:
            raise ValueError("The advance cannot be more than the entry fee.")
        if self.start_time.tzinfo:
            raise ValueError("Use a plain time such as 15:00.")
        return self


class InviteCustomers(Input):
    user_ids: Annotated[list[int], Field(min_length=1, max_length=200)]
    message: line(3, 500)


def _own_tournament(db: DB, user: dict, tournament_id: int) -> dict:
    return db.one("select * from tournament where tournament_id = %s and creator_id = %s and cancelled_at is null for update",
                  tournament_id, user["user_id"]) or fail(404, "Tournament not found.")


def _still_ahead(t: dict) -> dict:
    if t["play_date"] < today():
        fail(409, "This tournament is over.")
    return t


def _check_day(db: DB, user: dict, body: Tournament) -> int:
    """The whole turf is taken for the day, so nothing else may be booked on it."""
    _turf(db, user, body.turf_id)
    lock_turf_day(db, body.turf_id, body.play_date)
    n = db.val(f"select count(*) from booking b where b.turf_id = %s and b.play_date = %s and {LIVE}", body.turf_id, body.play_date)
    n += db.val("select count(*) from slot_block k join slot s using (slot_id) where s.turf_id = %s and k.play_date = %s and k.kind = 'phone'", body.turf_id, body.play_date)
    if n:
        fail(409, f"This turf already has {n} booking(s) on that day. Pick another day or settle them first.")
    return db.val("select sport_id from sport where name = %s", body.sport)


@router.get("/tournaments")
def tournaments(user: Owner, db: Database):
    sweep(db)
    return db.all(f"""select o.tournament_id, o.turf_id, t.name as turf_name, t.location, o.name, sp.name as sport, o.play_date, o.start_time, o.reg_deadline,
                             o.num_teams, o.players_per_team, o.substitutes, o.prize_pool, o.entry_fee, o.advance_fee, o.description, o.image_url,
                             (select count(*) from tournament_registration r where r.tournament_id = o.tournament_id and {LIVE_REG}) as team_count,
                             (select count(*) from tournament_registration r where r.tournament_id = o.tournament_id and r.status = 'pending') as pending_count
                      from tournament o join turf t using (turf_id) join sport sp using (sport_id)
                      where o.creator_id = %s and o.cancelled_at is null order by o.play_date desc""", user["user_id"])


@router.post("/tournaments", status_code=201)
def add_tournament(body: Tournament, user: Owner, db: Database):
    limit(db, f"tournament:{user['user_id']}", 20, 60)
    if body.play_date <= today() or body.reg_deadline < today():
        fail(422, "The tournament must be in the future and still open for registration.")
    sport_id = _check_day(db, user, body)
    return {"tournament_id": db.val("""insert into tournament (creator_id, turf_id, sport_id, name, play_date, start_time, reg_deadline, num_teams,
                players_per_team, substitutes, prize_pool, entry_fee, advance_fee, description, image_url)
              values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s) returning tournament_id""",
              user["user_id"], body.turf_id, sport_id, body.name, body.play_date, body.start_time, body.reg_deadline, body.num_teams,
              body.players_per_team, body.substitutes, body.prize_pool, body.entry_fee, body.advance_fee, body.description, body.image_url)}


@router.put("/tournaments/{tournament_id}")
def edit_tournament(tournament_id: int, body: Tournament, user: Owner, db: Database):
    old = _still_ahead(_own_tournament(db, user, tournament_id))
    teams = db.all(f"select user_id from tournament_registration r where r.tournament_id = %s and {LIVE_REG}", tournament_id)
    moved = (old["turf_id"], old["play_date"], old["start_time"]) != (body.turf_id, body.play_date, body.start_time)
    if (old["turf_id"], old["play_date"]) != (body.turf_id, body.play_date):
        if body.play_date <= today():
            fail(422, "The tournament must be in the future.")
        sport_id = _check_day(db, user, body)
    else:
        sport_id = db.val("select sport_id from sport where name = %s", body.sport)
    if body.num_teams < len(teams):
        fail(409, f"{len(teams)} teams have already registered.")
    if teams and (old["entry_fee"], old["advance_fee"]) != (body.entry_fee, body.advance_fee):
        fail(409, "The fees cannot change after teams have registered.")
    db.run("""update tournament set turf_id = %s, sport_id = %s, name = %s, play_date = %s, start_time = %s, reg_deadline = %s, num_teams = %s,
                players_per_team = %s, substitutes = %s, prize_pool = %s, entry_fee = %s, advance_fee = %s, description = %s, image_url = %s
              where tournament_id = %s""",
           body.turf_id, sport_id, body.name, body.play_date, body.start_time, body.reg_deadline, body.num_teams, body.players_per_team,
           body.substitutes, body.prize_pool, body.entry_fee, body.advance_fee, body.description, body.image_url, tournament_id)
    if moved:
        notify(db, [t["user_id"] for t in teams], "tournament", f'"{body.name}" has moved to {when(body.play_date, body.start_time)}. Please check the details.',
               f"/app/feed?tournament={tournament_id}", user["user_id"], email="Your tournament has moved")
    return {"ok": True}


def cancel_tournament(db: DB, t: dict, reason: str) -> None:
    db.run("update tournament set cancelled_at = now() where tournament_id = %s", t["tournament_id"])
    db.run("""update payment set status = 'refund_due' where status = 'completed'
              and reg_id in (select reg_id from tournament_registration where tournament_id = %s)""", t["tournament_id"])
    teams = db.all("""update tournament_registration set status = 'cancelled' where tournament_id = %s
                      and status in ('awaiting_payment', 'pending', 'confirmed') returning user_id""", t["tournament_id"])
    notify(db, [r["user_id"] for r in teams], "tournament_cancelled", f'"{t["name"]}" was cancelled{reason}. A refund is due for anything you paid.', "/app/bookings", email="Your tournament was cancelled")


@router.delete("/tournaments/{tournament_id}")
def remove_tournament(tournament_id: int, user: Owner, db: Database):
    cancel_tournament(db, _still_ahead(_own_tournament(db, user, tournament_id)), " by the organiser")
    return {"ok": True}


@router.get("/tournaments/{tournament_id}/teams")
def teams(tournament_id: int, user: Owner, db: Database):
    _own_tournament(db, user, tournament_id)
    return db.all("""select r.reg_id, r.team_name, r.captain_name, r.captain_phone, r.captain_email, r.status::text as status, r.reg_code, r.created_at,
                            (select coalesce(sum(amount), 0) from payment p where p.reg_id = r.reg_id and p.status = 'completed') as paid
                     from tournament_registration r where r.tournament_id = %s and r.status in ('pending', 'confirmed') order by r.created_at""", tournament_id)


def _team(db: DB, user: dict, reg_id: int) -> dict:
    r = db.one("""select r.*, r.status::text as status, o.name, o.play_date, o.start_time, o.entry_fee, t.name as turf_name,
                         (select coalesce(sum(amount), 0) from payment p where p.reg_id = r.reg_id and p.status = 'completed') as paid
                  from tournament_registration r join tournament o using (tournament_id) join turf t on t.turf_id = o.turf_id
                  where r.reg_id = %s and o.creator_id = %s for update of r""", reg_id, user["user_id"]) or fail(404, "Team not found.")
    if r["status"] != "pending":
        fail(409, "This team is not waiting for approval.")
    return r


@router.post("/teams/{reg_id}/approve")
def approve_team(reg_id: int, user: Owner, db: Database):
    r, code = _team(db, user, reg_id), new_code(db)
    db.run("update tournament_registration set status = 'confirmed', reg_code = %s where reg_id = %s", code, reg_id)
    at = when(r["play_date"], r["start_time"])
    notify(db, [r["user_id"]], "tournament", f'Team "{r["team_name"]}" is in! "{r["name"]}" starts {at}. Your code is {code}.', "/app/bookings", user["user_id"])
    emailed = mail.queue(db, r["captain_email"], r["captain_name"], f"Team confirmed, code {code}",
                        f'Your team "{r["team_name"]}" is registered for {r["name"]} at {r["turf_name"]}.\n\nTime: {at}\nCode: {code}\n'
                        f'Paid: {money(r["paid"])}\nTo pay on the day: {money(max(r["entry_fee"] - r["paid"], 0))}', "/app/bookings")
    return {"reg_code": code, "emailed": emailed}


@router.post("/teams/{reg_id}/decline")
def decline_team(reg_id: int, user: Owner, db: Database):
    r = _team(db, user, reg_id)
    db.run("update tournament_registration set status = 'cancelled' where reg_id = %s", reg_id)
    db.run("update payment set status = 'refund_due' where reg_id = %s and status = 'completed'", reg_id)
    refund = f' A refund of {money(r["paid"])} is due.' if r["paid"] else ""
    notify(db, [r["user_id"]], "tournament", f'Team "{r["team_name"]}" was not accepted for "{r["name"]}".{refund}', "/app/bookings", user["user_id"], email="Your team was not accepted")
    return {"ok": True}


@router.post("/tournaments/{tournament_id}/invite")
def invite_customers(tournament_id: int, body: InviteCustomers, user: Owner, db: Database):
    limit(db, f"invite:{user['user_id']}", 10, 60)
    t = _still_ahead(_own_tournament(db, user, tournament_id))
    known = db.all("""select distinct b.user_id from booking b join turf t using (turf_id)
                      where t.owner_id = %s and b.status = 'confirmed' and b.user_id = any(%s)""", user["user_id"], body.user_ids)
    notify(db, [k["user_id"] for k in known], "tournament_invite", f'{t["name"]}: {body.message}', f"/app/feed?tournament={tournament_id}", user["user_id"])
    return {"invited": len(known)}
