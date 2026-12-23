"""Tournaments: browsing and team registration."""
from fastapi import APIRouter

from .. import payments
from ..db import DB, Database
from ..domain import HOLD_MINUTES, LIVE_REG, notify, sweep, today
from ..errors import fail
from ..fields import Email, Input, Phone, line
from ..security import MaybeUser, Player, limit

router = APIRouter(prefix="/tournaments", tags=["tournaments"])

BASE = f"""
  select o.tournament_id, o.name, sp.name as sport, o.play_date, o.start_time, o.reg_deadline, o.num_teams, o.players_per_team,
         o.substitutes, o.prize_pool, o.entry_fee, o.advance_fee, o.description, o.image_url, o.cancelled_at is not null as cancelled,
         o.turf_id, t.name as turf_name, t.location, w.business_name as organiser,
         (select count(*) from tournament_registration r where r.tournament_id = o.tournament_id and {LIVE_REG}) as team_count,
         (select r.status::text from tournament_registration r where r.tournament_id = o.tournament_id and r.user_id = %s and {LIVE_REG}) as my_status
  from tournament o join sport sp using (sport_id) join turf t on t.turf_id = o.turf_id join owner w on w.owner_id = o.creator_id """


class Registration(Input):
    team_name: line(2, 100)
    captain_name: line(2, 100)
    captain_phone: Phone
    captain_email: Email


def _shape(t: dict) -> dict:
    t["is_full"] = t["team_count"] >= t["num_teams"]
    t["is_open"] = not t["cancelled"] and not t["is_full"] and t["reg_deadline"] >= today()
    return t


@router.get("")
def upcoming(user: MaybeUser, db: Database):
    return [_shape(t) for t in db.all(BASE + "where o.cancelled_at is null and o.play_date >= %s order by o.play_date limit 100",
                                      user and user["user_id"], today())]


@router.get("/registrations")
def my_registrations(user: Player, db: Database):
    sweep(db)
    return db.all("""select r.reg_id, r.tournament_id, o.name as tournament_name, t.name as turf_name, o.play_date, o.start_time,
                            r.team_name, r.status::text as status, r.reg_code, o.entry_fee,
                            coalesce(p.paid, 0) as paid, coalesce(p.refund_due, 0) as refund_due
                     from tournament_registration r join tournament o using (tournament_id) join turf t on t.turf_id = o.turf_id
                     left join lateral (select sum(amount) filter (where status = 'completed') as paid,
                                               sum(amount) filter (where status = 'refund_due') as refund_due
                                        from payment where reg_id = r.reg_id) p on true
                     where r.user_id = %s and (r.status <> 'expired' or p.refund_due is not null)
                     order by o.play_date desc""", user["user_id"])


@router.get("/{tournament_id}")
def detail(tournament_id: int, user: MaybeUser, db: Database):
    return _shape(db.one(BASE + "where o.tournament_id = %s", user and user["user_id"], tournament_id) or fail(404, "Tournament not found."))


def _locked(db: DB, tournament_id: int) -> dict:
    return db.one("select * from tournament where tournament_id = %s for update", tournament_id) or fail(404, "Tournament not found.")


@router.post("/{tournament_id}/register", status_code=201)
def register(tournament_id: int, body: Registration, user: Player, db: Database):
    limit(db, f"book:{user['user_id']}", 20, 15)
    sweep(db, force=True)
    t = _locked(db, tournament_id)   # teams register one at a time, so it can never overfill
    if t["cancelled_at"]:
        fail(409, "This tournament was cancelled.")
    if t["reg_deadline"] < today():
        fail(409, "Registration has closed.")
    if db.val(f"select 1 from tournament_registration r where r.tournament_id = %s and r.user_id = %s and {LIVE_REG}", tournament_id, user["user_id"]):
        fail(409, "You have already registered for this tournament.")
    if db.val(f"select count(*) from tournament_registration r where r.tournament_id = %s and {LIVE_REG}", tournament_id) >= t["num_teams"]:
        fail(409, "This tournament is full.")
    free = t["advance_fee"] == 0
    reg_id = db.val("""insert into tournament_registration (tournament_id, user_id, team_name, captain_name, captain_phone, captain_email, status, hold_expires_at)
                       values (%s, %s, %s, %s, %s, %s, %s, now() + make_interval(mins => %s)) returning reg_id""",
                    tournament_id, user["user_id"], body.team_name, body.captain_name, body.captain_phone, body.captain_email,
                    "pending" if free else "awaiting_payment", HOLD_MINUTES)
    if free:
        notify(db, [t["creator_id"]], "tournament", f'Team "{body.team_name}" registered for "{t["name"]}". Please approve it.', "/owner/tournaments", user["user_id"], email="New team to approve")
        return {"reg_id": reg_id, "redirect_url": None}
    return {"reg_id": reg_id, **payments.start(db, user, t["advance_fee"], f"Registration for {t['name']}", reg_id=reg_id)}


@router.post("/registrations/{reg_id}/pay")
def resume_payment(reg_id: int, user: Player, db: Database):
    limit(db, f"book:{user['user_id']}", 20, 15)
    r = db.one("""select o.name, o.advance_fee from tournament_registration r join tournament o using (tournament_id)
                  where r.reg_id = %s and r.user_id = %s and r.status = 'awaiting_payment' and r.hold_expires_at > now()
                  for update of r""", reg_id, user["user_id"])
    if not r:
        fail(409, "This registration is no longer waiting for payment. Please register again.")
    return payments.start(db, user, r["advance_fee"], f"Registration for {r['name']}", reg_id=reg_id)
