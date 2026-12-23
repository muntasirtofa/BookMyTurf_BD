-- Tournaments are cancelled, not deleted, so registrations and payments stay on record.
alter table tournament add column cancelled_at timestamptz;
alter table tournament drop constraint tournament_turf_day_key;
create unique index tournament_turf_day_key on tournament (turf_id, play_date) where cancelled_at is null;
create index tournament_turf_idx on tournament (turf_id);
