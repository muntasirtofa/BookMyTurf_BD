"""An account, and a new email address, only count once the code sent there is typed in."""
from conftest import PASSWORD, anonymous, code_for

FORM = dict(first_name="Mim", last_name="Akter", email="mim@test.example", phone="01712345678", password=PASSWORD)


def form(email, **more):
    return {**FORM, "email": email, **more}


def wrong(code):
    return f"{(int(code) + 1) % 10**6:06d}"


def profile(u, email):
    return dict(name="Same Name", email=email, phones=["01711111111"], current_password=PASSWORD)


def test_no_account_before_the_code(guest, outbox, sql):
    mail = "first@test.example"
    r = guest.ok("POST", "/auth/signup", 201, **form(mail, role="owner", business_name="Mim Arena"))
    assert set(r) == {"confirm", "email"} and "set-cookie" not in guest.get("/api/health").headers
    assert guest.ok("GET", "/me/session")["user"] is None and not sql("select 1 from users where email = %s", mail)
    guest.no(401, "POST", "/auth/login", email=mail, password=PASSWORD)
    row, code = sql("select * from email_confirm where email = %s", mail)[0], code_for(mail)
    assert r["confirm"] not in str(row) and code not in row["otp_hash"] and PASSWORD not in str(row)   # nothing usable is stored
    guest.no(400, "POST", "/auth/confirm", token=r["confirm"], otp=wrong(code))
    user = guest.ok("POST", "/auth/confirm", 201, token=r["confirm"], otp=code)
    assert user["role"] == "owner" and guest.ok("GET", "/me")["business_name"] == "Mim Arena"
    anonymous().no(400, "POST", "/auth/confirm", token=r["confirm"], otp=code)   # works once
    guest.ok("POST", "/auth/login", email=mail, password=PASSWORD)


def test_a_code_needs_the_browser_that_asked(guest, outbox, sql):
    """Someone signs up with your address, then you do. Neither can use the other's code, and their password never counts."""
    mail = "wanted@test.example"
    thief = guest.ok("POST", "/auth/signup", 201, **form(mail, password="the thief chose this"))
    first = code_for(mail)
    mine = guest.ok("POST", "/auth/signup", 201, **form(mail))
    code = code_for(mail)
    if first != code:
        guest.no(400, "POST", "/auth/confirm", token=thief["confirm"], otp=code)
    guest.no(400, "POST", "/auth/confirm", token="x" * 43, otp=code)
    guest.ok("POST", "/auth/confirm", 201, token=mine["confirm"], otp=code)
    guest.no(400, "POST", "/auth/confirm", token=thief["confirm"], otp=first)
    anonymous().no(401, "POST", "/auth/login", email=mail, password="the thief chose this")
    anonymous().ok("POST", "/auth/login", email=mail, password=PASSWORD)


def test_codes_cannot_be_guessed_or_kept(guest, outbox, sql):
    mail = "guess@test.example"
    token = guest.ok("POST", "/auth/signup", 201, **form(mail))["confirm"]
    code = code_for(mail)
    for _ in range(5):
        guest.no(400, "POST", "/auth/confirm", token=token, otp=wrong(code))
    assert "Too many" in guest.no(400, "POST", "/auth/confirm", token=token, otp=code)
    guest.ok("POST", "/auth/resend", token=token)
    sql("update email_confirm set expires_at = now() where email = %s", mail)
    guest.no(400, "POST", "/auth/confirm", token=token, otp=code_for(mail))
    guest.no(400, "POST", "/auth/resend", token=token)
    assert not sql("select 1 from users where email = %s", mail)


def test_a_new_code_replaces_the_old_one(guest, outbox):
    mail = "again@test.example"
    token = guest.ok("POST", "/auth/signup", 201, **form(mail))["confirm"]
    old = code_for(mail)
    guest.ok("POST", "/auth/resend", token=token)
    new = code_for(mail)
    if old != new:
        guest.no(400, "POST", "/auth/confirm", token=token, otp=old)
    guest.ok("POST", "/auth/confirm", 201, token=token, otp=new)


def test_one_inbox_cannot_be_flooded(guest, outbox):
    mail = "flood@test.example"
    token = guest.ok("POST", "/auth/signup", 201, **form(mail))["confirm"]
    for _ in range(4):
        guest.ok("POST", "/auth/resend", token=token)
    guest.no(429, "POST", "/auth/resend", token=token)
    guest.no(429, "POST", "/auth/signup", **form(mail))
    assert len(outbox) == 5


def test_signing_up_does_not_reveal_accounts(new_user, guest, outbox, sql):
    u = new_user()
    outbox.clear()
    r = guest.ok("POST", "/auth/signup", 201, **form(u.email, first_name="Visit", last_name="evil.example"))
    assert set(r) == {"confirm", "email"}
    assert [m[:2] for m in outbox] == [(u.email, "You already have an account")] and "Your code is" not in outbox[0][2] and "evil" not in outbox[0][2]
    guest.no(400, "POST", "/auth/confirm", token=r["confirm"], otp="123456")
    guest.ok("POST", "/auth/signup", 201, **form("free@test.example", first_name="Visit", last_name="evil.example"))
    assert "evil" not in outbox[-1][2]   # a stranger's words are never sent to someone's inbox


def test_new_email_waits_for_its_code(new_user, outbox, sql):
    u, other = new_user(), new_user()
    new = f"new-{u.email}"
    u.no(403, "PATCH", "/me", **{**profile(u, new), "current_password": "wrong one"})
    token = u.ok("PATCH", "/me", **profile(u, new))["confirm"]
    code = code_for(new)
    me = u.ok("GET", "/me")
    assert me["email"] == u.email and me["name"] == "Same Name"   # the rest is saved
    other.no(400, "POST", "/me/email", token=token, otp=code)                    # someone else's account
    anonymous().no(401, "POST", "/me/email", token=token, otp=code)
    anonymous().no(400, "POST", "/auth/confirm", token=token, otp=code)          # and not a sign-up either
    u.no(400, "POST", "/me/email", token=token, otp=wrong(code))
    u.ok("POST", "/me/email", token=token, otp=code)
    assert u.ok("GET", "/me")["email"] == new
    signup = anonymous().ok("POST", "/auth/signup", 201, **form("mixed@test.example"))["confirm"]
    u.no(400, "POST", "/me/email", token=signup, otp=code_for("mixed@test.example"))


def test_changing_the_password_stops_a_waiting_email_change(new_user, outbox):
    u = new_user()
    token = u.ok("PATCH", "/me", **profile(u, f"thief-{u.email}"))["confirm"]
    u.ok("PATCH", "/me", **profile(u, u.email), new_password="the owner is back 1")
    u.no(400, "POST", "/me/email", token=token, otp=code_for(f"thief-{u.email}"))


def test_address_taken_in_the_meantime(new_user, guest, outbox, sql):
    u, other = new_user(), new_user()
    new = f"race-{u.email}"
    token = u.ok("PATCH", "/me", **profile(u, new))["confirm"]
    code = code_for(new)
    sql("update users set email = %s where user_id = %s", new, other.id)
    u.no(409, "POST", "/me/email", token=token, otp=code)
    assert u.ok("GET", "/me")["email"] == u.email
