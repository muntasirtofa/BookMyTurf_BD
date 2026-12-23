"""Browsing turfs, free slots, coupons, reviews and turf reports."""
from datetime import date, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, Query
from pydantic import Field

from ..db import Database
from ..domain import BOOKING_DAYS_AHEAD, day_slots, discounted, find_coupon, notify, now, sweep, today
from ..errors import fail
from ..fields import Input, line, text
from ..security import MaybeUser, Player, User, limit
from .auth import Sport

router = APIRouter(prefix="/turfs", tags=["turfs"])
SORTS = {"default": "turf_id", "price_asc": "price_per_hour, turf_id", "price_desc": "price_per_hour desc, turf_id",
         "rating_desc": "avg_rating desc, review_count desc, turf_id", "rating_asc": "avg_rating, turf_id"}


class Review(Input):
    rating: Annotated[int, Field(ge=1, le=5)]
    comment: text(1, 1000)


class Report(Input):
    reason: text(5, 2000)


class Coupon(Input):
    code: line(3, 30)


@router.get("")
def turfs(db: Database, q: Annotated[str, Query(max_length=100)] = "", sport: Sport | None = None,
          sort: Literal["default", "price_asc", "price_desc", "rating_desc", "rating_asc"] = "default"):
    return db.all(f"""select turf_id, name, location, price_per_hour, description, business_name, avg_rating, review_count, images, sports
                      from turf_card where is_active
                        and (strpos(lower(name), lower(%s)) > 0 or strpos(lower(location), lower(%s)) > 0)
                        and (%s::text is null or %s = any(sports))
                      order by {SORTS[sort]} limit 200""", q.strip(), q.strip(), sport, sport)


def _played(db, user_id: int, turf_id: int) -> bool:
    return bool(db.val("""select 1 from booking b join slot s using (slot_id)
        where b.turf_id = %s and b.status = 'confirmed' and b.play_date + s.start_time <= %s
          and (b.user_id = %s or exists (select from event_participant p where p.event_id = b.event_id and p.user_id = %s)) limit 1""",
        turf_id, now().replace(tzinfo=None), user_id, user_id))


@router.get("/{turf_id}")
def turf(turf_id: int, user: MaybeUser, db: Database):
    t = db.one("""select turf_id, name, location, price_per_hour, description, business_name, avg_rating, review_count, images, sports
                  from turf_card where turf_id = %s and is_active""", turf_id) or fail(404, "Turf not found.")
    t["reviews"] = db.all("""select r.review_id, r.rating, r.comment, r.created_at, u.name as user_name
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
    if not db.val("select 1 from turf where turf_id = %s and is_active", turf_id):
        fail(404, "Turf not found.")
    return {"day": day, "bookable": day <= today() + timedelta(days=BOOKING_DAYS_AHEAD), "slots": day_slots(db, turf_id, day)}


@router.post("/{turf_id}/coupon")
def coupon(turf_id: int, body: Coupon, user: Player, db: Database):
    limit(db, f"coupon:{user['user_id']}", 20, 15)
    d = find_coupon(db, body.code, turf_id, user["user_id"])
    price = db.val("select price_per_hour from turf where turf_id = %s", turf_id)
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
    db.val("select 1 from turf where turf_id = %s", turf_id) or fail(404, "Turf not found.")
    db.run("insert into report (reporter_id, type, reported_turf_id, description) values (%s, 'turf', %s, %s)",
           user["user_id"], turf_id, body.reason)
    return {"ok": True}
