"""A player's bookings."""
from datetime import date, timedelta
from decimal import ROUND_FLOOR, Decimal
from typing import Annotated

from fastapi import APIRouter
from pydantic import Field

from .. import payments
from ..db import DB, Database
from ..domain import (BOOKING_DAYS_AHEAD, HOLD_MINUTES, check_advance, claim_slot, discounted, find_coupon,
                      has_started, money, notify, sweep, today, when)
from ..errors import fail
from ..fields import Input, line
from ..security import Player, limit

router = APIRouter(prefix="/bookings", tags=["bookings"])
Money = Annotated[Decimal, Field(gt=0, le=1_000_000, max_digits=9, decimal_places=2)]


class NewBooking(Input):
    turf_id: int
    slot_id: int
    play_date: date
    advance: Money
    coupon: line(3, 30) | None = None
    price: Money | None = None   # the price the player saw, so it can never change behind their back


class Split(Input):
    friend_ids: Annotated[list[int], Field(max_length=30)]


class Paid(Input):
    paid: bool


@router.get("")
def mine(user: Player, db: Database):
    sweep(db)
    bookings = db.all("""
        select b.booking_id, b.turf_id, t.name as turf_name, t.location, b.play_date, s.start_time, s.end_time,
               b.list_price, b.total_price, b.status::text as status, b.booking_code, b.fully_paid, b.hold_expires_at,
               b.event_id, e.name as event_name, e.filled_at is not null as event_full, b.created_at,
               coalesce(p.paid, 0) as paid, coalesce(p.refund_due, 0) as refund_due, coalesce(p.refunded, 0) as refunded, b.checked_in_at is not null as checked_in,
               coalesce((select json_agg(json_build_object('user_id', g.user_id, 'name', u.name, 'share', g.share, 'paid', g.paid_at is not null) order by u.name)
                         from booking_guest g join users u using (user_id) where g.booking_id = b.booking_id), '[]') as guests,
               exists (select from turf_review r where r.turf_id = b.turf_id and r.user_id = b.user_id) as reviewed
        from booking b join slot s using (slot_id) join turf t on t.turf_id = b.turf_id
        left join event e on e.event_id = b.event_id
        left join lateral (select sum(amount) filter (where status = 'completed') as paid,
                                  sum(amount) filter (where status = 'refund_due') as refund_due,
                                  sum(amount) filter (where status = 'refunded') as refunded
                           from payment where booking_id = b.booking_id) p on true
        where b.user_id = %s and (b.status <> 'expired' or p.refund_due is not null or p.refunded is not null)
        order by b.play_date desc, s.start_time desc limit 200""", user["user_id"])
    for b in bookings:
        b["upcoming"] = not has_started(b["play_date"], b["start_time"]) and b["status"] not in ("cancelled", "expired")
    return bookings


@router.post("", status_code=201)
def create(body: NewBooking, user: Player, db: Database):
    limit(db, f"book:{user['user_id']}", 20, 15)
    if not today() <= body.play_date <= today() + timedelta(days=BOOKING_DAYS_AHEAD):
        fail(422, f"You can book from today up to {BOOKING_DAYS_AHEAD} days ahead.")
    slot = claim_slot(db, body.turf_id, body.slot_id, body.play_date)
    if db.val("""select count(*) from booking where user_id = %s and status = 'awaiting_payment'
                 and hold_expires_at > now()""", user["user_id"]) >= 3:
        fail(409, "You have 3 unpaid bookings. Please pay for or cancel one first.")
    price = slot["price"]
    if body.price is not None and body.price != price:
        fail(409, f"The price of this slot has just changed to {money(price)}. Please check it and try again.")
    coupon = find_coupon(db, body.coupon, body.turf_id, user["user_id"]) if body.coupon else None
    total = discounted(price, coupon["percentage"]) if coupon else price
    check_advance(body.advance, total)
    booking_id = db.val("""insert into booking (user_id, turf_id, slot_id, play_date, list_price, total_price, status, discount_id, hold_expires_at)
                           values (%s, %s, %s, %s, %s, %s, 'awaiting_payment', %s, now() + make_interval(mins => %s)) returning booking_id""",
                        user["user_id"], body.turf_id, body.slot_id, body.play_date, price, total,
                        coupon and coupon["discount_id"], HOLD_MINUTES)
    return {"booking_id": booking_id, "total": total,
            **payments.start(db, user, body.advance, f"Advance for {slot['turf_name']}", booking_id=booking_id)}


@router.post("/{booking_id}/pay")
def resume_payment(booking_id: int, user: Player, db: Database):
    """For someone who closed the payment page before finishing."""
    limit(db, f"book:{user['user_id']}", 20, 15)
    b = db.one("""select b.booking_id, t.name,
                    (select amount from payment p where p.booking_id = b.booking_id order by payment_id desc limit 1) as amount
                  from booking b join turf t using (turf_id)
                  where b.booking_id = %s and b.user_id = %s and b.status = 'awaiting_payment' and b.hold_expires_at > now()
                  for update of b""", booking_id, user["user_id"])
    if not b:
        fail(409, "This booking is no longer waiting for payment. Please book again.")
    return payments.start(db, user, b["amount"], f"Advance for {b['name']}", booking_id=booking_id)


