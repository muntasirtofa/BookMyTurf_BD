"""Finder, smart prices, slot alerts, split costs, phone bookings, refunds, player card, suspension and analytics."""
from datetime import timedelta

import pytest
from conftest import PASSWORD, anonymous, book, booking_of, in_days, inbox, pay, slot_at

from app import domain

TURF = dict(name="Smart Turf", location="Banani, Dhaka", price_per_hour=2000, sports=["football"], hours=list(range(24)))


def befriend(a, b):
    a.ok("POST", f"/friends/{b.id}")
    b.ok("POST", f"/friends/{a.id}/accept")


def confirmed(owner, player, **kw):
    b = book(player, owner.turf, **kw)
    pay(player, b["tran_id"])
    owner.ok("POST", f"/owner/bookings/{b['booking_id']}/approve")
    return b["booking_id"]


@pytest.fixture
def clock(monkeypatch):
    """Sets the time of day, so last-minute rules can be tested at any hour."""
    def at(hour, days=0):
        t = domain.datetime.now(domain.DHAKA).replace(hour=hour, minute=30) + timedelta(days=days)
        monkeypatch.setattr(domain, "now", lambda: t)
    return at


def test_finder_shows_only_free_turfs(owner, new_user):
    p, day = new_user(), in_days(2)
    find = lambda: [t["turf_id"] for t in p.ok("GET", f"/turfs?day={day}&hour=18")]
    assert owner.turf in find()
    b = book(p, owner.turf, day=2)
    assert owner.turf not in find() and len(p.ok("GET", "/turfs")) >= 10
    p.ok("POST", f"/bookings/{b['booking_id']}/cancel")
    owner.ok("POST", f"/owner/turfs/{owner.turf}/blocks?day={day}", slot_ids=[slot_at(p, owner.turf, day, 18)["slot_id"]], kind="closed")
    assert owner.turf not in find()
    p.no(422, "GET", f"/turfs?day={in_days(9)}&hour=18")
    p.no(422, "GET", f"/turfs?day={day}&hour=24")


def test_busy_hours_price(owner, new_user):
    day = domain.today() + timedelta(days=2)
    peak = dict(peak_price=3000, peak_from=18, peak_to=22, peak_days=[(day.weekday() + 1) % 7])
    owner.ok("PUT", f"/owner/turfs/{owner.turf}", **TURF, **peak)
    p = new_user()
    assert (slot_at(p, owner.turf, day, 18)["price"], slot_at(p, owner.turf, day, 18)["tag"]) == (3000, "peak")
    assert slot_at(p, owner.turf, day, 17)["price"] == slot_at(p, owner.turf, day, 22)["price"] == 2000
    assert slot_at(p, owner.turf, day + timedelta(days=1), 18)["price"] == 2000
    row = next(t for t in p.ok("GET", f"/turfs?day={day}&hour=19") if t["turf_id"] == owner.turf)
    assert row["slot"]["price"] == 3000
    s = slot_at(p, owner.turf, day, 18)["slot_id"]
    body = dict(turf_id=owner.turf, slot_id=s, play_date=day.isoformat(), advance=500)
    p.no(409, "POST", "/bookings", **body, price=2000)       # an old page showing the wrong price
    assert p.ok("POST", "/bookings", 201, **body, price=3000)["total"] == 3000
    owner.ok("POST", "/owner/discounts", code=f"PEAK{owner.id}", percentage=10, expires_on=in_days(5), max_uses=5)
    assert p.ok("POST", f"/turfs/{owner.turf}/coupon", code=f"PEAK{owner.id}", slot_id=s, play_date=day.isoformat())["total"] == 2700
    for bad in (dict(peak, peak_price=1500), dict(peak, peak_days=[]), dict(peak, peak_to=18), dict(peak, peak_from=None)):
        owner.no(422, "PUT", f"/owner/turfs/{owner.turf}", **TURF, **bad)
    owner.no(422, "PUT", f"/owner/turfs/{owner.turf}", **TURF, last_minute_off=51)


def test_last_minute_price(owner, new_user, clock):
    owner.ok("PUT", f"/owner/turfs/{owner.turf}", **TURF, last_minute_off=25)
    clock(12)
    p, day = new_user(), in_days(0)
    soon, later = slot_at(p, owner.turf, day, 15), slot_at(p, owner.turf, day, 20)
    assert (soon["price"], soon["usual_price"], soon["tag"]) == (1500, 2000, "deal") and (later["price"], later["tag"]) == (2000, None)
    assert p.ok("POST", "/bookings", 201, turf_id=owner.turf, slot_id=soon["slot_id"], play_date=day, advance=500, price=1500)["total"] == 1500


