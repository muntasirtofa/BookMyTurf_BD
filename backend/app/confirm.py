"""Proves that an email address belongs to the person who typed it, with a code sent there.

Answers are the same whether or not the address already has an account. Its owner is told by email instead.
"""
import secrets

from fastapi import BackgroundTasks
from psycopg.types.json import Jsonb

from . import mail
from .db import DB
from .errors import fail
from .security import check_password, hash_password, limit, token_hash

MINUTES, MAX_TRIES = 30, 5


def limit_address(db: DB, email: str) -> None:
    """Nobody's inbox can be flooded. Call it before changing anything, because it commits."""
    limit(db, f"confirm:{email}", 5, 60)


def _send(db: DB, later: BackgroundTasks, email: str) -> str:
    """Emails a code and returns its hash. An address that is taken gets a note instead, and a code nobody ever sees."""
    otp = f"{secrets.randbelow(10**6):06d}"
    if name := db.val("select name from users where email = %s", email):
        later.add_task(mail.send, email, name, "You already have an account",
                       "Someone just tried to use this email address for a BookMyTurf BD account, but it already has one.\n\n"
                       "If it was you, log in instead. You can choose a new password there if you forgot yours. If it was not you, ignore this email.", "/login")
    else:   # greets nobody by name: a stranger may have typed that name to send a message to this address
        later.add_task(mail.send, email, "new member", "Confirm your email address",
                       f"Your code is {otp}\n\nIt works for {MINUTES} minutes. Never give it to anyone.\n\nIf you did not ask for it, ignore this email and nothing will happen.")
    return hash_password(otp)


def ask(db: DB, later: BackgroundTasks, email: str, *, data: dict | None = None, user_id: int | None = None) -> str:
    token = secrets.token_urlsafe(32)
    db.run("delete from email_confirm where expires_at < now() or user_id = %s", user_id)
    db.run("insert into email_confirm (token_hash, email, otp_hash, user_id, data, expires_at) values (%s, %s, %s, %s, %s, now() + make_interval(mins => %s))",
           token_hash(token), email, _send(db, later, email), user_id, Jsonb(data) if data else None, MINUTES)
    return token


def again(db: DB, later: BackgroundTasks, token: str) -> None:
    email = db.val("select email from email_confirm where token_hash = %s and expires_at > now()", token_hash(token)) or fail(400, "This took too long. Please start again.")
    limit_address(db, email)
    db.run("update email_confirm set otp_hash = %s, attempts = 0, expires_at = now() + make_interval(mins => %s) where token_hash = %s",
           _send(db, later, email), MINUTES, token_hash(token))


def check(db: DB, token: str, otp: str, user_id: int | None = None) -> dict:
    """Returns what was waiting for this code, once."""
    row = db.one("select * from email_confirm where token_hash = %s and user_id is not distinct from %s and expires_at > now() for update", token_hash(token), user_id)
    if not row:
        fail(400, "This took too long. Please start again.")
    if row["attempts"] >= MAX_TRIES:
        fail(400, "Too many wrong codes. Please ask for a new one.")
    if not check_password(otp, row["otp_hash"]):
        db.run("update email_confirm set attempts = attempts + 1 where token_hash = %s", row["token_hash"])
        db.commit()   # keep the count even though this request fails
        fail(400, "That code is not right. Use the newest email we sent you.")
    db.run("delete from email_confirm where email = %s", row["email"])
    return row
