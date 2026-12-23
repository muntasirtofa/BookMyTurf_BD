-- BookMyTurf BD: PostgreSQL schema (rebuilt from the original MySQL design)
-- The database enforces the rules that must never break, whatever the app does:
-- no double bookings, valid money, one review per player per turf, and so on.

-- ───────────── Types ─────────────
create type user_role       as enum ('player', 'owner', 'admin');
create type booking_status  as enum ('reserved', 'awaiting_payment', 'pending', 'confirmed', 'cancelled', 'expired');
create type payment_status  as enum ('initiated', 'completed', 'failed', 'refund_due');
create type payment_purpose as enum ('advance', 'final');
create type event_status    as enum ('open', 'confirmed', 'cancelled');
create type reg_status      as enum ('awaiting_payment', 'pending', 'confirmed', 'cancelled', 'expired');
create type friend_status   as enum ('pending', 'accepted');
create type report_type     as enum ('user', 'turf');

-- ───────────── Accounts ─────────────
create table sport (
  sport_id smallint generated always as identity primary key,
  name     text not null unique
);

create table users (
  user_id        bigint generated always as identity primary key,
  name           text not null check (char_length(name) between 2 and 100),
  email          text not null check (email = lower(email) and email like '%_@_%' and char_length(email) <= 150),
  password_hash  text,                       -- null = account cannot log in yet
  role           user_role not null default 'player',
  gender         text check (gender in ('male', 'female', 'other')),
  favorite_sport smallint references sport on delete set null,
  created_at     timestamptz not null default now(),
  constraint users_email_key unique (email)
);
create index users_role_idx on users (role);
create index users_favorite_sport_idx on users (favorite_sport);

create table user_phone (
  phone_id     bigint generated always as identity primary key,
  user_id      bigint not null references users on delete cascade,
  phone_number text not null check (phone_number ~ '^01[0-9]{9}$'),
  unique (user_id, phone_number)
);

create table owner (
  owner_id      bigint primary key references users on delete cascade,
  business_name text not null check (char_length(business_name) between 2 and 150)
);

