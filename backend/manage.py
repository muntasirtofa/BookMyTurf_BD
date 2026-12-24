"""Setup commands. Run from the project folder with the virtual environment active:

  python backend/manage.py db-setup                  create the app's database login
  python backend/manage.py backup                    save a full copy of the database on this computer
  python backend/manage.py check                     test the database connection
  python backend/manage.py email-setup               connect Gmail and send yourself a test email
  python backend/manage.py create-admin              add an admin account
  python backend/manage.py set-password EMAIL        set a new password for any account
"""
import argparse
import base64
import getpass
import hashlib
import hmac
import re
import secrets
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

ENV = Path(__file__).resolve().parents[1] / ".env"


def scram(password: str) -> str:
    """PostgreSQL's own password format, so the real password never leaves this computer."""
    salt, rounds = secrets.token_bytes(16), 4096
    key = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, rounds)
    stored = hashlib.sha256(hmac.digest(key, b"Client Key", "sha256")).digest()
    server = hmac.digest(key, b"Server Key", "sha256")
    b64 = lambda b: base64.b64encode(b).decode()
    return f"SCRAM-SHA-256${rounds}:{b64(salt)}${b64(stored)}:{b64(server)}"


def write_env(path: Path, key: str, value: str) -> None:
    """Sets one line and leaves the rest of the file alone."""
    example = path.with_name(".env.example")
    text = (path if path.exists() else example).read_text(encoding="utf-8")
    line = f"{key}={value}"
    text, found = re.subn(rf"^{key}=.*$", lambda _: line, text, flags=re.M)
    path.write_text(text if found else f"{text.rstrip()}\n{line}\n", encoding="utf-8")


def db_setup() -> None:
    if ENV.exists() and re.search(r"^DATABASE_URL=\S+", ENV.read_text(encoding="utf-8"), re.M):
        if input("A database login is already saved in .env. Replace it? [y/N] ").strip().lower() != "y":
            return
    print("In your Supabase project press Connect, find Transaction pooler, and copy its connection string.\n"
          "It looks like postgresql://postgres.abcd:[YOUR-PASSWORD]@aws-1-ap-southeast-1.pooler.supabase.com:6543/postgres\n")
    found = re.search(r"postgres\.([a-z0-9]{10,40})(?::[^@]*)?@([a-z0-9.-]+\.pooler\.supabase\.com)", input("Paste it here: "))
    if not found:
        sys.exit("That does not look like the Transaction pooler string. Nothing was saved.")
    project, host = found.groups()
    password = secrets.token_urlsafe(32)
    write_env(ENV, "DATABASE_URL", f"postgresql://bmt_api.{project}:{password}@{host}:6543/postgres?sslmode=require")
    print("Saved the login in .env (this file is never pushed to GitHub).\n\n"
          "Now open this page, paste the line below and press Run:\n"
          f"https://supabase.com/dashboard/project/{project}/sql/new\n\n"
          f"alter role bmt_api with login password '{scram(password)}';\n\n"
          "Then test it with:  python backend/manage.py check")


def backup() -> None:
    from app.backup import save
    save()


def check() -> None:
    from app.db import DB, pool
    with pool().connection() as conn:
        db = DB(conn)
        print(f"Connected as {db.val('select current_user')}. {db.val('select count(*) from turf')} turfs found.")
        if not db.val("select 1 from information_schema.columns where table_name = 'tournament' and column_name = 'cancelled_at'"):
            print("Migration 0003 has not been applied yet.")
        if not db.val("select to_regclass('public.admin_log') is not null"):
            print("Migration 0004 has not been applied yet.")
        if not db.val("select to_regclass('public.email_queue') is not null"):
            print("Migration 0005 has not been applied yet.")
            return
        if not db.val("select to_regclass('public.email_confirm') is not null"):
            print("Migration 0006 has not been applied yet.")
            return
    from app.config import settings
    print("Email is on." if settings.email_enabled else "Email is off. Turn it on with:  python backend/manage.py email-setup")


def email_setup() -> None:
    """Saves the Gmail login only after Gmail has accepted it and taken a test email."""
    import smtplib
    from app import mail
    from app.config import settings
    print("You need a Gmail app password, not your normal one. Make a new one here (2-Step Verification must be on):\n"
          "https://myaccount.google.com/apppasswords\n")
    settings.smtp_user = input("Gmail address: ").strip()
    settings.smtp_password = "".join(getpass.getpass("App password, 16 letters (hidden while you type): ").split())
    if not re.fullmatch(r"[^@\s]+@[^@\s]+", settings.smtp_user) or not re.fullmatch(r"[A-Za-z]{16}", settings.smtp_password):
        sys.exit("That does not look right. The app password has 16 letters. Nothing was saved.")
    try:
        with mail.connect() as smtp:
            smtp.send_message(mail.compose(settings.smtp_user, "Admin", "Your site can send email", "This is a test from BookMyTurf BD. Booking updates, reset codes and replies now go out from this address."))
    except smtplib.SMTPAuthenticationError:
        sys.exit("Gmail refused this login. Check the address, and that the app password is new and typed fully. Nothing was saved.")
    except (smtplib.SMTPException, OSError) as e:
        sys.exit(f"Gmail could not be reached ({type(e).__name__}). Nothing was saved.")
    write_env(ENV, "SMTP_USER", settings.smtp_user)
    write_env(ENV, "SMTP_PASSWORD", settings.smtp_password)
    print("It works. A test email is on its way to you, and the login is saved in .env (this file is never pushed to GitHub).\n"
          "Restart the API to use it.")


def ask_password() -> str:
    from pydantic import TypeAdapter, ValidationError
    from app.fields import Password
    while True:
        a = getpass.getpass("New password (at least 8 characters, hidden while you type): ")
        try:
            TypeAdapter(Password).validate_python(a)
        except ValidationError:
            print("Please use 8 to 128 characters, and nothing easy to guess.")
            continue
        if a != getpass.getpass("Type it again: "):
            print("Those did not match.")
        else:
            return a


def create_admin() -> None:
    from pydantic import TypeAdapter
    from app.db import DB, pool
    from app.fields import Email
    from app.security import hash_password
    name = input("Name: ").strip() or sys.exit("A name is needed.")
    email = TypeAdapter(Email).validate_python(input("Email: "))
    password = ask_password()
    with pool().connection() as conn:
        db = DB(conn)
        if db.val("select 1 from users where email = %s", email):
            sys.exit("That email already has an account.")
        db.run("insert into users (name, email, password_hash, role) values (%s, %s, %s, 'admin')", name, email, hash_password(password))
    print("Admin account created.")


def set_password(email: str) -> None:
    from app.db import DB, pool
    from app.security import hash_password, void_reset_codes
    with pool().connection() as conn:
        db = DB(conn)
        uid = db.val("select user_id from users where email = %s", email.strip().lower()) or sys.exit("No account has that email.")
        db.commit()
        password = ask_password()
        db.run("update users set password_hash = %s where user_id = %s", hash_password(password), uid)
        db.run("delete from session where user_id = %s", uid)
        void_reset_codes(db, uid)
    print("Password changed. That account has been logged out everywhere.")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    for name in ("db-setup", "backup", "check", "email-setup", "create-admin"):
        sub.add_parser(name)
    sub.add_parser("set-password").add_argument("email")
    args = parser.parse_args()
    if args.command == "set-password":
        set_password(args.email)
    else:
        {"db-setup": db_setup, "backup": backup, "check": check, "email-setup": email_setup, "create-admin": create_admin}[args.command]()


if __name__ == "__main__":
    main()
