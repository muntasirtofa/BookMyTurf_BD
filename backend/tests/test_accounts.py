from conftest import PASSWORD, anonymous, inbox
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app as api


def test_signup_login_logout(new_user, guest, sql):
    u = new_user()
    assert u.ok("GET", "/me/session")["user"]["email"] == u.email
    row = sql("select password_hash from users where user_id = %s", u.id)[0]["password_hash"]
    assert row.startswith("scrypt$") and PASSWORD not in row
    cookie = u.cookies.get("bmt")
    assert not sql("select 1 from session where token_hash = %s", cookie)   # only its hash is stored
    u.ok("POST", "/auth/logout")
    assert u.ok("GET", "/me/session")["user"] is None
    u.cookies.set("bmt", cookie)
    u.no(401, "GET", "/me")   # the old cookie is dead on the server too
    assert guest.no(401, "POST", "/auth/login", email=u.email, password="wrong") == guest.no(401, "POST", "/auth/login", email="nobody@test.example", password="wrong")
    assert guest.ok("POST", "/auth/login", email=u.email.upper(), password=PASSWORD)["role"] == "player"


def test_cookie_flags(server, monkeypatch, new_user):
    u = new_user()
    monkeypatch.setattr(settings, "public_url", "https://example.com")
    r = TestClient(api, headers={"X-BMT": "1"}, base_url="https://testserver").post("/api/auth/login", json={"email": u.email, "password": PASSWORD})
    c = r.headers["set-cookie"].lower()
    assert c.startswith("__host-bmt=") and "httponly" in c and "secure" in c and "samesite=lax" in c and "domain" not in c


def test_nobody_can_sign_up_as_admin(guest):
    base = dict(first_name="A", last_name="B", email="x@test.example", phone="01712345678", password=PASSWORD)
    guest.no(422, "POST", "/auth/signup", **base, role="admin")
    guest.no(422, "POST", "/auth/signup", **base, is_admin=True)
    guest.no(422, "POST", "/auth/signup", **base, role="owner")   # needs a business name
    guest.no(422, "POST", "/auth/signup", **{**base, "password": "short"})
    guest.no(422, "POST", "/auth/signup", **{**base, "phone": "12345"})
    guest.no(422, "POST", "/auth/signup", **{**base, "email": "a@b.co\nBcc: x@y.zz"})


def test_duplicate_email_and_phone_formats(new_user, guest):
    u = new_user()
    msg = guest.no(409, "POST", "/auth/signup", first_name="A", last_name="B", email=u.email, phone="+880 1712-345678", password=PASSWORD)
    assert "already registered" in msg


def test_csrf_header_is_required(new_user):
    u = new_user()
    r = TestClient(api, cookies=dict(u.cookies)).post("/api/auth/logout")
    assert r.status_code == 403 and u.ok("GET", "/me/session")["user"]


def test_every_private_route_needs_the_right_role(server, new_user, admin):
    """Walks the whole API, so a forgotten check on any route fails here."""
    public = {("post", "/api/auth/signup"), ("post", "/api/auth/login"), ("post", "/api/auth/logout"), ("post", "/api/auth/forgot"), ("post", "/api/auth/confirm"), ("post", "/api/auth/resend"),
              ("post", "/api/auth/verify-otp"), ("post", "/api/auth/reset"), ("post", "/api/contact"), ("get", "/api/health"), ("get", "/api/tick"),
              ("get", "/api/me/session"), ("get", "/api/turfs"), ("get", "/api/turfs/{turf_id}"), ("get", "/api/turfs/{turf_id}/slots"),
              ("get", "/api/events"), ("get", "/api/events/{event_id}"), ("get", "/api/tournaments"), ("get", "/api/tournaments/{tournament_id}"),
              ("get", "/api/blogs"), ("get", "/api/blogs/{blog_id}")}
    guest, player, owner = anonymous(), new_user(), new_user("owner")
    checked = 0
    for path, ops in api.openapi()["paths"].items():
        for method in ops:
            if (method, path) in public:
                continue
            url = path
            for part in [p for p in path.split("/") if p.startswith("{")]:
                url = url.replace(part, {"{source}": "event", "{tran_id}": "X"}.get(part, "1"))
            call = lambda c: c.request(method, url).status_code
            assert call(guest) == 401, f"{method} {path} is open to visitors"
            if path.startswith("/api/admin/"):
                assert call(player) == call(owner) == 403, path
            if path.startswith("/api/owner/"):
                assert call(player) == call(admin) == 403, path
            if path.startswith(("/api/bookings", "/api/friends", "/api/chats", "/api/players")):
                assert call(owner) == 403, path
            checked += 1
    assert checked > 70


