"""Attacks on login, sessions and other people's data."""
from conftest import PASSWORD, anonymous, book, booking_of, code_for, in_days, pay, slot_at

from app.main import app as api
from app.routers import auth


def login(email, password=PASSWORD):
    c = anonymous()
    c.ok("POST", "/auth/login", email=email, password=password)
    return c


def profile(u, **more):
    return dict(name="Same Name", email=u.email, phones=["01711111111"], **more)


def test_changing_email_locks_out_everyone_else(new_user, guest, outbox):
    u = new_user()
    thief = login(u.email)
    outbox.clear()
    guest.ok("POST", "/auth/forgot", email=u.email)
    otp = next(m[2] for m in outbox if "reset code" in m[1]).split("Your code is ")[1][:6]
    r = u.ok("PATCH", "/me", **{**profile(u), "email": f"new-{u.email}"}, current_password=PASSWORD)
    u.ok("POST", "/me/email", token=r["confirm"], otp=code_for(f"new-{u.email}"))
    thief.no(401, "GET", "/me")
    u.ok("GET", "/me")
    guest.no(400, "POST", "/auth/reset", email=f"new-{u.email}", otp=otp, new_password="code from the old inbox")


def test_changing_password_voids_reset_codes(new_user, guest, outbox):
    u = new_user()
    outbox.clear()
    guest.ok("POST", "/auth/forgot", email=u.email)
    otp = next(m[2] for m in outbox if "reset code" in m[1]).split("Your code is ")[1][:6]
    u.ok("PATCH", "/me", **profile(u), current_password=PASSWORD, new_password="another long one")
    guest.no(400, "POST", "/auth/reset", email=u.email, otp=otp, new_password="yet another one")


def test_guessing_from_many_addresses_is_stopped(new_user, guest, monkeypatch, sql):
    u, n = new_user(), iter(range(1000))
    monkeypatch.setattr(auth, "client_ip", lambda _: f"10.0.0.{next(n)}")
    monkeypatch.setattr(auth, "check_password", lambda *_: False)
    for _ in range(60):
        guest.no(401, "POST", "/auth/login", email=u.email, password="wrong")
    guest.no(429, "POST", "/auth/login", email=u.email, password="wrong")
    u.ok("GET", "/me")   # people already logged in notice nothing


def test_logging_in_again_ends_the_old_session(new_user):
    u = new_user()
    old = u.cookies.get("bmt")
    u.ok("POST", "/auth/login", email=u.email, password=PASSWORD)
    assert u.cookies.get("bmt") != old
    c = anonymous()
    c.cookies.set("bmt", old)
    c.no(401, "GET", "/me")


def test_sessions_expire_and_admin_ones_sooner(new_user, admin, sql):
    u = new_user()
    hours = "select extract(epoch from max(expires_at) - now()) / 3600 as h from session where user_id = %s"
    login(admin.email)
    sql("delete from session where user_id = %s and expires_at > now() + interval '2 days'", admin.id)
    assert 23 < sql(hours, admin.id)[0]["h"] <= 24 and 167 < sql(hours, u.id)[0]["h"] <= 168
    sql("update session set expires_at = now() where user_id = %s", u.id)
    u.no(401, "GET", "/me")


def test_a_role_change_or_suspension_counts_at_once(admin, sql, new_user):
    admin.ok("GET", "/admin/users")
    sql("update users set role = 'player' where user_id = %s", admin.id)
    admin.no(403, "GET", "/admin/users")
    u = new_user()
    sql("update users set suspended_at = now() where user_id = %s", u.id)
    u.no(401, "GET", "/me")


def test_easy_passwords_are_refused(guest):
    base = dict(first_name="A", last_name="B", email="easy@test.example", phone="01712345678")
    for p in ("password", "Password123!", "12345678", "aaaaaaaa", "qwerty2026", "bookmyturf1", "short"):
        guest.no(422, "POST", "/auth/signup", **base, password=p)


