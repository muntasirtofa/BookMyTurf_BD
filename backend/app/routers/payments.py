"""Checkout status, the demo checkout and SSLCommerz callbacks."""
from typing import Literal

from fastapi import APIRouter, Request
from fastapi.responses import RedirectResponse
from starlette.concurrency import run_in_threadpool

from .. import payments
from ..config import settings
from ..db import DB, Database, pool
from ..errors import fail
from ..fields import Input
from ..security import User

router = APIRouter(prefix="/payments", tags=["payments"])


class Outcome(Input):
    outcome: Literal["success", "cancel"]


def _mine(db: DB, tran_id: str, user: dict) -> dict:
    return db.one("""
        select p.tran_id, p.amount, p.method, p.status::text as status, coalesce(b.hold_expires_at, r.hold_expires_at) as hold_expires_at,
               case when p.booking_id is null then 'tournament' when b.event_id is null then 'booking' else 'event' end as kind,
               coalesce(e.name, o.name, t.name) as title, coalesce(t.name, tt.name) as turf_name,
               coalesce(b.play_date, o.play_date) as play_date, coalesce(s.start_time, o.start_time) as start_time,
               coalesce(b.total_price, o.entry_fee) as total
        from payment p
        left join booking b on b.booking_id = p.booking_id left join slot s on s.slot_id = b.slot_id
        left join turf t on t.turf_id = b.turf_id left join event e on e.event_id = b.event_id
        left join tournament_registration r on r.reg_id = p.reg_id left join tournament o on o.tournament_id = r.tournament_id
        left join turf tt on tt.turf_id = o.turf_id
        where p.tran_id = %s and %s = coalesce(b.user_id, r.user_id)""", tran_id, user["user_id"]) or fail(404, "Payment not found.")


@router.get("/{tran_id}")
def status(tran_id: str, user: User, db: Database):
    return _mine(db, tran_id, user)


@router.post("/{tran_id}/demo")
def demo(tran_id: str, body: Outcome, user: User, db: Database):
    p = _mine(db, tran_id, user)
    if p["method"] != "demo" or settings.gateway_enabled:
        fail(403, "Demo payments are turned off.")
    if p["status"] != "initiated":
        fail(409, "This payment is already finished.")
    payments.settle(db, tran_id) if body.outcome == "success" else payments.close(db, tran_id)
    return _mine(db, tran_id, user)


def _callback(kind: str, tran_id: str, val_id: str) -> None:
    with pool().connection() as conn:
        db = DB(conn)
        p = db.one("select amount, method, status::text as status from payment where tran_id = %s", tran_id)
        db.commit()   # do not hold a transaction open while waiting for SSLCommerz
        if not p or p["method"] != "sslcommerz":
            return
        if kind in ("success", "ipn"):
            if val_id and p["status"] not in ("completed", "refund_due", "refunded") and payments.verify(val_id, tran_id, p["amount"]):
                payments.settle(db, tran_id, val_id)
        else:
            payments.close(db, tran_id)


@router.post("/callback/{kind}", include_in_schema=False)
async def callback(kind: Literal["success", "fail", "cancel", "ipn"], request: Request):
    """Called by SSLCommerz. Nothing in this request is trusted; see payments.verify."""
    form = await request.form()
    tran_id, val_id = str(form.get("tran_id", ""))[:60], str(form.get("val_id", ""))[:100]
    if tran_id.isalnum():
        await run_in_threadpool(_callback, kind, tran_id, val_id)
    if kind == "ipn":
        return {"ok": True}
    target = f"/payment/{tran_id}" if tran_id.isalnum() else "/app/bookings"
    return RedirectResponse(settings.public_url + target, status_code=303)
