-- Optional: six months of made-up activity, so the dashboards have something to show.
-- Every person here is invented and uses an address ending in @demo.bookmyturf.example.
-- Nobody can log in to these accounts. Run it once, after seed.sql.
--
-- To remove all of it again:
--   delete from users where email like '%@demo.bookmyturf.example';

do $demo$
declare
  names text[] := array['Tanvir Ahsan','Mehedi Rahat','Sabbir Noman','Farhan Labib','Nusrat Jui','Rakib Shawon','Imran Fahad','Tasnim Oishi','Arif Zaman','Shakil Anik',
    'Nafis Iqbal','Raihan Kabir','Sadia Mim','Zubair Hossain','Fahim Shahriar','Adnan Sami','Rifat Mahmud','Samiul Haque','Tahsin Alam','Mahin Reza',
    'Ishrat Jahan','Jubayer Islam','Saif Tamim','Ashik Rahman','Nabil Karim','Rezwan Chowdhury','Mim Akter','Shuvo Das','Pritom Saha','Anika Tabassum',
    'Sohan Mia','Yasin Arafat','Tousif Hasan','Rumana Haque','Kawsar Ahmed','Jahid Sarker','Lamia Sultana','Omar Faruk','Habib Ullah','Shanto Roy'];
  people bigint[]; uid bigint; d date; n int; i int; h int; t record; s record; r float8; b bigint; made timestamptz; price numeric; st booking_status; paid_at timestamptz;
  hours int[] := array[7,8,9,10,15,16,16,17,17,18,18,18,19,19,19,20,20,20,20,21,21,21,22,22,23];
  words text[] := array['Good surface and bright lights. We will come back.','Easy to book and the staff were friendly.','Fun match, but parking was tight.','The pitch was clean and ready on time.','Great place for a night game.','Decent turf. The changing room could be cleaner.','Best value in the area.','Started ten minutes late, otherwise fine.'];
begin
  if exists (select from users where email like '%@demo.bookmyturf.example') then return; end if;
  perform setseed(0.42);
  update turf set created_at = least(created_at, now() - interval '200 days');
  update users set created_at = least(created_at, now() - interval '200 days') where email like '%@bookmyturf.example';

  for i in 1..array_length(names, 1) loop
    insert into users (name, email, favorite_sport, created_at)
      values (names[i], lower(replace(names[i], ' ', '.')) || '@demo.bookmyturf.example', (select sport_id from sport order by random() limit 1),
              now() - make_interval(days => greatest(1, round(185 * power(1 - (i - 1) / 40.0, 1.5))::int), hours => (random() * 12)::int))
      returning user_id into uid;
    people := people || uid;
  end loop;

  for d in select generate_series(current_date - 182, current_date + 4, interval '1 day')::date loop
    -- Slow growth, with busy Thursdays, Fridays and Saturdays.
    n := round((2.5 + 5.5 * (d - current_date + 182) / 182.0) * case when extract(dow from d) in (4, 5, 6) then 1.6 else 1 end * (0.75 + random() * 0.5));
    if d > current_date then n := 3; end if;
    for i in 1..n loop
      h := case when d > current_date then (array[7, 8, 9, 10, 16])[1 + floor(random() * 5)::int] else hours[1 + floor(random() * array_length(hours, 1))::int] end;
      select * into t from turf where is_active order by random() * (case name when 'JAFF Arena & Academy' then 0.45 when 'Sports Grill' then 0.55 when 'Oxysports Arena' then 0.65 when 'Courtside' then 0.8 else 1 end) limit 1;
      select * into s from slot where turf_id = t.turf_id and start_time = make_time(h, 0, 0) and is_active;
      select u into uid from unnest(people) u join users x on x.user_id = u where x.created_at::date <= d
        order by power(random(), 1.0 / (1 + (u % 7)))  desc limit 1;
      continue when uid is null or s.slot_id is null or exists (select from booking where slot_id = s.slot_id and play_date = d and status in ('reserved', 'awaiting_payment', 'pending', 'confirmed'))
                 or exists (select from tournament where turf_id = t.turf_id and play_date = d);
      made := least(d + make_interval(hours => h) - make_interval(hours => (2 + power(random(), 2) * 110)::int), now() - make_interval(mins => 5 + (random() * 600)::int));
      made := greatest(made, (select created_at from users where user_id = uid));
      r := random();
      st := case when d > current_date and r < 0.35 then 'pending' when r < 0.83 then 'confirmed' when r < 0.91 then 'cancelled' else 'expired' end::booking_status;
      price := t.price_per_hour;
      insert into booking (user_id, turf_id, slot_id, play_date, list_price, total_price, status, hold_expires_at, created_at)
        values (uid, t.turf_id, s.slot_id, d, price, price, 'expired', made + interval '15 minutes', made) returning booking_id into b;
      if st = 'expired' then continue; end if;
      paid_at := made + make_interval(mins => 2 + (random() * 6)::int);
      update booking set status = st, booking_code = case when st = 'confirmed' then upper(lpad(to_hex((b * 7919) % 16777216), 6, '0')) end,
             checked_in_at = case when st = 'confirmed' and d < current_date and random() < 0.92 then (d + s.start_time) at time zone 'Asia/Dhaka' end,
             fully_paid = st = 'confirmed' and d < current_date where booking_id = b;
      insert into payment (booking_id, amount, purpose, method, status, tran_id, created_at, completed_at)
        values (b, 500, 'advance', 'demo', case when st = 'cancelled' and random() < 0.6 then 'refund_due' else 'completed' end::payment_status, 'DEMOA' || b, made, paid_at);
      if st = 'confirmed' and d < current_date then
        insert into payment (booking_id, amount, purpose, method, status, tran_id, created_at, completed_at)
          values (b, price - 500, 'final', (array['cash','cash','cash','bkash','bkash','bkash','nagad','rocket','card'])[1 + floor(random() * 9)::int], 'completed', 'DEMOF' || b,
                  (d + s.start_time) at time zone 'Asia/Dhaka', least((d + s.start_time) at time zone 'Asia/Dhaka', now()));
        if random() < 0.16 then
          insert into turf_review (user_id, turf_id, rating, comment, created_at)
            values (uid, t.turf_id, (array[3,4,4,4,5,5,5,5,2])[1 + floor(random() * 9)::int], words[1 + floor(random() * 8)::int], least((d + s.start_time) at time zone 'Asia/Dhaka' + interval '3 hours', now()))
            on conflict do nothing;
        end if;
      end if;
    end loop;
  end loop;

  -- Old refunds were settled; only the recent ones are still waiting.
  update payment set status = 'refunded', refunded_at = completed_at + interval '2 days', refund_method = 'bkash'
    where status = 'refund_due' and tran_id like 'DEMOA%' and completed_at < now() - interval '10 days';
end $demo$;
