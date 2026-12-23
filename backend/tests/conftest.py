"""Tests run against a real, throwaway PostgreSQL and connect as the restricted bmt_api role."""
import itertools
import json
import os
import socket
import subprocess
import sys
from datetime import timedelta
from pathlib import Path

import psycopg
import pytest
from psycopg.rows import dict_row

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))
os.environ.update(DATABASE_URL="unset", SWEEP_SECONDS="0", PUBLIC_URL="http://localhost:5173",
                  SSLCOMMERZ_STORE_ID="", SSLCOMMERZ_STORE_PASSWORD="", SMTP_USER="", SMTP_PASSWORD="")
os.environ.pop("VERCEL", None)

from fastapi.testclient import TestClient  # noqa: E402

from app import domain, mail  # noqa: E402
from app.config import settings  # noqa: E402
from app.main import app  # noqa: E402

counter = itertools.count(1)
PASSWORD = "correct horse 1"


@pytest.fixture(scope="session")
def server():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    proc = subprocess.Popen(["node", str(ROOT / "database/tests/serve.mjs"), str(port)],
                            stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
    urls = json.loads(proc.stdout.readline())
    settings.database_url = urls["api"]
    yield urls
    from app import db
    if db._pool:
        db._pool.close()
    proc.stdin.close()
    proc.wait(30)


@pytest.fixture(scope="session")
def sql(server):
    """Direct admin access, used to look behind the API and to move time."""
    conn = psycopg.connect(server["admin"], autocommit=True, row_factory=dict_row)

    def run(query, *args):
        cur = conn.execute(query, args or None)
        return cur.fetchall() if cur.description else cur.rowcount
    yield run
    conn.close()


@pytest.fixture(autouse=True)
def fresh_limits(sql):
    sql("delete from rate_limit; delete from email_queue")


_latest = {"box": []}


def code_for(email):
    """The newest code sent to this address."""
    body = next(m[2] for m in reversed(_latest["box"]) if m[0] == email and "Your code is " in m[2])
    return body.split("Your code is ")[1][:6]


@pytest.fixture
def outbox(monkeypatch):
    sent = _latest["box"] = []
    monkeypatch.setattr(settings, "smtp_user", "test@example.com")
    monkeypatch.setattr(settings, "smtp_password", "x")
    monkeypatch.setattr(mail, "reachable", lambda address: True)

    class Server:
        def __enter__(self):
            return self

        def __exit__(self, *_):
            pass

        def send_message(self, msg):
            sent.append((msg["To"].addresses[0].addr_spec, msg["Subject"], msg.get_body(("plain",)).get_content()))
    monkeypatch.setattr(mail, "connect", Server)
    return sent


class Client(TestClient):
    def ok(self, method, path, status=200, /, **json_body):
        r = self.request(method, "/api" + path, json=json_body or None)
        assert r.status_code in (status, 201), f"{method} {path}: {r.status_code} {r.text}"
        return r.json()

    def no(self, status, method, path, /, **json_body):
        r = self.request(method, "/api" + path, json=json_body or None)
        assert r.status_code == status, f"{method} {path}: expected {status}, got {r.status_code} {r.text}"
        return r.json()["detail"]


def anonymous():
    return Client(app, headers={"X-BMT": "1"})


@pytest.fixture
def guest(server):
    return anonymous()


@pytest.fixture
def new_user(server, sql):
    def make(role="player"):
        n = next(counter)
        c = anonymous()
        body = dict(first_name="Test", last_name=f"{role.title()} {n}", email=f"{role}{n}@test.example", phone=f"017{n:08d}", password=PASSWORD, role=role)
        if role == "owner":
            body["business_name"] = f"Arena {n}"
        c.user = c.ok("POST", "/auth/signup", 201, **body)
        if "confirm" in c.user:
            c.user = c.ok("POST", "/auth/confirm", 201, token=c.user["confirm"], otp=code_for(body["email"]))
        c.id, c.email = c.user["user_id"], c.user["email"]
        sql("delete from rate_limit")
        return c
    return make


@pytest.fixture
def admin(new_user, sql):
    c = new_user()
    sql("update users set role = 'admin' where user_id = %s", c.id)
    return c


@pytest.fixture
def owner(new_user):
    """An owner with one turf open all day at 2,500 per hour."""
    c = new_user("owner")
    c.turf = c.ok("POST", "/owner/turfs", 201, name=f"Turf {c.id}", location="Gulshan, Dhaka", price_per_hour=2500,
                  sports=["football", "cricket"], hours=list(range(24)))["turf_id"]
    return c


def in_days(n):
    return (domain.today() + timedelta(days=n)).isoformat()


def slot_at(client, turf, day, hour):
    return next(s for s in client.ok("GET", f"/turfs/{turf}/slots?day={day}")["slots"] if s["start_time"] == f"{hour:02d}:00:00")


def book(player, turf, hour=18, day=1, advance=500, **extra):
    day = in_days(day)
    slot = slot_at(player, turf, day, hour)["slot_id"]
    return player.ok("POST", "/bookings", 201, turf_id=turf, slot_id=slot, play_date=day, advance=advance, **extra)


def pay(player, tran_id, outcome="success"):
    return player.ok("POST", f"/payments/{tran_id}/demo", outcome=outcome)


def booking_of(player, booking_id):
    return next(b for b in player.ok("GET", "/bookings") if b["booking_id"] == booking_id)


def inbox(client):
    return [n["message"] for n in client.ok("GET", "/me/notifications")]
