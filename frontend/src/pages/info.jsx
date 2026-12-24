import { pic } from '../lib/pictures.js';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { Field, PageHead, Problem, Reveal, unplaced, useTitle } from '../components/ui.jsx';
import { post, PREVIEW } from '../lib/api.js';

export function About() {
  useTitle('About');
  return (
    <>
      <PageHead title="A pitch should be easy to find">We are changing how people in Dhaka connect, play and enjoy their favourite games.</PageHead>
      <section className="wrap grid gap-12 pb-24 lg:grid-cols-2 lg:gap-20">
        <img {...pic('/img/sports-grill.webp', '(min-width: 1024px) 620px, 92vw')} alt="Players on the covered pitch at Sports Grill at night" className="aspect-[4/3] w-full rounded-2xl object-cover" />
        <div className="self-center text-lg"><h2 className="title text-4xl">Who we are</h2><p className="mt-4">BookMyTurf BD was built out of a simple frustration: finding a place to play football or cricket at the weekend was a nightmare. Between calling several venues, checking who was free and handling cash, the joy of the game was lost before it began.</p><p className="mt-4">So we built one place that brings players and turf owners together, with free slots, prices and ratings side by side.</p></div>
      </section>
      <section className="mown py-20 sm:py-28"><div className="wrap grid gap-14 md:grid-cols-2">
        {[['Our mission', 'To make sport accessible, affordable and easy to organise. When booking is simple, more people step out, stay fit and build communities.'], ['Our vision', 'To become the first place Dhaka looks for recreational sport: every neighbourhood, every sport and every player.']].map(([t, p]) => <div key={t}><h2 className="display text-[clamp(2.8rem,6vw,4.8rem)]">{t}</h2><p className="mt-4 max-w-md text-lg">{p}</p></div>)}
      </div></section>
      <section className="wrap py-24"><h2 className="display text-[clamp(2.8rem,6vw,4.8rem)]">Why book with us</h2>
        <Reveal><dl className="mt-10 border-t border-line">{[['See it first', 'Photos, prices, facilities and player ratings for every turf.'], ['No waiting', 'Free slots are shown live and held for you while you pay.'], ['Community first', 'Join open games, find opponents and add friends.'], ['Clear prices', 'You see the full price before you pay, and owners run regular discounts.']].map(([t, d]) => <div key={t} className="grid gap-1 border-b border-line py-6 md:grid-cols-[1fr_1.4fr]"><dt className="title text-3xl">{t}</dt><dd className="text-lg text-mist">{d}</dd></div>)}</dl></Reveal>
        <Link to="/turfs" className="btn btn-main mt-10">Find a turf</Link></section>
    </>
  );
}

const List = ({ items }) => <ul className="mt-5 grid gap-2.5">{items.map((i) => <li key={i} className="flex gap-3"><span className="mt-2.5 size-2 flex-none rounded-full bg-amber" aria-hidden="true" />{i}</li>)}</ul>;
export function Services() {
  useTitle('Services');
  return (
    <>
      <PageHead title="What we do">Everything you need to play, practise and compete in Dhaka.</PageHead>
      <section className="wrap grid items-center gap-10 pb-24 lg:grid-cols-2 lg:gap-20">
        <img {...pic('/img/training.webp', '(min-width: 1024px) 620px, 92vw')} alt="Football training on artificial turf" className="aspect-[4/3] w-full rounded-2xl object-cover" />
        <div><h2 className="display text-[clamp(2.8rem,6vw,4.8rem)]">Turf booking</h2><p className="mt-4 text-lg">Browse turfs across Dhaka, check which slots are free, and book in under a minute.</p><List items={['5v5, 7v7 and 9v9 football', 'Box cricket and open cricket', 'Live slot availability', 'Secure advance payment online']} /><Link to="/turfs" className="btn btn-main mt-7">Book a slot</Link></div>
      </section>
      <section className="bg-chalk py-24 text-night"><div className="wrap">
        <div className="flex flex-wrap items-end justify-between gap-4"><h2 className="display text-[clamp(2.8rem,6vw,4.8rem)]">Membership plans</h2><p className="rounded-full bg-night px-4 py-1.5 font-semibold text-chalk">Coming soon</p></div>
        <div className="mt-10 grid gap-6 md:grid-cols-2">{[['Weekend Warrior', 'Perfect for Friday and Saturday regulars.', '2,000', ['4 weekend slots guaranteed', '10% off extra bookings']], ['Pro Player', 'For people who play every day.', '7,000', ['Unlimited weekday slots', '2 weekend slots included', 'Free gear rental']]].map(([n, p, price, items]) => <div key={n} className="rounded-2xl border-2 border-night p-7"><h3 className="title text-3xl">{n}</h3><p>{p}</p><p className="mt-5"><span className="num text-6xl">৳{price}</span> a month</p><List items={items} /></div>)}</div>
      </div></section>
      <section className="wrap grid items-center gap-10 py-24 lg:grid-cols-2 lg:gap-20">
        <div><h2 className="display text-[clamp(2.8rem,6vw,4.8rem)]">Matches and tournaments</h2><p className="mt-4 text-lg">Planning a sports day for your office or a neighbourhood tournament? Tell us what you need and we will help you plan it.</p><List items={['Several turfs booked together', 'Referees and equipment', 'Trophies and jerseys', 'One person to talk to']} /><Link to="/contact" className="btn btn-main mt-7">Contact the event team</Link></div>
        <img {...pic('/img/pitch-dusk.webp', '(min-width: 1024px) 620px, 92vw')} alt="A football on a turf pitch under a bright sky" className="aspect-[4/3] w-full rounded-2xl object-cover max-lg:order-first" />
      </section>
    </>
  );
}

