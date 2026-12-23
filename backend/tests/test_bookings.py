from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

import pytest
from conftest import book, booking_of, in_days, inbox, pay, slot_at
from fastapi.testclient import TestClient

from app import domain, payments
from app.config import settings
from app.main import app


def test_full_booking_journey(owner, new_user, outbox):
    p = new_user()
    b = book(p, owner.turf)
    assert slot_at(p, owner.turf, in_days(1), 18)["status"] == "booked"   # held while paying
    assert owner.ok("GET", "/owner/bookings") == []                        # owner sees paid bookings only
    assert b["redirect_url"] == f"/checkout/{b['tran_id']}" and b["total"] == 2500
    assert pay(p, b["tran_id"])["status"] == "completed"
    p.no(409, "POST", f"/payments/{b['tran_id']}/demo", outcome="success")
    row = owner.ok("GET", "/owner/bookings")[0]
    assert row["status"] == "pending" and row["paid"] == 500 and row["remaining"] == 2000 and any("Please approve" in m for m in inbox(owner))
    code = owner.ok("POST", f"/owner/bookings/{b['booking_id']}/approve")["booking_code"]
    owner.no(409, "POST", f"/owner/bookings/{b['booking_id']}/approve")
    assert booking_of(p, b["booking_id"])["booking_code"] == code and code in outbox[-1][2] and outbox[-1][0] == p.email
    assert len(owner.ok("GET", f"/owner/bookings?code={code.lower()}")) == 1
    assert owner.ok("POST", f"/owner/bookings/{b['booking_id']}/collect", method="cash")["collected"] == 2000
    owner.no(409, "POST", f"/owner/bookings/{b['booking_id']}/collect", method="cash")
    money = owner.ok("GET", "/owner/payments")
    assert money["stats"]["total"] == money["stats"]["today"] == money["monthly"][-1]["amount"] == 2500 and len(money["monthly"]) == 6 and len(money["recent"]) == 2
    c = owner.ok("GET", "/owner/customers")[0]
    assert c["total_spent"] == 2500 and c["total_bookings"] == 1


def test_simultaneous_bookings_one_winner(owner, new_user, sql):
    players = [new_user() for _ in range(6)]
    slot = slot_at(players[0], owner.turf, in_days(2), 20)["slot_id"]
    body = dict(turf_id=owner.turf, slot_id=slot, play_date=in_days(2), advance=500)
    with ThreadPoolExecutor(6) as pool:
        codes = list(pool.map(lambda p: p.post("/api/bookings", json=body).status_code, players))
    assert sorted(codes) == [201] + [409] * 5
    assert sql("select count(*) as n from booking where slot_id = %s", slot)[0]["n"] == 1


def test_price_cannot_be_tampered_with(owner, new_user):
    p = new_user()
    slot = slot_at(p, owner.turf, in_days(1), 10)["slot_id"]
    body = dict(turf_id=owner.turf, slot_id=slot, play_date=in_days(1))
    for advance in (1, 499, 2501, -500, 0, "NaN"):
        p.no(422, "POST", "/bookings", **body, advance=advance)
    p.no(422, "POST", "/bookings", **body, advance=500, total_price=1)
    p.no(422, "POST", "/bookings", **body, advance=500, discount_percent=99)
    p.no(404, "POST", "/bookings", **{**body, "turf_id": 1}, advance=500)          # slot of another turf
    p.no(422, "POST", "/bookings", **{**body, "play_date": in_days(8)}, advance=500)
    p.no(422, "POST", "/bookings", **{**body, "play_date": in_days(-1)}, advance=500)


