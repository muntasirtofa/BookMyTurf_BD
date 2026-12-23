"""Sign up, log in, log out and password reset."""
import secrets
from typing import Annotated, Literal

from fastapi import APIRouter, BackgroundTasks, Request, Response
from pydantic import Field

from .. import confirm, mail
from ..config import settings
from ..db import DB, Database
from ..errors import fail
from ..fields import Email, Input, Password, Phone, line
from ..security import check_password, client_ip, end_session, hash_password, limit, start_session, void_reset_codes

router = APIRouter(prefix="/auth", tags=["auth"])
Sport = Literal["football", "cricket", "box-cricket", "tennis", "badminton"]
MAX_OTP_TRIES = 5


class SignUp(Input):
    first_name: line(1, 49)
    last_name: line(1, 49)
    email: Email
    phone: Phone
    password: Password
    role: Literal["player", "owner"] = "player"   # admins are created from the command line only
    gender: Literal["male", "female", "other"] | None = None
    favorite_sport: Sport | None = None
    business_name: line(2, 150) | None = None


class Login(Input):
    email: Email
    password: Annotated[str, Field(min_length=1, max_length=128)]


class Forgot(Input):
    email: Email


class Resend(Input):
    token: Annotated[str, Field(min_length=20, max_length=100)]


class Confirm(Resend):
    otp: Annotated[str, Field(pattern=r"^[0-9]{6}$")]


class Otp(Forgot):
    otp: Annotated[str, Field(pattern=r"^[0-9]{6}$")]


class Reset(Otp):
    new_password: Password


@router.post("/signup", status_code=201)
def signup(body: SignUp, request: Request, response: Response, later: BackgroundTasks, db: Database):
    """Without email set up there is no way to send a code, so the account is made straight away."""
    limit(db, f"signup:{client_ip(request)}", 10, 60)
    if body.role == "owner" and not body.business_name:
        fail(422, "Please enter your business name.")
    if settings.email_enabled:
        confirm.limit_address(db, body.email)
    data = body.model_dump(exclude={"password"}) | {"password_hash": hash_password(body.password)}
    if settings.email_enabled:
        return {"confirm": confirm.ask(db, later, body.email, data=data), "email": body.email}
    return _create(db, request, response, data)


@router.post("/confirm", status_code=201)
def confirm_signup(body: Confirm, request: Request, response: Response, db: Database):
    limit(db, f"otp:{client_ip(request)}", 20, 15)
    return _create(db, request, response, confirm.check(db, body.token, body.otp)["data"])


@router.post("/resend")
def resend(body: Resend, request: Request, later: BackgroundTasks, db: Database):
    limit(db, f"otp:{client_ip(request)}", 20, 15)
    confirm.again(db, later, body.token)
    return {"ok": True}


def _create(db: DB, request: Request, response: Response, d: dict) -> dict:
    name, email, role = f"{d['first_name']} {d['last_name']}", d["email"], d["role"]
    uid = db.val("""insert into users (name, email, password_hash, role, gender, favorite_sport)
                    values (%s, %s, %s, %s, %s, (select sport_id from sport where name = %s)) returning user_id""",
                 name, email, d["password_hash"], role, d["gender"], d["favorite_sport"])
    db.run("insert into user_phone (user_id, phone_number) values (%s, %s)", uid, d["phone"])
    if role == "owner":
        db.run("insert into owner (owner_id, business_name) values (%s, %s)", uid, d["business_name"])
    start_session(db, request, response, uid, role)
    hello = ("Your venue account is ready. Add your first turf with its hours and price, and players can book it straight away.", "/owner/turfs") if role == "owner" \
        else ("Your account is ready. Find a turf that is free when you want to play, book it, and bring your friends.", "/turfs")
    mail.queue(db, email, name, "Welcome to BookMyTurf BD", *hello)
    return {"user_id": uid, "name": name, "email": email, "role": role}