def test_login_rate_limit(new_user, guest):
    u = new_user()
    for _ in range(8):
        guest.no(401, "POST", "/auth/login", email=u.email, password="wrong")
    guest.no(429, "POST", "/auth/login", email=u.email, password=PASSWORD)


def test_password_reset(new_user, guest, outbox, sql):
    u = new_user()
    outbox.clear()   # the welcome email
    a = guest.ok("POST", "/auth/forgot", email=u.email)
    assert a == guest.ok("POST", "/auth/forgot", email="nobody@test.example") and len(outbox) == 1
    otp = outbox[0][2].split("Your code is ")[1][:6]
    assert otp not in sql("select otp_hash from password_reset where user_id = %s", u.id)[0]["otp_hash"]
    guest.ok("POST", "/auth/verify-otp", email=u.email, otp=otp)
    guest.ok("POST", "/auth/reset", email=u.email, otp=otp, new_password="a brand new one")
    u.no(401, "GET", "/me")   # logged out everywhere
    guest.no(400, "POST", "/auth/reset", email=u.email, otp=otp, new_password="used only once")
    guest.no(401, "POST", "/auth/login", email=u.email, password=PASSWORD)
    guest.ok("POST", "/auth/login", email=u.email, password="a brand new one")


def test_reset_code_cannot_be_guessed(new_user, guest, outbox, sql):
    u = new_user()
    outbox.clear()
    guest.ok("POST", "/auth/forgot", email=u.email)
    otp = outbox[0][2].split("Your code is ")[1][:6]
    wrong = f"{(int(otp) + 1) % 10**6:06d}"
    for _ in range(5):
        guest.no(400, "POST", "/auth/verify-otp", email=u.email, otp=wrong)
    guest.no(400, "POST", "/auth/reset", email=u.email, otp=otp, new_password="the right code, too late")
    sql("delete from rate_limit")
    guest.ok("POST", "/auth/forgot", email=u.email)
    otp = outbox[1][2].split("Your code is ")[1][:6]
    sql("update password_reset set expires_at = now() - interval '1 second' where user_id = %s", u.id)
    guest.no(400, "POST", "/auth/reset", email=u.email, otp=otp, new_password="expired code")


def test_forgot_without_email_setup(guest):
    guest.no(503, "POST", "/auth/forgot", email="a@test.example")


def test_profile(new_user):
    u, other = new_user(), new_user()
    body = dict(name="New Name", email=u.email, phones=["01711111111", "+8801822222222"], favorite_sport="cricket")
    u.ok("PATCH", "/me", **body)
    me = u.ok("GET", "/me")
    assert me["name"] == "New Name" and me["phones"] == ["01711111111", "01822222222"] and me["favorite_sport"] == "cricket"
    u.no(403, "PATCH", "/me", **{**body, "email": "new@test.example"})
    u.no(403, "PATCH", "/me", **body, new_password="another password", current_password="wrong")
    u.no(409, "PATCH", "/me", **{**body, "email": other.email}, current_password=PASSWORD)
    second = anonymous()
    second.ok("POST", "/auth/login", email=u.email, password=PASSWORD)
    u.ok("PATCH", "/me", **body, new_password="another password", current_password=PASSWORD)
    u.ok("GET", "/me")
    second.no(401, "GET", "/me")   # other devices are logged out


def test_friends_chat_and_reviews(new_user):
    a, b, c = new_user(), new_user(), new_user()
    a.no(422, "POST", f"/friends/{a.id}")
    a.no(403, "GET", f"/chats/{b.id}")
    a.ok("POST", f"/friends/{b.id}")
    a.no(409, "POST", f"/friends/{b.id}")
    b.no(409, "POST", f"/friends/{a.id}")
    a.no(404, "POST", f"/friends/{b.id}/accept")   # cannot accept your own request
    b.ok("POST", f"/friends/{a.id}/accept")
    a.ok("POST", f"/chats/{b.id}", message="  Game on Friday? <script>  ")
    assert b.ok("GET", "/me/badges")["chats"] == 1
    assert b.ok("GET", "/chats")[0]["last_message"] == "Game on Friday? <script>"
    m = b.ok("GET", f"/chats/{a.id}")
    assert len(m) == 1 and not m[0]["mine"] and b.ok("GET", "/me/badges")["chats"] == 0
    assert b.ok("GET", f"/chats/{a.id}?after={m[0]['chat_id']}") == [] == b.ok("GET", f"/chats/{a.id}?before={m[0]['chat_id']}")
    assert len(b.ok("GET", f"/chats/{a.id}?before={m[0]['chat_id'] + 1}")) == 1
    c.no(403, "POST", f"/chats/{a.id}", message="hi")
    c.no(403, "POST", f"/players/{a.id}/reviews", rating=1, comment="x")
    a.ok("POST", f"/players/{b.id}/reviews", rating=4, comment="Great passer")
    a.no(409, "POST", f"/players/{b.id}/reviews", rating=1, comment="again")
    assert b.ok("GET", "/me/reviews")["average"] == 4
    a.ok("POST", f"/friends/{b.id}/invite")
    assert any("wants to play" in m for m in inbox(b))
    found = c.ok("GET", f"/players?q=Player {a.id}")
    assert all("email" not in p and "phone" not in p for p in found)
    a.ok("DELETE", f"/friends/{b.id}")
    a.no(403, "POST", f"/chats/{b.id}", message="still there?")


