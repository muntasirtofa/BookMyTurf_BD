"""Figures for the admin overview. Read only."""
from datetime import timedelta
from typing import Literal

from fastapi import APIRouter

from ..db import Database
from ..domain import sweep, today
from ..security import Admin

router = APIRouter(prefix="/admin", tags=["admin"])

# A "booking" here is one whose advance was paid. `made` is the day it was made, in Dhaka.
BOOKINGS = """
  select b.booking_id, b.user_id, b.turf_id, b.slot_id, b.play_date, b.status::text as status, b.total_price, b.checked_in_at, b.event_id,
         (b.created_at at time zone 'Asia/Dhaka')::date as made,
         exists (select from payment p where p.booking_id = b.booking_id and p.status in ('completed', 'refund_due', 'refunded')) as paid
  from booking b"""
MONEY = """
  select p.amount, p.method, p.status::text as status, p.booking_id, p.reg_id, coalesce(b.turf_id, o.turf_id) as turf_id,
         (p.completed_at at time zone 'Asia/Dhaka')::date as day
  from payment p left join booking b using (booking_id) left join tournament_registration r on r.reg_id = p.reg_id
  left join tournament o on o.tournament_id = r.tournament_id where p.completed_at is not null"""


@router.get("/analytics")
def analytics(user: Admin, db: Database, days: Literal["7", "30", "90", "365"] = "30"):
    sweep(db)
    n, end = int(days), today()
    start, before = end - timedelta(days=n - 1), end - timedelta(days=2 * n - 1)

    def figures(a, b):
        out = db.one(f"""select count(*) filter (where paid) as bookings, count(distinct user_id) filter (where paid) as active_players,
              coalesce(sum(total_price) filter (where status in ('pending', 'confirmed')), 0) as booked_value,
              count(*) filter (where paid and status = 'cancelled') as cancelled from ({BOOKINGS}) x where made between %s and %s""", a, b)
        out |= db.one(f"select coalesce(sum(amount) filter (where status = 'completed'), 0) as collected from ({MONEY}) x where day between %s and %s", a, b)
        out |= db.one("""select count(*) filter (where role = 'player') as new_players, count(*) filter (where role = 'owner') as new_owners
                         from users where (created_at at time zone 'Asia/Dhaka')::date between %s and %s""", a, b)
        out["cancel_rate"] = round(100 * out["cancelled"] / out["bookings"], 1) if out["bookings"] else 0
        out["average_value"] = round(out["booked_value"] / (out["bookings"] - out["cancelled"])) if out["bookings"] > out["cancelled"] else 0
        return out

    step = {"7": "day", "30": "day", "90": "week", "365": "month"}[days]
    trend = db.all(f"""
        with span as (select g::date as at from generate_series(date_trunc(%s, %s::date::timestamp), %s::date::timestamp, ('1 ' || %s)::interval) g)
        select at, coalesce(m.collected, 0) as collected, coalesce(k.bookings, 0) as bookings, coalesce(u.players, 0) as players from span
        left join (select date_trunc(%s, day::timestamp)::date as at, sum(amount) as collected from ({MONEY}) x where status = 'completed' and day between %s and %s group by 1) m using (at)
        left join (select date_trunc(%s, made::timestamp)::date as at, count(*) as bookings from ({BOOKINGS}) x where paid and made between %s and %s group by 1) k using (at)
        left join (select date_trunc(%s, created_at at time zone 'Asia/Dhaka')::date as at, count(*) as players from users
                   where role = 'player' and (created_at at time zone 'Asia/Dhaka')::date between %s and %s group by 1) u using (at)
        order by at""", step, start, end, step, step, start, end, step, start, end, step, start, end)
    heat = db.all("""select extract(dow from b.play_date)::int as dow, extract(hour from s.start_time)::int as hour, count(*) as used
                     from booking b join slot s using (slot_id) where b.status in ('pending', 'confirmed') and b.play_date between %s and %s group by 1, 2""", start, end)
    funnel = db.one(f"""select count(*) as started, count(*) filter (where paid) as paid, count(*) filter (where status = 'confirmed') as approved,
          count(*) filter (where status = 'confirmed' and play_date < %s) as played from ({BOOKINGS}) x where event_id is null and made between %s and %s""", end, start, end)
    turfs = db.all(f"""
        select t.turf_id, t.name, o.business_name, coalesce(b.bookings, 0) as bookings, coalesce(m.collected, 0) as collected, coalesce(b.cancelled, 0) as cancelled,
               coalesce(u.used, 0) as used, z.slots * %s as offered, c.avg_rating, c.review_count
        from turf t join owner o using (owner_id) join turf_card c on c.turf_id = t.turf_id
        left join (select turf_id, count(*) as bookings, count(*) filter (where status = 'cancelled') as cancelled from ({BOOKINGS}) x where paid and made between %s and %s group by 1) b on b.turf_id = t.turf_id
        left join (select turf_id, sum(amount) as collected from ({MONEY}) x where status = 'completed' and day between %s and %s group by 1) m on m.turf_id = t.turf_id
        left join (select turf_id, count(*) as used from booking where status in ('pending', 'confirmed') and play_date between %s and %s group by 1) u on u.turf_id = t.turf_id
        join lateral (select count(*) as slots from slot s where s.turf_id = t.turf_id and s.is_active) z on true
        where t.is_active order by collected desc, bookings desc, t.name limit 200""", n, start, end, start, end, start, end)
    used, offered = sum(t["used"] for t in turfs), sum(t["offered"] for t in turfs)
    for t in turfs:
        t["occupancy"] = round(100 * t["used"] / t["offered"], 1) if t["offered"] else 0
    methods = db.all(f"""select case when method in ('demo', 'sslcommerz') then 'online' else method end as name, sum(amount) as amount
                         from ({MONEY}) x where status = 'completed' and day between %s and %s group by 1 order by 2 desc""", start, end)
    ahead = db.all(f"""select least(play_date - made, 4) as days, count(*) as count from ({BOOKINGS}) x
                       where paid and event_id is null and made between %s and %s and play_date >= made group by 1 order by 1""", start, end)
    sports = db.all("""select s.name, count(*) as count from (
                         select sport_id from event where status <> 'cancelled' and (created_at at time zone 'Asia/Dhaka')::date between %s and %s
                         union all select sport_id from tournament where cancelled_at is null and (created_at at time zone 'Asia/Dhaka')::date between %s and %s) x
                       join sport s using (sport_id) group by 1 order by 2 desc""", start, end, start, end)
    loyal = db.one(f"""select count(*) as customers, count(*) filter (where k > 1) as returning_customers from (
                         select user_id, count(*) as k from ({BOOKINGS}) x where paid and status <> 'cancelled' and made between %s and %s group by 1) y""", start, end)
    ahead_value = db.one("select count(*) as bookings, coalesce(sum(total_price), 0) as value from booking where status in ('pending', 'confirmed') and play_date between %s and %s", end, end + timedelta(days=6))
    return {"now": figures(start, end) | {"occupancy": round(100 * used / offered, 1) if offered else 0}, "before": figures(before, start - timedelta(days=1)), "step": step, "trend": trend,
            "heat": heat, "funnel": funnel, "turfs": turfs, "methods": methods, "ahead": ahead, "sports": sports, "loyal": loyal, "next_week": ahead_value,
            "totals": db.one("""select (select count(*) from users where role = 'player') as players, (select count(*) from users where role = 'owner') as owners,
                                       (select count(*) from turf where is_active) as turfs, (select count(*) from booking where status = 'confirmed') as matches""")}


