"""Outgoing email through Gmail. The site keeps working when email is off or fails."""
import logging
import smtplib
from email.message import EmailMessage
from email.utils import formataddr

from .config import settings

log = logging.getLogger("bookmyturf")


def send(to: str, name: str, subject: str, body: str) -> bool:
    if not settings.email_enabled:
        return False
    msg = EmailMessage()
    msg["From"] = formataddr(("BookMyTurf BD", settings.smtp_user))
    msg["To"] = formataddr((name, to))
    msg["Subject"] = " ".join(subject.split())
    msg.set_content(f"Dear {name},\n\n{body}\n\nRegards,\nBookMyTurf BD\n{settings.public_url}\n")
    try:
        with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=8) as smtp:
            smtp.login(settings.smtp_user, settings.smtp_password)
            smtp.send_message(msg)
        return True
    except (smtplib.SMTPException, OSError) as e:
        log.error("Email failed: %s", type(e).__name__)
        return False