def test_slot_alert_fires_once_when_free(owner, new_user):
    a, b, day = new_user(), new_user(), in_days(1)
    x = book(a, owner.turf)
    s = slot_at(b, owner.turf, day, 18)["slot_id"]
    b.ok("POST", "/players/me/alerts", 201, slot_id=s, play_date=day)
    b.ok("POST", "/players/me/alerts", 201, slot_id=s, play_date=day)
    b.no(409, "POST", "/players/me/alerts", slot_id=slot_at(b, owner.turf, day, 19)["slot_id"], play_date=day)
    b.ok("GET", "/me/badges")
    assert len(b.ok("GET", "/players/me/alerts")) == 1 and not any("is free" in m for m in inbox(b))
    a.ok("POST", f"/bookings/{x['booking_id']}/cancel")
    b.ok("GET", "/me/badges")
    b.ok("GET", "/me/badges")
    news = [n for n in b.ok("GET", "/me/notifications") if n["type"] == "slot_open"]
    assert len(news) == 1 and news[0]["link"] == f"/turfs/{owner.turf}?day={day}&slot={s}" and "6:00 PM" in news[0]["message"]
    assert b.ok("GET", "/players/me/alerts") == []


def test_saved_turfs(owner, new_user):
    p = new_user()
    p.ok("PUT", f"/players/me/turfs/{owner.turf}")
    p.ok("PUT", f"/players/me/turfs/{owner.turf}")
    assert p.ok("GET", "/players/me/turfs") == [owner.turf]
    p.ok("DELETE", f"/players/me/turfs/{owner.turf}")
    assert p.ok("GET", "/players/me/turfs") == []
    p.no(404, "PUT", "/players/me/turfs/999999")
    owner.no(403, "GET", "/players/me/turfs")


def test_split_the_cost(owner, new_user):
    a, b, c, stranger = (new_user() for _ in range(4))
    befriend(a, b), befriend(a, c)
    held = book(a, owner.turf)
    a.no(409, "PUT", f"/bookings/{held['booking_id']}/split", friend_ids=[b.id])
    pay(a, held["tran_id"])
    path = f"/bookings/{held['booking_id']}/split"
    r = a.ok("PUT", path, friend_ids=[b.id, c.id])
    assert r == {"share": 833, "yours": 834}
    a.no(403, "PUT", path, friend_ids=[stranger.id])
    b.no(404, "PUT", path, friend_ids=[])
    b.no(404, "POST", f"{path}/{b.id}", paid=True)           # only the person who booked can tick this off
    seen = b.ok("GET", "/bookings/shared")[0]
    assert seen["host_name"] == a.user["name"] and seen["share"] == 833 and not seen["paid"] and "booking_code" not in seen
    a.ok("POST", f"{path}/{b.id}", paid=True)
    a.ok("PUT", path, friend_ids=[b.id])
    guests = booking_of(a, held["booking_id"])["guests"]
    assert guests == [{"user_id": b.id, "name": b.user["name"], "share": 1250, "paid": True}]
    assert c.ok("GET", "/bookings/shared") == [] and sum("Your share" in m for m in inbox(b)) == 1


def test_phone_bookings_and_closed_slots(owner, new_user):
    p, rival, day = new_user(), new_user("owner"), in_days(3)
    s = {h: slot_at(p, owner.turf, day, h)["slot_id"] for h in (17, 18, 19)}
    path = f"/owner/turfs/{owner.turf}/blocks?day={day}"
    rival.no(404, "POST", path, slot_ids=[s[18]], kind="phone")
    owner.ok("POST", path, slot_ids=[s[18]], kind="phone", note="Karim, 01700000000")
    owner.ok("POST", path, slot_ids=[s[19]], kind="closed", note="Turf cleaning")
    public = p.get(f"/api/turfs/{owner.turf}/slots?day={day}")
    assert "Karim" not in public.text and "cleaning" not in public.text
    assert [slot_at(p, owner.turf, day, h)["status"] for h in (18, 19)] == ["booked", "closed"]
    p.no(409, "POST", "/bookings", turf_id=owner.turf, slot_id=s[18], play_date=day, advance=500)
    mine = {x["slot_id"]: x for x in owner.ok("GET", f"/owner/turfs/{owner.turf}/slots?day={day}")}
    assert mine[s[18]]["status"] == "phone" and mine[s[18]]["note"].startswith("Karim")
    book(p, owner.turf, hour=17, day=3)
    owner.no(409, "POST", path, slot_ids=[s[17]], kind="phone")
    owner.no(409, "POST", "/owner/tournaments", turf_id=owner.turf, name="Clash Cup", sport="football", play_date=day, start_time="15:00", reg_deadline=day, num_teams=4, players_per_team=5)
    assert next(d for d in owner.ok("GET", "/owner/calendar") if d["day"] == day)["booked"] == 3
    rival.no(404, "POST", f"/owner/turfs/{owner.turf}/unblock?day={day}", slot_ids=[s[18]])
    assert owner.ok("POST", f"/owner/turfs/{owner.turf}/unblock?day={day}", slot_ids=[s[18]])["opened"] == 1
    assert slot_at(p, owner.turf, day, 18)["status"] == "available"


