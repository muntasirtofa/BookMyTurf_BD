"""Friends, chat, player reviews and reports, blog and contact form."""
import math
from typing import Annotated, Literal

from fastapi import APIRouter, Query, Request
from pydantic import Field

from ..db import DB, Database
from ..domain import notify, tell_admins
from ..errors import fail
from ..fields import Email, ImageUrl, Input, line, text
from ..security import Player, User, client_ip, limit

router = APIRouter(tags=["community"])
Search = Annotated[str, Query(max_length=100)]
Category = Literal["training", "gear", "events", "health", "strategy", "reviews", "local-guide"]


# ───────────── Friends ─────────────
class PlayerReview(Input):
    rating: Annotated[int, Field(ge=1, le=5)]
    comment: text(1, 1000)


class Reason(Input):
    reason: text(5, 2000)


def are_friends(db: DB, a: int, b: int) -> bool:
    return bool(db.val("""select 1 from friendship where status = 'accepted'
                          and ((requester_id = %s and addressee_id = %s) or (requester_id = %s and addressee_id = %s))""", a, b, b, a))


def _player(db: DB, player_id: int, me: int) -> dict:
    if player_id == me:
        fail(422, "That is you!")
    return db.one("select user_id, name from users where user_id = %s and role = 'player'", player_id) or fail(404, "Player not found.")


@router.get("/friends")
def friends(user: Player, db: Database):
    uid = user["user_id"]
    rows = db.all("""select u.user_id, u.name, f.status::text as status, f.requester_id = %s as sent_by_me,
                            (select coalesce(round(avg(rating), 1), 0) from player_review where player_id = u.user_id) as rating,
                            exists (select from player_review where player_id = u.user_id and reviewer_id = %s) as reviewed
                     from friendship f join users u on u.user_id = case when f.requester_id = %s then f.addressee_id else f.requester_id end
                     where %s in (f.requester_id, f.addressee_id) order by u.name""", uid, uid, uid, uid)
    return {"friends": [r for r in rows if r["status"] == "accepted"],
            "received": [r for r in rows if r["status"] == "pending" and not r["sent_by_me"]],
            "sent": [r for r in rows if r["status"] == "pending" and r["sent_by_me"]]}


@router.get("/players")
def find_players(user: Player, db: Database, q: Search = ""):
    """People you could add. Never includes emails or phone numbers."""
    uid = user["user_id"]
    return db.all("""select u.user_id, u.name, s.name as favorite_sport,
                            (select coalesce(round(avg(rating), 1), 0) from player_review where player_id = u.user_id) as rating
                     from users u left join sport s on s.sport_id = u.favorite_sport
                     where u.role = 'player' and u.user_id <> %s and strpos(lower(u.name), lower(%s)) > 0
                       and not exists (select from friendship f where (f.requester_id = %s and f.addressee_id = u.user_id)
                                                                   or (f.addressee_id = %s and f.requester_id = u.user_id))
                     order by u.name limit 30""", uid, q.strip(), uid, uid)


@router.post("/friends/{player_id}", status_code=201)
def request_friend(player_id: int, user: Player, db: Database):
    limit(db, f"friend:{user['user_id']}", 40, 60)
    _player(db, player_id, user["user_id"])
    db.run("insert into friendship (requester_id, addressee_id) values (%s, %s)", user["user_id"], player_id)
    notify(db, [player_id], "friend_request", f'{user["name"]} sent you a friend request.', "/app/friends", user["user_id"])
    return {"ok": True}


@router.post("/friends/{player_id}/accept")
def accept_friend(player_id: int, user: Player, db: Database):
    if not db.run("update friendship set status = 'accepted' where requester_id = %s and addressee_id = %s and status = 'pending'",
                  player_id, user["user_id"]):
        fail(404, "That friend request is no longer there.")
    notify(db, [player_id], "friend_accepted", f'{user["name"]} accepted your friend request.', "/app/friends", user["user_id"])
    return {"ok": True}


@router.delete("/friends/{player_id}")
def remove_friend(player_id: int, user: Player, db: Database):
    """Declines a request, takes back your own, or ends a friendship."""
    uid = user["user_id"]
    if not db.run("""delete from friendship where (requester_id = %s and addressee_id = %s) or (requester_id = %s and addressee_id = %s)""",
                  uid, player_id, player_id, uid):
        fail(404, "You are not connected to this player.")
    return {"ok": True}


@router.post("/friends/{player_id}/invite")
def invite_to_play(player_id: int, user: Player, db: Database):
    limit(db, f"invite:{user['user_id']}", 20, 60)
    if not are_friends(db, user["user_id"], player_id):
        fail(403, "You can only invite friends.")
    notify(db, [player_id], "play_invite", f'{user["name"]} wants to play with you! Send a message to plan a game.',
           f"/app/chat?with={user['user_id']}", user["user_id"])
    return {"ok": True}


@router.post("/players/{player_id}/reviews", status_code=201)
def review_player(player_id: int, body: PlayerReview, user: Player, db: Database):
    if not are_friends(db, user["user_id"], player_id):
        fail(403, "You can only review your friends.")
    db.run("insert into player_review (reviewer_id, player_id, rating, comment) values (%s, %s, %s, %s)",
           user["user_id"], player_id, body.rating, body.comment)
    notify(db, [player_id], "review", f'{user["name"]} gave you a {body.rating}-star review.', "/app/reviews", user["user_id"])
    return {"ok": True}


