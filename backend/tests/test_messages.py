"""Notifications and emails: who hears about what, and what happens when the mail server fails."""
import smtplib
import socketserver
import threading
from email import message_from_bytes, policy

import pytest

from app import mail
from app.config import settings
from conftest import code_for, PASSWORD, book, in_days, inbox, pay, slot_at


def to(outbox, person):
    return [m[1] for m in outbox if m[0] == person.email]


def body_of(c):
    me = c.ok("GET", "/me")
    return {k: me[k] for k in ("name", "email", "phones", "gender", "favorite_sport", "business_name")}


def test_booking_messages_reach_both_sides(owner, new_user, outbox):
    p = new_user()
    assert to(outbox, p) == ["Confirm your email address", "Welcome to BookMyTurf BD"]
    b = book(p, owner.turf)
    assert to(outbox, owner) == []                     # not paid yet, so nothing to tell
    pay(p, b["tran_id"])
    assert to(outbox, owner) == ["New booking to approve"] and to(outbox, p)[-1] == "We received your payment"
    code = owner.ok("POST", f"/owner/bookings/{b['booking_id']}/approve")
    assert code["emailed"] and code["booking_code"] in outbox[-1][2] and "/app/bookings" in outbox[-1][2]
    owner.ok("POST", f"/owner/bookings/{b['booking_id']}/collect", method="cash")
    assert "received ৳2,000 from you" in inbox(p)[0]
    p.ok("POST", f"/bookings/{b['booking_id']}/cancel")
    assert to(outbox, owner)[-1] == "A booking was cancelled" and "cancelled" in inbox(owner)[0]


def test_decline_refund_and_slot_alert(owner, new_user, outbox):
    p, w = new_user(), new_user()
    b = book(p, owner.turf, hour=20)
    pay(p, b["tran_id"])
    slot = slot_at(w, owner.turf, in_days(1), 20)["slot_id"]
    w.ok("POST", "/players/me/alerts", 201, slot_id=slot, play_date=in_days(1))
    owner.ok("POST", f"/owner/bookings/{b['booking_id']}/decline")
    assert to(outbox, p)[-1] == "Your booking was not accepted"
    due = owner.ok("GET", "/owner/payments")["refunds"][0]
    owner.ok("POST", f"/owner/payments/{due['payment_id']}/refund", method="bkash")
    assert to(outbox, p)[-1] == "Your refund was sent"
    w.ok("GET", "/me/badges")
    assert to(outbox, w)[-1] == "A slot you wanted is free" and "8:00 PM" in inbox(w)[0]


def test_reminder_goes_out_once(owner, new_user, outbox, sql):
    p, friend = new_user(), new_user()
    p.ok("POST", f"/friends/{friend.id}")
    friend.ok("POST", f"/friends/{p.id}/accept")
    b = book(p, owner.turf, day=2)
    pay(p, b["tran_id"])
    owner.ok("POST", f"/owner/bookings/{b['booking_id']}/approve")
    p.ok("PUT", f"/bookings/{b['booking_id']}/split", friend_ids=[friend.id])
    p.ok("GET", "/me/badges")
    assert "Your match is coming up" not in to(outbox, p)
    # Pretend the booking was made days ago and the match is within 24 hours.
    sql("""update booking set created_at = now() - interval '5 days', play_date = ((now() at time zone 'Asia/Dhaka') + interval '20 hours')::date,
           slot_id = (select slot_id from slot where turf_id = booking.turf_id and start_time = date_trunc('hour', (now() at time zone 'Asia/Dhaka') + interval '20 hours')::time)
           where booking_id = %s""", b["booking_id"])
    for _ in range(3):
        p.ok("GET", "/me/badges")
    for who in (p, friend):
        assert to(outbox, who).count("Your match is coming up") == 1 and sum("You play at" in m for m in inbox(who)) == 1


def test_admins_hear_about_reports_and_messages(owner, new_user, admin, guest, outbox):
    p = new_user()
    p.ok("POST", f"/turfs/{owner.turf}/report", 201, reason="The photos are not of this place")
    p.ok("POST", f"/players/{new_user().id}/report", 201, reason="Rude to everyone")
    guest.ok("POST", "/contact", 201, name="Visitor", email="v@test.example", message="How do I book?")
    news = inbox(admin)
    assert "New message from Visitor" in news[0] and "reported a player" in news[1] and "reported the turf" in news[2]
    assert to(outbox, admin)[-3:] == ["New report to check"] * 2 + ["New message from the contact page"]
    assert not any("reported" in m for m in inbox(owner))


def test_booking_emails_can_be_switched_off(owner, new_user, outbox):
    owner.ok("PATCH", "/me", **body_of(owner), email_updates=False)
    owner.ok("PATCH", "/me", **body_of(owner))          # a form that does not mention it leaves it alone
    assert owner.ok("GET", "/me")["email_updates"] is False
    p = new_user()
    pay(p, book(p, owner.turf)["tran_id"])
    assert to(outbox, owner) == [] and "Please approve" in inbox(owner)[0]


