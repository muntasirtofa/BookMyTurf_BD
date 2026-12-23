// Runs the migrations, the seed and rule checks on a throwaway local PostgreSQL 17.
// Usage: npm install && npm test   (inside database/tests)
import EmbeddedPostgres from 'embedded-postgres';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bmt-pg-'));
const pg = new EmbeddedPostgres({
  databaseDir: dir, user: 'postgres', password: 'postgres', port: 54329, persistent: false,
  initdbFlags: ['--encoding=UTF8', '--locale=C'], onLog: () => {}, onError: () => {},
});
let passed = 0, failed = 0;
const check = (name, ok, info = '') => { ok ? passed++ : failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); };

await pg.initialise();
await pg.start();
let exit = 1;
const clients = [];
try {
  const connect = async () => { const c = pg.getPgClient(); await c.connect(); clients.push(c); return c; };
  const db = await connect();
  const one = async (q, p) => Object.values((await db.query(q, p)).rows[0] ?? {})[0];
  const rejects = async (name, q, p, constraint) => {
    try { await db.query(q, p); check(name, false, 'was accepted'); }
    catch (e) { check(name, !constraint || e.constraint === constraint, `${e.constraint ?? ''} ${e.message}`); }
  };

  for (const f of fs.readdirSync(path.join(root, 'migrations')).sort())
    await db.query(fs.readFileSync(path.join(root, 'migrations', f), 'utf8'));
  const seed = fs.readFileSync(path.join(root, 'seed.sql'), 'utf8');
  await db.query(seed); await db.query(seed);
  check('seed is repeatable: 9 turfs', +(await one('select count(*) from turf')) === 9);
  check('162 hourly slots', +(await one('select count(*) from slot')) === 162);
  check('last slot ends at midnight', (await one("select end_time::text from slot where start_time='23:00' limit 1")) === '00:00:00');
  check('17 turf-sport links', +(await one('select count(*) from turf_sport')) === 17);
  check('no demo account can log in', +(await one('select count(*) from users where password_hash is not null')) === 0);
  const card = (await db.query("select * from turf_card where name='Sports Grill'")).rows[0];
  check('turf_card view', card.images.length === 3 && card.images[0] === '/img/sports-grill.webp' && card.sports.join() === 'football,box-cricket' && +card.avg_rating === 0, JSON.stringify(card));

  const { turf_id: t, slot_id: s } = (await db.query("select turf_id, slot_id from slot order by slot_id limit 1")).rows[0];
  const u = await one("select user_id from users where email='player1@bookmyturf.example'");
  const u2 = await one("select user_id from users where email='player2@bookmyturf.example'");
  const book = `insert into booking (user_id,turf_id,slot_id,play_date,list_price,total_price,status,booking_code,hold_expires_at)
                values ($1,$2,$3,current_date+3,3000,3000,$4,$5,now()+interval '15 min') returning booking_id`;

  // Ten people click "Book" on the same slot at the same instant
  const racers = await Promise.all(Array.from({ length: 10 }, connect));
  const res = await Promise.allSettled(racers.map(c => c.query(book, [u, t, s, 'awaiting_payment', null])));
  check('10 simultaneous bookings: exactly 1 wins', res.filter(r => r.status === 'fulfilled').length === 1);
  await db.query("update booking set status='cancelled' where slot_id=$1", [s]);
  const b = await one(book, [u, t, s, 'pending', null]);
  check('a cancelled slot can be booked again', !!b);
  await rejects('confirmed booking needs a code', "update booking set status='confirmed' where booking_id=$1", [b]);
  const otherTurf = await one('select turf_id from turf where turf_id<>$1 limit 1', [t]);
  await rejects('slot must belong to the turf', book, [u, otherTurf, s, 'expired', null], 'booking_slot_id_turf_id_fkey');
  await rejects('total cannot exceed list price', 'update booking set total_price=9999 where booking_id=$1', [b]);

  const pay = "insert into payment (booking_id,amount,method,status,tran_id,completed_at) values ($1,500,'demo','completed',$2,now())";
  await db.query(pay, [b, 'T1']);
  await rejects('advance cannot complete twice', pay, [b, 'T2'], 'payment_one_completed_per_booking');
  await rejects('transaction ids are unique', pay, [b, 'T1']);
  await rejects('payment must target something', "insert into payment (amount,method,tran_id) values (1,'demo','T3')");

  await db.query('insert into friendship values ($1,$2)', [u, u2]);
  await rejects('no reverse duplicate friendship', 'insert into friendship values ($1,$2)', [u2, u], 'friendship_pair_key');
  await db.query("insert into turf_review (user_id,turf_id,rating,comment) values ($1,$2,5,'x')", [u, t]);
  await rejects('one review per player per turf', "insert into turf_review (user_id,turf_id,rating,comment) values ($1,$2,1,'x')", [u, t], 'turf_review_once_key');
  await rejects('rating stays within 1-5', "insert into turf_review (user_id,turf_id,rating,comment) values ($1,$2,6,'x')", [u2, t]);
  await rejects('email is unique', "insert into users (name,email) values ('Copy','player1@bookmyturf.example')", [], 'users_email_key');
  await rejects('javascript: image links refused', "insert into turf_image (turf_id,image_url) values ($1,'javascript:alert(1)')", [t]);
  await rejects('external notification links refused', "insert into notification (recipient_id,type,message,link) values ($1,'x','x','//evil.example')", [u]);
  await rejects('one tournament per turf per day', `insert into tournament (creator_id,turf_id,sport_id,name,play_date,start_time,reg_deadline,num_teams,players_per_team)
    select creator_id,turf_id,sport_id,'Copy cup',play_date,start_time,reg_deadline,8,7 from tournament limit 1`, [], 'tournament_turf_day_key');

  check('every turf has pictures, and every picture exists', +(await one('select count(distinct turf_id) from turf_image')) === 9
    && (await db.query('select distinct image_url from turf_image')).rows.every((r) => fs.existsSync(path.join(root, '../frontend/public', r.image_url))));
  await rejects('a busy-hours price needs its hours', 'update turf set peak_price = 5000 where turf_id = $1', [t], 'turf_peak_check');
  await rejects('discounts stop at 50 percent', 'update turf set last_minute_off = 60 where turf_id = $1', [t]);
  const history = fs.readFileSync(path.join(root, 'demo-history.sql'), 'utf8');
  await db.query(history); await db.query(history);
  check('demo history loads once', +(await one("select count(*) from users where email like '%@demo.bookmyturf.example'")) === 40 && +(await one('select count(*) from booking')) > 700);
  check('demo payments never exceed the price', +(await one('select count(*) from (select booking_id from payment join booking b using (booking_id) group by booking_id, b.total_price having sum(amount) > b.total_price) x')) === 0);
  await db.query("delete from users where email like '%@demo.bookmyturf.example'");
  check('demo history can be removed again', +(await one("select count(*) from payment where tran_id like 'DEMO%'")) === 0);

  // Access model
  const rls = +(await one("select count(*) from pg_tables where schemaname='public' and not rowsecurity"));
  check('RLS is on for every table', rls === 0);
  for (const role of ['anon', 'authenticated']) {
    await db.query(`set role ${role}`);
    await rejects(`${role} cannot read users`, 'select * from users');
    await rejects(`${role} cannot read turf_card`, 'select * from turf_card');
    await rejects(`${role} cannot insert`, "insert into contact_query (name,email,message) values ('aa','a@b.c','hello')");
    await db.query('reset role');
  }
  await db.query('set role bmt_api');
  check('bmt_api can read', +(await one('select count(*) from turf_card')) === 9);
  check('bmt_api can write', !!(await one("insert into contact_query (name,email,message) values ('aa','a@b.c','hello') returning query_id")));
  await rejects('bmt_api cannot change the schema', 'drop table users');
  await db.query("insert into admin_log (action, detail) values ('Test', 'x')");
  await rejects('the admin log cannot be rewritten', "update admin_log set detail = 'y'");
  await rejects('the admin log cannot be erased', 'delete from admin_log');
  await db.query('reset role');
  const noIdx = (await db.query(`select conrelid::regclass::text t, conname from pg_constraint c where contype='f' and connamespace='public'::regnamespace
    and not exists (select from pg_index i where i.indrelid=c.conrelid and i.indpred is null and (i.indkey::int2[])[0:array_length(c.conkey,1)-1] @> c.conkey)`)).rows;
  check('every foreign key is indexed', noIdx.length === 0, JSON.stringify(noIdx));
  exit = failed ? 1 : 0;
} catch (e) { console.error('ERROR', e.message, e.detail ?? '', e.where ?? ''); }
finally {
  for (const c of clients) await c.end().catch(() => {});
  await pg.stop();
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(exit);
