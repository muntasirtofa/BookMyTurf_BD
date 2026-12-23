from concurrent.futures import ThreadPoolExecutor

from conftest import book, in_days, inbox, pay, slot_at


def make_event(p, turf, players=3, day=10, hour=20, **extra):
    slot = slot_at(p, turf, in_days(day), hour)["slot_id"]
    return p.ok("POST", "/events", 201, name="Friday Night Football", type="group", sport="football", number_of_players=players,
                turf_id=turf, slot_id=slot, play_date=in_days(day), **extra)["event_id"]


def event(c, eid):
    return c.ok("GET", f"/events/{eid}")


def test_event_journey(owner, new_user):
    a, b, c, d = (new_user() for _ in range(4))
    eid = make_event(a, owner.turf)
    e = event(b, eid)
    assert e["joined_count"] == 1 and e["per_player_cost"] == 833.33 and "booking_id" not in e and not e["joined"]
    assert slot_at(a, owner.turf, in_days(10), 20)["status"] == "booked" and owner.ok("GET", "/owner/bookings") == []
    a.no(409, "POST", f"/events/{eid}/pay", advance=500)          # not full yet
    a.no(409, "POST", f"/events/{eid}/leave")
    b.ok("POST", f"/events/{eid}/join")
    b.no(409, "POST", f"/events/{eid}/join")
    assert c.ok("POST", f"/events/{eid}/join")["is_full"] and any("is full" in m for m in inbox(a))
    d.no(409, "POST", f"/events/{eid}/join")
    assert event(a, eid)["needs_payment"] and not event(b, eid)["needs_payment"]
    b.no(403, "POST", f"/events/{eid}/pay", advance=500)
    first = a.ok("POST", f"/events/{eid}/pay", advance=500)
    pay(a, first["tran_id"], "cancel")                            # the event survives a cancelled checkout
    assert event(a, eid)["needs_payment"]
    pay(a, a.ok("POST", f"/events/{eid}/pay", advance=1000)["tran_id"])
    b.no(409, "POST", f"/events/{eid}/leave")                     # paid for: the team is fixed
    bid = owner.ok("GET", "/owner/bookings")[0]["booking_id"]
    owner.ok("POST", f"/owner/bookings/{bid}/approve")
    assert event(b, eid)["status"] == "confirmed" and any("is confirmed for" in m for m in inbox(c))
    assert b.ok("GET", "/me")["stats"]["events_joined"] == 1


def test_event_rules(owner, new_user, guest):
    p = new_user()
    slot = slot_at(p, owner.turf, in_days(10), 8)["slot_id"]
    body = dict(name="Match", type="solo", sport="football", number_of_players=4, turf_id=owner.turf, slot_id=slot, play_date=in_days(10))
    p.no(422, "POST", "/events", **{**body, "play_date": in_days(5)})   # would be cancelled straight away
    p.no(422, "POST", "/events", **{**body, "sport": "tennis"})
    p.no(422, "POST", "/events", **{**body, "number_of_players": 1})
    p.ok("POST", "/events", 201, **body)
    new_user().no(409, "POST", "/events", **body)
    e = next(e for e in guest.ok("GET", "/events") if e["turf_id"] == owner.turf)
    assert guest.ok("GET", f"/events/{e['event_id']}")["participants"] == []   # names are for members only


def test_last_place_goes_to_one_player(owner, new_user):
    a, rest = new_user(), [new_user() for _ in range(5)]
    eid = make_event(a, owner.turf, players=2)
    with ThreadPoolExecutor(5) as pool:
        codes = list(pool.map(lambda p: p.post(f"/api/events/{eid}/join").status_code, rest))
    assert sorted(codes) == [200] + [409] * 4 and event(a, eid)["joined_count"] == 2


def test_unfilled_and_unpaid_events_are_cancelled(owner, new_user, sql):
    a, b = new_user(), new_user()
    unfilled, unpaid, paid = (make_event(a, owner.turf, players=2, hour=h) for h in (6, 7, 8))
    for e in (unpaid, paid):
        b.ok("POST", f"/events/{e}/join")
    pay(a, a.ok("POST", f"/events/{paid}/pay", advance=500)["tran_id"])
    sql("update booking set play_date = %s where event_id = %s", in_days(5), unfilled)
    sql("update event set filled_at = now() - interval '25 hours' where event_id = any(%s)", [unpaid, paid])
    a.ok("GET", "/events")
    assert [event(a, e)["status"] for e in (unfilled, unpaid, paid)] == ["cancelled", "cancelled", "open"]
    assert sum("was not filled or paid" in m for m in inbox(b)) == 1
    assert slot_at(a, owner.turf, in_days(10), 7)["status"] == "available"