@router.post("/login")
def login(body: Login, request: Request, response: Response, db: Database):
    ip = client_ip(request)
    limit(db, f"login-ip:{ip}", 40, 15)
    limit(db, f"login:{ip}:{body.email}", 8, 15)
    limit(db, f"login-any:{body.email}", 60, 60)   # guesses at one account spread over many addresses
    user = db.one("select user_id, name, email, role::text as role, password_hash, suspended_at, suspend_reason from users where email = %s", body.email)
    if not check_password(body.password, user and user["password_hash"]):
        fail(401, "Wrong email or password.")
    reason = user.pop("suspend_reason")
    if user.pop("suspended_at"):
        fail(403, f"This account is suspended. Reason: {reason or 'not given'} You can reach us from the Contact page.")
    del user["password_hash"]
    db.run("delete from rate_limit where bucket = %s", f"login-any:{body.email}")
    start_session(db, request, response, user["user_id"], user["role"])
    return user


@router.post("/logout")
def logout(request: Request, response: Response, db: Database):
    end_session(db, request, response)
    return {"ok": True}


@router.post("/forgot")
def forgot(body: Forgot, request: Request, later: BackgroundTasks, db: Database):
    limit(db, f"forgot-ip:{client_ip(request)}", 10, 60)
    limit(db, f"forgot:{body.email}", 4, 60)
    if not settings.email_enabled:
        fail(503, "Password reset by email is not set up yet. Please contact us instead.")
    user = db.one("select user_id, name from users where email = %s", body.email)
    otp = f"{secrets.randbelow(10**6):06d}"
    hashed = hash_password(otp)   # done for unknown emails too, so both take equally long
    if user:
        void_reset_codes(db, user["user_id"])
        db.run("insert into password_reset (user_id, otp_hash, expires_at) values (%s, %s, now() + interval '10 minutes')",
               user["user_id"], hashed)
        later.add_task(mail.send, body.email, user["name"], "Your password reset code",
                  f"Your code is {otp}\n\nIt works for 10 minutes. If you did not ask for it, ignore this email.")
    # Same answer either way, so nobody can test which emails have accounts.
    return {"message": "If that email has an account, a 6-digit code is on its way."}


def _check_otp(db: DB, email: str, otp: str) -> dict:
    row = db.one("""select r.*, u.name from password_reset r join users u using (user_id)
                    where u.email = %s and r.used_at is null and r.expires_at > now()
                    order by r.created_at desc limit 1 for update of r""", email)
    if not row or row["attempts"] >= MAX_OTP_TRIES:
        fail(400, "That code is wrong or has expired. Please request a new one.")
    if not check_password(otp, row["otp_hash"]):
        db.run("update password_reset set attempts = attempts + 1 where reset_id = %s", row["reset_id"])
        db.commit()   # keep the count even though this request fails
        fail(400, "That code is wrong or has expired. Please request a new one.")
    return row


@router.post("/verify-otp")
def verify_otp(body: Otp, request: Request, db: Database):
    limit(db, f"otp:{client_ip(request)}", 20, 15)
    _check_otp(db, body.email, body.otp)
    return {"ok": True}


def password_changed(db: DB, email: str, name: str) -> None:
    mail.queue(db, email, name, "Your password was changed", "The password of your BookMyTurf BD account was just changed.\n\nIf this was not you, reset it from the login page straight away.", "/forgot")


@router.post("/reset")
def reset(body: Reset, request: Request, db: Database):
    limit(db, f"otp:{client_ip(request)}", 20, 15)
    row = _check_otp(db, body.email, body.otp)
    db.run("update users set password_hash = %s where user_id = %s", hash_password(body.new_password), row["user_id"])
    void_reset_codes(db, row["user_id"])
    db.run("delete from rate_limit where bucket = %s", f"login-any:{body.email}")
    db.run("delete from session where user_id = %s", row["user_id"])   # log out everywhere
    password_changed(db, body.email, row["name"])
    return {"message": "Password updated. You can log in now."}
