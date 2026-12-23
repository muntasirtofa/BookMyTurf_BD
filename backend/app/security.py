"""Passwords, login sessions, access checks and rate limits."""
import base64
import hashlib
import hmac
import secrets
from typing import Annotated

from fastapi import Depends, Request, Response

from .config import settings
from .db import DB, Database
from .errors import fail

SESSION_DAYS = {"admin": 1}   # everyone else stays logged in for 7 days
_N, _R, _P = 2**15, 8, 3   # scrypt cost, as recommended by OWASP


def cookie_name() -> str:
    # The __Host- prefix makes browsers insist on HTTPS and refuse subdomain tricks.
    return "__Host-bmt" if settings.secure_cookies else "bmt"


def _scrypt(password: str, salt: bytes, n: int, r: int, p: int) -> bytes:
    return hashlib.scrypt(password.encode(), salt=salt, n=n, r=r, p=p, maxmem=256 * n * r, dklen=32)


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    enc = lambda b: base64.b64encode(b).decode()
    return f"scrypt${_N}${_R}${_P}${enc(salt)}${enc(_scrypt(password, salt, _N, _R, _P))}"


_DUMMY = hash_password(secrets.token_hex(16))


def check_password(password: str, stored: str | None) -> bool:
    """Takes the same time whether or not the account exists."""
    _, n, r, p, salt, digest = (stored or _DUMMY).split("$")
    got = _scrypt(password, base64.b64decode(salt), int(n), int(r), int(p))
    return hmac.compare_digest(got, base64.b64decode(digest)) and stored is not None


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def start_session(db: DB, request: Request, response: Response, user_id: int, role: str) -> None:
    token, days = secrets.token_urlsafe(32), SESSION_DAYS.get(role, 7)
    db.run("delete from session where expires_at < now() or token_hash = %s", token_hash(request.cookies.get(cookie_name(), "")))
    db.run("insert into session (token_hash, user_id, expires_at) values (%s, %s, now() + make_interval(days => %s))",
           token_hash(token), user_id, days)
    response.set_cookie(cookie_name(), token, max_age=days * 86400, path="/",
                        httponly=True, secure=settings.secure_cookies, samesite="lax")


def end_session(db: DB, request: Request, response: Response) -> None:
    if token := request.cookies.get(cookie_name()):
        db.run("delete from session where token_hash = %s", token_hash(token))
    response.delete_cookie(cookie_name(), path="/", httponly=True, secure=settings.secure_cookies, samesite="lax")


def end_other_sessions(db: DB, request: Request, user_id: int) -> None:
    keep = token_hash(request.cookies.get(cookie_name(), ""))
    db.run("delete from session where user_id = %s and token_hash <> %s", user_id, keep)


def void_reset_codes(db: DB, user_id: int) -> None:
    db.run("update password_reset set used_at = now() where user_id = %s and used_at is null", user_id)
    db.run("delete from email_confirm where user_id = %s", user_id)   # and any email change that is still waiting


def optional_user(request: Request, db: Database) -> dict | None:
    token = request.cookies.get(cookie_name())
    if not token:
        return None
    return db.one("""select u.user_id, u.name, u.email, u.role::text as role
                     from session s join users u using (user_id)
                     where s.token_hash = %s and s.expires_at > now() and u.suspended_at is null""", token_hash(token))


def current_user(user: Annotated[dict | None, Depends(optional_user, scope="function")]) -> dict:
    return user or fail(401, "Please log in first.")


def _role(role: str):
    def check(user: Annotated[dict, Depends(current_user, scope="function")]) -> dict:
        if user["role"] != role:
            fail(403, f"This is only available to {role} accounts.")
        return user
    return check


MaybeUser = Annotated[dict | None, Depends(optional_user, scope="function")]
User = Annotated[dict, Depends(current_user, scope="function")]
Player = Annotated[dict, Depends(_role("player"), scope="function")]
Owner = Annotated[dict, Depends(_role("owner"), scope="function")]
Admin = Annotated[dict, Depends(_role("admin"), scope="function")]


def client_ip(request: Request) -> str:
    if settings.on_vercel:   # set by Vercel itself, visitors cannot fake it
        return request.headers.get("x-real-ip") or "unknown"
    return request.client.host if request.client else "unknown"


def limit(db: DB, key: str, hits: int, minutes: int) -> None:
    """Call this before anything else: it commits, so that failed requests are counted too."""
    n = db.val("""insert into rate_limit (bucket) values (%s)
                  on conflict (bucket) do update set
                    hits = case when rate_limit.window_start < now() - make_interval(mins => %s) then 1 else rate_limit.hits + 1 end,
                    window_start = case when rate_limit.window_start < now() - make_interval(mins => %s) then now() else rate_limit.window_start end
                  returning hits""", key[:300], minutes, minutes)
    if secrets.randbelow(200) == 0:
        db.run("delete from rate_limit where window_start < now() - interval '1 day'")
    db.commit()
    if n > hits:
        fail(429, f"Too many attempts. Please wait {minutes} minutes and try again.")
