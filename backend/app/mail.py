"""Outgoing email through Gmail. The site keeps working when email is off or fails.

Most emails go through a queue in the database. They are saved together with the change they
are about, sent right after the reply, and tried again later if Gmail does not answer.
"""
import logging
import smtplib
import ssl
import threading
from email.message import EmailMessage
from email.utils import formataddr
from html import escape

from .config import settings
from .db import DB, pool

log = logging.getLogger("bookmyturf")
BATCH = 20
MAX_TRIES = 5
waiting = threading.Event()   # set when something may be in the queue


def reachable(address: str) -> bool:
    """Demo and test accounts use endings that never exist. Mail to them would only bounce."""
    domain = address.rpartition("@")[2].lower()
    return not (domain.endswith((".example", ".test", ".invalid", ".localhost")) or domain in ("example.com", "example.org", "example.net"))


def connect() -> smtplib.SMTP:
    smtp = smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=8, context=ssl.create_default_context())
    try:
        smtp.login(settings.smtp_user, settings.smtp_password)
    except Exception:
        smtp.close()
        raise
    return smtp


def compose(to: str, name: str, subject: str, body: str, link: str | None = None) -> EmailMessage:
    url = settings.public_url + (link or "")
    name = " ".join(name.split())
    msg = EmailMessage()
    msg["From"] = formataddr(("BookMyTurf BD", settings.smtp_user))
    msg["To"] = formataddr((name, to))
    msg["Subject"] = " ".join(subject.split())
    msg["Auto-Submitted"] = "auto-generated"
    msg.set_content(f"Dear {name},\n\n{body}\n" + (f"\nOpen it here: {url}\n" if link else "") + f"\nRegards,\nBookMyTurf BD\n{settings.public_url}\n")
    paragraphs = "".join(f'<p style="margin:0 0 16px">{escape(p).replace(chr(10), "<br>")}</p>' for p in body.split("\n\n"))
    button = (f'<p style="margin:24px 0"><a href="{escape(url)}" style="background:#f5a623;color:#07100b;font-weight:bold;text-decoration:none;'
              'padding:14px 24px;border-radius:999px;display:inline-block">Open BookMyTurf BD</a></p>') if link else ""
    msg.add_alternative(f"""<!doctype html><html lang="en"><head><meta charset="utf-8"></head><body style="margin:0;padding:24px 12px;background:#eef3ec;font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#07100b">
<div style="max-width:560px;margin:auto;background:#ffffff;border-radius:20px;overflow:hidden">
<div style="background:#1a7a3a;color:#ffffff;padding:20px 28px;font-size:20px;font-weight:bold">BookMyTurf BD</div>
<div style="padding:28px"><h1 style="font-size:24px;line-height:1.25;margin:0 0 20px">{escape(msg["Subject"])}</h1>
<p style="margin:0 0 16px">Dear {escape(name)},</p>{paragraphs}{button}<p style="margin:0">Regards,<br>BookMyTurf BD</p></div></div>
<p style="max-width:560px;margin:16px auto 0;text-align:center;font-size:13px;color:#4a5a50">You can switch booking emails off on your <a href="{escape(settings.public_url)}/login" style="color:#4a5a50">account page</a>.</p>
</body></html>""", subtype="html")
    return msg


def send(to: str, name: str, subject: str, body: str, link: str | None = None) -> bool:
    """Sends one email now. For reset codes, which must not be stored, and replies the admin waits for."""
    if not settings.email_enabled or not reachable(to):
        return False
    try:
        with connect() as smtp:
            smtp.send_message(compose(to, name, subject, body, link))
        return True
    except (smtplib.SMTPException, OSError) as e:
        log.error("Email failed: %s", type(e).__name__)
        return False


def queue(db: DB, to: str, name: str, subject: str, body: str, link: str | None = None) -> bool:
    """Saves an email in the current transaction. True means it is on its way."""
    if not settings.email_enabled or not reachable(to):
        return False
    db.run("insert into email_queue (recipient, name, subject, body, link) values (%s, %s, %s, %s, %s)", to, name, subject, body, link)
    waiting.set()
    return True


def deliver() -> None:
    """Sends what is due. Runs after a reply has gone out. A row is only removed once Gmail has taken it."""
    waiting.clear()
    if not settings.email_enabled:
        return
    try:
        with pool().connection() as conn:   # push the next try back first, so two servers never send the same email
            rows = DB(conn).all("""update email_queue set attempts = attempts + 1, send_after = now() + make_interval(mins => 5 * (attempts + 1))
                                   where email_id in (select email_id from email_queue where send_after <= now()
                                                      order by email_id limit %s for update skip locked) returning *""", BATCH)
        if not rows:
            return
        done = [r["email_id"] for r in rows if r["attempts"] >= MAX_TRIES]
        try:
            with connect() as smtp:
                for r in sorted(rows, key=lambda r: r["email_id"]):
                    try:
                        smtp.send_message(compose(r["recipient"], r["name"], r["subject"], r["body"], r["link"]))
                        done.append(r["email_id"])
                    except smtplib.SMTPRecipientsRefused:
                        done.append(r["email_id"])   # the address does not exist, so trying again is pointless
                    except (smtplib.SMTPException, OSError) as e:
                        log.error("Email failed: %s", type(e).__name__)
        except (smtplib.SMTPException, OSError) as e:
            log.error("Email server not reached: %s", type(e).__name__)
        with pool().connection() as conn:
            DB(conn).run("delete from email_queue where email_id = any(%s)", done)
        if len(rows) == BATCH:
            waiting.set()   # more may be left: the next request carries on
    except Exception as e:   # the reply is already out, so nothing here may break the server
        log.error("Email queue failed: %s", type(e).__name__)
