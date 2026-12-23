# Backend

FastAPI on Python, talking to the Supabase PostgreSQL database.

## Setup (once, Windows)

From the project folder:

```
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements-dev.txt
.venv\Scripts\python backend/manage.py db-setup
```

`db-setup` saves a database login in `.env` and prints one line of SQL to run in the Supabase SQL Editor. Then:

```
.venv\Scripts\python backend/manage.py check
.venv\Scripts\python backend/manage.py create-admin
```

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
| `app/routers/` | One file per area: auth, account, turfs, bookings, events, tournaments, payments, community, owner, admin |
| `app/domain.py` | Shared booking rules: free slots, coupons, expiry, notifications |
| `app/payments.py` | SSLCommerz and the demo checkout |
| `app/security.py` | Passwords, sessions, roles and rate limits |
| `manage.py` | Setup commands |

## Rules worth knowing

- A slot is held for 15 minutes while the player pays. If a late payment arrives and the slot is gone, it is marked as a refund.
- Prices and discounts are always worked out on the server. An SSLCommerz payment counts only after the server confirms it with SSLCommerz.
- A player who cancels before the owner approves is due a refund. After approval, the venue keeps the advance.
- "Refund due" is a record for the owner to act on. The app does not send money back by itself.
- Events must fill up at least 5 days before the match, and the creator has 24 hours to pay once full. Otherwise the event is cancelled and the slot is freed.
- Passwords are hashed with scrypt, session tokens are stored as hashes, and login, sign-up and reset attempts are limited.
