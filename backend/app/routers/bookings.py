"""A player's bookings."""
from datetime import date, timedelta
from decimal import Decimal
from typing import Annotated

from fastapi import APIRouter
from pydantic import Field

from .. import payments
from ..db import DB, Database
from ..domain import (BOOKING_DAYS_AHEAD, HOLD_MINUTES, check_advance, claim_slot, discounted, find_coupon,
                      has_started, notify, sweep, today, when)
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


@router.get("")
def mine(user: Player, db: Database):
    sweep(db)
    bookings = db.all("""
        select b.booking_id, b.turf_id, t.name as turf_name, t.location, b.play_date, s.start_time, s.end_time,
               b.list_price, b.total_price, b.status::text as status, b.booking_code, b.fully_paid, b.hold_expires_at,
               b.event_id, e.name as event_name, e.filled_at is not null as event_full, b.created_at,
               coalesce(p.paid, 0) as paid, coalesce(p.refund_due, 0) as refund_due,
               exists (select from turf_review r where r.turf_id = b.turf_id and r.user_id = b.user_id) as reviewed
        from booking b join slot s using (slot_id) join turf t on t.turf_id = b.turf_id
        left join event e on e.event_id = b.event_id
        left join lateral (select sum(amount) filter (where status = 'completed') as paid,
                                  sum(amount) filter (where status = 'refund_due') as refund_due
                           from payment where booking_id = b.booking_id) p on true
        where b.user_id = %s and (b.status <> 'expired' or p.refund_due is not null)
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
    price = slot["price_per_hour"]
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
               f'The event "{b["event_name"]}" was cancelled by its organiser.', "/app/feed", user["user_id"])
    if b["status"] in ("pending", "confirmed"):
        notify(db, [b["owner_id"]], "booking",
               f'{user["name"]} cancelled the booking for "{b["turf_name"]}" on {when(b["play_date"], b["start_time"])}.',
               "/owner/bookings", user["user_id"])


@router.post("/{booking_id}/cancel")
def cancel(booking_id: int, user: Player, db: Database):
    cancel_booking(db, booking_id, user)
    return {"ok": True}