def test_leaving_restarts_the_clock(owner, new_user, sql):
    a, b = new_user(), new_user()
    eid = make_event(a, owner.turf, players=2)
    b.ok("POST", f"/events/{eid}/join")
    b.ok("POST", f"/events/{eid}/leave")
    assert sql("select filled_at from event where event_id = %s", eid)[0]["filled_at"] is None
    a.no(409, "POST", f"/events/{eid}/pay", advance=500)


def test_cancel_and_invite(owner, new_user):
    a, b, stranger = new_user(), new_user(), new_user()
    eid = make_event(a, owner.turf)
    a.ok("POST", f"/friends/{b.id}")
    b.ok("POST", f"/friends/{a.id}/accept")
    assert a.ok("POST", f"/events/{eid}/invite", friend_ids=[b.id, stranger.id])["invited"] == 1
    assert not any("invited you" in m for m in inbox(stranger))
    b.ok("POST", f"/events/{eid}/join")
    b.no(404, "POST", f"/events/{eid}/cancel")
    a.ok("POST", f"/events/{eid}/cancel")
    assert event(b, eid)["status"] == "cancelled" and any("cancelled by its organiser" in m for m in inbox(b))


def test_admin_removes_paid_event(owner, new_user, admin):
    a, b = new_user(), new_user()
    eid = make_event(a, owner.turf, players=2)
    b.ok("POST", f"/events/{eid}/join")
    pay(a, a.ok("POST", f"/events/{eid}/pay", advance=500)["tran_id"])
    assert any(p["id"] == eid and p["source"] == "event" for p in admin.ok("GET", "/admin/posts"))
    admin.ok("POST", f"/admin/event/{eid}/remove", reason="Breaks the rules")
    assert a.ok("GET", "/bookings")[0]["refund_due"] == 500 and slot_at(a, owner.turf, in_days(10), 20)["status"] == "available"


# ───────────── Tournaments ─────────────
def cup(turf, **over):
    return {**dict(turf_id=turf, name="Dhaka Cup", sport="football", play_date=in_days(5), start_time="15:00", reg_deadline=in_days(3),
                   num_teams=2, players_per_team=7, entry_fee=2000, advance_fee=500), **over}


def register(p, tid, team="Tigers"):
    return p.ok("POST", f"/tournaments/{tid}/register", 201, team_name=team, captain_name="Cap Tain", captain_phone="01712345678", captain_email=p.email)


def test_tournament_journey(owner, new_user, outbox):
    a, b, c = new_user(), new_user(), new_user()
    tid = owner.ok("POST", "/owner/tournaments", 201, **cup(owner.turf))["tournament_id"]
    assert slot_at(a, owner.turf, in_days(5), 10)["status"] == "tournament"          # the whole day is blocked
    a.no(409, "POST", "/bookings", turf_id=owner.turf, slot_id=slot_at(a, owner.turf, in_days(5), 10)["slot_id"], play_date=in_days(5), advance=500)
    r = register(a, tid)
    pay(a, r["tran_id"])
    a.no(409, "POST", f"/tournaments/{tid}/register", team_name="Again", captain_name="Cap", captain_phone="01712345678", captain_email=a.email)
    register(b, tid, "Lions")                                                          # still paying, but the place is held
    assert "full" in c.no(409, "POST", f"/tournaments/{tid}/register", team_name="Late", captain_name="Cap", captain_phone="01712345678", captain_email=c.email)
    teams = owner.ok("GET", f"/owner/tournaments/{tid}/teams")
    assert [t["team_name"] for t in teams] == ["Tigers"] and teams[0]["paid"] == 500
    new_user("owner").no(404, "GET", f"/owner/tournaments/{tid}/teams")
    code = owner.ok("POST", f"/owner/teams/{r['reg_id']}/approve")["reg_code"]
    assert a.ok("GET", "/tournaments/registrations")[0]["reg_code"] == code and code in outbox[-1][2]
    assert a.ok("GET", f"/tournaments/{tid}")["my_status"] == "confirmed" and owner.ok("GET", "/owner/payments")["stats"]["total"] == 500
    owner.no(409, "PUT", f"/owner/tournaments/{tid}", **cup(owner.turf, entry_fee=9000))
    owner.ok("PUT", f"/owner/tournaments/{tid}", **cup(owner.turf, play_date=in_days(6)))
    assert any("has moved" in m for m in inbox(a)) and slot_at(a, owner.turf, in_days(5), 10)["status"] == "available"
    owner.ok("DELETE", f"/owner/tournaments/{tid}")
    assert a.ok("GET", "/tournaments/registrations")[0]["refund_due"] == 500 and slot_at(a, owner.turf, in_days(6), 10)["status"] == "available"