def test_players_cannot_touch_each_others_things(owner, new_user):
    a, b, rival = new_user(), new_user(), new_user("owner")
    x = book(a, owner.turf)
    b.no(404, "POST", f"/bookings/{x['booking_id']}/cancel")
    b.no(409, "POST", f"/bookings/{x['booking_id']}/pay")
    b.no(404, "GET", f"/payments/{x['tran_id']}")
    b.no(404, "POST", f"/payments/{x['tran_id']}/demo", outcome="success")
    pay(a, x["tran_id"])
    for action in ("approve", "decline"):
        rival.no(404, "POST", f"/owner/bookings/{x['booking_id']}/{action}")
    rival.no(404, "POST", f"/owner/bookings/{x['booking_id']}/collect", method="cash")
    rival.no(404, "DELETE", f"/owner/turfs/{owner.turf}")
    rival.no(404, "GET", f"/owner/turfs/{owner.turf}/slots?day={in_days(1)}")
    rival.no(404, "GET", f"/owner/stats?turf_id={owner.turf}")
    assert rival.ok("GET", "/owner/bookings") == [] == rival.ok("GET", "/owner/customers")


def test_cancelled_payment_frees_the_slot(owner, new_user):
    p = new_user()
    b = book(p, owner.turf)
    assert pay(p, b["tran_id"], "cancel")["status"] == "failed"
    assert slot_at(p, owner.turf, in_days(1), 18)["status"] == "available" and p.ok("GET", "/bookings") == []


def test_hold_expiry_and_late_payment(owner, new_user, sql):
    a, b = new_user(), new_user()
    expire = lambda x: sql("update booking set hold_expires_at = now() - interval '1 second' where booking_id = %s", x["booking_id"])
    x = book(a, owner.turf)
    a.ok("POST", f"/bookings/{x['booking_id']}/pay")   # resuming is fine while the hold lasts
    expire(x)
    a.no(409, "POST", f"/bookings/{x['booking_id']}/pay")
    y = book(b, owner.turf)                             # someone else takes the slot
    tran = sql("select tran_id from payment where booking_id = %s order by payment_id desc limit 1", x["booking_id"])[0]["tran_id"]
    assert pay(a, tran)["status"] == "refund_due" and any("refund" in m for m in inbox(a))
    pay(b, y["tran_id"])
    assert booking_of(b, y["booking_id"])["status"] == "pending"
    z = book(a, owner.turf, hour=9)                     # late, but the slot is still free: keep it
    expire(z)
    assert pay(a, z["tran_id"])["status"] == "completed" and booking_of(a, z["booking_id"])["status"] == "pending"


def test_refund_rules(owner, new_user):
    p = new_user()
    x = book(p, owner.turf, hour=7)
    pay(p, x["tran_id"])
    p.ok("POST", f"/bookings/{x['booking_id']}/cancel")
    assert booking_of(p, x["booking_id"])["refund_due"] == 500      # not approved yet: money back
    y = book(p, owner.turf, hour=7)
    pay(p, y["tran_id"])
    owner.ok("POST", f"/owner/bookings/{y['booking_id']}/approve")
    p.ok("POST", f"/bookings/{y['booking_id']}/cancel")
    row = booking_of(p, y["booking_id"])
    assert row["refund_due"] == 0 and row["paid"] == 500            # approved: the venue keeps the advance
    z = book(p, owner.turf, hour=7)
    pay(p, z["tran_id"])
    owner.ok("POST", f"/owner/bookings/{z['booking_id']}/decline")
    assert booking_of(p, z["booking_id"])["refund_due"] == 500
    assert owner.ok("GET", "/owner/payments")["stats"]["refunds_due"] == 1000


def test_three_unpaid_bookings_at_most(owner, new_user):
    p = new_user()
    for h in (6, 7, 8):
        book(p, owner.turf, hour=h)
    p.no(409, "POST", "/bookings", turf_id=owner.turf, slot_id=slot_at(p, owner.turf, in_days(1), 9)["slot_id"], play_date=in_days(1), advance=500)


