// How weapons move. The drawn sword and the sword that hits are both read from here, so a blow lands where the blade is.
// A key is: time along the cut, hand position from the chest (+x left, +y up, +z ahead), blade direction, body twist, lean
export const clamp = (v, a, b) => v < a ? a : v > b ? b : v, ease = t => t * t * (3 - 2 * t);
const K = (x, y, z, dx, dy, dz, tw = 0, le = 0) => [x, y, z, dx, dy, dz, tw, le];
export const GUARD = { longsword: K(-.1, -.02, .3, .12, .9, .42, -.25, .06), sword: K(-.27, -.02, .22, -.05, .85, .5, -.12, .05), mace: K(-.28, .02, .2, -.05, .9, .3, -.12, .05), spear: K(-.2, .02, .06, .12, .12, 1, -.45, .1), fists: K(-.13, .16, .3, 0, 1, .2, -.25, .1) };
// The hips turn first, the hands follow and the blade trails behind them, then whips through
const CUT = [
  [[0, ...K(-.42, .44, -.12, -.5, .72, -.5, -1, -.1)], [.28, ...K(-.48, .36, .24, -.96, .3, .12, -.45, .06)], [.5, ...K(-.17, .26, .54, -.4, .14, .92, .2, .2)], [.7, ...K(.14, .1, .52, .52, -.12, .86, .62, .26)], [1, ...K(.36, -.16, .22, .86, -.38, -.35, 1, .24)]], // right to left
  [[0, ...K(.3, .4, .08, .72, .62, -.42, .95, -.04)], [.28, ...K(.22, .34, .4, .97, .24, .15, .55, .06)], [.5, ...K(-.05, .22, .56, .42, .1, .92, .05, .18)], [.7, ...K(-.32, .08, .47, -.52, -.12, .85, -.35, .22)], [1, ...K(-.54, -.12, .1, -.88, -.32, -.35, -.9, .18)]], // left to right
  [[0, ...K(-.2, .64, -.08, -.08, .3, -.95, -.4, -.24)], [.28, ...K(-.18, .6, .26, -.1, .99, 0, -.15, 0)], [.5, ...K(-.12, .42, .5, -.04, .6, .8, .08, .2)], [.7, ...K(-.04, .12, .56, .04, -.12, .99, .2, .38)], [1, ...K(.04, -.28, .36, .18, -.78, .6, .35, .52)]], // overhead
  [[0, ...K(-.36, .1, -.14, .08, .05, 1, -1, -.08)], [.5, ...K(-.22, .18, .28, .07, .02, 1, -.1, .16)], [.8, ...K(-.1, .24, .53, .06, .02, 1, .4, .32)], [1, ...K(-.1, .24, .55, .06, .02, 1, .45, .34)]] // stab
];
const THRUST = [
  [[0, ...K(-.27, .06, -.24, .1, .02, 1, -.9, -.03)], [.5, ...K(-.18, .12, .2, .08, .01, 1, -.2, .14)], [.8, ...K(-.1, .17, .5, .06, 0, 1, .2, .26)], [1, ...K(-.1, .17, .52, .06, 0, 1, .25, .28)]],
  [[0, ...K(-.25, .3, -.22, .1, -.14, 1, -.9, -.05)], [.5, ...K(-.17, .28, .2, .07, -.14, 1, -.2, .12)], [.8, ...K(-.1, .24, .5, .05, -.15, 1, .2, .25)], [1, ...K(-.1, .23, .52, .05, -.15, 1, .25, .27)]]
];
const PUNCH = [
  [[0, ...K(-.22, .14, .02, 0, 1, .1, -.6, 0)], [.7, ...K(-.05, .24, .55, 0, 1, .1, .35, .18)], [1, ...K(-.05, .24, .54, 0, 1, .1, .38, .2)]],
  [[0, ...K(-.1, .2, .26, 0, 1, .1, .35, 0)], [1, ...K(-.16, .16, .2, 0, 1, .1, -.5, .15)]],
  [[0, ...K(-.28, 0, -.04, 0, 1, 0, -.7, .1)], [.7, ...K(-.05, .3, .48, 0, .6, .8, .4, .05)], [1, ...K(-.05, .42, .4, 0, .5, .8, .5, 0)]]
];
export const styles = w => w === 'fists' ? PUNCH : w === 'spear' ? THRUST : CUT;
export const isStab = (w, n) => w === 'spear' || w !== 'fists' && n === 3;
// part of the weapon that strikes, measured from the hand
export const EDGE = { longsword: [.22, 1.02], sword: [.18, .8], mace: [.36, .6], spear: [.75, 1.95], fists: [0, .06] };

