/**
 * public/brand/wordmark.svg in one colour, for printers that have only black.
 * The bee is solid with clear stripes, as in public/icons/badge.svg.
 */
export interface Logo {
  /** The viewBox. */
  box: [x: number, y: number, width: number, height: number];
  /** What is inside the svg element. */
  markup: string;
}

const bee =
  '<g transform="translate(385 -46) rotate(33) scale(1.12)"><ellipse cx="21" cy="-3" rx="11" ry="17" fill="#000" transform="rotate(58 21 -3)"/><ellipse cx="-21" cy="-3" rx="11" ry="17" fill="#000" transform="rotate(-58 -21 -3)"/><path d="M-15 -13A15 15 0 0 1 15 -13V22L2.5 43Q0 46 -2.5 43L-15 22Z" fill="#fff" stroke="#fff" stroke-width="7" stroke-linejoin="round"/><path d="M-5 -26Q-6 -33 -10 -35M5 -26Q6 -33 10 -35" fill="none" stroke="#000" stroke-width="4" stroke-linecap="round"/><circle cx="-10.5" cy="-35.5" r="2.8" fill="#000"/><circle cx="10.5" cy="-35.5" r="2.8" fill="#000"/><path d="M-15 -13A15 15 0 0 1 15 -13V22L2.5 43Q0 46 -2.5 43L-15 22Z" fill="#000"/><rect x="-16" y="-4" width="32" height="7" fill="#fff"/><rect x="-16" y="9.5" width="32" height="7" fill="#fff"/><rect x="-16" y="23" width="32" height="4" fill="#fff"/></g>';

export const WORDMARK: Logo = {
  box: [0, -92, 430, 128],
  markup: `<path d="M8 -40V-14a14 14 0 0 0 28 0V-32M36 -14a14 14 0 0 0 28 0V-40M124 -20a20 20 0 1 1 -40 0a20 20 0 1 1 40 0M124 -40V0M184 -20a20 20 0 1 1 -40 0a20 20 0 1 1 40 0M184 -40V6a20 20 0 0 1 -37 10M244 -20a20 20 0 1 1 -40 0a20 20 0 1 1 40 0M244 -40V6a20 20 0 0 1 -37 10M264 -72V0" fill="none" stroke="#000" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>${bee}<path d="M284 -20H324A20 20 0 1 0 304 0C318 0 322 -8 328 -8Q334 -8 338 0T348 0T358 -2" fill="none" stroke="#000" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>`,
};
/** For a label too narrow to read the name on. */
export const BEE: Logo = { box: [343, -92, 87, 90], markup: bee };