def test_security_emails(new_user, outbox):
    u = new_user()
    old = u.email
    r = u.ok("PATCH", "/me", **{**body_of(u), "email": "moved-" + old}, current_password=PASSWORD, new_password="another one 22")
    subjects = lambda: [m[:2] for m in outbox]
    assert (old, "Your password was changed") in subjects() and (old, "Your email address was changed") not in subjects()   # nothing has moved yet
    u.ok("POST", "/me/email", token=r["confirm"], otp=code_for("moved-" + old))
    assert (old, "Your email address was changed") in subjects()


def test_failed_emails_are_tried_again(new_user, outbox, monkeypatch, sql):
    works, u = mail.connect, new_user()
    outbox.clear()

    def down():
        raise ConnectionRefusedError
    monkeypatch.setattr(mail, "connect", down)
    u.ok("PATCH", "/me", **body_of(u), current_password=PASSWORD, new_password="another one 11")   # still works
    assert not outbox and sql("select attempts from email_queue")[0]["attempts"] == 1
    monkeypatch.setattr(mail, "connect", works)
    u.ok("GET", "/me/badges")
    assert not outbox                                   # waits before the next try
    sql("update email_queue set send_after = now()")
    u.ok("GET", "/me/badges")
    assert to(outbox, u) == ["Your password was changed"] and not sql("select 1 from email_queue")
    monkeypatch.setattr(mail, "connect", down)
    u.ok("PATCH", "/me", **body_of(u), current_password="another one 11", new_password="another one 22")
    for _ in range(5):
        sql("update email_queue set send_after = now()")
        u.ok("GET", "/me/badges")
    assert not sql("select 1 from email_queue")         # given up after five tries


def test_made_up_addresses_are_never_mailed(monkeypatch, new_user, guest, sql):
    u = new_user()
    monkeypatch.setattr(settings, "smtp_user", "x@gmail.com")
    monkeypatch.setattr(settings, "smtp_password", "x")
    monkeypatch.setattr(mail, "connect", lambda: pytest.fail("tried to send"))
    u.ok("PATCH", "/me", **body_of(u), current_password=PASSWORD, new_password="another one 22")
    guest.ok("POST", "/auth/forgot", email=u.email)
    assert not sql("select 1 from email_queue") and mail.reachable("someone@gmail.com") and not mail.reachable("a@demo.bookmyturf.example")


class Mailbox(socketserver.StreamRequestHandler):
    """Just enough of a mail server to receive real messages."""
    def handle(self):
        say = lambda s: self.wfile.write(s.encode() + b"\r\n")
        say("220 test")
        while line := self.rfile.readline():
            word = line.split()[0].upper().decode() if line.split() else ""
            if word == "DATA":
                say("354 go")
                data = b""
                while (part := self.rfile.readline()) != b".\r\n":
                    data += part
                self.server.mails.append(message_from_bytes(data, policy=policy.default))
                say("250 ok")
            elif word == "RCPT" and b"gone@" in line:
                say("550 no such person")
            elif word == "QUIT":
                say("221 bye")
                return
            else:
                say("250 ok")


def test_real_mail_server(server, sql, monkeypatch):
    """The messages themselves, sent over the network."""
    box = socketserver.ThreadingTCPServer(("127.0.0.1", 0), Mailbox)
    box.mails = []
    threading.Thread(target=box.serve_forever, daemon=True).start()
    monkeypatch.setattr(settings, "smtp_user", "x@gmail.com")
    monkeypatch.setattr(settings, "smtp_password", "x")
    monkeypatch.setattr(mail, "connect", lambda: smtplib.SMTP("127.0.0.1", box.server_address[1], timeout=5))
    for who in ("gone@gmail.com", "nadia@gmail.com"):
        sql("insert into email_queue (recipient, name, subject, body, link) values (%s, %s, %s, %s, '/app/bookings')", who, "Nadia <b>", "Booking confirmed, code K7M2QX", "Paid: ৳500\nব্যাট & বল <script>")
    mail.deliver()
    box.shutdown()
    box.server_close()
    assert len(box.mails) == 1 and not sql("select 1 from email_queue")   # a dead address does not hold up the rest
    m = box.mails[0]
    text, html = m.get_body(("plain",)).get_content(), m.get_body(("html",)).get_content()
    assert "BookMyTurf BD" in m["From"] and "nadia@gmail.com" in m["To"] and "K7M2QX" in m["Subject"]
    assert "৳500" in text and "http://localhost:5173/app/bookings" in text and "<script>" not in html and "&lt;script&gt;" in html and "Nadia <b>" not in html
