// The original project's rule-based helper. It runs in the browser and sends nothing anywhere.
import { MessageCircle, SendHorizontal, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';

const TOPICS = [
  [['split', 'share the cost', 'divide'], 'Open your bookings and press "Split the cost". Pick the friends who play, and each of them sees their share.', '/app/bookings', 'My bookings'],
  [['pass', 'qr', 'check in', 'gate'], 'Once the owner approves, your booking has a match pass with a QR code. Show it at the gate and the venue checks you in.', '/app/bookings', 'My bookings'],
  [['alert', 'watch', 'taken', 'fully booked', 'already booked'], 'On the turf page, press the slot you wanted. If it opens up, you get a notification straight away.', '/turfs', 'Search turfs'],
  [['free now', 'free tonight', 'tonight', 'last minute', 'available'], 'Choose a day and time at the top of the Turfs page to see every turf that is free then. Some venues cut the price of slots that are still free shortly before they start.', '/turfs', 'Find a free turf'],
  [['badge', 'level', 'streak', 'points', 'player card'], 'Every match you play adds points to your player card, along with badges and weekly streaks.', '/app/card', 'My player card'],
  [['cancel', 'refund', 'money back'], 'You can cancel from your bookings before the match starts. If the owner has not approved yet, your advance is marked for refund. After approval, the venue keeps the advance.'],
  [['coupon', 'discount', 'promo', 'voucher'], 'Turf owners set the coupons. Type the code while you book and the total drops straight away. Each player can use a code once.'],
  [['code', 'verification'], 'When the owner approves your booking you get a 6-character code. Show it at the turf when you pay the rest.'],
  [['tournament', 'team', 'captain'], 'Open Events, then Tournaments. The captain registers the team, pays the advance if there is one, and the organiser approves it.', '/events?tab=tournaments', 'See tournaments'],
  [['event', 'join', 'players', 'open game'], 'Open games are matches that need more players. Join one, or create your own at least 6 days ahead. Once it is full, the creator pays the advance.', '/events', 'See open games'],
  [['member', 'plan', 'subscription', 'monthly'], 'Memberships are coming soon: Weekend Warrior at ৳2,000 a month and Pro Player at ৳7,000 a month.', '/services', 'See the plans'],
  [['password', 'forgot', 'reset', 'otp'], 'On the login page choose "Forgot password". We email you a 6-digit code to set a new one.', '/forgot', 'Reset password'],
  [['owner', 'list my turf', 'my turf'], 'Own a turf? Sign up as an owner, add your venue and hours, and approve bookings online.', '/signup?as=owner', 'List your turf'],
  [['pay', 'payment', 'advance', 'fee', 'bkash', 'nagad', 'card', 'cost', 'price'], 'You pay an advance online, at least ৳500, and the rest at the venue. Your slot is held for 15 minutes while you pay.'],
  [['where', 'location', 'near', 'gulshan', 'banani', 'dhanmondi', 'uttara', 'bashundhara', 'area'], 'Search by area on the Turfs page to compare photos, prices and ratings.', '/turfs', 'Search turfs'],
  [['review', 'rate', 'rating', 'star'], 'After you have played at a turf, open its page to leave a rating and a comment.'],
  [['report', 'complain', 'complaint'], 'Open the turf page and choose "Report this turf". Our team reads every report.'],
  [['friend', 'chat', 'message'], 'Add friends by name, and once they accept you can chat and invite each other to games.'],
  [['book', 'booking', 'reserve', 'slot', 'turf', 'turfs'], 'Pick a turf, choose a day and a free slot, then pay the advance. The owner approves it and you get your booking code.', '/turfs', 'Find a turf'],
  [['thanks', 'thank', 'thx'], 'You are welcome. Enjoy your game!'],
  [['hi', 'hello', 'hey', 'salam', 'assalamu alaikum'], 'Hello! Ask me about turfs, bookings, payments or events.'],
  [['bye', 'goodbye'], 'See you on the pitch!'],
];
const FALLBACK = ['I can only help with BookMyTurf BD. Try asking about booking, payments or events, or send us a message.', '/contact', 'Contact us'];

export function answer(question) {
  const words = ` ${question.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
  const hit = TOPICS.find(([keys]) => keys.some((k) => words.includes(` ${k} `) || words.includes(` ${k}s `)));
  return hit ? hit.slice(1) : FALLBACK;
}

export default function Assistant() {
  const [open, setOpen] = useState(false);
  const [log, setLog] = useState([{ text: 'Hello! Ask me about turfs, bookings, payments or events.' }]);
  const input = useRef(null), end = useRef(null), toggle = useRef(null), used = useRef(false);
  // Keyboard focus follows the panel: into the question box, then back to the button.
  useEffect(() => { if (open) { used.current = true; input.current.focus(); } else if (used.current) toggle.current?.focus(); }, [open]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [log, open]);
  const ask = (q) => { if (!q.trim()) return; const [text, to, label] = answer(q); setLog((l) => [...l, { me: true, text: q.trim() }, { text, to, label }]); };
  const close = () => setOpen(false);
  return (
    <div className="fixed right-4 bottom-4 z-30 sm:right-6 sm:bottom-6">
      {open && (
        <section aria-label="Help" data-lenis-prevent onKeyDown={(e) => e.key === 'Escape' && close()} className="mb-3 flex h-[min(480px,70dvh)] w-[min(360px,calc(100vw-2rem))] animate-[rise_.4s_var(--ease-kick)] flex-col overflow-hidden rounded-2xl border border-line bg-night-2">
          <div className="flex items-center justify-between bg-turf-dark text-white py-2 pr-2 pl-5"><h2 className="title pt-1 text-xl">Ask BookMyTurf</h2><button className="grid size-11 place-items-center rounded-full hover:bg-black/20" onClick={close} aria-label="Close help"><X className="size-5" /></button></div>
          <div className="flex-1 space-y-3 overflow-y-auto p-4 text-[0.97rem] leading-snug" aria-live="polite">
            {log.map((m, i) => (
              <div key={i} className={`max-w-[88%] rounded-2xl px-4 py-2.5 ${m.me ? 'ml-auto bg-turf text-white' : 'bg-night-3'}`}>{m.text}{m.to && <Link to={m.to} className="link mt-1 block w-fit py-1 font-semibold text-gold">{m.label}</Link>}</div>
            ))}
            {log.length === 1 && <div className="flex flex-wrap gap-2">{['How do I book?', 'How does payment work?', 'Can I cancel?'].map((q) => <button key={q} className="chip" onClick={() => ask(q)}>{q}</button>)}</div>}
            <div ref={end} />
          </div>
          <form className="flex gap-2 border-t border-line p-3" onSubmit={(e) => { e.preventDefault(); ask(input.current.value); input.current.value = ''; }}>
            <input ref={input} className="field" placeholder="Type your question" aria-label="Your question" maxLength={300} /><button className="btn btn-main !px-4" aria-label="Send"><SendHorizontal className="size-5" /></button>
          </form>
        </section>
      )}
      {!open && <button ref={toggle} className="ml-auto grid size-14 place-items-center rounded-full bg-turf text-white shadow-[0_6px_24px_rgb(0_0_0/.45)] transition-transform hover:scale-105" onClick={() => setOpen(true)} aria-label="Open help"><MessageCircle /></button>}
    </div>
  );
}
