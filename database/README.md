# Database

PostgreSQL 17 on Supabase.

| File | Purpose |
| ---- | ------- |
| `migrations/0001_schema.sql` | Tables, constraints, indexes and the `turf_card` view |
| `migrations/0002_security.sql` | Access rules |
| `migrations/0003_tournament_cancel.sql` | Tournaments can be cancelled without losing their records |
| `migrations/0004_features.sql` | Slot prices, closed slots, saved turfs, slot alerts, cost splitting, check-in, review replies, suspensions, announcements and the admin log |
| `migrations/0005_email_queue.sql` | Emails waiting to be sent, match reminders, and the switch for booking emails |
| `migrations/0006_email_confirm.sql` | New accounts and new email addresses waiting for their code |
| `seed.sql` | Sports, 9 turfs, slots, coupons, demo events and articles |
| `demo-history.sql` | Optional: 40 invented players with six months of bookings, so the charts have something to show |
| `tests/` | Runs all of the above on a throwaway local PostgreSQL and checks the rules |
| `backups/` | Full private copies made with `python backend/manage.py backup`. Git ignores this folder |

To set up a new database, run the migrations in order, then `seed.sql`.

`demo-history.sql` is made-up data for trying things out and for presentations. `npm run demo` in `frontend` loads it. To take it out of a database again:

```sql
delete from users where email like '%@demo.bookmyturf.example';
```

Most of the pictures in `seed.sql` are examples, not photos of the venue, and the site says so under them. To test:

```
cd database/tests
npm install
npm test
```

## What changed from the MySQL version

| Old design | New design |
| ---------- | ---------- |
| Double bookings prevented by a check in PHP, which two simultaneous requests could both pass | A partial unique index on (slot, date), so PostgreSQL itself refuses the second booking |
| Slot times stored in mixed formats, with one `availability` flag shared by all dates | Real `time` values; availability is worked out per date from live bookings |
| Editing a turf deleted its slots | Slots are switched off instead, so bookings survive |
| A blocking booking per slot for every tournament | One tournament per turf per day; the date itself is blocked |
| Final payment overwrote the advance | Advance and final are separate payments |
| Two rows per friendship | One row per pair |
| Separate `admins` table | `admin` is a role in `users` |
| Password reset codes stored as plain text | Only hashes are stored, with an attempt limit |

## Access rules

Browsers never talk to the database. Supabase's public roles (`anon`, `authenticated`) have no access to any table, and row level security is on everywhere. Only the FastAPI server connects, as `bmt_api`, which can read and write rows but cannot change the schema.

`bmt_api` is created without login. `python backend/manage.py db-setup` turns it on.
