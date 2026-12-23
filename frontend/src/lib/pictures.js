// Smaller copies of the site's own pictures, named like training-320.webp. The last number is the original's width.
const COPIES = {
  'ball-and-cones': [320, 720], 'ball-on-turf': [320, 735], boots: [320, 768, 1400], 'chalk-line': [320, 768, 1000],
  'pitch-dusk': [320, 735], sideline: [320, 768, 1000], 'sports-grill': [320, 768, 1174], training: [320, 768, 1366],
};

/** Image attributes that let the browser download the smallest copy that still looks sharp. Pictures from elsewhere stay as they are. */
export function pic(src, sizes) {
  const name = src?.match(/^\/img\/([\w-]+)\.webp$/)?.[1], widths = COPIES[name];
  if (!widths) return { src };
  return { src, sizes, srcSet: widths.map((w, i) => `/img/${name}${i === widths.length - 1 ? '' : `-${w}`}.webp ${w}w`).join(', ') };
}
