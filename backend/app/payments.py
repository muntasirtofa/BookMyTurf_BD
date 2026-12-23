"""Advance payments: SSLCommerz when store keys are set, otherwise a labelled demo checkout.

Prices always come from the database. A payment only counts after SSLCommerz's own
server confirms it, never because a browser says so.
"""
import logging
import secrets
from decimal import Decimal, InvalidOperation

import httpx
from psycopg.errors import UniqueViolation

from .config import settings
from .db import DB
from .domain import LIVE_REG, blocked, lock_turf_day, money, notify, tournament_on, when
from .errors import fail

log = logging.getLogger("bookmyturf")
http = httpx.Client(timeout=12)


def _gateway(path: str) -> str:
    return f"https://{'sandbox' if settings.sandbox else 'securepay'}.sslcommerz.com/{path}"


def start(db: DB, user: dict, amount: Decimal, title: str, *, booking_id: int | None = None, reg_id: int | None = None) -> dict:
    """Records the payment, commits, and returns where to send the customer."""
    tran_id = "BMT" + secrets.token_hex(12).upper()
    method = "sslcommerz" if settings.gateway_enabled else "demo"
    db.run("""update payment set status = 'failed' where status = 'initiated'
              and booking_id is not distinct from %s and reg_id is not distinct from %s""", booking_id, reg_id)
    db.run("insert into payment (booking_id, reg_id, amount, method, tran_id) values (%s, %s, %s, %s, %s)",
           booking_id, reg_id, amount, method, tran_id)
    phone = db.val("select phone_number from user_phone where user_id = %s order by phone_id limit 1", user["user_id"])
    db.commit()   # the gateway may call back before we have finished
    if method == "demo":
        return {"tran_id": tran_id, "redirect_url": f"/checkout/{tran_id}"}

    callback = f"{settings.public_url}/api/payments/callback"
    try:
        r = http.post(_gateway("gwprocess/v4/api.php"), data={
            "store_id": settings.store_id, "store_passwd": settings.store_password,
            "total_amount": f"{amount:.2f}", "currency": "BDT", "tran_id": tran_id,
            "success_url": f"{callback}/success", "fail_url": f"{callback}/fail",
            "cancel_url": f"{callback}/cancel", "ipn_url": f"{callback}/ipn",
            "cus_name": user["name"], "cus_email": user["email"], "cus_phone": phone or "01000000000",
            "cus_add1": "Dhaka", "cus_city": "Dhaka", "cus_postcode": "1000", "cus_country": "Bangladesh",
            "shipping_method": "NO", "num_of_item": 1, "product_name": title[:250],
            "product_category": "Turf booking", "product_profile": "non-physical-goods",
        })
        url = str(r.json().get("GatewayPageURL") or "")
    except (httpx.HTTPError, ValueError) as e:
        log.error("SSLCommerz session failed: %s", type(e).__name__)
        url = ""
    if not url.startswith("https://"):
        close(db, tran_id)
        db.commit()
        fail(502, "The payment page could not be opened. You have not been charged. Please try again.")
    return {"tran_id": tran_id, "redirect_url": url}


def verify(val_id: str, tran_id: str, amount: Decimal) -> bool:
    """Asks SSLCommerz directly whether this exact payment is real."""
    try:
        r = http.get(_gateway("validator/api/validationserverAPI.php"), params={
            "val_id": val_id, "store_id": settings.store_id, "store_passwd": settings.store_password, "v": 1, "format": "json"})
        data = r.json()
        return (data.get("status") in ("VALID", "VALIDATED") and data.get("tran_id") == tran_id
                and data.get("currency_type", "BDT") == "BDT" and Decimal(str(data.get("amount"))) == amount)
    except (httpx.HTTPError, ValueError, InvalidOperation, AttributeError) as e:
        log.error("SSLCommerz validation failed: %s", type(e).__name__)
        return False