-- Server-side login sessions. Only a SHA-256 of the cookie is stored.
create table session (
  token_hash text primary key,
  user_id    bigint not null references users on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index session_user_idx on session (user_id);
create index session_expires_idx on session (expires_at);

create table password_reset (
  reset_id   bigint generated always as identity primary key,
  user_id    bigint not null references users on delete cascade,
  otp_hash   text not null,
  attempts   smallint not null default 0,
  expires_at timestamptz not null,
  used_at    timestamptz,
  created_at timestamptz not null default now()
);
create index password_reset_user_idx on password_reset (user_id, created_at desc);

create table rate_limit (
  bucket       text primary key,
  hits         integer not null default 1,
  window_start timestamptz not null default now()
);

-- ───────────── Turfs ─────────────
create table turf (
  turf_id        bigint generated always as identity primary key,
  owner_id       bigint not null references owner on delete cascade,
  name           text not null check (char_length(name) between 2 and 150),
  location       text not null check (char_length(location) between 2 and 255),
  price_per_hour numeric(10,2) not null check (price_per_hour > 0),
  description    text not null default '' check (char_length(description) <= 2000),
  is_active      boolean not null default true,   -- owners archive turfs; booking history survives
  created_at     timestamptz not null default now()
);
create index turf_owner_idx on turf (owner_id);

create table turf_image (
  image_id  bigint generated always as identity primary key,
  turf_id   bigint not null references turf on delete cascade,
  image_url text not null check (image_url ~ '^(https://|/)' and char_length(image_url) <= 1000),
  position  smallint not null default 0
);
create index turf_image_turf_idx on turf_image (turf_id, position);

create table turf_sport (
  turf_id  bigint not null references turf on delete cascade,
  sport_id smallint not null references sport on delete cascade,
  primary key (turf_id, sport_id)
);
create index turf_sport_sport_idx on turf_sport (sport_id);

-- One-hour slots starting on the hour, so two slots of a turf can never overlap.
create table slot (
  slot_id    bigint generated always as identity primary key,
  turf_id    bigint not null references turf on delete cascade,
  start_time time not null check (extract(minute from start_time) = 0 and extract(second from start_time) = 0
                                  and start_time < '24:00'),
  end_time   time not null generated always as (start_time + interval '1 hour') stored,
  is_active  boolean not null default true,
  unique (turf_id, start_time),
  unique (slot_id, turf_id)
);

create table discount (
  discount_id bigint generated always as identity primary key,
  owner_id    bigint not null references owner on delete cascade,
  code        text not null check (code = upper(code) and code ~ '^[A-Z0-9_-]{3,30}$'),
  percentage  numeric(5,2) not null check (percentage > 0 and percentage <= 90),
  expires_on  date not null,
  max_uses    integer not null check (max_uses > 0),
  created_at  timestamptz not null default now(),
  constraint discount_code_key unique (code)
);
create index discount_owner_idx on discount (owner_id);

-- No rows for a discount = valid on all of the owner's turfs.
create table discount_turf (
  discount_id bigint not null references discount on delete cascade,
  turf_id     bigint not null references turf on delete cascade,
  primary key (discount_id, turf_id)
);
create index discount_turf_turf_idx on discount_turf (turf_id);

-- ───────────── Events and tournaments ─────────────
create table event (
  event_id          bigint generated always as identity primary key,
  creator_id        bigint not null references users on delete cascade,
  turf_id           bigint not null references turf on delete cascade,
  sport_id          smallint not null references sport,
  name              text not null check (char_length(name) between 3 and 150),
  type              text not null check (type in ('solo', 'group', 'corporate', 'tournament', 'other')),
  number_of_players smallint not null check (number_of_players between 2 and 100),
  age_restriction   text not null default 'none' check (age_restriction in ('none', '18+', 'all-ages')),
  description       text not null default '' check (char_length(description) <= 2000),
  image_url         text check (image_url ~ '^(https://|/)' and char_length(image_url) <= 1000),
  status            event_status not null default 'open',
  filled_at         timestamptz,
  created_at        timestamptz not null default now()
);
create index event_creator_idx on event (creator_id);
create index event_turf_idx on event (turf_id);
create index event_sport_idx on event (sport_id);
create index event_status_idx on event (status);

create table event_participant (
  event_id  bigint not null references event on delete cascade,
  user_id   bigint not null references users on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (event_id, user_id)
);
create index event_participant_user_idx on event_participant (user_id);

create table tournament (
  tournament_id    bigint generated always as identity primary key,
  creator_id       bigint not null references owner on delete cascade,
  turf_id          bigint not null references turf on delete cascade,
  sport_id         smallint not null references sport,
  name             text not null check (char_length(name) between 3 and 150),
  play_date        date not null,
  start_time       time not null,
  reg_deadline     date not null,
  num_teams        smallint not null check (num_teams between 2 and 128),
  players_per_team smallint not null check (players_per_team between 1 and 30),
  substitutes      smallint not null default 0 check (substitutes between 0 and 15),
  prize_pool       numeric(10,2) not null default 0 check (prize_pool >= 0),
  entry_fee        numeric(10,2) not null default 0 check (entry_fee >= 0),
  advance_fee      numeric(10,2) not null default 0 check (advance_fee >= 0),
  description      text not null default '' check (char_length(description) <= 2000),
  image_url        text check (image_url ~ '^(https://|/)' and char_length(image_url) <= 1000),
  created_at       timestamptz not null default now(),
  check (reg_deadline <= play_date),
  check (advance_fee <= entry_fee),
  -- A tournament takes the whole turf for the day.
  constraint tournament_turf_day_key unique (turf_id, play_date)
);
create index tournament_creator_idx on tournament (creator_id);
create index tournament_sport_idx on tournament (sport_id);

-- ───────────── Bookings and payments ─────────────
create table booking (
  booking_id      bigint generated always as identity primary key,
  user_id         bigint not null references users on delete cascade,
  turf_id         bigint not null references turf on delete cascade,
  slot_id         bigint not null,
  play_date       date not null,
  list_price      numeric(10,2) not null check (list_price > 0),
  total_price     numeric(10,2) not null check (total_price > 0 and total_price <= list_price),
  status          booking_status not null,
  event_id        bigint references event on delete set null,
  discount_id     bigint references discount on delete set null,
  booking_code    text unique check (booking_code ~ '^[A-Z0-9]{6}$'),
  fully_paid      boolean not null default false,
  hold_expires_at timestamptz,
  created_at      timestamptz not null default now(),
  foreign key (slot_id, turf_id) references slot (slot_id, turf_id) on delete cascade,
  check (status <> 'awaiting_payment' or hold_expires_at is not null),
  check (status <> 'confirmed' or booking_code is not null)
);
-- THE double-booking guard: one live booking per slot per day, enforced by PostgreSQL itself.
create unique index booking_one_live_per_slot on booking (slot_id, play_date)
  where status in ('reserved', 'awaiting_payment', 'pending', 'confirmed');
create unique index booking_one_live_per_event on booking (event_id)
  where event_id is not null and status in ('reserved', 'awaiting_payment', 'pending', 'confirmed');
create index booking_slot_turf_idx on booking (slot_id, turf_id);
create index booking_user_idx on booking (user_id, play_date desc);
create index booking_turf_date_idx on booking (turf_id, play_date);
create index booking_event_idx on booking (event_id);
create index booking_discount_idx on booking (discount_id);

create table tournament_registration (
  reg_id          bigint generated always as identity primary key,
  tournament_id   bigint not null references tournament on delete cascade,
  user_id         bigint not null references users on delete cascade,
  team_name       text not null check (char_length(team_name) between 2 and 100),
  captain_name    text not null check (char_length(captain_name) between 2 and 100),
  captain_phone   text not null check (captain_phone ~ '^01[0-9]{9}$'),
  captain_email   text not null check (captain_email like '%_@_%' and char_length(captain_email) <= 150),
  status          reg_status not null,
  reg_code        text unique check (reg_code ~ '^[A-Z0-9]{6}$'),
  hold_expires_at timestamptz,
  created_at      timestamptz not null default now(),
  check (status <> 'awaiting_payment' or hold_expires_at is not null),
  check (status <> 'confirmed' or reg_code is not null)
);
create unique index registration_one_live_per_user on tournament_registration (tournament_id, user_id)
  where status in ('awaiting_payment', 'pending', 'confirmed');
create index registration_tournament_idx on tournament_registration (tournament_id, status);
create index registration_user_idx on tournament_registration (user_id);

create table payment (
  payment_id   bigint generated always as identity primary key,
  booking_id   bigint references booking on delete cascade,
  reg_id       bigint references tournament_registration on delete cascade,
  amount       numeric(10,2) not null check (amount > 0),
  purpose      payment_purpose not null default 'advance',
  method       text not null check (method in ('sslcommerz', 'demo', 'cash', 'bkash', 'nagad', 'rocket', 'card')),
  status       payment_status not null default 'initiated',
  tran_id      text not null unique,
  val_id       text unique,
  created_at   timestamptz not null default now(),
  completed_at timestamptz,
  check (num_nonnulls(booking_id, reg_id) = 1),      -- pays for exactly one thing
  check (status <> 'completed' or completed_at is not null)
);
create index payment_booking_idx on payment (booking_id);
create index payment_reg_idx on payment (reg_id);
create index payment_completed_idx on payment (completed_at) where status = 'completed';
-- An advance or a final payment can only be completed once.
create unique index payment_one_completed_per_booking on payment (booking_id, purpose) where status = 'completed';
create unique index payment_one_completed_per_reg on payment (reg_id, purpose) where status = 'completed';

-- ───────────── Community ─────────────
create table friendship (
  requester_id bigint not null references users on delete cascade,
  addressee_id bigint not null references users on delete cascade,
  status       friend_status not null default 'pending',
  created_at   timestamptz not null default now(),
  primary key (requester_id, addressee_id),
  check (requester_id <> addressee_id)
);
-- One row per pair, whoever asked first.
create unique index friendship_pair_key on friendship
  (least(requester_id, addressee_id), greatest(requester_id, addressee_id));
create index friendship_addressee_idx on friendship (addressee_id, status);

create table chat (
  chat_id     bigint generated always as identity primary key,
  sender_id   bigint not null references users on delete cascade,
  receiver_id bigint not null references users on delete cascade,
  message     text not null check (char_length(message) between 1 and 2000),
  sent_at     timestamptz not null default now(),
  read_at     timestamptz,
  check (sender_id <> receiver_id)
);
create index chat_pair_idx on chat
  (least(sender_id, receiver_id), greatest(sender_id, receiver_id), chat_id desc);
create index chat_sender_idx on chat (sender_id);
create index chat_unread_idx on chat (receiver_id) where read_at is null;
create index chat_receiver_idx on chat (receiver_id);

create table turf_review (
  review_id  bigint generated always as identity primary key,
  user_id    bigint not null references users on delete cascade,
  turf_id    bigint not null references turf on delete cascade,
  rating     smallint not null check (rating between 1 and 5),
  comment    text not null check (char_length(comment) between 1 and 1000),
  created_at timestamptz not null default now(),
  constraint turf_review_once_key unique (user_id, turf_id)
);
create index turf_review_turf_idx on turf_review (turf_id, created_at desc);

create table player_review (
  player_review_id bigint generated always as identity primary key,
  reviewer_id      bigint not null references users on delete cascade,
  player_id        bigint not null references users on delete cascade,
  rating           smallint not null check (rating between 1 and 5),
  comment          text not null check (char_length(comment) between 1 and 1000),
  created_at       timestamptz not null default now(),
  constraint player_review_once_key unique (reviewer_id, player_id),
  check (reviewer_id <> player_id)
);
create index player_review_player_idx on player_review (player_id, created_at desc);

create table blog (
  blog_id    bigint generated always as identity primary key,
  user_id    bigint references users on delete cascade,   -- null = BookMyTurf editorial
  title      text not null check (char_length(title) between 3 and 255),
  category   text not null check (category in ('training', 'gear', 'events', 'health', 'strategy', 'reviews', 'local-guide')),
  content    text not null check (char_length(content) between 20 and 20000),
  image_url  text check (image_url ~ '^(https://|/)' and char_length(image_url) <= 1000),
  created_at timestamptz not null default now()
);
create index blog_user_idx on blog (user_id);
create index blog_created_idx on blog (created_at desc);

create table notification (
  notification_id bigint generated always as identity primary key,
  recipient_id    bigint not null references users on delete cascade,
  sender_id       bigint references users on delete set null,   -- null = system
  type            text not null,
  message         text not null check (char_length(message) <= 1000),
  link            text check (link ~ '^/[^/]' or link = '/'),   -- in-app links only
  is_read         boolean not null default false,
  created_at      timestamptz not null default now()
);
create index notification_recipient_idx on notification (recipient_id, created_at desc);
create index notification_sender_idx on notification (sender_id);

create table report (
  report_id        bigint generated always as identity primary key,
  reporter_id      bigint not null references users on delete cascade,
  type             report_type not null,
  reported_user_id bigint references users on delete cascade,
  reported_turf_id bigint references turf on delete cascade,
  description      text not null check (char_length(description) between 5 and 2000),
  status           text not null default 'pending' check (status in ('pending', 'warned')),
  created_at       timestamptz not null default now(),
  check ((type = 'user' and reported_user_id is not null and reported_turf_id is null)
      or (type = 'turf' and reported_turf_id is not null and reported_user_id is null))
);
create index report_reporter_idx on report (reporter_id);
create index report_user_idx on report (reported_user_id);
create index report_turf_idx on report (reported_turf_id);

create table contact_query (
  query_id   bigint generated always as identity primary key,
  name       text not null check (char_length(name) between 2 and 100),
  email      text not null check (email like '%_@_%' and char_length(email) <= 150),
  phone      text check (char_length(phone) <= 20),
  message    text not null check (char_length(message) between 5 and 3000),
  replied_at timestamptz,
  created_at timestamptz not null default now()
);

-- ───────────── Views ─────────────
-- Everything a turf card needs, in one query (the old site ran 4 queries per turf).
create view turf_card with (security_invoker = true) as
select t.turf_id, t.owner_id, t.name, t.location, t.price_per_hour, t.description, t.is_active, t.created_at,
       o.business_name,
       coalesce(r.avg_rating, 0) as avg_rating,
       coalesce(r.review_count, 0) as review_count,
       coalesce((select array_agg(i.image_url order by i.position, i.image_id)
                 from turf_image i where i.turf_id = t.turf_id), '{}') as images,
       coalesce((select array_agg(s.name order by s.sport_id)
                 from turf_sport ts join sport s using (sport_id) where ts.turf_id = t.turf_id), '{}') as sports
from turf t
join owner o using (owner_id)
left join lateral (
  select round(avg(rating), 1) as avg_rating, count(*) as review_count
  from turf_review where turf_id = t.turf_id
) r on true;
