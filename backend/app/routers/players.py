"""Things that make players come back: saved turfs, slot alerts, the player card and the monthly table."""
from collections import Counter
from datetime import date, timedelta

from fastapi import APIRouter

from ..db import DB, Database
from ..domain import LIVE, blocked, has_started, now, today, tournament_on
from ..errors import fail
from ..fields import Input
from ..security import Player, limit

router = APIRouter(prefix="/players/me", tags=["players"])

# Confirmed matches that are over, for everyone who was in them. `who` rows are (booking, player).
PLAYED = """
  select b.booking_id, b.turf_id, b.play_date, s.start_time, t.name as turf_name, who.user_id
  from booking b join slot s using (slot_id) join turf t on t.turf_id = b.turf_id
  join lateral (select b.user_id
                union select p.user_id from event_participant p where p.event_id = b.event_id
                union select g.user_id from booking_guest g where g.booking_id = b.booking_id) who on true
  where b.status = 'confirmed' and b.play_date + s.start_time + interval '1 hour' <= %s """
LEVELS = [("Rookie", 0), ("Regular", 60), ("Playmaker", 200), ("Captain", 450), ("Legend", 900)]


@router.get("/turfs")
def saved(user: Player, db: Database):
    return [r["turf_id"] for r in db.all("select turf_id from favorite_turf where user_id = %s order by created_at desc", user["user_id"])]


@router.put("/turfs/{turf_id}")
def save(turf_id: int, user: Player, db: Database):
    limit(db, f"save:{user['user_id']}", 120, 15)
    db.val("select 1 from turf where turf_id = %s and is_active", turf_id) or fail(404, "Turf not found.")
    db.run("insert into favorite_turf (user_id, turf_id) values (%s, %s) on conflict do nothing", user["user_id"], turf_id)
    return {"ok": True}


@router.delete("/turfs/{turf_id}")
def forget(turf_id: int, user: Player, db: Database):
    db.run("delete from favorite_turf where user_id = %s and turf_id = %s", user["user_id"], turf_id)
    return {"ok": True}


class Alert(Input):
    slot_id: int
    play_date: date


def _taken(db: DB, slot_id: int, turf_id: int, day: date) -> bool:
    return bool(db.val(f"select 1 from booking b where b.slot_id = %s and b.play_date = %s and {LIVE}", slot_id, day)) \
        or blocked(db, slot_id, day) or tournament_on(db, turf_id, day)


@router.get("/alerts")
def alerts(user: Player, db: Database):
    return db.all("""select a.slot_id, a.play_date, s.start_time, t.turf_id, t.name as turf_name from slot_alert a join slot s using (slot_id) join turf t using (turf_id)
                     where a.user_id = %s and a.play_date >= %s order by a.play_date, s.start_time""", user["user_id"], today())


@router.post("/alerts", status_code=201)
def watch(body: Alert, user: Player, db: Database):
    """Tells the player if a taken slot opens up again."""
    limit(db, f"alert:{user['user_id']}", 30, 15)
    s = db.one("select s.start_time, s.turf_id from slot s join turf t using (turf_id) where s.slot_id = %s and s.is_active and t.is_active", body.slot_id) or fail(404, "That slot does not exist.")
    if has_started(body.play_date, s["start_time"]) or body.play_date > today() + timedelta(days=60):
        fail(422, "Please pick a slot within the next 60 days.")
    if not _taken(db, body.slot_id, s["turf_id"], body.play_date):
        fail(409, "Good news, that slot is free right now.")
    if db.val("select count(*) from slot_alert where user_id = %s", user["user_id"]) >= 20:
        fail(409, "You can watch up to 20 slots at a time.")
    db.run("insert into slot_alert (user_id, slot_id, play_date) values (%s, %s, %s) on conflict do nothing", user["user_id"], body.slot_id, body.play_date)
    return {"ok": True}


@router.delete("/alerts/{slot_id}")
def unwatch(slot_id: int, day: date, user: Player, db: Database):
    db.run("delete from slot_alert where user_id = %s and slot_id = %s and play_date = %s", user["user_id"], slot_id, day)
    return {"ok": True}


