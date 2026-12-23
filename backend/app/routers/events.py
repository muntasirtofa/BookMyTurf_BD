"""Player events: create, join, leave, invite friends and pay the advance."""
from datetime import date, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter
from pydantic import Field

from .. import payments
from ..db import DB, Database
from ..domain import EVENT_FILL_DAYS, EVENT_PAY_HOURS, check_advance, claim_slot, discounted, find_coupon, has_started, notify, sweep, today
from ..errors import fail
from ..fields import ImageUrl, Input, line, text
from ..security import MaybeUser, Player, limit
from .auth import Sport
from .bookings import Money, cancel_booking

router = APIRouter(prefix="/events", tags=["events"])

BASE = """
  select e.event_id, e.name, e.type, sp.name as sport, e.number_of_players, e.age_restriction, e.description, e.image_url,
         e.status::text as status, e.filled_at, e.turf_id, t.name as turf_name, t.location, e.creator_id, u.name as creator_name,
         b.booking_id, b.slot_id, b.play_date, s.start_time, s.end_time, b.status::text as booking_status, b.total_price,
         round(b.total_price / e.number_of_players, 2) as per_player_cost,
         (select count(*) from event_participant p where p.event_id = e.event_id) as joined_count,
         exists (select from event_participant p where p.event_id = e.event_id and p.user_id = %s) as joined
  from event e join sport sp using (sport_id) join turf t on t.turf_id = e.turf_id join users u on u.user_id = e.creator_id
  join lateral (select * from booking where event_id = e.event_id order by booking_id desc limit 1) b on true
  join slot s on s.slot_id = b.slot_id """


class NewEvent(Input):
    name: line(3, 150)
    type: Literal["solo", "group", "corporate", "tournament", "other"]
    sport: Sport
    number_of_players: Annotated[int, Field(ge=2, le=100)]
    turf_id: int
    slot_id: int
    play_date: date
    age_restriction: Literal["none", "18+", "all-ages"] = "none"
    description: text(0, 2000) = ""
    image_url: ImageUrl = None


class Invite(Input):
    friend_ids: Annotated[list[int], Field(min_length=1, max_length=50)]


class Pay(Input):
    advance: Money
    coupon: line(3, 30) | None = None


def _shape(e: dict, user: dict | None) -> dict:
    e["is_creator"] = bool(user) and e["creator_id"] == user["user_id"]
    e["is_full"] = e["joined_count"] >= e["number_of_players"]
    e["needs_payment"] = e["is_creator"] and e["status"] == "open" and e["is_full"] and e["booking_status"] == "reserved"
    if not e["is_creator"]:
        del e["booking_id"]
    return e


@router.get("")
def feed(user: MaybeUser, db: Database):
    sweep(db)
    rows = db.all(BASE + "where e.status in ('open', 'confirmed') and b.play_date >= %s order by e.event_id desc limit 100",
                  user and user["user_id"], today())
    return [_shape(e, user) for e in rows]


@router.get("/mine")
def mine(user: Player, db: Database):
    sweep(db)
    rows = db.all(BASE + """where e.creator_id = %s or exists (select from event_participant p where p.event_id = e.event_id and p.user_id = %s)
                            order by e.event_id desc limit 100""", user["user_id"], user["user_id"], user["user_id"])
    return [_shape(e, user) for e in rows]


@router.get("/{event_id}")
def detail(event_id: int, user: MaybeUser, db: Database):
    sweep(db)
    e = db.one(BASE + "where e.event_id = %s", user and user["user_id"], event_id) or fail(404, "Event not found.")
    e["participants"] = db.all("""select u.user_id, u.name from event_participant p join users u using (user_id)
                                  where p.event_id = %s order by p.joined_at""", event_id) if user else []
    return _shape(e, user)


@router.post("", status_code=201)
def create(body: NewEvent, user: Player, db: Database):
    limit(db, f"event:{user['user_id']}", 10, 60)
    first = today() + timedelta(days=EVENT_FILL_DAYS + 1)
    if not first <= body.play_date <= today() + timedelta(days=60):
        fail(422, f"Events need time to fill up. Pick a date from {first:%d %b %Y}, within the next 60 days.")
    if db.val("""select count(*) from booking where user_id = %s and event_id is not null and status = 'reserved'""", user["user_id"]) >= 5:
        fail(409, "You already have 5 open events. Please finish or cancel one first.")
    sport_id = db.val("select sport_id from turf_sport join sport using (sport_id) where turf_id = %s and name = %s", body.turf_id, body.sport)
    if not sport_id:
        fail(422, "This turf does not offer that sport.")
    slot = claim_slot(db, body.turf_id, body.slot_id, body.play_date)
    event_id = db.val("""insert into event (creator_id, turf_id, sport_id, name, type, number_of_players, age_restriction, description, image_url)
                         values (%s, %s, %s, %s, %s, %s, %s, %s, %s) returning event_id""",
                      user["user_id"], body.turf_id, sport_id, body.name, body.type, body.number_of_players,
                      body.age_restriction, body.description, body.image_url)
    db.run("insert into event_participant (event_id, user_id) values (%s, %s)", event_id, user["user_id"])
    db.run("""insert into booking (user_id, turf_id, slot_id, play_date, list_price, total_price, status, event_id)
              values (%s, %s, %s, %s, %s, %s, 'reserved', %s)""",
           user["user_id"], body.turf_id, body.slot_id, body.play_date, slot["price"], slot["price"], event_id)
    return {"event_id": event_id}