def close(db: DB, tran_id: str) -> None:
    """The customer failed or cancelled: release what was being held."""
    p = db.one("select * from payment where tran_id = %s for update", tran_id)
    if not p or p["status"] != "initiated":
        return
    db.run("update payment set status = 'failed' where payment_id = %s", p["payment_id"])
    # An event keeps its reservation, so its creator can try again.
    db.run("update booking set status = 'expired' where booking_id = %s and status = 'awaiting_payment'", p["booking_id"])
    db.run("update tournament_registration set status = 'expired' where reg_id = %s and status = 'awaiting_payment'", p["reg_id"])


def settle(db: DB, tran_id: str, val_id: str | None = None) -> None:
    """Marks a verified payment as received. Safe to call more than once."""
    p = db.one("select * from payment where tran_id = %s for update", tran_id)
    if not p or p["status"] in ("completed", "refund_due", "refunded"):
        return
    ok = _settle_booking(db, p) if p["booking_id"] else _settle_registration(db, p)
    db.run("update payment set status = %s::payment_status, val_id = %s, completed_at = now() where payment_id = %s",
           "completed" if ok else "refund_due", val_id, p["payment_id"])


def _settle_booking(db: DB, p: dict) -> bool:
    b = db.one("""select b.*, s.start_time, t.name as turf_name, t.owner_id
                  from booking b join slot s on s.slot_id = b.slot_id join turf t on t.turf_id = b.turf_id
                  where b.booking_id = %s for update of b""", p["booking_id"])
    ok = b["status"] in ("awaiting_payment", "reserved")
    if b["status"] == "expired":   # paid just after the hold ran out: keep it if the slot is still free
        lock_turf_day(db, b["turf_id"], b["play_date"])
        ok = not tournament_on(db, b["turf_id"], b["play_date"]) and not blocked(db, b["slot_id"], b["play_date"])
    if ok:
        try:
            with db.savepoint():
                db.run("update booking set status = 'pending', hold_expires_at = null where booking_id = %s", b["booking_id"])
        except UniqueViolation:
            ok = False
    at = when(b["play_date"], b["start_time"])
    if ok:
        notify(db, [b["owner_id"]], "booking", f'New booking for "{b["turf_name"]}" on {at}. Please approve it.', "/owner/bookings", b["user_id"], email="New booking to approve")
        notify(db, [b["user_id"]], "booking", f'We received {money(p["amount"])} for "{b["turf_name"]}" on {at}. The owner will approve it soon.', "/app/bookings", email="We received your payment")
    else:
        notify(db, [b["user_id"]], "refund", f'Your {money(p["amount"])} payment for "{b["turf_name"]}" on {at} arrived too late and the slot is gone. A refund is due.', "/app/bookings", email="A refund is due")
    return ok


def _settle_registration(db: DB, p: dict) -> bool:
    r = db.one("select * from tournament_registration where reg_id = %s", p["reg_id"])
    t = db.one("select * from tournament where tournament_id = %s for update", r["tournament_id"])
    r = db.one("select * from tournament_registration where reg_id = %s for update", p["reg_id"])
    ok = r["status"] == "awaiting_payment"
    if r["status"] == "expired":
        live = db.val(f"select count(*) from tournament_registration r where r.tournament_id = %s and {LIVE_REG}", t["tournament_id"])
        ok = live < t["num_teams"]
    ok = ok and t["cancelled_at"] is None
    if ok:
        try:
            with db.savepoint():
                db.run("update tournament_registration set status = 'pending', hold_expires_at = null where reg_id = %s", r["reg_id"])
        except UniqueViolation:
            ok = False
    if ok:
        notify(db, [t["creator_id"]], "tournament", f'Team "{r["team_name"]}" registered for "{t["name"]}". Please approve it.', "/owner/tournaments", r["user_id"], email="New team to approve")
        notify(db, [r["user_id"]], "tournament", f'We received {money(p["amount"])} for "{t["name"]}". The organiser will approve your team soon.', "/app/bookings", email="We received your payment")
    else:
        notify(db, [r["user_id"]], "refund", f'Your {money(p["amount"])} payment for "{t["name"]}" arrived too late. A refund is due.', "/app/bookings", email="A refund is due")
    return ok
