// How weapons move. The drawn sword and the sword that hits are both read from here, so a blow lands where the blade is.
// A key is: time along the cut, hand position from the chest (+x left, +y up, +z ahead), blade direction, body twist, lean
export const clamp = (v, a, b) => v < a ? a : v > b ? b : v, ease = t => t * t * (3 - 2 * t);
const K = (x, y, z, dx, dy, dz, tw = 0, le = 0) => [x, y, z, dx, dy, dz, tw, le];
export const GUARD = { longsword: K(-.1, -.02, .3, .12, .9, .42, -.25, .06), sword: K(-.27, -.02, .22, -.05, .85, .5, -.12, .05), mace: K(-.28, .02, .2, -.05, .9, .3, -.12, .05), spear: K(-.2, .02, .06, .12, .12, 1, -.45, .1), fists: K(-.13, .16, .3, 0, 1, .2, -.25, .1) };
// The hips turn first, the hands follow and the blade trails behind them, then whips through
const CUT = [
  [[0, ...K(-.34, .4, -.06, -.45, .7, -.6, -.8, -.06)], [.28, ...K(-.36, .3, .26, -.95, .32, .1, -.3, .06)], [.5, ...K(-.14, .18, .52, -.42, .08, .92, .2, .17)], [.7, ...K(.1, .05, .5, .48, -.1, .88, .5, .2)], [1, ...K(.28, -.12, .28, .94, -.3, -.05, .8, .2)]], // right to left
  [[0, ...K(.24, .3, .12, .75, .6, -.4, .75, 0)], [.28, ...K(.16, .24, .4, .97, .24, .2, .4, .06)], [.5, ...K(-.05, .15, .54, .38, .06, .93, .05, .15)], [.7, ...K(-.26, .05, .48, -.5, -.1, .86, -.25, .18)], [1, ...K(-.46, -.1, .2, -.95, -.25, -.12, -.7, .16)]], // left to right
  [[0, ...K(-.16, .56, -.04, 0, .45, -.95, -.3, -.18)], [.28, ...K(-.13, .5, .28, -.04, .99, .02, -.1, .02)], [.5, ...K(-.08, .34, .48, 0, .55, .84, .08, .18)], [.7, ...K(-.02, .1, .54, .05, -.12, .99, .18, .32)], [1, ...K(.05, -.24, .38, .15, -.72, .68, .3, .44)]], // overhead
  [[0, ...K(-.28, .08, -.08, .08, .05, 1, -.85, -.04)], [.5, ...K(-.18, .14, .28, .07, .02, 1, -.1, .16)], [.8, ...K(-.1, .18, .52, .06, .02, 1, .3, .28)], [1, ...K(-.1, .18, .54, .06, .02, 1, .35, .3)]] // stab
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