def cancel_booking(db: DB, booking_id: int, user: dict) -> None:
    b = db.one("""select b.*, s.start_time, t.name as turf_name, t.owner_id, e.name as event_name
                  from booking b join slot s using (slot_id) join turf t on t.turf_id = b.turf_id
                  left join event e on e.event_id = b.event_id
                  where b.booking_id = %s and b.user_id = %s for update of b""", booking_id, user["user_id"])
    if not b:
        fail(404, "Booking not found.")
    if b["status"] in ("cancelled", "expired"):
        fail(409, "This booking is already cancelled.")
    if has_started(b["play_date"], b["start_time"]):
        fail(409, "This booking has already started, so it cannot be cancelled.")
    db.run("update booking set status = 'cancelled' where booking_id = %s", booking_id)
    db.run("update payment set status = 'failed' where booking_id = %s and status = 'initiated'", booking_id)
    # Not approved yet: the player gets the advance back. After approval the venue keeps it.
    if b["status"] == "pending":
        db.run("update payment set status = 'refund_due' where booking_id = %s and status = 'completed'", booking_id)
    if b["event_id"]:
        db.run("update event set status = 'cancelled' where event_id = %s", b["event_id"])
        players = db.all("select user_id from event_participant where event_id = %s", b["event_id"])
        notify(db, [p["user_id"] for p in players], "event_cancelled",
               f'The event "{b["event_name"]}" was cancelled by its organiser.', "/app/feed", user["user_id"], email="Your game was cancelled")
    if b["status"] in ("pending", "confirmed"):
        notify(db, [b["owner_id"]], "booking",
               f'{user["name"]} cancelled the booking for "{b["turf_name"]}" on {when(b["play_date"], b["start_time"])}.',
               "/owner/bookings", user["user_id"], email="A booking was cancelled")


@router.post("/{booking_id}/cancel")
def cancel(booking_id: int, user: Player, db: Database):
    cancel_booking(db, booking_id, user)
    return {"ok": True}


# ───────────── Splitting the cost with friends ─────────────
@router.get("/shared")
def shared(user: Player, db: Database):
    """Matches a friend booked and added this player to."""
    rows = db.all("""select b.booking_id, u.user_id as host_id, u.name as host_name, t.turf_id, t.name as turf_name, t.location, b.play_date, s.start_time, s.end_time,
                            b.status::text as status, g.share, g.paid_at is not null as paid
                     from booking_guest g join booking b using (booking_id) join slot s using (slot_id) join turf t on t.turf_id = b.turf_id
                     join users u on u.user_id = b.user_id
                     where g.user_id = %s and b.status in ('pending', 'confirmed') and b.play_date >= %s
                     order by b.play_date, s.start_time""", user["user_id"], today())
    return [r for r in rows if not has_started(r["play_date"], r["start_time"])]


def _own(db: DB, booking_id: int, user: dict) -> dict:
    return db.one("""select b.*, b.status::text as status, s.start_time, t.name as turf_name from booking b join slot s using (slot_id) join turf t on t.turf_id = b.turf_id
                     where b.booking_id = %s and b.user_id = %s for update of b""", booking_id, user["user_id"]) or fail(404, "Booking not found.")


@router.put("/{booking_id}/split")
def split(booking_id: int, body: Split, user: Player, db: Database):
    """Shares the price equally. The person who booked pays whatever rounding leaves over."""
    limit(db, f"split:{user['user_id']}", 30, 60)
    b = _own(db, booking_id, user)
    if b["event_id"]:
        fail(409, "Everyone who joined the game already shares this booking.")
    if b["status"] not in ("pending", "confirmed"):
        fail(409, "Pay the advance first, then share the cost.")
    ids = set(body.friend_ids)
    friends = {f["user_id"] for f in db.all("""select u.user_id from users u join friendship f on f.status = 'accepted'
                 and ((f.requester_id = %s and f.addressee_id = u.user_id) or (f.addressee_id = %s and f.requester_id = u.user_id))
               where u.user_id = any(%s)""", user["user_id"], user["user_id"], list(ids))}
    if ids != friends:
        fail(403, "You can only share the cost with friends.")
    before = {g["user_id"] for g in db.all("delete from booking_guest where booking_id = %s and user_id <> all(%s) returning user_id", booking_id, list(ids))}
    before |= {g["user_id"] for g in db.all("select user_id from booking_guest where booking_id = %s", booking_id)}
    share = (b["total_price"] / (len(ids) + 1)).to_integral_value(ROUND_FLOOR)
    if ids and share < 1:
        fail(422, "That is too many people for this price.")
    for i in ids:
        db.run("""insert into booking_guest (booking_id, user_id, share) values (%s, %s, %s)
                  on conflict (booking_id, user_id) do update set share = excluded.share""", booking_id, i, share)
    notify(db, sorted(ids - before), "split", f'{user["name"]} added you to a match at "{b["turf_name"]}" on {when(b["play_date"], b["start_time"])}. Your share is {money(share)}.',
           "/app/bookings", user["user_id"])
    return {"share": share if ids else b["total_price"], "yours": b["total_price"] - share * len(ids)}


@router.post("/{booking_id}/split/{guest_id}")
def mark_paid(booking_id: int, guest_id: int, body: Paid, user: Player, db: Database):
    _own(db, booking_id, user)
    if not db.run("update booking_guest set paid_at = case when %s then now() end where booking_id = %s and user_id = %s", body.paid, booking_id, guest_id):
        fail(404, "That friend is not part of this booking.")
    return {"ok": True}
