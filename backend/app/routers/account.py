"""The logged-in person's own profile, stats and notifications."""
from typing import Annotated, Literal

from fastapi import APIRouter, BackgroundTasks, Request
from pydantic import Field

from .. import confirm, mail
from ..config import settings
from ..db import DB, Database
from ..domain import now, sweep, today
from ..errors import fail
from ..fields import Email, Input, Password, Phone, line
from ..security import MaybeUser, User, check_password, end_other_sessions, hash_password, limit, void_reset_codes
from .auth import Confirm, Sport, password_changed

router = APIRouter(prefix="/me", tags=["account"])


class Profile(Input):
    name: line(2, 100)
    email: Email
    phones: Annotated[list[Phone], Field(max_length=2)]
    gender: Literal["male", "female", "other"] | None = None
    favorite_sport: Sport | None = None
    business_name: line(2, 150) | None = None
    current_password: Annotated[str, Field(max_length=128)] | None = None
    new_password: Password | None = None
    email_updates: bool | None = None   # left out: stays as it is


@router.get("/session")
def session(user: MaybeUser):
    return {"user": user}


@router.get("")
def me(user: User, db: Database):
    uid = user["user_id"]
    profile = db.one("""select u.user_id, u.name, u.email, u.role::text as role, u.gender, s.name as favorite_sport,
                               u.created_at, u.email_updates, o.business_name,
                               coalesce((select array_agg(phone_number order by phone_id) from user_phone p where p.user_id = u.user_id), '{}') as phones
                        from users u left join sport s on s.sport_id = u.favorite_sport
                        left join owner o on o.owner_id = u.user_id where u.user_id = %s""", uid)
    if user["role"] == "player":
        profile["stats"] = db.one("""select
            (select count(*) from event_participant p join event e using (event_id) where p.user_id = %s and e.status <> 'cancelled') as events_joined,
            (select count(*) from booking b join slot s using (slot_id)
               where b.status = 'confirmed' and b.play_date + s.start_time + interval '1 hour' <= %s
                 and (b.user_id = %s or exists (select from event_participant p where p.event_id = b.event_id and p.user_id = %s))) as matches_played,
            (select count(*) from friendship where %s in (requester_id, addressee_id) and status = 'accepted') as friends,
            (select coalesce(round(avg(rating), 1), 0) from player_review where player_id = %s) as rating""", uid, now().replace(tzinfo=None), uid, uid, uid, uid)
    elif user["role"] == "owner":
        profile["stats"] = db.one("""select
            (select count(*) from turf where owner_id = %s and is_active) as total_turfs,
            (select count(*) from booking b join turf t using (turf_id) where t.owner_id = %s and b.status in ('pending', 'confirmed')) as total_bookings,
            (select coalesce(sum(p.amount), 0) from payment p
               left join booking b using (booking_id) left join turf t on t.turf_id = b.turf_id
               left join tournament_registration r on r.reg_id = p.reg_id left join tournament o on o.tournament_id = r.tournament_id
               where p.status = 'completed' and coalesce(t.owner_id, o.creator_id) = %s) as revenue,
            (select coalesce(round(avg(rating), 1), 0) from turf_review r join turf t using (turf_id) where t.owner_id = %s) as rating""",
            uid, uid, uid, uid)
    return profile


def _email_changed(db: DB, request: Request, user: dict) -> None:
    """Tells the old address, in case someone else did this, and logs out every other device."""
    mail.queue(db, user["email"], user["name"], "Your email address was changed", "The email address of your BookMyTurf BD account was just changed.\n\nIf this was not you, please contact us straight away.", "/contact")
    end_other_sessions(db, request, user["user_id"])
    void_reset_codes(db, user["user_id"])   # one sent to the old address must not open the account


@router.post("/email")
def confirm_email(body: Confirm, user: User, request: Request, db: Database):
    """The second half of changing an email address: the code sent to the new one."""
    limit(db, f"reauth:{user['user_id']}", 8, 15)
    new = confirm.check(db, body.token, body.otp, user["user_id"])["email"]
    db.run("update users set email = %s where user_id = %s", new, user["user_id"])
    _email_changed(db, request, user)
    return {"ok": True}


@router.patch("")
def update(body: Profile, user: User, request: Request, later: BackgroundTasks, db: Database):
    uid, moving = user["user_id"], body.email != user["email"]
    wait = moving and settings.email_enabled   # the old address stays until the new one is confirmed
    if not body.phones and user["role"] != "admin":
        fail(422, "Please keep at least one phone number.")
    if body.new_password or moving:
        limit(db, f"reauth:{uid}", 8, 15)
        stored = db.val("select password_hash from users where user_id = %s", uid)
        if not body.current_password or not check_password(body.current_password, stored):
            fail(403, "Enter your current password to change your email or password.")
        if wait:
            confirm.limit_address(db, body.email)
    db.run("""update users set name = %s, email = %s, gender = %s, email_updates = coalesce(%s, email_updates),
              favorite_sport = (select sport_id from sport where name = %s) where user_id = %s""",
           body.name, user["email"] if wait else body.email, body.gender, body.email_updates, body.favorite_sport, uid)
    if moving and not wait:
        _email_changed(db, request, user)
    if body.new_password:
        db.run("update users set password_hash = %s where user_id = %s", hash_password(body.new_password), uid)
        end_other_sessions(db, request, uid)
        void_reset_codes(db, uid)
        password_changed(db, user["email"] if wait else body.email, body.name)
    db.run("delete from user_phone where user_id = %s", uid)
    for phone in dict.fromkeys(body.phones):
        db.run("insert into user_phone (user_id, phone_number) values (%s, %s)", uid, phone)
    if user["role"] == "owner" and body.business_name:
        db.run("update owner set business_name = %s where owner_id = %s", body.business_name, uid)
    if wait:
        return {"ok": True, "confirm": confirm.ask(db, later, body.email, user_id=uid)}
    return {"ok": True}


@router.get("/badges")
def badges(user: User, db: Database):
    sweep(db)   # every open page asks for this, so alerts go out without a background job
    return db.one("""select (select count(*) from notification where recipient_id = %s and not is_read) as notifications,
                            (select count(distinct sender_id) from chat where receiver_id = %s and read_at is null) as chats""",
                  user["user_id"], user["user_id"])


@router.get("/notifications")
def notifications(user: User, db: Database):
    return db.all("""select notification_id, type, message, link, is_read, created_at from notification
                     where recipient_id = %s order by created_at desc, notification_id desc limit 50""", user["user_id"])


@router.post("/notifications/read")
def read_all(user: User, db: Database):
    db.run("update notification set is_read = true where recipient_id = %s and not is_read", user["user_id"])
    return {"ok": True}


@router.post("/notifications/{notification_id}/read")
def read_one(notification_id: int, user: User, db: Database):
    db.run("update notification set is_read = true where notification_id = %s and recipient_id = %s", notification_id, user["user_id"])
    return {"ok": True}


@router.get("/announcements")
def announcements(user: User, db: Database):
    return db.all("""select announcement_id, message from announcement where ends_on >= %s and audience in ('all', %s)
                     order by announcement_id desc limit 3""", today(), user["role"])


@router.get("/reviews")
def my_reviews(user: User, db: Database):
    rows = db.all("""select r.player_review_id, r.rating, r.comment, r.created_at, u.name as reviewer_name
                     from player_review r join users u on u.user_id = r.reviewer_id
                     where r.player_id = %s order by r.created_at desc limit 100""", user["user_id"])
    average = db.val("select coalesce(round(avg(rating), 1), 0) from player_review where player_id = %s", user["user_id"])
    return {"average": average, "reviews": rows}
