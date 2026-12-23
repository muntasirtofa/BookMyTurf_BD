-- Starter content: the 9 turfs from the original project plus demo accounts.
-- No personal data from the old database is included. Demo accounts have no
-- password, so nobody can log in to them until you set one (Task 2 adds the tool).
-- Safe to run twice: it does nothing if turfs already exist.

do $seed$
declare
  o1 bigint; o2 bigint; o3 bigint; p1 bigint; p2 bigint; p3 bigint; e bigint; d bigint;
  football smallint; cricket smallint;
begin
  insert into sport (name) values ('football'), ('cricket'), ('box-cricket'), ('tennis'), ('badminton')
  on conflict (name) do nothing;
  if exists (select from turf) then return; end if;
  select sport_id into football from sport where name = 'football';
  select sport_id into cricket  from sport where name = 'cricket';

  insert into users (name, email, role) values ('Demo Owner One', 'owner1@bookmyturf.example', 'owner') returning user_id into o1;
  insert into users (name, email, role) values ('Demo Owner Two', 'owner2@bookmyturf.example', 'owner') returning user_id into o2;
  insert into users (name, email, role) values ('Demo Owner Three', 'owner3@bookmyturf.example', 'owner') returning user_id into o3;
  insert into owner values (o1, 'Demo Sports Group'), (o2, 'Demo Arena Partners'), (o3, 'Demo Playgrounds');
  insert into users (name, email, favorite_sport) values ('Demo Player One', 'player1@bookmyturf.example', football) returning user_id into p1;
  insert into users (name, email, favorite_sport) values ('Demo Player Two', 'player2@bookmyturf.example', football) returning user_id into p2;
  insert into users (name, email, favorite_sport) values ('Demo Player Three', 'player3@bookmyturf.example', cricket) returning user_id into p3;

  insert into turf (owner_id, name, location, price_per_hour, description) values
    (o1, 'JAFF Arena & Academy', 'Bashundhara Main Gate, Dhaka 1229', 3000, 'A spacious turf, perfect for 6-a-side. The field is big enough that you won''t feel congested. Seating and fans are available, along with washroom and locker facilities.'),
    (o1, 'Sports Grill', 'Plot 17/K-L, Road 9, Dhaka 1229', 2500, 'Spend quality time with friends over an intense game under the lights.'),
    (o1, 'Turf Nation', 'Tejgaon Industrial Area, Dhaka', 4000, 'A premium experience for a modest fee, with football and badminton.'),
    (o2, 'Courtside', 'Madani Avenue, Dhaka', 3500, 'Multi-sport venue for football, box cricket, tennis and badminton.'),
    (o2, 'Dacca Turf', '6/4/F, Dhaka 1209', 2500, 'Great for intense gameplay in the heart of the city.'),
    (o2, 'Oxysports Arena', 'Moddher Char, Bosila Road, Dhaka 1312', 3000, 'A full-size floodlit pitch with a pool experience on the side.'),
    (o3, 'Dimensional Football Field', 'Modhubagh, Old Elephant Road, Dhaka', 2000, 'A big-field experience for football and cricket.'),
    (o3, 'BSC Futsal Ground', 'N Block, Dhaka', 2600, 'Fast futsal on a compact court. Do, dare, done!'),
    (o3, 'Pickle Ball', 'China Project, Dhaka', 3000, 'Football, cricket and box cricket in one friendly venue.');

  -- Sports Grill and Oxysports Arena show the real venues. The others use example pictures until their owners add photos.
  insert into turf_image (turf_id, image_url, position)
    select t.turf_id, '/img/' || v.img || '.webp', v.pos
    from (values
      ('JAFF Arena & Academy', 'training', 0), ('JAFF Arena & Academy', 'sideline', 1), ('JAFF Arena & Academy', 'gear-flatlay', 2),
      ('Sports Grill', 'sports-grill', 0), ('Sports Grill', 'under-the-roof', 1), ('Sports Grill', 'box-cricket', 2),
      ('Turf Nation', 'sideline', 0), ('Turf Nation', 'ball-on-turf', 1), ('Turf Nation', 'ball-and-cones', 2),
      ('Courtside', 'gear-flatlay', 0), ('Courtside', 'box-cricket', 1), ('Courtside', 'sideline', 2),
      ('Dacca Turf', 'pitch-dusk', 0), ('Dacca Turf', 'ball-and-cones', 1), ('Dacca Turf', 'sideline', 2),
      ('Oxysports Arena', 'oxysports', 0), ('Oxysports Arena', 'ball-on-turf', 1), ('Oxysports Arena', 'training', 2),
      ('Dimensional Football Field', 'cricket', 0), ('Dimensional Football Field', 'pitch-dusk', 1), ('Dimensional Football Field', 'training', 2),
      ('BSC Futsal Ground', 'ball-and-cones', 0), ('BSC Futsal Ground', 'sideline', 1), ('BSC Futsal Ground', 'ball-on-turf', 2),
      ('Pickle Ball', 'box-cricket', 0), ('Pickle Ball', 'cricket', 1), ('Pickle Ball', 'pitch-dusk', 2)
    ) v(turf, img, pos) join turf t on t.name = v.turf;

  insert into turf_sport (turf_id, sport_id)
    select t.turf_id, s.sport_id
    from (values
      ('JAFF Arena & Academy', 'football'), ('Sports Grill', 'football'), ('Sports Grill', 'box-cricket'),
      ('Turf Nation', 'football'), ('Turf Nation', 'badminton'),
      ('Courtside', 'football'), ('Courtside', 'box-cricket'), ('Courtside', 'tennis'), ('Courtside', 'badminton'),
      ('Dacca Turf', 'football'), ('Oxysports Arena', 'football'),
      ('Dimensional Football Field', 'football'), ('Dimensional Football Field', 'cricket'),
      ('BSC Futsal Ground', 'football'),
      ('Pickle Ball', 'football'), ('Pickle Ball', 'cricket'), ('Pickle Ball', 'box-cricket')
    ) v(turf, sport) join turf t on t.name = v.turf join sport s on s.name = v.sport;

  -- Hourly slots, 6 AM to midnight
  insert into slot (turf_id, start_time)
    select turf_id, make_time(h, 0, 0) from turf cross join generate_series(6, 23) h;

  insert into discount (owner_id, code, percentage, expires_on, max_uses) values
    (o1, 'JAFF10', 10, current_date + 90, 30), (o1, 'GRILL5', 5, current_date + 90, 50),
    (o1, 'NATION7', 7, current_date + 90, 70), (o2, 'SUMMER10', 10, current_date + 90, 100);
  insert into discount_turf (discount_id, turf_id)
    select d2.discount_id, t.turf_id
    from (values ('JAFF10', 'JAFF Arena & Academy'), ('GRILL5', 'Sports Grill'), ('NATION7', 'Turf Nation')) v(code, turf)
    join discount d2 on d2.code = v.code join turf t on t.name = v.turf;

  -- Two open events, each holding its slot
  insert into event (creator_id, turf_id, sport_id, name, type, number_of_players, description)
    select p1, turf_id, football, 'Tuesday Night Football', 'group', 12, 'Casual 6-a-side. All levels welcome, join fast!'
    from turf where name = 'Dacca Turf' returning event_id into e;
  insert into event_participant values (e, p1), (e, p2);
  insert into booking (user_id, turf_id, slot_id, play_date, list_price, total_price, status, event_id)
    select p1, t.turf_id, s.slot_id, current_date + 20, t.price_per_hour, t.price_per_hour, 'reserved', e
    from turf t join slot s using (turf_id) where t.name = 'Dacca Turf' and s.start_time = '21:00';

  insert into event (creator_id, turf_id, sport_id, name, type, number_of_players, description)
    select p3, turf_id, cricket, 'Big Bash Cricket Match', 'solo', 14, 'Cricket freaks, come and meet up!'
    from turf where name = 'Dimensional Football Field' returning event_id into e;
  insert into event_participant values (e, p3);
  insert into booking (user_id, turf_id, slot_id, play_date, list_price, total_price, status, event_id)
    select p3, t.turf_id, s.slot_id, current_date + 25, t.price_per_hour, t.price_per_hour, 'reserved', e
    from turf t join slot s using (turf_id) where t.name = 'Dimensional Football Field' and s.start_time = '16:00';

  insert into tournament (creator_id, turf_id, sport_id, name, play_date, start_time, reg_deadline,
                          num_teams, players_per_team, substitutes, prize_pool, entry_fee, advance_fee, description)
    select o1, turf_id, football, 'Friday Flash Tournament', current_date + 40, '15:00'::time, current_date + 33,
           8, 7, 3, 10000, 2500, 500, 'Intense knockout tournament.' from turf where name = 'JAFF Arena & Academy'
    union all
    select o2, turf_id, football, 'Splash Cup', current_date + 50, '15:00', current_date + 43,
           10, 7, 3, 15000, 2000, 500, 'Intense knockout tournament with refreshments.' from turf where name = 'Oxysports Arena';

  insert into blog (title, category, content, image_url, created_at) values
    ('What to Check Before You Book a Turf in Dhaka', 'local-guide',
     E'A good turf makes a good game. Before you book, look at five things.\n\nSize: 5-a-side feels fast on a compact court, while 7-a-side needs room to stretch. Count your players first.\n\nSurface: look for even turf with enough infill. Bald patches are slippery when wet.\n\nLighting: most Dhaka games happen after work, so floodlights matter more than the view.\n\nFacilities: washrooms, lockers and somewhere for the substitutes to sit.\n\nTravel time: the best turf is the one your whole team can reach on time.\n\nCompare photos, prices and player ratings on the Turfs page, then pick a slot.',
     '/img/pitch-dusk.webp', now() - interval '2 days'),
    ('Benefits of Playing Sports Regularly', 'health',
     E'One hour of football or cricket does more than burn calories.\n\nRegular play is good for your heart, builds stamina and strengthens legs and core. It also helps you sleep and is a dependable way to shake off a stressful day.\n\nThen there is the part no gym can offer: a team. Turning up for the same friends each week makes the habit stick.\n\nStart with one game a week, warm up properly and drink plenty of water, especially in Dhaka''s heat. If you have a health condition, check with a doctor first.',
     '/img/training.webp', now() - interval '6 days'),
    ('How to Organize a Local Tournament', 'events',
     E'Thinking of hosting a neighbourhood or corporate tournament? Work backwards from match day.\n\n1. Fix the format. Eight teams in a knockout needs only seven matches.\n\n2. Book the venue early. Weekend evenings go first.\n\n3. Set a registration deadline about a week ahead, and take an advance so that teams commit.\n\n4. Write the rules down: match length, substitutions, tie-breaks.\n\n5. Arrange a referee, a first-aid kit, water and a scoreboard.\n\nTurf owners can publish a tournament on BookMyTurf BD, and captains can register their teams online.',
     '/img/gear-flatlay.webp', now() - interval '10 days'),
    ('Choosing the Right Football Boots for Artificial Turf', 'gear',
     E'Not all boots are made for artificial grass.\n\nFG (firm ground) boots have long studs for natural grass. On artificial turf they can grip too hard, which puts stress on knees and ankles.\n\nAG (artificial grass) boots have more, shorter studs that spread the pressure. They suit modern long-pile turf.\n\nTF (turf) shoes have many small rubber nubs. They are comfortable, durable and a safe choice for most Dhaka turfs.\n\nWhatever you choose, try them on with your football socks. A thumb''s width at the toe is about right.',
     '/img/boots.webp', now() - interval '15 days'),
    ('The Rise of Box Cricket in Dhaka', 'events',
     E'Box cricket takes the best bits of cricket and fits them inside a net.\n\nTeams are small, usually six to eight a side. Overs are few, everyone bats and bowls, and a full match fits into an hour or two. No one spends the afternoon at deep fine leg.\n\nIt suits Dhaka well: it needs little space, works under lights and is easy to arrange after office hours.\n\nWant to try it? Filter the Turfs page by box cricket and create an event to find players.',
     '/img/box-cricket.webp', now() - interval '20 days');
end $seed$;
