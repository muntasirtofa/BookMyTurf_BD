"""Browsing turfs, free slots, coupons, reviews and turf reports."""
from datetime import date, time, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, Query, Response
from pydantic import Field

from ..db import Database
from ..domain import BOOKING_DAYS_AHEAD, LIVE, day_slots, discounted, find_coupon, has_started, notify, now, slot_price, sweep, tell_admins, today
from ..errors import fail
from ..fields import Input, line, text
from ..security import MaybeUser, Player, User, limit
from .auth import Sport

router = APIRouter(prefix="/turfs", tags=["turfs"])
FIELDS = """turf_id, name, location, price_per_hour, description, business_name, avg_rating, review_count, images, sports,
            peak_price, peak_from, peak_to, peak_days, last_minute_off"""
SORTS = {"default": "turf_id", "price_asc": "price_per_hour, turf_id", "price_desc": "price_per_hour desc, turf_id",
         "rating_desc": "avg_rating desc, review_count desc, turf_id", "rating_asc": "avg_rating, turf_id"}


class Review(Input):
    rating: Annotated[int, Field(ge=1, le=5)]
    comment: text(1, 1000)


class Report(Input):
    reason: text(5, 2000)


class Coupon(Input):
    code: line(3, 30)
    slot_id: int | None = None
    play_date: date | None = None


@router.get("")
def turfs(db: Database, response: Response, q: Annotated[str, Query(max_length=100)] = "", sport: Sport | None = None,
          sort: Literal["default", "price_asc", "price_desc", "rating_desc", "rating_asc"] = "default",
          day: date | None = None, hour: Annotated[int | None, Query(ge=0, le=23)] = None):
    """With a day and an hour, only turfs that are free right then, each with the price of that slot."""
    if day is None:   # the same for everyone, so Vercel may answer instantly and refresh it behind the scenes
        response.headers["Cache-Control"] = "public, max-age=0, s-maxage=30, stale-while-revalidate=300"
    rows = db.all(f"""select {FIELDS} from turf_card where is_active and not owner_suspended
                        and (strpos(lower(name), lower(%s)) > 0 or strpos(lower(location), lower(%s)) > 0)
                        and (%s::text is null or %s = any(sports))
                      order by {SORTS[sort]} limit 200""", q.strip(), q.strip(), sport, sport)
    if day is None or hour is None:
        return rows
    if not today() <= day <= today() + timedelta(days=BOOKING_DAYS_AHEAD):
        fail(422, f"You can book from today up to {BOOKING_DAYS_AHEAD} days ahead.")
    start = time(hour)
    if has_started(day, start):
        return []
    sweep(db)
    free = {s["turf_id"]: s["slot_id"] for s in db.all(f"""
        select s.turf_id, s.slot_id from slot s where s.is_active and s.start_time = %s
          and not exists (select from booking b where b.slot_id = s.slot_id and b.play_date = %s and {LIVE})
          and not exists (select from slot_block k where k.slot_id = s.slot_id and k.play_date = %s)
          and not exists (select from tournament o where o.turf_id = s.turf_id and o.play_date = %s and o.cancelled_at is null)""", start, day, day, day)}
    rows = [t | {"slot": {"slot_id": free[t["turf_id"]], "day": day, "start_time": start, **slot_price(t, day, start)}} for t in rows if t["turf_id"] in free]
    if sort.startswith("price"):
        rows.sort(key=lambda t: t["slot"]["price"], reverse=sort == "price_desc")
    return rows


def _played(db, user_id: int, turf_id: int) -> bool:
    return bool(db.val("""select 1 from booking b join slot s using (slot_id)
        where b.turf_id = %s and b.status = 'confirmed' and b.play_date + s.start_time <= %s
          and (b.user_id = %s or exists (select from event_participant p where p.event_id = b.event_id and p.user_id = %s)) limit 1""",
        turf_id, now().replace(tzinfo=None), user_id, user_id))


@router.get("/{turf_id}")
def turf(turf_id: int, user: MaybeUser, db: Database):
    t = db.one(f"select {FIELDS} from turf_card where turf_id = %s and is_active and not owner_suspended", turf_id) or fail(404, "Turf not found.")
    t["reviews"] = db.all("""select r.review_id, r.rating, r.comment, r.created_at, r.owner_reply, u.name as user_name
                             from turf_review r join users u using (user_id) where turf_id = %s
                             order by r.created_at desc limit 20""", turf_id)
    t["hours"] = db.one("select min(start_time) as opens, max(start_time) as last_slot, count(*) as slots from slot where turf_id = %s and is_active", turf_id)
    t["can_review"] = bool(user and user["role"] == "player" and _played(db, user["user_id"], turf_id)
                           and not db.val("select 1 from turf_review where user_id = %s and turf_id = %s", user["user_id"], turf_id))
    return t


@router.get("/{turf_id}/slots")
def slots(turf_id: int, day: date, db: Database):
    if not today() <= day <= today() + timedelta(days=60):
        fail(422, "Please pick a date within the next 60 days.")
    sweep(db)
    if not db.val("select 1 from turf_card where turf_id = %s and is_active and not owner_suspended", turf_id):
        fail(404, "Turf not found.")
    return {"day": day, "bookable": day <= today() + timedelta(days=BOOKING_DAYS_AHEAD), "slots": day_slots(db, turf_id, day)}


@router.post("/{turf_id}/coupon")
def coupon(turf_id: int, body: Coupon, user: Player, db: Database):
    limit(db, f"coupon:{user['user_id']}", 20, 15)
    d = find_coupon(db, body.code, turf_id, user["user_id"])
    price = db.val("select price_per_hour from turf where turf_id = %s", turf_id)
    if body.slot_id and body.play_date:   # an event keeps the price its slot was reserved at
        held = db.val("select list_price from booking where slot_id = %s and play_date = %s and user_id = %s and status = 'reserved'", body.slot_id, body.play_date, user["user_id"])
        s = db.one("select t.*, s.start_time from slot s join turf t using (turf_id) where s.slot_id = %s and t.turf_id = %s", body.slot_id, turf_id) or fail(404, "That slot does not exist.")
        price = held or slot_price(s, body.play_date, s["start_time"])["price"]
    return {"code": d["code"], "percentage": d["percentage"], "price": price, "total": discounted(price, d["percentage"])}


@router.post("/{turf_id}/reviews", status_code=201)
def review(turf_id: int, body: Review, user: Player, db: Database):
    t = db.one("select name, owner_id from turf where turf_id = %s", turf_id) or fail(404, "Turf not found.")
    if not _played(db, user["user_id"], turf_id):
        fail(403, "You can review a turf after you have played there.")
    db.run("insert into turf_review (user_id, turf_id, rating, comment) values (%s, %s, %s, %s)",
           user["user_id"], turf_id, body.rating, body.comment)
    notify(db, [t["owner_id"]], "review", f'New {body.rating}-star review for "{t["name"]}".', "/owner/stats", user["user_id"])
    return {"ok": True}


@router.post("/{turf_id}/report", status_code=201)
def report(turf_id: int, body: Report, user: User, db: Database):
    limit(db, f"report:{user['user_id']}", 10, 60)
    name = db.val("select name from turf where turf_id = %s", turf_id) or fail(404, "Turf not found.")
    db.run("insert into report (reporter_id, type, reported_turf_id, description) values (%s, 'turf', %s, %s)",
           user["user_id"], turf_id, body.reason)
    tell_admins(db, "report", f'{user["name"]} reported the turf "{name}".', "/admin/reports", "New report to check")
    return {"ok": True}