def test_coupons(owner, new_user):
    a, b, c = new_user(), new_user(), new_user()
    code = f"SAVE{owner.id}"
    body = dict(code=code.lower(), percentage=10, expires_on=in_days(5), max_uses=2, turf_ids=[owner.turf])
    did = owner.ok("POST", "/owner/discounts", 201, **body)["discount_id"]
    owner.no(409, "POST", "/owner/discounts", **body)
    owner.no(422, "POST", "/owner/discounts", **{**body, "code": "OTHER1", "turf_ids": [1]})
    assert a.ok("POST", f"/turfs/{owner.turf}/coupon", code=code)["total"] == 2250
    a.no(404, "POST", "/turfs/1/coupon", code=code)
    assert book(a, owner.turf, hour=6, coupon=code)["total"] == 2250
    assert "already used" in a.no(409, "POST", f"/turfs/{owner.turf}/coupon", code=code)
    pay(b, book(b, owner.turf, hour=7, coupon=code)["tran_id"])
    assert "fully used" in c.no(409, "POST", f"/turfs/{owner.turf}/coupon", code=code)
    assert owner.ok("GET", "/owner/discounts")[0]["current_uses"] == 2
    new_user("owner").no(404, "DELETE", f"/owner/discounts/{did}")
    owner.ok("DELETE", f"/owner/discounts/{did}")
    assert booking_of(b, b.ok("GET", "/bookings")[0]["booking_id"])["total_price"] == 2250   # history survives


def test_editing_a_turf_keeps_bookings(owner, new_user):
    p = new_user()
    b = book(p, owner.turf)
    pay(p, b["tran_id"])
    body = dict(name="Renamed", location="Banani", price_per_hour=3000, sports=["football"], hours=[6, 7], images=["https://example.com/a.jpg"])
    owner.ok("PUT", f"/owner/turfs/{owner.turf}", **body)
    t = owner.ok("GET", "/owner/turfs")[0]
    assert t["hours"] == [6, 7] and t["images"] == ["https://example.com/a.jpg"] and t["sports"] == ["football"]
    assert booking_of(p, b["booking_id"])["total_price"] == 2500
    owner.no(409, "DELETE", f"/owner/turfs/{owner.turf}")
    owner.ok("POST", f"/owner/bookings/{b['booking_id']}/decline")
    owner.ok("DELETE", f"/owner/turfs/{owner.turf}")
    p.no(404, "GET", f"/turfs/{owner.turf}")
    p.no(404, "GET", f"/turfs/{owner.turf}/slots?day={in_days(1)}")


def test_reviews_only_after_playing(owner, new_user, sql):
    p = new_user()
    p.no(403, "POST", f"/turfs/{owner.turf}/reviews", rating=5, comment="Great")
    b = book(p, owner.turf)
    pay(p, b["tran_id"])
    owner.ok("POST", f"/owner/bookings/{b['booking_id']}/approve")
    p.no(403, "POST", f"/turfs/{owner.turf}/reviews", rating=5, comment="Great")
    sql("update booking set play_date = current_date - 3 where booking_id = %s", b["booking_id"])
    assert p.ok("GET", f"/turfs/{owner.turf}")["can_review"]
    p.no(409, "POST", f"/bookings/{b['booking_id']}/cancel")
    p.ok("POST", f"/turfs/{owner.turf}/reviews", rating=4, comment="Great")
    p.no(409, "POST", f"/turfs/{owner.turf}/reviews", rating=1, comment="again")
    s = owner.ok("GET", f"/owner/stats?turf_id={owner.turf}")
    assert s["average_rating"] == 4 and s["satisfaction"] == 100 and s["total_bookings"] == 1 and [r["count"] for r in s["rating_distribution"]] == [0, 0, 0, 1, 0]
    assert p.ok("GET", f"/turfs/{owner.turf}")["reviews"][0]["comment"] == "Great"


def test_calendar(owner, new_user):
    pay(p := new_user(), book(p, owner.turf, day=3)["tran_id"])
    days = owner.ok("GET", "/owner/calendar")
    assert len(days) == 30 and days[3]["booked"] == 1 and days[3]["total"] == 24 and days[4]["booked"] == 0


