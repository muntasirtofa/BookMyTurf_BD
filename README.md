# BookMyTurf BD

Find, compare and book football and cricket turfs in Dhaka. This is a full rebuild of my DBMS course project (HTML, PHP and MySQL) with a modern stack.

| Layer    | Technology |
| -------- | ---------- |
| Frontend | React, Vite, Tailwind CSS, Three.js |
| Backend  | Python, FastAPI |
| Database | PostgreSQL on Supabase |
| Hosting  | Vercel |

## Who can do what

- **Players** find every turf free at a given time, book slots with an advance payment, use coupons, get told when a taken slot opens up, show a QR match pass at the gate, split the cost with friends, collect levels and badges on a player card, create and join events, register teams for tournaments, add friends, chat, review and blog.
- **Turf owners** manage turfs and slots, approve bookings, collect the remaining payment with a booking code, take phone bookings, set busy-hour prices and last-minute discounts, check players in, run coupons and tournaments, reply to reviews, and see revenue, busy hours and advice drawn from their own numbers.
- **Admins** follow the whole business on an analytics overview, suspend and restore accounts, send announcements, moderate events, tournaments and blogs, handle reports, and answer contact messages. Every admin action is written to a log.

Everyone gets notifications in the site as things happen, and emails for what matters: booking codes, payments, refunds, cancellations and match reminders.

## Progress

- [x] 1. Database
- [x] 2. FastAPI backend
- [x] 3. Public website
- [x] 4. Player dashboard
- [x] 5. Owner and admin panels
- [x] 5.5. Extra features and analytics
- [ ] 6. Deployment

More detail: [database](database/README.md), [backend](backend/README.md) and [frontend](frontend/README.md).
