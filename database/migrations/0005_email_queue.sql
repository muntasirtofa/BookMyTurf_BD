-- Emails wait here until Gmail has accepted them, so a slow or failing mail server never loses one.

create table email_queue (
  email_id   bigint generated always as identity primary key,
  recipient  text not null check (char_length(recipient) <= 254),
  name       text not null,
  subject    text not null,
  body       text not null,
  link       text,
  attempts   smallint not null default 0,
  send_after timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index email_queue_due_idx on email_queue (send_after);

alter table users add column email_updates boolean not null default true;   -- booking emails can be switched off
alter table booking add column reminded_at timestamptz;

revoke all on email_queue from anon, authenticated, public;
alter table email_queue enable row level security;
create policy api_full_access on email_queue for all to bmt_api using (true) with check (true);
grant select, insert, update, delete on email_queue to bmt_api;
revoke all on all sequences in schema public from anon, authenticated, public;
grant usage on all sequences in schema public to bmt_api;