export function Contact() {
  useTitle('Contact');
  const blank = { name: '', email: '', phone: '', message: '', website: '' };
  const [f, setF] = useState(blank);
  const send = useMutation({ mutationFn: () => post('/contact', f), onSuccess: () => setF(blank) });
  const bind = (k) => ({ value: f[k], error: send.error?.fields?.[k], onChange: (e) => setF({ ...f, [k]: e.target.value }) });
  return (
    <>
      <PageHead title="Get in touch">Questions about a booking, an event or listing your turf? We are here to help.</PageHead>
      <section className="wrap grid gap-14 pb-28 lg:grid-cols-[1fr_1.3fr] lg:gap-20">
        <dl className="grid content-start gap-7 text-lg">
          <div><dt className="text-mist">Office</dt><dd className="title text-2xl">1st Floor, Tech Park, Gulshan, Dhaka</dd></div>
          <div><dt className="text-mist">Phone</dt><dd><a className="title text-2xl hover:text-lit" href="tel:+8801300683080">+880 1300 683080</a></dd><dd><a className="link inline-block py-2" href="https://wa.me/8801300683080" target="_blank" rel="noreferrer">Chat on WhatsApp</a></dd></div>
          <div><dt className="text-mist">Email</dt><dd><a className="title text-2xl break-all hover:text-lit" href="mailto:bookmyturfbd77@gmail.com">bookmyturfbd77@gmail.com</a></dd><dd className="mt-1 text-base text-mist">We aim to reply within 24 hours.</dd></div>
        </dl>
        {PREVIEW ? <div className="self-start rounded-2xl bg-turf-dark p-8 text-white"><h2 className="title text-3xl">Write to us</h2><p className="mt-2">The message form opens when the site launches. Until then, send an email or a WhatsApp message.</p><a className="btn btn-main mt-5" href="mailto:bookmyturfbd77@gmail.com">Send an email</a></div>
          : send.isSuccess ? <div role="status" className="self-start rounded-2xl bg-turf-dark text-white p-8"><h2 className="title text-3xl">Message sent</h2><p className="mt-2">Thank you. We will reply by email.</p><button className="btn btn-line mt-5" onClick={() => send.reset()}>Send another</button></div>
          : <form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); if (!send.isPending) send.mutate(); }}>
              <div className="grid gap-5 sm:grid-cols-2"><Field label="Your name" autoComplete="name" required minLength={2} maxLength={100} {...bind('name')} /><Field label="Phone (optional)" type="tel" autoComplete="tel" maxLength={20} {...bind('phone')} /></div>
              <Field label="Email" type="email" autoComplete="email" required {...bind('email')} /><Field label="Message" as="textarea" required minLength={5} maxLength={3000} placeholder="I want to book a turf for a corporate event" {...bind('message')} />
              <div className="absolute -left-[9999px]" aria-hidden="true"><label>Website<input tabIndex={-1} autoComplete="off" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} /></label></div>
              <Problem error={unplaced(send.error, f)} /><button className="btn btn-main justify-self-start" disabled={send.isPending}>{send.isPending ? 'Sending' : 'Send message'}</button>
            </form>}
      </section>
    </>
  );
}

export function Missing() {
  useTitle('Page not found');
  return <div className="wrap grid min-h-[80dvh] content-center justify-items-start gap-4 pt-24"><h1 className="display text-[clamp(4rem,14vw,11rem)]">Out of play</h1><p className="text-lg text-mist">That page does not exist.</p><Link to="/" className="btn btn-main">Back to the start</Link></div>;
}