def test_tournament_rules(owner, new_user, sql):
    p = new_user()
    pay(p, book(p, owner.turf, day=4)["tran_id"])
    assert "1 booking" in owner.no(409, "POST", "/owner/tournaments", **cup(owner.turf, play_date=in_days(4)))
    owner.no(404, "POST", "/owner/tournaments", **cup(1))                               # someone else's turf
    owner.no(422, "POST", "/owner/tournaments", **cup(owner.turf, reg_deadline=in_days(9)))
    owner.no(422, "POST", "/owner/tournaments", **cup(owner.turf, advance_fee=3000))
    tid = owner.ok("POST", "/owner/tournaments", 201, **cup(owner.turf, entry_fee=0, advance_fee=0))["tournament_id"]
    owner.no(409, "POST", "/owner/tournaments", **cup(owner.turf))
    r = register(p, tid)
    assert r["redirect_url"] is None
    owner.ok("POST", f"/owner/teams/{r['reg_id']}/decline")
    sql("update tournament set reg_deadline = current_date - 2 where tournament_id = %s", tid)
    p.no(409, "POST", f"/tournaments/{tid}/register", team_name="Late", captain_name="Cap", captain_phone="01712345678", captain_email=p.email)


def test_invite_only_own_customers(owner, new_user):
    customer, stranger = new_user(), new_user()
    b = book(customer, owner.turf)
    pay(customer, b["tran_id"])
    owner.ok("POST", f"/owner/bookings/{b['booking_id']}/approve")
    tid = owner.ok("POST", "/owner/tournaments", 201, **cup(owner.turf))["tournament_id"]
    assert owner.ok("POST", f"/owner/tournaments/{tid}/invite", user_ids=[customer.id, stranger.id], message="Join us!")["invited"] == 1
    assert any("Join us" in m for m in inbox(customer)) and inbox(stranger) == []


def test_seeded_content_is_served(guest):
    turfs = guest.ok("GET", "/turfs")
    assert {"JAFF Arena & Academy", "Sports Grill"} <= {t["name"] for t in turfs}
    assert all("box-cricket" in t["sports"] for t in guest.ok("GET", "/turfs?sport=box-cricket"))
    prices = [t["price_per_hour"] for t in guest.ok("GET", "/turfs?sort=price_asc")]
    assert prices == sorted(prices)
    assert len(guest.ok("GET", "/tournaments")) >= 2 and len(guest.ok("GET", "/blogs")) >= 5 and guest.ok("GET", "/health")["payments"] == "demo"


def test_refunds_and_finished_tournaments(owner, new_user, sql):
    p = new_user()
    b = book(p, owner.turf)
    pay(p, b["tran_id"])
    owner.ok("POST", f"/owner/bookings/{b['booking_id']}/decline")
    tid = owner.ok("POST", "/owner/tournaments", 201, **cup(owner.turf))["tournament_id"]
    reg = register(p, tid)
    if reg["redirect_url"]:
        pay(p, reg["redirect_url"].split("/")[-1])
    owner.ok("POST", f"/owner/teams/{reg['reg_id']}/decline")
    money = owner.ok("GET", "/owner/payments")
    assert money["stats"]["total"] == 0 and money["stats"]["refunds_due"] == sum(r["amount"] for r in money["refunds"]) >= 500
    assert all(r["customer_phone"] and r["turf_name"] and r["play_date"] for r in money["refunds"])
    assert new_user("owner").ok("GET", "/owner/payments")["refunds"] == []
    sql("update tournament set play_date = current_date - 3, reg_deadline = current_date - 5 where tournament_id = %s", tid)
    owner.no(409, "DELETE", f"/owner/tournaments/{tid}")
    owner.no(409, "PUT", f"/owner/tournaments/{tid}", **cup(owner.turf))
