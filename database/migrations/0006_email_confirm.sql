-- New accounts and new email addresses wait here until their owner types the code sent to that address.
-- No account exists before that, so nobody can take or block an address that is not theirs.

create table email_confirm (
  token_hash text primary key,                                 -- the browser that asked holds the token
  email      text not null check (char_length(email) <= 150),
  otp_hash   text not null,
  user_id    bigint references users on delete cascade,        -- set when an existing account changes its email
  data       jsonb,                                            -- a new account's details, with the password already hashed
  attempts   smallint not null default 0,
  expires_at timestamptz not null,
  check ((user_id is null) <> (data is null))
);
create index email_confirm_user_idx on email_confirm (user_id);
create index email_confirm_email_idx on email_confirm (email);

revoke all on email_confirm from anon, authenticated, public;
alter table email_confirm enable row level security;
create policy api_full_access on email_confirm for all to bmt_api using (true) with check (true);
grant select, insert, update, delete on email_confirm to bmt_api;