def _streaks(days: list[date]) -> tuple[int, int]:
    """Weeks in a row with at least one match: the current run and the best one. Weeks start on Monday."""
    weeks = sorted({d - timedelta(days=d.weekday()) for d in days})
    best = run = 0
    last = None
    for w in weeks:
        run = run + 1 if last and w - last == timedelta(days=7) else 1
        best, last = max(best, run), w
    this_week = today() - timedelta(days=today().weekday())
    return (run if last and this_week - last <= timedelta(days=7) else 0), best


@router.get("/card")
def card(user: Player, db: Database):
    uid = user["user_id"]
    games = db.all(f"select * from ({PLAYED}) x where user_id = %s order by play_date, start_time", now().replace(tzinfo=None), uid)
    more = db.one("""select
        (select count(*) from event e where e.creator_id = %s and e.status = 'confirmed') as organised,
        (select count(*) from friendship where %s in (requester_id, addressee_id) and status = 'accepted') as friends,
        (select count(*) from turf_review where user_id = %s) as reviews,
        (select count(*) from tournament_registration r join tournament t using (tournament_id) where r.user_id = %s and r.status = 'confirmed' and t.play_date < %s) as cups,
        (select coalesce(round(avg(rating), 1), 0) from player_review where player_id = %s) as rating,
        (select s.name from users u join sport s on s.sport_id = u.favorite_sport where u.user_id = %s) as sport,
        (select created_at from users where user_id = %s) as since""", uid, uid, uid, uid, today(), uid, uid, uid)
    streak, best = _streaks([g["play_date"] for g in games])
    turfs = Counter(g["turf_name"] for g in games)
    points = 10 * len(games) + 15 * more["organised"] + 5 * more["reviews"] + 20 * more["cups"]
    at = max(i for i, (_, need) in enumerate(LEVELS) if points >= need)
    month, months = today().replace(day=1), []
    for _ in range(6):
        months.append({"month": f"{month:%Y-%m}", "count": sum(g["play_date"].replace(day=1) == month for g in games)})
        month = (month - timedelta(days=1)).replace(day=1)
    goals = [("First whistle", "Play your first match", len(games), 1), ("Ten up", "Play 10 matches", len(games), 10), ("Half century", "Play 50 matches", len(games), 50),
             ("Ground hopper", "Play at 5 different turfs", len(turfs), 5), ("On a roll", "Play 4 weeks in a row", best, 4),
             ("Night owl", "Play 5 matches that start at 9 PM or later", sum(g["start_time"].hour >= 21 for g in games), 5),
             ("Early bird", "Play 5 matches that start before 9 AM", sum(g["start_time"].hour < 9 for g in games), 5),
             ("Organiser", "Fill and confirm 3 games", more["organised"], 3), ("Cup fighter", "Play a tournament", more["cups"], 1),
             ("Squad", "Make 10 friends", more["friends"], 10), ("Fair judge", "Review 3 turfs", more["reviews"], 3)]
    return more | {
        "name": user["name"], "user_id": uid, "matches": len(games), "turfs": len(turfs), "streak": streak, "best_streak": best, "points": points,
        "level": LEVELS[at][0], "level_number": at + 1, "level_from": LEVELS[at][1],
        "next_level": {"name": LEVELS[at + 1][0], "points": LEVELS[at + 1][1]} if at + 1 < len(LEVELS) else None,
        "home_turf": turfs.most_common(1)[0][0] if turfs else None, "months": months[::-1],
        "badges": [{"name": n, "how": h, "have": min(have, need), "need": need} for n, h, have, need in goals]}


@router.get("/table")
def table(user: Player, db: Database):
    """Most matches played this month. Shows first names and initials only."""
    rows = db.all(f"""select x.user_id, u.name, count(*) as matches, count(distinct x.turf_id) as turfs, rank() over (order by count(*) desc)::int as place
                      from ({PLAYED} and b.play_date >= %s) x join users u using (user_id) where u.suspended_at is null
                      group by x.user_id, u.name order by place, u.name""", now().replace(tzinfo=None), today().replace(day=1))
    for r in rows:
        r["me"] = r["user_id"] == user["user_id"]
        first, *rest = r["name"].split()
        r["name"] = f"{first} {rest[-1][0]}." if rest else first
    return {"top": rows[:10], "me": next((r for r in rows if r["me"]), None), "players": len(rows)}