def test_forged_cookies_do_nothing(server):
    for value in ("x", "' or 1=1 --", "null", "a" * 5000):
        c = anonymous()
        c.cookies.set("bmt", value)
        c.no(401, "GET", "/me")


def test_nobody_can_touch_other_peoples_things(new_user, owner):
    """A second player and a second owner try every action on ids that are not theirs."""
    a, mate, thief, rival = new_user(), new_user(), new_user(), new_user("owner")
    held = book(a, owner.turf, hour=9)
    paid = book(a, owner.turf, hour=10)
    pay(a, paid["tran_id"])
    b = paid["booking_id"]
    a.ok("POST", f"/friends/{mate.id}")
    mate.ok("POST", f"/friends/{a.id}/accept")
    a.ok("PUT", f"/bookings/{b}/split", friend_ids=[mate.id])
    note = owner.ok("GET", "/me/notifications")[0]
    blog = a.ok("POST", "/blogs", 201, title="Mine alone", category="gear", content="Some words about my boots")["blog_id"]
    event = a.ok("POST", "/events", 201, name="My game", type="solo", sport="football", number_of_players=2, turf_id=owner.turf,
                 slot_id=slot_at(a, owner.turf, in_days(20), 9)["slot_id"], play_date=in_days(20))["event_id"]
    coupon = dict(code=f"MINE{owner.id}", percentage=10, expires_on=in_days(9), max_uses=5)
    did = owner.ok("POST", "/owner/discounts", 201, **coupon)["discount_id"]
    cup = dict(turf_id=owner.turf, name="My cup", sport="football", play_date=in_days(30), start_time="10:00", reg_deadline=in_days(20),
               num_teams=4, players_per_team=5, entry_fee=100, advance_fee=50)
    tid = owner.ok("POST", "/owner/tournaments", 201, **cup)["tournament_id"]
    reg = a.ok("POST", f"/tournaments/{tid}/register", 201, team_name="Lions", captain_name="Cap", captain_phone="01712345678", captain_email="c@test.example")
    pay(a, reg["tran_id"])
    slot = slot_at(a, owner.turf, in_days(3), 12)["slot_id"]
    turf = dict(name="Stolen", location="Nowhere", price_per_hour=1, sports=["football"], hours=[1])

    for method, path, body in [
        ("POST", f"/bookings/{b}/cancel", {}), ("PUT", f"/bookings/{b}/split", dict(friend_ids=[])), ("POST", f"/bookings/{b}/split/{mate.id}", dict(paid=True)),
        ("GET", f"/payments/{held['tran_id']}", {}), ("POST", f"/payments/{held['tran_id']}/demo", dict(outcome="cancel")),
        ("POST", f"/events/{event}/cancel", {}), ("DELETE", f"/blogs/{blog}", {}), ("POST", f"/friends/{a.id}/accept", {}),
    ]:
        thief.no(404, method, path, **body)
    mate.no(404, "POST", f"/bookings/{b}/split/{mate.id}", paid=True)   # a guest cannot mark their own share as paid
    thief.no(409, "POST", f"/bookings/{held['booking_id']}/pay")
    thief.no(409, "POST", f"/tournaments/registrations/{reg['reg_id']}/pay")
    thief.no(403, "POST", f"/events/{event}/invite", friend_ids=[mate.id])
    thief.no(403, "POST", f"/events/{event}/pay", advance=500)
    thief.no(403, "POST", f"/turfs/{owner.turf}/reviews", rating=1, comment="never been there")
    assert "booking_id" not in thief.ok("GET", f"/events/{event}")

    pay_id = owner.ok("GET", "/owner/payments")["recent"][0]["payment_id"]
    for method, path, body in [
        ("PUT", f"/owner/turfs/{owner.turf}", turf), ("DELETE", f"/owner/turfs/{owner.turf}", {}), ("GET", f"/owner/turfs/{owner.turf}/slots?day={in_days(3)}", {}),
        ("POST", f"/owner/turfs/{owner.turf}/blocks?day={in_days(3)}", dict(slot_ids=[slot], kind="closed")),
        ("POST", f"/owner/turfs/{owner.turf}/unblock?day={in_days(3)}", dict(slot_ids=[slot])),
        ("POST", f"/owner/bookings/{b}/approve", {}), ("POST", f"/owner/bookings/{b}/decline", {}), ("POST", f"/owner/bookings/{b}/checkin", {}),
        ("POST", f"/owner/bookings/{b}/collect", dict(method="cash")), ("POST", f"/owner/payments/{pay_id}/refund", dict(method="cash")),
        ("PUT", f"/owner/discounts/{did}", coupon), ("DELETE", f"/owner/discounts/{did}", {}),
        ("PUT", f"/owner/tournaments/{tid}", cup), ("DELETE", f"/owner/tournaments/{tid}", {}), ("GET", f"/owner/tournaments/{tid}/teams", {}),
        ("POST", f"/owner/tournaments/{tid}/invite", dict(user_ids=[a.id], message="join us")),
        ("POST", f"/owner/teams/{reg['reg_id']}/approve", {}), ("POST", f"/owner/teams/{reg['reg_id']}/decline", {}),
        ("GET", f"/owner/stats?turf_id={owner.turf}", {}), ("GET", f"/owner/insights?turf_id={owner.turf}", {}),
        ("POST", "/owner/tournaments", cup),
    ]:
        rival.no(404, method, path, **body)
    rival.no(422, "POST", "/owner/discounts", **{**coupon, "code": "OTHER1"}, turf_ids=[owner.turf])
    assert rival.ok("GET", "/owner/bookings") == rival.ok("GET", "/owner/customers") == rival.ok("GET", "/owner/export") == []
    thief.ok("POST", f"/me/notifications/{note['notification_id']}/read")
    assert not next(n for n in owner.ok("GET", "/me/notifications") if n["notification_id"] == note["notification_id"])["is_read"]

    assert booking_of(a, b)["status"] == "pending" and booking_of(a, held["booking_id"])["status"] == "awaiting_payment"
    assert owner.ok("GET", f"/owner/tournaments/{tid}/teams")[0]["status"] == "pending"