def _open_event(db: DB, event_id: int) -> dict:
    """Locks an event that people can still join or leave."""
    sweep(db, force=True)
    e = db.one("select * from event where event_id = %s for update", event_id) or fail(404, "Event not found.")
    b = db.one("""select b.booking_id, b.status::text as status, b.play_date, b.list_price, s.start_time from booking b join slot s using (slot_id)
                  where b.event_id = %s order by b.booking_id desc limit 1""", event_id)
    if e["status"] != "open" or not b or b["status"] != "reserved" or has_started(b["play_date"], b["start_time"]):
        fail(409, "This event is no longer open.")
    return e | {"booking": b}


@router.post("/{event_id}/join")
def join(event_id: int, user: Player, db: Database):
    e = _open_event(db, event_id)
    count = db.val("select count(*) from event_participant where event_id = %s", event_id)
    if db.val("select 1 from event_participant where event_id = %s and user_id = %s", event_id, user["user_id"]):
        fail(409, "You have already joined this event.")
    if count >= e["number_of_players"]:
        fail(409, "This event is full.")
    db.run("insert into event_participant (event_id, user_id) values (%s, %s)", event_id, user["user_id"])
    full = count + 1 >= e["number_of_players"]
    if full:
        db.run("update event set filled_at = now() where event_id = %s", event_id)
        notify(db, [e["creator_id"]], "event_full",
               f'"{e["name"]}" is full! Pay the advance within {EVENT_PAY_HOURS} hours to confirm it.', f"/app/feed?event={event_id}", email="Your game is full, pay to confirm it")
    return {"is_full": full}


@router.post("/{event_id}/leave")
def leave(event_id: int, user: Player, db: Database):
    e = _open_event(db, event_id)
    if e["creator_id"] == user["user_id"]:
        fail(409, "You created this event. Cancel it instead.")
    if not db.run("delete from event_participant where event_id = %s and user_id = %s", event_id, user["user_id"]):
        fail(409, "You have not joined this event.")
    db.run("update event set filled_at = null where event_id = %s", event_id)
    return {"ok": True}


@router.post("/{event_id}/cancel")
def cancel(event_id: int, user: Player, db: Database):
    booking_id = db.val("select booking_id from booking where event_id = %s and user_id = %s order by booking_id desc limit 1", event_id, user["user_id"])
    cancel_booking(db, booking_id or fail(404, "Event not found."), user)
    return {"ok": True}


@router.post("/{event_id}/invite")
def invite(event_id: int, body: Invite, user: Player, db: Database):
    limit(db, f"invite:{user['user_id']}", 20, 60)
    e = _open_event(db, event_id)
    if not db.val("select 1 from event_participant where event_id = %s and user_id = %s", event_id, user["user_id"]):
        fail(403, "Join the event before inviting friends.")
    friends = db.all("""select u.user_id from users u join friendship f on f.status = 'accepted'
                          and ((f.requester_id = %s and f.addressee_id = u.user_id) or (f.addressee_id = %s and f.requester_id = u.user_id))
                        where u.user_id = any(%s)
                          and not exists (select from event_participant p where p.event_id = %s and p.user_id = u.user_id)""",
                     user["user_id"], user["user_id"], body.friend_ids, event_id)
    notify(db, [f["user_id"] for f in friends], "event_invite", f'{user["name"]} invited you to "{e["name"]}".',
           f"/app/feed?event={event_id}", user["user_id"])
    return {"invited": len(friends)}


@router.post("/{event_id}/pay")
def pay(event_id: int, body: Pay, user: Player, db: Database):
    limit(db, f"book:{user['user_id']}", 20, 15)
    e = _open_event(db, event_id)
    b = e["booking"]
    if e["creator_id"] != user["user_id"]:
        fail(403, "Only the event's creator can pay the advance.")
    if not e["filled_at"]:
        fail(409, "You can pay once the event is full.")
    # Clear an earlier attempt's coupon first, so it does not count as already used.
    db.run("update booking set discount_id = null, total_price = list_price where booking_id = %s", b["booking_id"])
    coupon = find_coupon(db, body.coupon, e["turf_id"], user["user_id"]) if body.coupon else None
    total = discounted(b["list_price"], coupon["percentage"]) if coupon else b["list_price"]
    check_advance(body.advance, total)
    db.run("update booking set total_price = %s, discount_id = %s where booking_id = %s",
           total, coupon and coupon["discount_id"], b["booking_id"])
    return {"total": total, **payments.start(db, user, body.advance, f"Advance for {e['name']}", booking_id=b["booking_id"])}
