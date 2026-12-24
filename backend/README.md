# Backend

FastAPI on Python, talking to the Supabase PostgreSQL database.

## Setup (once, Windows)

From the project folder:

```
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements-dev.txt
.venv\Scripts\python backend/manage.py db-setup
```

`db-setup` asks for the connection string of your Supabase project, saves a database login in `.env` and prints one line of SQL to run in the Supabase SQL Editor. Then:

```
.venv\Scripts\python backend/manage.py check
.venv\Scripts\python backend/manage.py create-admin
```

To turn on email, make a new Gmail app password at https://myaccount.google.com/apppasswords and run:

```
.venv\Scripts\python backend/manage.py email-setup
```

It logs in to Gmail, sends you a test email, and saves the login in `.env` only if both work.

## Run

```
.venv\Scripts\python -m uvicorn app.main:app --app-dir backend --reload
```

The interactive API docs are at http://127.0.0.1:8000/api/docs (local only, switched off in production).

## Test

Tests start their own temporary PostgreSQL and never touch Supabase. Run `npm install` in `database/tests` once, then:

```
.venv\Scripts\python -m pytest backend/tests
```

## Layout

| Path | Purpose |
| ---- | ------- |
| `app/main.py` | The app and its request guard |
| `app/routers/` | One file per area: auth, account, turfs, bookings, players, events, tournaments, payments, community, owner, admin, analytics |
| `app/domain.py` | Shared booking rules: free slots, slot prices, coupons, expiry, notifications |
| `app/payments.py` | SSLCommerz and the demo checkout |
| `app/mail.py` | Emails and their queue |
| `app/confirm.py` | Codes that prove an email address is yours |
| `app/backup.py` | Full copies of the database |
| `app/security.py` | Passwords, sessions, roles and rate limits |
| `manage.py` | Setup commands |

## Rules worth knowing

- A slot is held for 15 minutes while the player pays. If a late payment arrives and the slot is gone, it is marked as a refund.
- Prices and discounts are always worked out on the server. An SSLCommerz payment counts only after the server confirms it with SSLCommerz.
- A player who cancels before the owner approves is due a refund. After approval, the venue keeps the advance.
- "Refund due" is a record for the owner to act on. The app does not send money back by itself.
- Events must fill up at least 5 days before the match, and the creator has 24 hours to pay once full. Otherwise the event is cancelled and the slot is freed.
- A slot's price can differ from the turf's normal price: owners can set a busy-hours price and a last-minute discount, which starts 6 hours before the slot. If the price changed while the player was looking, the booking is refused and the new price is shown.
- A player waiting for a taken slot is told as soon as it is free again, whatever freed it.
- Splitting the cost only records who owes what. Friends pay the person who booked directly.
- Owners can check a player in only on the day of the match.
- Suspending an account ends its sessions and hides an owner's turfs. Bookings already made stay.
- With email on, an account is only created once the 6-digit code sent to its address is typed in, and a changed address works the same way. Signing up with an address that is taken looks the same on screen; its owner gets an email. With email off (the demo), both happen straight away.
- Emails are saved in a queue together with the change they are about, sent right after the reply, and tried up to five times. Codes are the exception: they are sent directly and never stored.
- People can switch booking emails off on their account page. Booking codes, security notices and messages from admins are always sent. Addresses ending in `.example` or `.test` are never mailed.
- Alerts, reminders and emails waiting for another try go out while anyone has the site open. `GET /api/tick` does the same for a scheduler.
- Passwords are hashed with scrypt, session tokens are stored as hashes, and login, sign-up and reset attempts are limited. One account accepts at most 60 login attempts an hour, wherever they come from.
- Players and owners stay logged in for 7 days, admins for 1 day. Changing the email or password logs out every other device and cancels unused reset codes. Common passwords are refused.
