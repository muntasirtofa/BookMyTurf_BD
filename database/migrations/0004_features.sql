-- Saved turfs, slot alerts, cost splitting, smart prices, phone bookings, refunds,
-- check-in, review replies, account suspension, the admin log and announcements.

alter type payment_status add value if not exists 'refunded';
alter table payment add column refunded_at timestamptz, add column refund_method text
  check (refund_method in ('cash', 'bkash', 'nagad', 'rocket', 'card'));

-- ───────────── Prices ─────────────
-- One busy-hours price and one last-minute discount per turf. Days: 0 = Sunday.
alter table turf
  add column peak_price      numeric(10,2),
  add column peak_from       smallint,
  add column peak_to         smallint,
  add column peak_days       smallint[] not null default '{}',
  add column last_minute_off smallint not null default 0 check (last_minute_off between 0 and 50),
  add constraint turf_peak_check check (
    (num_nonnulls(peak_price, peak_from, peak_to) = 0 and peak_days = '{}')
    or (num_nulls(peak_price, peak_from, peak_to) = 0 and peak_price > 0
        and peak_from between 0 and 23 and peak_to between 1 and 24 and peak_from < peak_to
        and peak_days <> '{}' and peak_days <@ array[0,1,2,3,4,5,6]::smallint[]));

-- ───────────── Slots taken outside the website ─────────────
create table slot_block (
  slot_id    bigint not null references slot on delete cascade,
  play_date  date not null,
  kind       text not null check (kind in ('phone', 'closed')),
  note       text not null default '' check (char_length(note) <= 200),   -- only the owner sees this
  created_at timestamptz not null default now(),
  primary key (slot_id, play_date)
);

-- ───────────── Players ─────────────
create table favorite_turf (
  user_id    bigint not null references users on delete cascade,
  turf_id    bigint not null references turf on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, turf_id)
);
create index favorite_turf_turf_idx on favorite_turf (turf_id);

create table slot_alert (
  user_id    bigint not null references users on delete cascade,
  slot_id    bigint not null references slot on delete cascade,
  play_date  date not null,
  created_at timestamptz not null default now(),
  primary key (user_id, slot_id, play_date)
);
create index slot_alert_slot_idx on slot_alert (slot_id, play_date);

-- Friends sharing the cost of a booking. The money changes hands between them, not through the site.
create table booking_guest (
  booking_id bigint not null references booking on delete cascade,
  user_id    bigint not null references users on delete cascade,
  share      numeric(10,2) not null check (share > 0),
  paid_at    timestamptz,
  created_at timestamptz not null default now(),
  primary key (booking_id, user_id)
);
create index booking_guest_user_idx on booking_guest (user_id);

alter table booking add column checked_in_at timestamptz;
create index booking_created_idx on booking (created_at);
alter table turf_review add column owner_reply text check (char_length(owner_reply) between 1 and 1000), add column replied_at timestamptz;

-- ───────────── Administration ─────────────
alter table users add column suspended_at timestamptz, add column suspend_reason text check (char_length(suspend_reason) <= 500);

create table admin_log (
  log_id     bigint generated always as identity primary key,
  admin_id   bigint references users on delete set null,
  action     text not null check (char_length(action) <= 50),
  detail     text not null check (char_length(detail) <= 1000),
  created_at timestamptz not null default now()
);
create index admin_log_admin_idx on admin_log (admin_id);
create index admin_log_created_idx on admin_log (created_at desc);

create table announcement (
  announcement_id bigint generated always as identity primary key,
  admin_id        bigint references users on delete set null,
  audience        text not null check (audience in ('all', 'player', 'owner')),
  message         text not null check (char_length(message) between 5 and 500),
  ends_on         date not null,
  created_at      timestamptz not null default now()
);
create index announcement_admin_idx on announcement (admin_id);
create index announcement_ends_idx on announcement (ends_on);

-- Cards also carry the smart prices, and whether the owner's account is suspended.
create or replace view turf_card with (security_invoker = true) as
select t.turf_id, t.owner_id, t.name, t.location, t.price_per_hour, t.description, t.is_active, t.created_at,
       o.business_name,
       coalesce(r.avg_rating, 0) as avg_rating,
       coalesce(r.review_count, 0) as review_count,
       coalesce((select array_agg(i.image_url order by i.position, i.image_id)
                 from turf_image i where i.turf_id = t.turf_id), '{}') as images,
       coalesce((select array_agg(s.name order by s.sport_id)
                 from turf_sport ts join sport s using (sport_id) where ts.turf_id = t.turf_id), '{}') as sports,
       t.peak_price, t.peak_from, t.peak_to, t.peak_days, t.last_minute_off,
       u.suspended_at is not null as owner_suspended
from turf t
join owner o using (owner_id)
join users u on u.user_id = t.owner_id
left join lateral (
  select round(avg(rating), 1) as avg_rating, count(*) as review_count
  from turf_review where turf_id = t.turf_id
) r on true;

do $$ declare t text; begin
  foreach t in array array['slot_block', 'favorite_turf', 'slot_alert', 'booking_guest', 'admin_log', 'announcement'] loop
    execute format('revoke all on public.%I from anon, authenticated, public', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy api_full_access on public.%I for all to bmt_api using (true) with check (true)', t);
    execute format('grant select, insert, update, delete on public.%I to bmt_api', t);
  end loop;
end $$;
revoke update, delete on admin_log from bmt_api;   -- the log can be written and read by the app, never changed
revoke all on turf_card from anon, authenticated, public;
grant select on turf_card to bmt_api;
revoke all on all sequences in schema public from anon, authenticated, public;
grant usage on all sequences in schema public to bmt_api;
