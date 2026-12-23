"""Setup commands. Run from the project folder with the virtual environment active:

  python backend/manage.py db-setup                  create the app's database login
  python backend/manage.py check                     test the database connection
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
POOLER = "aws-1-ap-southeast-1.pooler.supabase.com:6543"
PROJECT = "xukyltufadjpektblyyl"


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
    password = secrets.token_urlsafe(32)
    write_env(ENV, "DATABASE_URL", f"postgresql://bmt_api.{PROJECT}:{password}@{POOLER}/postgres?sslmode=require")
    print("Saved the login in .env (this file is never pushed to GitHub).\n\n"
          "Now open this page, paste the line below and press Run:\n"
          f"https://supabase.com/dashboard/project/{PROJECT}/sql/new\n\n"
          f"alter role bmt_api with login password '{scram(password)}';\n\n"
          "Then test it with:  python backend/manage.py check")


def check() -> None:
    from app.db import DB, pool
    with pool().connection() as conn:
        db = DB(conn)
        print(f"Connected as {db.val('select current_user')}. {db.val('select count(*) from turf')} turfs found.")
        if not db.val("select 1 from information_schema.columns where table_name = 'tournament' and column_name = 'cancelled_at'"):
            print("Migration 0003 has not been applied yet.")
        if not db.val("select to_regclass('public.admin_log') is not null"):
            print("Migration 0004 has not been applied yet.")


def ask_password() -> str:
    while True:
        a = getpass.getpass("New password (at least 8 characters, hidden while you type): ")
        if not 8 <= len(a) <= 128:
            print("Please use 8 to 128 characters.")
        elif a != getpass.getpass("Type it again: "):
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
    from app.security import hash_password
    with pool().connection() as conn:
        db = DB(conn)
        uid = db.val("select user_id from users where email = %s", email.strip().lower()) or sys.exit("No account has that email.")
        db.commit()
        password = ask_password()
        db.run("update users set password_hash = %s where user_id = %s", hash_password(password), uid)
        db.run("delete from session where user_id = %s", uid)
    print("Password changed. That account has been logged out everywhere.")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    for name in ("db-setup", "check", "create-admin"):
        sub.add_parser(name)
    sub.add_parser("set-password").add_argument("email")
    args = parser.parse_args()
    if args.command == "set-password":
        set_password(args.email)
    else:
        {"db-setup": db_setup, "check": check, "create-admin": create_admin}[args.command]()


if __name__ == "__main__":
    main()