def test_no_id_breaks_the_server(new_user, admin, owner):
    """Zero, negative and enormous ids on every route must give a clean answer."""
    people = {"/api/admin": admin, "/api/owner": owner}
    player = new_user()
    for path, ops in api.openapi()["paths"].items():
        if "{" not in path:
            continue
        who = next((c for start, c in people.items() if path.startswith(start)), player)
        for value in ("0", "-1", str(2**31), str(2**63), "9" * 40):
            url = path
            for part in [p for p in path.split("/") if p.startswith("{")]:
                url = url.replace(part, "event" if part == "{source}" else value)
            for method in ops:
                body = None if method in ("get", "delete") else {"reason": "a long reason", "message": "a long message", "reply": "x", "method": "cash", "rating": 3, "comment": "x"}
                for data in (body, None if body is None else {}):
                    r = who.request(method, url, params={"day": in_days(1)}, json=data)
                    assert r.status_code < 500, f"{method} {url}: {r.text}"


def test_only_the_public_turf_list_may_be_cached(new_user):
    """Anything that depends on who is asking must never be stored by a server in between."""
    u = new_user()
    kept = lambda path: u.get("/api" + path).headers["cache-control"]
    assert "s-maxage=30" in kept("/turfs?q=arena&sort=price_asc") and "set-cookie" not in u.get("/api/turfs").headers
    for path in ("/me", "/me/session", "/bookings", "/events", "/turfs/1", f"/turfs/1/slots?day={in_days(1)}", f"/turfs?day={in_days(1)}&hour=18", "/turfs/999999", "/turfs?sort=bad"):
        assert kept(path) == "no-store", path