def test_late_payment_for_a_slot_taken_by_phone(owner, new_user, sql):
    p, day = new_user(), in_days(1)
    b = book(p, owner.turf)
    sql("update booking set hold_expires_at = now() - interval '1 minute' where booking_id = %s", b["booking_id"])
    owner.ok("POST", f"/owner/turfs/{owner.turf}/blocks?day={day}", slot_ids=[slot_at(p, owner.turf, day, 18)["slot_id"]], kind="phone")
    assert pay(p, b["tran_id"])["status"] == "refund_due"


def test_refund_is_recorded_once(owner, new_user):
    p, rival = new_user(), new_user("owner")
    b = book(p, owner.turf)
    pay(p, b["tran_id"])
    owner.ok("POST", f"/owner/bookings/{b['booking_id']}/decline")
    r = owner.ok("GET", "/owner/payments")["refunds"][0]
    path = f"/owner/payments/{r['payment_id']}/refund"
    rival.no(404, "POST", path, method="bkash")
    p.no(403, "POST", path, method="bkash")
    owner.ok("POST", path, method="bkash")
    owner.no(409, "POST", path, method="bkash")
    money = owner.ok("GET", "/owner/payments")
    assert money["refunds"] == [] and money["stats"]["refunds_due"] == 0 and money["stats"]["total"] == 0
    row = booking_of(p, b["booking_id"])
    assert (row["refund_due"], row["refunded"]) == (0, 500) and any("refunded by bKash" in m for m in inbox(p))
    assert owner.ok("GET", "/owner/bookings")[0]["refunded"] == 500


def test_check_in_and_player_card(owner, new_user, sql):
    p, friend, rival = new_user(), new_user(), new_user("owner")
    befriend(p, friend)
    b = confirmed(owner, p)
    p.ok("PUT", f"/bookings/{b}/split", friend_ids=[friend.id])
    owner.no(409, "POST", f"/owner/bookings/{b}/checkin")
    empty = p.ok("GET", "/players/me/card")
    assert empty["matches"] == 0 and empty["level"] == "Rookie" and empty["streak"] == 0
    sql("update booking set play_date = %s where booking_id = %s", domain.today(), b)
    rival.no(404, "POST", f"/owner/bookings/{b}/checkin")
    owner.ok("POST", f"/owner/bookings/{b}/checkin")
    owner.no(409, "POST", f"/owner/bookings/{b}/checkin")
    sql("update booking set play_date = %s where booking_id = %s", domain.today() - timedelta(days=1), b)
    card = p.ok("GET", "/players/me/card")
    assert card["matches"] == card["turfs"] == card["streak"] == 1 and card["points"] == 10 and card["home_turf"] and len(card["months"]) == 6
    assert next(x for x in card["badges"] if x["name"] == "First whistle")["have"] == 1
    assert friend.ok("GET", "/players/me/card")["matches"] == 1       # shared matches count for friends too
    table = p.ok("GET", "/players/me/table")
    if domain.today().day > 1:
        assert table["me"]["matches"] == 1 and "email" not in table["top"][0]


def test_streaks(monkeypatch):
    from app.routers import players
    monday = domain.today() - timedelta(days=domain.today().weekday())
    w = lambda n: monday - timedelta(weeks=n)
    assert players._streaks([]) == (0, 0)
    assert players._streaks([w(1), w(2), w(3)]) == (3, 3)
    assert players._streaks([w(2), w(3), w(9)]) == (0, 2)
    assert players._streaks([w(0), w(0), w(2)]) == (1, 1)


def test_owner_replies_to_review(owner, new_user, sql):
    p, rival = new_user(), new_user("owner")
    b = confirmed(owner, p)
    sql("update booking set play_date = current_date - 2 where booking_id = %s", b)
    p.ok("POST", f"/turfs/{owner.turf}/reviews", rating=4, comment="Good lights")
    r = owner.ok("GET", "/owner/stats")["recent_reviews"][0]["review_id"]
    rival.no(404, "PUT", f"/owner/reviews/{r}/reply", reply="Not mine")
    owner.ok("PUT", f"/owner/reviews/{r}/reply", reply="Thank you!")
    assert p.ok("GET", f"/turfs/{owner.turf}")["reviews"][0]["owner_reply"] == "Thank you!"