# ───────────── SSLCommerz ─────────────
class Gateway:
    """Stands in for SSLCommerz's servers."""
    def __init__(self):
        self.sessions, self.reply, self.page = [], {}, "https://sandbox.sslcommerz.com/pay/1"

    def post(self, url, data):
        self.sessions.append(data)
        return self._json({"GatewayPageURL": self.page})

    def get(self, url, params):
        return self._json(self.reply)

    def _json(self, body):
        return type("R", (), {"json": lambda _: body})()


@pytest.fixture
def gateway(monkeypatch):
    g = Gateway()
    monkeypatch.setattr(settings, "store_id", "store")
    monkeypatch.setattr(settings, "store_password", "secret")
    monkeypatch.setattr(payments, "http", g)
    return g


def callback(kind, **form):
    return TestClient(app, follow_redirects=False).post(f"/api/payments/callback/{kind}", data=form)


def test_gateway_payment_is_verified(owner, new_user, gateway):
    p = new_user()
    b = book(p, owner.turf, advance=700)
    tran, status = b["tran_id"], lambda: p.ok("GET", f"/payments/{b['tran_id']}")["status"]
    assert b["redirect_url"] == gateway.page and gateway.sessions[0]["total_amount"] == "700.00"
    p.no(403, "POST", f"/payments/{tran}/demo", outcome="success")
    good = dict(status="VALID", tran_id=tran, amount="700.00", currency_type="BDT")
    for bad in ({}, {**good, "status": "INVALID_TRANSACTION"}, {**good, "amount": "10.00"}, {**good, "tran_id": "OTHER"}, {**good, "currency_type": "USD"}):
        gateway.reply = bad
        r = callback("success", tran_id=tran, val_id="V1", status="VALID", amount="700.00")
        assert r.status_code == 303 and r.headers["location"] == f"http://localhost:5173/payment/{tran}" and status() == "initiated"
    gateway.reply = good
    callback("success", tran_id=tran)                      # no proof of payment
    assert status() == "initiated"
    callback("ipn", tran_id=tran, val_id="V1")
    callback("success", tran_id=tran, val_id="V1")         # both arrive: still counted once
    assert status() == "completed" and sum("Please approve" in m for m in inbox(owner)) == 1
    callback("fail", tran_id=tran)
    assert status() == "completed"                         # cannot be undone by a fake failure


def test_gateway_receipt_cannot_be_reused(owner, new_user, gateway):
    p = new_user()
    a, b = book(p, owner.turf, hour=6), book(p, owner.turf, hour=7)
    gateway.reply = dict(status="VALID", tran_id=a["tran_id"], amount="500.00", currency_type="BDT")
    callback("success", tran_id=a["tran_id"], val_id="V-SAME")
    callback("success", tran_id=b["tran_id"], val_id="V-SAME")
    assert p.ok("GET", f"/payments/{b['tran_id']}")["status"] == "initiated"


def test_gateway_down_releases_the_slot(owner, new_user, gateway):
    p, gateway.page = new_user(), ""
    slot = slot_at(p, owner.turf, in_days(1), 18)["slot_id"]
    p.no(502, "POST", "/bookings", turf_id=owner.turf, slot_id=slot, play_date=in_days(1), advance=500)
    assert slot_at(p, owner.turf, in_days(1), 18)["status"] == "available"


def test_strange_callbacks(server, gateway):
    assert callback("success", tran_id="//evil.example", val_id="x").headers["location"] == "http://localhost:5173/app/bookings"
    assert callback("success").status_code == 303 and callback("ipn", tran_id="NOPE", val_id="x").status_code == 200


def test_matches_played_counts_only_finished_matches(owner, new_user, sql):
    p = new_user()
    b = book(p, owner.turf, hour=23)
    pay(p, b["redirect_url"].split("/")[-1])
    played = lambda: p.ok("GET", "/me")["stats"]["matches_played"]
    sql("update booking set status = 'confirmed', booking_code = 'PLAYED' where booking_id = %s", b["booking_id"])
    assert played() == 0
    sql("update booking set play_date = %s where booking_id = %s", domain.today() - timedelta(days=1), b["booking_id"])
    assert played() == 1
