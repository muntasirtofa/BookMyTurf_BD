"""Moderation. Only accounts created with manage.py can have the admin role."""
from typing import Literal

from fastapi import APIRouter

from .. import mail
from ..config import settings
from ..db import Database
from ..domain import notify
from ..errors import fail
from ..fields import Input, line, text
from ..security import Admin
from .owner import cancel_tournament

router = APIRouter(prefix="/admin", tags=["admin"])


class Remove(Input):
    reason: line(5, 500)


class Message(Input):
    message: text(5, 2000)


@router.get("/posts")
def posts(user: Admin, db: Database):
    return db.all("""
        select 'event' as source, e.event_id as id, e.name, e.type, s.name as sport, u.name as creator, e.status::text as status, e.created_at, e.description, e.image_url,
               (select max(play_date) from booking b where b.event_id = e.event_id) as play_date
        from event e join sport s using (sport_id) join users u on u.user_id = e.creator_id where e.status <> 'cancelled'
        union all
        select 'tournament', o.tournament_id, o.name, 'tournament', s.name, w.business_name, 'open', o.created_at, o.description, o.image_url, o.play_date
        from tournament o join sport s using (sport_id) join owner w on w.owner_id = o.creator_id where o.cancelled_at is null
        order by created_at desc limit 300""")


@router.get("/blogs")
def blogs(user: Admin, db: Database):
    return db.all("""select b.blog_id as id, b.title, b.category, b.created_at, coalesce(u.name, 'BookMyTurf BD') as author
                     from blog b left join users u using (user_id) order by b.created_at desc limit 300""")


@router.post("/{source}/{item_id}/remove")
def remove(source: Literal["event", "tournament", "blog"], item_id: int, body: Remove, user: Admin, db: Database):
    author = title = None
    if source == "event":
        b = db.one("select booking_id from booking where event_id = %s order by booking_id desc limit 1 for update", item_id)
        e = db.one("select * from event where event_id = %s and status <> 'cancelled' for update", item_id) or fail(404, "Event not found.")
        author, title = e["creator_id"], e["name"]
        db.run("update event set status = 'cancelled' where event_id = %s", item_id)
        if b:
            db.run("update booking set status = 'cancelled' where booking_id = %s and status in ('reserved', 'pending', 'confirmed')", b["booking_id"])
            db.run("update payment set status = 'refund_due' where booking_id = %s and status = 'completed'", b["booking_id"])
        others = db.all("select user_id from event_participant where event_id = %s and user_id <> %s", item_id, author)
        notify(db, [p["user_id"] for p in others], "event_cancelled", f'The event "{title}" was removed by our team.', "/app/feed")
    elif source == "tournament":
        t = db.one("select * from tournament where tournament_id = %s and cancelled_at is null for update", item_id) or fail(404, "Tournament not found.")
        author, title = t["creator_id"], t["name"]
        cancel_tournament(db, t, " by our team")
    else:
        p = db.one("delete from blog where blog_id = %s returning user_id, title", item_id) or fail(404, "Article not found.")
        author, title = p["user_id"], p["title"]
    emailed = False
    if author:
        notify(db, [author], "removed", f'"{title}" was removed by our team. Reason: {body.reason}')
        person = db.one("select name, email from users where user_id = %s", author)
        db.commit()
        emailed = mail.send(person["email"], person["name"], "Your content has been removed",
                            f'"{title}" was removed by our team for this reason:\n\n{body.reason}\n\nIf you have questions, please contact us.')
    return {"emailed": emailed}


@router.get("/users")
def users(user: Admin, db: Database, role: Literal["player", "owner"] = "player"):
    return db.all("""select u.user_id, u.name, u.email, u.created_at, o.business_name,
                            coalesce((select array_agg(t.name order by t.name) from turf t where t.owner_id = u.user_id and t.is_active), '{}') as turfs
                     from users u left join owner o on o.owner_id = u.user_id where u.role = %s::user_role order by u.name limit 1000""", role)


@router.get("/reports")
def reports(user: Admin, db: Database, type: Literal["user", "turf"] = "user"):
    return db.all("""select r.report_id, r.description, r.status, r.created_at, a.name as reporter_name, a.email as reporter_email,
                            coalesce(t.name, x.name) as reported_name, coalesce(w.email, x.email) as reported_email,
                            (select count(*) from report z where z.reported_user_id = r.reported_user_id or z.reported_turf_id = r.reported_turf_id) as report_count
                     from report r join users a on a.user_id = r.reporter_id
                     left join users x on x.user_id = r.reported_user_id
                     left join turf t on t.turf_id = r.reported_turf_id left join users w on w.user_id = t.owner_id
                     where r.type = %s::report_type order by r.status = 'pending' desc, r.created_at desc limit 300""", type)


@router.post("/reports/{report_id}/warn")
def warn(report_id: int, body: Message, user: Admin, db: Database):
    """Warns the reported player, or the owner of the reported turf."""
    r = db.one("""select r.type::text as type, t.name as turf_name, p.user_id, p.name, p.email from report r left join turf t on t.turf_id = r.reported_turf_id
                  join users p on p.user_id = coalesce(r.reported_user_id, t.owner_id) where r.report_id = %s""", report_id) or fail(404, "Report not found.")
    about = f'your turf "{r["turf_name"]}"' if r["type"] == "turf" else "your account"
    db.run("update report set status = 'warned' where report_id = %s", report_id)
    notify(db, [r["user_id"]], "warning", f"Warning about {about}: {body.message}")
    db.commit()
    return {"emailed": mail.send(r["email"], r["name"], "Warning from BookMyTurf BD",
                                 f"We received a report about {about}.\n\nMessage from our team:\n{body.message}\n\nPlease follow our community rules.")}


@router.delete("/reports/{report_id}")
def delete_report(report_id: int, user: Admin, db: Database):
    if not db.run("delete from report where report_id = %s", report_id):
        fail(404, "Report not found.")
    return {"ok": True}


@router.get("/queries")
def queries(user: Admin, db: Database):
    return db.all("select * from contact_query order by replied_at is not null, created_at desc limit 300")


@router.post("/queries/{query_id}/reply")
def reply(query_id: int, body: Message, user: Admin, db: Database):
    q = db.one("select * from contact_query where query_id = %s", query_id) or fail(404, "Message not found.")
    db.commit()
    if not settings.email_enabled:
        fail(503, "Email is not set up yet, so replies cannot be sent from here.")
    if not mail.send(q["email"], q["name"], "Reply to your message", f"Thank you for contacting us.\n\n{body.message}"):
        fail(502, "The email could not be sent. Please try again.")
    db.run("update contact_query set replied_at = now() where query_id = %s", query_id)
    return {"ok": True}


@router.delete("/queries/{query_id}")
def delete_query(query_id: int, user: Admin, db: Database):
    if not db.run("delete from contact_query where query_id = %s", query_id):
        fail(404, "Message not found.")
    return {"ok": True}