def test_owner_insights(owner, new_user, sql):
    p = new_user()
    b = confirmed(owner, p)
    assert owner.ok("GET", "/owner/insights")["next_week"] == 1
    sql("update booking set play_date = %s where booking_id = %s", domain.today(), b)
    i = owner.ok("GET", f"/owner/insights?turf_id={owner.turf}")
    assert i["matches"] == 1 and i["heat"] == [{"dow": (domain.today().weekday() + 1) % 7, "hour": 18, "used": 1}] and i["occupancy"] == 4 and len(i["hours"]) == 24
    assert len(owner.ok("GET", "/owner/export")) == 1
    new_user("owner").no(404, "GET", f"/owner/insights?turf_id={owner.turf}")


def test_suspended_accounts(owner, new_user, admin):
    p = new_user()
    p.no(403, "POST", f"/admin/users/{owner.id}/suspend", reason="Because I can")
    admin.no(404, "POST", f"/admin/users/{admin.id}/suspend", reason="Locking myself out")
    admin.ok("POST", f"/admin/users/{owner.id}/suspend", reason="Fake photos")
    admin.no(409, "POST", f"/admin/users/{owner.id}/suspend", reason="Fake photos")
    owner.no(401, "GET", "/owner/turfs")
    again = anonymous()
    assert "Fake photos" in again.no(403, "POST", "/auth/login", email=owner.email, password=PASSWORD)
    assert "Fake" not in again.no(401, "POST", "/auth/login", email=owner.email, password="wrong password")
    p.no(404, "GET", f"/turfs/{owner.turf}")
    assert owner.turf not in [t["turf_id"] for t in p.ok("GET", "/turfs")]
    p.no(404, "GET", f"/turfs/{owner.turf}/slots?day={in_days(1)}")
    admin.ok("POST", f"/admin/users/{owner.id}/restore")
    again.ok("POST", "/auth/login", email=owner.email, password=PASSWORD)
    p.ok("GET", f"/turfs/{owner.turf}")
    assert [x["action"] for x in admin.ok("GET", "/admin/log")[:2]] == ["Restored account", "Suspended account"]


def test_announcements(owner, new_user, admin):
    p = new_user()
    admin.no(422, "POST", "/admin/announcements", audience="owner", message="Too late now", ends_on=in_days(-1))
    a = admin.ok("POST", "/admin/announcements", 201, audience="owner", message="Eid hours: please update your slots", ends_on=in_days(2))
    assert "Eid hours: please update your slots" in inbox(owner) and p.ok("GET", "/me/announcements") == []
    assert owner.ok("GET", "/me/announcements")[0]["message"].startswith("Eid hours")
    admin.ok("DELETE", f"/admin/announcements/{a['announcement_id']}")
    assert owner.ok("GET", "/me/announcements") == []


def test_admin_analytics(owner, new_user, admin):
    before = admin.ok("GET", "/admin/analytics?days=7")
    p = new_user()
    confirmed(owner, p)
    x = book(p, owner.turf, hour=20)
    pay(p, x["tran_id"])
    p.ok("POST", f"/bookings/{x['booking_id']}/cancel")
    book(p, owner.turf, hour=21)                                 # never paid
    after = admin.ok("GET", "/admin/analytics?days=7")
    diff = lambda k: after["now"][k] - before["now"][k]
    assert (diff("bookings"), diff("collected"), diff("cancelled"), diff("booked_value"), diff("new_players")) == (2, 500, 1, 2500, 1)
    assert [after["funnel"][k] - before["funnel"][k] for k in ("started", "paid", "approved")] == [3, 2, 1]
    mine = next(t for t in after["turfs"] if t["turf_id"] == owner.turf)
    assert (mine["bookings"], mine["collected"], mine["cancelled"]) == (2, 500, 1)
    assert len(after["trend"]) == 7 and sum(t["collected"] for t in after["trend"]) == after["now"]["collected"] and sum(t["bookings"] for t in after["trend"]) == after["now"]["bookings"]
    for days, step in (("30", "day"), ("90", "week"), ("365", "month")):
        r = admin.ok("GET", f"/admin/analytics?days={days}")
        assert r["step"] == step and sum(t["players"] for t in r["trend"]) == r["now"]["new_players"]
    admin.no(422, "GET", "/admin/analytics?days=8")
    assert admin.ok("GET", "/admin/attention")["refunds"] >= 1 and admin.ok("GET", "/admin/activity")
    for kind in ("bookings", "payments", "users"):
        assert admin.ok("GET", f"/admin/export/{kind}")
    for path in ("analytics", "attention", "activity", "log", "announcements", "export/users"):
        owner.no(403, "GET", f"/admin/{path}")
        anonymous().no(401, "GET", f"/admin/{path}")