@router.get("/attention")
def attention(user: Admin, db: Database):
    """What needs a person to look at it today."""
    return db.one("""select
        (select count(*) from report where status = 'pending') as reports,
        (select count(*) from contact_query where replied_at is null) as messages,
        (select count(*) from booking b where b.status = 'pending' and b.play_date >= %s
           and (select max(completed_at) from payment p where p.booking_id = b.booking_id) < now() - interval '24 hours') as slow_approvals,
        (select count(*) from payment where status = 'refund_due') as refunds,
        (select coalesce(sum(amount), 0) from payment where status = 'refund_due') as refund_amount,
        (select count(*) from turf_card where is_active and review_count >= 3 and avg_rating < 3) as low_rated""", today())


@router.get("/activity")
def activity(user: Admin, db: Database):
    return db.all("""
        (select 'signup' as kind, u.created_at as at, u.name as who, case when u.role = 'owner' then 'joined as a turf owner' else 'joined as a player' end as what from users u where u.role <> 'admin' order by u.created_at desc limit 12)
        union all (select 'payment', p.completed_at, u.name, 'paid ৳' || trim(to_char(p.amount, 'FM999,999,990')) || ' for ' || t.name
                   from payment p join booking b using (booking_id) join users u on u.user_id = b.user_id join turf t on t.turf_id = b.turf_id
                   where p.completed_at is not null order by p.completed_at desc limit 12)
        union all (select 'review', r.created_at, u.name, 'gave ' || t.name || ' ' || r.rating || case when r.rating = 1 then ' star' else ' stars' end
                   from turf_review r join users u using (user_id) join turf t on t.turf_id = r.turf_id order by r.created_at desc limit 12)
        union all (select 'game', e.created_at, u.name, 'started the game "' || e.name || '"' from event e join users u on u.user_id = e.creator_id order by e.created_at desc limit 12)
        order by at desc limit 14""")


@router.get("/export/{kind}")
def export(kind: Literal["bookings", "payments", "users"], user: Admin, db: Database):
    """Rows for a spreadsheet, newest first."""
    if kind == "users":
        return db.all("""select name, email, role::text as role, to_char(created_at at time zone 'Asia/Dhaka', 'YYYY-MM-DD') as joined,
                                case when suspended_at is null then 'active' else 'suspended' end as state from users where role <> 'admin' order by created_at desc limit 20000""")
    if kind == "payments":
        return db.all("""select to_char(p.completed_at at time zone 'Asia/Dhaka', 'YYYY-MM-DD HH24:MI') as paid_at, coalesce(t.name, o.name) as paid_for, p.purpose::text as purpose,
                                p.method, p.amount, p.status::text as status from payment p left join booking b using (booking_id) left join turf t on t.turf_id = b.turf_id
                         left join tournament_registration r on r.reg_id = p.reg_id left join tournament o on o.tournament_id = r.tournament_id
                         where p.completed_at is not null order by p.completed_at desc limit 20000""")
    return db.all("""select to_char(b.created_at at time zone 'Asia/Dhaka', 'YYYY-MM-DD HH24:MI') as made_at, u.name as player, t.name as turf, b.play_date,
                            to_char(s.start_time, 'HH24:MI') as start_time, b.total_price, b.status::text as status
                     from booking b join slot s using (slot_id) join turf t on t.turf_id = b.turf_id join users u on u.user_id = b.user_id
                     where b.status <> 'expired' order by b.created_at desc limit 20000""")