def test_blog(new_user, guest):
    a, b = new_user(), new_user()
    post = dict(title="Pressing drills", category="training", content="Keep the ball moving. " * 30)
    pid = a.ok("POST", "/blogs", 201, **post)["blog_id"]
    a.no(422, "POST", "/blogs", **post, image_url="javascript:alert(1)")
    assert guest.ok("GET", f"/blogs/{pid}")["author"] == a.user["name"]
    row = guest.ok("GET", "/blogs?q=pressing&category=training")[0]
    assert "content" not in row and len(row["excerpt"]) <= 161
    assert [p["blog_id"] for p in guest.ok("GET", f"/blogs?author={a.id}")] == [pid] and guest.ok("GET", f"/blogs?author={b.id}") == []
    b.no(404, "DELETE", f"/blogs/{pid}")
    a.ok("DELETE", f"/blogs/{pid}")
    guest.no(404, "GET", f"/blogs/{pid}")


def test_search_treats_sql_as_text(guest, sql):
    for q in ("' or 1=1 --", "%", "'; drop table turf; --"):
        assert guest.get("/api/turfs", params={"q": q}).json() == []
    assert sql("select count(*) as n from turf")[0]["n"] >= 9


def test_admin_moderation(new_user, admin, guest, outbox, sql):
    a, b = new_user(), new_user()
    pid = a.ok("POST", "/blogs", 201, title="Spam spam", category="gear", content="Buy my things right now please")["blog_id"]
    admin.ok("POST", f"/admin/blog/{pid}/remove", reason="This is advertising")
    assert outbox[-1][0] == a.email and any("advertising" in m for m in inbox(a))
    b.ok("POST", f"/players/{a.id}/report", reason="Very rude in chat")
    rid = next(r["report_id"] for r in admin.ok("GET", "/admin/reports") if r["reported_email"] == a.email)
    admin.ok("POST", f"/admin/reports/{rid}/warn", message="Please be kind.")
    assert any("Please be kind" in m for m in inbox(a))
    admin.ok("DELETE", f"/admin/reports/{rid}")
    guest.ok("POST", "/contact", 201, name="Visitor", email="v@test.example", message="How do I book?")
    guest.ok("POST", "/contact", 201, name="Bot", email="bot@test.example", message="Cheap pills", website="http://spam")
    qs = admin.ok("GET", "/admin/queries")
    assert [q["name"] for q in qs] == ["Visitor"]
    admin.ok("POST", f"/admin/queries/{qs[0]['query_id']}/reply", message="Pick a turf and a slot.")
    assert outbox[-1][0] == "v@test.example" and admin.ok("GET", "/admin/queries")[0]["replied_at"]
    assert any(u["email"] == a.email for u in admin.ok("GET", "/admin/users"))
    assert any("JAFF Arena & Academy" in o["turfs"] for o in admin.ok("GET", "/admin/users?role=owner"))


def test_password_hash_never_leaves(new_user, admin):
    u = new_user()
    for path in ("/me", "/me/session", "/players"):
        assert "hash" not in u.get("/api" + path).text
    assert "hash" not in admin.get("/api/admin/users").text


def test_only_admins_may_have_no_phone(new_user, admin, owner):
    def body(c, **more):
        return {"name": "Some Body", "email": c.email, "phones": [], **more}
    admin.ok("PATCH", "/me", **body(admin))
    p = new_user()
    p.no(422, "PATCH", "/me", **body(p))
    owner.no(422, "PATCH", "/me", **body(owner))
    owner.ok("PATCH", "/me", **body(owner, phones=["01812345678"], business_name="New Name"))
    assert owner.ok("GET", "/me")["business_name"] == "New Name"