/** Smooth curve through the keys; o gets hand, blade direction, twist and lean. */
export function pathAt(keys, p, o) {
  let i = 0; while (i < keys.length - 2 && p > keys[i + 1][0]) i++; const a = keys[i], b = keys[i + 1], h = b[0] - a[0], t = clamp((p - a[0]) / h, 0, 1), t2 = t * t, t3 = t2 * t, z = keys[i - 1], y = keys[i + 2];
  for (let k = 1; k < 9; k++) { const m0 = z ? (b[k] - z[k]) / (b[0] - z[0]) * h : b[k] - a[k], m1 = y ? (y[k] - a[k]) / (y[0] - a[0]) * h : b[k] - a[k]; o[k - 1] = (2 * t3 - 3 * t2 + 1) * a[k] + (t3 - 2 * t2 + t) * m0 + (3 * t2 - 2 * t3) * b[k] + (t3 - t2) * m1; }
  return dirn(o);
}
const dirn = o => { const l = Math.hypot(o[3], o[4], o[5]) || 1; o[3] /= l; o[4] /= l; o[5] /= l; return o; };
const mix = (o, g, t) => { for (let i = 0; i < 8; i++) o[i] += (g[i] - o[i]) * t; return dirn(o); };
/** How far along its path a blow is: it gathers speed, is fastest in the middle, and runs down. */
export const progress = a => a.endP ?? ease(clamp((a.t - a.wu) / a.cut, 0, 1));

/** The pose of an attack at this moment. */
export function swingPose(a, wn, o) {
  const keys = styles(wn)[a.n % styles(wn).length], g = GUARD[wn];
  if (a.bn != null) { pathAt(keys, Math.max(0, a.endP - .34 * (1 - Math.exp(-a.bn * 13))), o); return mix(o, g, ease(clamp((a.bn - .16) / .3, 0, 1))); } // thrown back by a shield or wall
  if (a.t < a.wu) { pathAt(keys, 0, o); return mix(o, g, 1 - ease(clamp(a.t / (a.wu * .92), 0, 1))); }
  pathAt(keys, progress(a), o); return a.t < a.wu + a.cut ? o : mix(o, g, ease(clamp((a.t - a.wu - a.cut - .05) / (a.rec * .9), 0, 1)));
}
/** How far the left fist is out, 0 to 1 */
export const jab = a => a.t < a.wu ? 0 : a.t < a.wu + a.cut ? Math.sin(Math.min(1, progress(a) / .7) * Math.PI / 2) : 1 - ease(clamp((a.t - a.wu - a.cut) / a.rec, 0, 1));
export const jabHand = e => [.14 - .1 * e, .18 + .07 * e, .34 + .24 * e];
export const aimPitch = p => clamp(p, -.75, .6) * .8;
/** Turns a pose into a hand position and blade direction in the world: r = [hx, hy, hz, dx, dy, dz]. */
export function bladeWorld(u, o, r) {
  const p = aimPitch(u.pitch), sy = Math.sin(u.yaw), cy = Math.cos(u.yaw), sp = Math.sin(p), cp = Math.cos(p), h = u.y + (u.crouch ? .76 : 1.05), f = .1;
  const w = (x, y, z, i) => { r[i] = cy * x - sy * sp * y + sy * cp * z; r[i + 1] = cp * y + sp * z; r[i + 2] = -sy * x - cy * sp * y + cy * cp * z; };
  w(o[0], o[1], o[2] + o[7] * .1, 0); w(o[3], o[4], o[5], 3); r[0] += u.x + sy * f; r[1] += h; r[2] += u.z + cy * f; return r;
}
