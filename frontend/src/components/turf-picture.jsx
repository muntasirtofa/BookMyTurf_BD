// Shows the venue's own photo, or a drawing of a pitch when there is none.
import { useId, useState } from 'react';
import { pic } from '../lib/pictures.js';

const PALETTES = [['#1f8a44', '#187338'], ['#2a7d5b', '#20694b'], ['#3b8a35', '#30752b'], ['#1c7a63', '#166552']];

function PitchArt({ seed, sports = [] }) {
  const id = useId();
  const [a, b] = PALETTES[seed % PALETTES.length];
  const angle = [-24, 18, -12, 30, -34][seed % 5];
  const cricket = !sports.includes('football') || seed % 7 === 0;
  return (
    <svg viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice" className="size-full" aria-hidden="true">
      <defs>
        <pattern id={`${id}s`} width="44" height="10" patternUnits="userSpaceOnUse"><rect width="44" height="10" fill={a} /><rect width="22" height="10" fill={b} /></pattern>
        <radialGradient id={`${id}l`}><stop offset="0" stopColor="#fff6de" stopOpacity=".85" /><stop offset=".25" stopColor="#ffe9b0" stopOpacity=".28" /><stop offset="1" stopColor="#ffe9b0" stopOpacity="0" /></radialGradient>
        <radialGradient id={`${id}v`} cx=".5" cy=".45" r=".75"><stop offset=".35" stopColor="#030806" stopOpacity="0" /><stop offset="1" stopColor="#030806" stopOpacity=".8" /></radialGradient>
      </defs>
      <rect width="400" height="300" fill="#0b1510" />
      <g transform={`translate(200 150) rotate(${angle}) skewX(-14) scale(1.12)`}>
        <rect x="-150" y="-92" width="300" height="184" fill="#13241b" /><rect x="-138" y="-80" width="276" height="160" fill={`url(#${id}s)`} />
        <g fill="none" stroke="#f2f7f0" strokeWidth="2" opacity=".9">
          <rect x="-130" y="-72" width="260" height="144" />
          {cricket ? <><ellipse rx="92" ry="56" /><rect x="-34" y="-9" width="68" height="18" fill="#c9a669" /><path d="M-28-9v18M28-9v18" /></>
            : <><path d="M0-72V72" /><circle r="24" /><path d="M-130-36A36 36 0 0 1-130 36M130-36A36 36 0 0 0 130 36" /><path d="M-138-14h8v28h-8M138-14h-8v28h8" /></>}
        </g>
        {[[-146, -88], [146, -88], [-146, 88], [146, 88]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="74" fill={`url(#${id}l)`} />)}
      </g>
      <rect width="400" height="300" fill={`url(#${id}v)`} />
    </svg>
  );
}

/** Photos of the real venue among the pictures that come with the site. The rest are examples. */
const REAL = ['/img/sports-grill.webp', '/img/under-the-roof.webp', '/img/oxysports.webp'];
export const isExample = (src) => src?.startsWith('/img/') && !REAL.includes(src);

/** `second` is shown while a card is hovered. `first` marks a picture that is on screen straight away. */
export function TurfPicture({ turf, image = turf.images?.[0], second, first, sizes = '(min-width: 1024px) 400px, (min-width: 640px) 46vw, 92vw', className = '' }) {
  const [broken, setBroken] = useState(false);
  return (
    <div className={`photo overflow-hidden bg-night-2 ${className}`}>
      {image && !broken ? <><img {...pic(image, sizes)} alt={turf.name} loading={first ? 'eager' : 'lazy'} fetchPriority={first ? 'high' : undefined} onError={() => setBroken(true)} className="size-full object-cover" />
        {second && <img {...pic(second, sizes)} alt="" loading="lazy" onError={(e) => e.currentTarget.remove()} className="absolute inset-0 hidden size-full object-cover opacity-0 !transition-opacity !duration-700 group-hover:opacity-100 sm:block" />}</>
        : <PitchArt seed={turf.turf_id} sports={turf.sports} />}
    </div>
  );
}

export const hasPhoto = (turf) => turf.images?.length > 0;