@router.post("/players/{player_id}/report", status_code=201)
def report_player(player_id: int, body: Reason, user: Player, db: Database):
    limit(db, f"report:{user['user_id']}", 10, 60)
    _player(db, player_id, user["user_id"])
    db.run("insert into report (reporter_id, type, reported_user_id, description) values (%s, 'user', %s, %s)",
           user["user_id"], player_id, body.reason)
    tell_admins(db, "report", f'{user["name"]} reported a player.', "/admin/reports", "New report to check")
    return {"ok": True}


# ───────────── Chat ─────────────
class Message(Input):
    message: text(1, 2000)


@router.get("/chats")
def conversations(user: Player, db: Database):
    uid = user["user_id"]
    return db.all("""select u.user_id, u.name, m.message as last_message, m.sent_at as last_time, m.sender_id = %s as last_from_me,
                            (select count(*) from chat c where c.sender_id = u.user_id and c.receiver_id = %s and c.read_at is null) as unread
                     from friendship f
                     join users u on u.user_id = case when f.requester_id = %s then f.addressee_id else f.requester_id end
                     left join lateral (select * from chat c where least(c.sender_id, c.receiver_id) = least(u.user_id, %s)
                                          and greatest(c.sender_id, c.receiver_id) = greatest(u.user_id, %s)
                                        order by c.chat_id desc limit 1) m on true
                     where %s in (f.requester_id, f.addressee_id) and f.status = 'accepted'
                     order by m.sent_at desc nulls last, u.name""", uid, uid, uid, uid, uid, uid)


@router.get("/chats/{friend_id}")
def messages(friend_id: int, user: Player, db: Database, after: int = 0, before: int | None = None):
    """The latest 100 messages, those newer than `after`, or the 100 just before `before`. Opening a chat marks it as read."""
    uid = user["user_id"]
    if not are_friends(db, uid, friend_id):
        fail(403, "You can only chat with friends.")
    rows = db.all("""select chat_id, sender_id = %s as mine, message, sent_at from chat
                     where least(sender_id, receiver_id) = least(%s::bigint, %s) and greatest(sender_id, receiver_id) = greatest(%s::bigint, %s)
                       and chat_id > %s and (%s::bigint is null or chat_id < %s) order by chat_id desc limit 100""",
                  uid, uid, friend_id, uid, friend_id, after, before, before)
    db.run("update chat set read_at = now() where sender_id = %s and receiver_id = %s and read_at is null", friend_id, uid)
    return rows[::-1]


@router.post("/chats/{friend_id}", status_code=201)
def send(friend_id: int, body: Message, user: Player, db: Database):
    limit(db, f"chat:{user['user_id']}", 60, 1)
    if not are_friends(db, user["user_id"], friend_id):
        fail(403, "You can only chat with friends.")
    return db.one("insert into chat (sender_id, receiver_id, message) values (%s, %s, %s) returning chat_id, true as mine, message, sent_at",
                  user["user_id"], friend_id, body.message)


# ───────────── Blog ─────────────
class Post(Input):
    title: line(3, 255)
    category: Category
    content: text(20, 20000)
    image_url: ImageUrl = None


def _post(row: dict, full: bool) -> dict:
    content = row["content"]
    row["read_minutes"] = max(1, math.ceil(len(content.split()) / 200))
    if not full:
        flat = " ".join(row.pop("content").split())
        row["excerpt"] = flat if len(flat) <= 160 else flat[:160].rsplit(" ", 1)[0] + "…"
    return row


_BLOG = """select b.blog_id, b.user_id, b.title, b.category, b.content, b.image_url, b.created_at,
                  coalesce(u.name, 'BookMyTurf BD') as author from blog b left join users u using (user_id) """


@router.get("/blogs")
def blogs(db: Database, q: Search = "", category: Category | None = None, author: int | None = None):
    rows = db.all(_BLOG + """where (strpos(lower(b.title), lower(%s)) > 0 or strpos(lower(b.content), lower(%s)) > 0)
                               and (%s::text is null or b.category = %s) and (%s::bigint is null or b.user_id = %s) order by b.created_at desc limit 100""",
                  q.strip(), q.strip(), category, category, author, author)
    return [_post(r, False) for r in rows]


@router.get("/blogs/{blog_id}")
def blog(blog_id: int, db: Database):
    return _post(db.one(_BLOG + "where b.blog_id = %s", blog_id) or fail(404, "Article not found."), True)


@router.post("/blogs", status_code=201)
def write_blog(body: Post, user: User, db: Database):
    limit(db, f"blog:{user['user_id']}", 10, 60)
    return {"blog_id": db.val("insert into blog (user_id, title, category, content, image_url) values (%s, %s, %s, %s, %s) returning blog_id",
                              user["user_id"], body.title, body.category, body.content, body.image_url)}


@router.delete("/blogs/{blog_id}")
def delete_blog(blog_id: int, user: User, db: Database):
    if not db.run("delete from blog where blog_id = %s and user_id = %s", blog_id, user["user_id"]):
        fail(404, "Article not found.")
    return {"ok": True}


# ───────────── Contact ─────────────
class Contact(Input):
    name: line(2, 100)
    email: Email
    phone: line(0, 20) = ""
    message: text(5, 3000)
    website: str = ""   # hidden field: people leave it empty, spam bots fill it in


@router.post("/contact", status_code=201)
def contact(body: Contact, request: Request, db: Database):
    limit(db, f"contact:{client_ip(request)}", 5, 60)
    if not body.website:
        db.run("insert into contact_query (name, email, phone, message) values (%s, %s, %s, %s)",
               body.name, body.email, body.phone or None, body.message)
        tell_admins(db, "message", f"New message from {body.name}. Read and answer it in your panel.", "/admin/messages", "New message from the contact page")
    return {"ok": True}
