// Battlefields: terrain height, obstacles, flags and spawns. Pure data and maths, no rendering.
export const HALF = 112, SEA = 0;
export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export function rng(s) { return () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const hash = (x, y) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
export function noise(x, y) { const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g); const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; }
export const fbm = (x, y, o = 4) => { let s = 0, a = .5; for (let i = 0; i < o; i++) { s += a * noise(x, y); x = x * 2.03 + 17; y = y * 2.03 - 9; a *= .5; } return s; };

// The land falls away to the sea on every side.
function shore(x, z, h) { const r = Math.hypot(x, z * .96) + (fbm(x * .03 + 5, z * .03, 3) - .45) * 22; return h * (1 - smooth(92, 108, r)) - 7 * smooth(96, 116, r); }
const segD = (x, z, a, b, c, d) => { const dx = c - a, dz = d - b, t = clamp(((x - a) * dx + (z - b) * dz) / (dx * dx + dz * dz), 0, 1); return Math.hypot(x - a - dx * t, z - b - dz * t); };

function kit(seed) {
  const R = rng(seed), obs = [];
  const box = (kind, x, z, w, d, rot, h, o = {}) => { const b = { kind, x, z, w, d, rot, h, ...o }; obs.push(b); return b; };
  const circ = (kind, x, z, r, h, o = {}) => { const b = { kind, x, z, r, h, seed: R(), ...o }; obs.push(b); return b; };
  const wall = (x1, z1, x2, z2, h = 6, t = 2, o = {}) => box('wall', (x1 + x2) / 2, (z1 + z2) / 2, Math.hypot(x2 - x1, z2 - z1), t, -Math.atan2(z2 - z1, x2 - x1), h, o);
  const house = (x, z, w, d, rot) => box('house', x, z, w, d, rot, 3.1, { seed: R() });
  const tower = (x, z, r = 3.6, h = 10.5) => circ('tower', x, z, r, h);
  const free = (x, z, r) => obs.every(o => o.r ? Math.hypot(o.x - x, o.z - z) > o.r + r : Math.hypot(o.x - x, o.z - z) > Math.hypot(o.w, o.d) / 2 + r);
  const scatter = (kind, n, r, h, ok) => { for (let i = 0, k = 0; i < n && k < n * 40; k++) { const x = (R() * 2 - 1) * 104, z = (R() * 2 - 1) * 104; if (ok(x, z) && free(x, z, r + 1.8)) { circ(kind, x, z, r, h); i++; } } };
  return { R, obs, box, circ, wall, house, tower, scatter, free };
}

function castle() {
  const k = kit(11), { wall, tower, circ, box, scatter } = k, X = 34, Z = 27;
  for (const s of [-1, 1]) {
    wall(-X, s * Z, -5.6, s * Z); wall(5.6, s * Z, X, s * Z); // gate walls
    tower(-X, s * Z); tower(X, s * Z); tower(-6.6, s * Z, 2.7, 9); tower(6.6, s * Z, 2.7, 9);
    wall(s * X, -Z, s * X, -5); wall(s * X, 5, s * X, Z);     // side walls with a breach
    for (const q of [-1, 1]) circ('rock', s * (X + 1.5 + q), q * 5.6, 1.5, 1.6);
  }
  box('keep', 18.5, 0, 13, 15, 0, 13);
  box('house', -20, -13, 7, 11, 0, 3.1, { seed: .2 }); box('house', -20, 14, 7, 10, 0, 3.1, { seed: .7 });
  box('well', -13, 0, 2.6, 2.6, 0, 1.2);
  for (const [x, z] of [[8, -15], [9.4, -15.6], [8.6, 16], [-10, -20], [-9, 20], [10, 19]]) circ('barrel', x, z, .45, .95);
  for (const [x, z] of [[11, -20], [-11, 9], [-27, 1], [12.5, 21]]) box('crate', x, z, .95, .6, k.R() * 3, .7);
  for (const s of [-1, 1]) for (const x of [-24, -13, 14, 26]) box('stakes', x + k.R() * 3, s * 41, 5, .8, 0, 1.3);
  const camp = s => { for (const x of [-26, -14, 13, 25]) box('tent', x, s * 84, 5, 6, 0, 2.6, { team: s < 0 ? 0 : 1 }); };
  camp(-1); camp(1);
  const road = (x, z) => Math.min(segD(x, z, 0, -90, 0, 90), segD(x, z, -62, 0, -30, 0), segD(x, z, 30, 0, 62, 0));
  const inside = (x, z) => smooth(5, 0, Math.max(Math.abs(x) - X, Math.abs(z) - Z));
  scatter('tree', 46, .5, 8, (x, z) => Math.hypot(x, z) < 90 && Math.abs(x) > 16 && road(x, z) > 9 && Math.max(Math.abs(x) - X, Math.abs(z) - Z) > 13);
  scatter('rock', 26, 1.2, 1.3, (x, z) => Math.hypot(x, z) < 92 && road(x, z) > 6 && Math.max(Math.abs(x) - X, Math.abs(z) - Z) > 6);
  return {
    id: 'castle', name: 'Stormgate Castle', desc: 'Fight through two gates and two breaches for the courtyard.', obs: k.obs,
    h: (x, z) => { const i = inside(x, z), b = 3.4 + (fbm(x * .028, z * .028) - .45) * 9 + 2.4 * smooth(75, 38, Math.hypot(x, z)); return shore(x, z, b + (6.2 - b) * Math.max(i, smooth(14, 2, Math.max(Math.abs(x) - X, Math.abs(z) - Z)) * .9)); },
    surf: (x, z) => { const n = fbm(x * .11, z * .11, 3); return { mud: clamp(smooth(5.2, 1.6, road(x, z) + (n - .45) * 6) + .8 * smooth(.56, .7, n), 0, 1), stone: inside(x, z) * smooth(.75, .45, n * .9 + .08) }; },
    flags: [{ n: 'A', x: 0, z: -55 }, { n: 'B', x: -60, z: 0 }, { n: 'C', x: -2, z: 0 }, { n: 'D', x: 60, z: 0 }, { n: 'E', x: 0, z: 55 }],
    spawns: [{ x: 0, z: -80 }, { x: 0, z: 80 }], sun: [-.72, .62, -.3]
  };
}
function village() {
  const k = kit(23), { house, circ, box, wall, scatter } = k;
  for (const [x, z, w, d, r] of [[-13, -16, 7, 10, .1], [13, -19, 8, 11, -.15], [-15, 17, 8, 11, -.1], [14, 18, 7, 10, .2], [-32, -6, 7, 10, 1.5], [-31, 13, 7, 9, 1.2], [32, 7, 8, 10, 1.6], [31, -13, 7, 9, 1.9], [-46, -24, 7, 10, .5], [46, 24, 7, 10, .5], [-14, -42, 7, 9, .3], [15, 43, 7, 9, .3], [44, -30, 7, 9, -.6], [-44, 31, 7, 9, -.6], [17, -45, 7, 10, 0], [-17, 45, 7, 10, 0]]) house(x, z, w, d, r);
  box('chapel', -2, 33, 8, 14, Math.PI / 2, 5.5); box('chapel', 2, -33, 8, 14, Math.PI / 2, 5.5);
  box('well', 0, 6, 2.6, 2.6, 0, 1.2);
  for (const [x, z] of [[5, 3], [6, 3.6], [-6, -4], [-24, 2], [24, -2], [-52, -14], [52, 14], [6, 50], [-6, -50]]) circ('barrel', x, z, .45, .95);
  for (const [x, z] of [[-6, 7], [7, -6], [22, 9], [-22, -9], [-6.9, 7.8]]) box('crate', x, z, .95, .6, k.R() * 3, .7);
  for (const s of [-1, 1]) { wall(s * 20, s * 60, s * 34, s * 58, 1.5, .8, { low: 1 }); wall(-s * 12, s * 62, -s * 26, s * 60, 1.5, .8, { low: 1 }); for (const x of [-20, 20]) box('tent', x, s * 84, 5, 6, 0, 2.6, { team: s < 0 ? 0 : 1 }); for (const x of [-8, 9]) box('stakes', x, s * 67, 5, .8, 0, 1.3); }
  const road = (x, z) => Math.min(segD(x, z, 0, -90, -9, -50), segD(x, z, -9, -50, -7, -26), segD(x, z, -7, -26, 0, 0), segD(x, z, 0, 0, 7, 26), segD(x, z, 7, 26, 9, 50), segD(x, z, 9, 50, 0, 90), segD(x, z, -62, 4, 62, -4));
  scatter('tree', 62, .5, 8, (x, z) => Math.hypot(x, z) < 91 && road(x, z) > 6.5 && Math.hypot(x, z) > 24 && Math.hypot(Math.abs(x) - 58, z) > 11);
  scatter('rock', 20, 1.1, 1.2, (x, z) => Math.hypot(x, z) < 92 && road(x, z) > 6);
  return {
    id: 'village', name: 'Ashford Village', desc: 'Close fighting between abandoned houses and a market square.', obs: k.obs,
    h: (x, z) => shore(x, z, 3.6 + (fbm(x * .02 + 9, z * .02) - .45) * 8 * smooth(14, 60, Math.hypot(x, z))),
    surf: (x, z) => { const n = fbm(x * .12 + 4, z * .12, 3); return { mud: clamp(smooth(5, 1.4, road(x, z) + (n - .45) * 6) + .8 * smooth(.55, .7, n) + .55 * smooth(44, 20, Math.hypot(x, z)), 0, 1), stone: smooth(15, 9, Math.hypot(x, z) + n * 5) * .9 }; },
    flags: [{ n: 'A', x: -4, z: -54 }, { n: 'B', x: -58, z: 3 }, { n: 'C', x: 0, z: 0 }, { n: 'D', x: 58, z: -3 }, { n: 'E', x: 4, z: 54 }],
    spawns: [{ x: 0, z: -80 }, { x: 0, z: 80 }], sun: [.7, .4, .22]
  };
}
function pass() {
  const k = kit(37), { circ, box, tower, wall, scatter } = k;
  const mid = z => Math.sin(z * .045) * 15, wid = z => 15 + 9 * Math.exp(-(z * z) / 260) + 9 * smooth(38, 72, Math.abs(z)) + (fbm(z * .08, 3) - .45) * 9;
  const off = (x, z) => Math.abs(x - mid(z)) - wid(z);
  for (const s of [-1, 1]) {
    const z = s * 30, m = mid(z); tower(m - 9.5, z, 2.8, 9); tower(m + 9.5, z, 2.8, 9); wall(m - 24, z, m - 9.5, z, 5); wall(m + 9.5, z, m + 24, z, 5); box('stakes', m - 5, z + s * 9, 4.5, .8, .2, 1.3); box('stakes', m + 6, z + s * 11, 4.5, .8, -.2, 1.3);
    for (const x of [-13, 13]) box('tent', x, s * 83, 5, 6, 0, 2.6, { team: s < 0 ? 0 : 1 });
  }
  for (const [x, z] of [[-9, 3], [8, -6], [-5, -11], [10, 8]]) circ('rock', x, z, 1.9, 2.2);
  for (const [x, z] of [[5, 12], [-3, 14], [-12, -6], [14, 1]]) circ('barrel', x, z, .45, .95);
  scatter('rock', 34, 1.2, 1.4, (x, z) => Math.abs(z) < 84 && off(x, z) > -7 && off(x, z) < -2);
  scatter('tree', 60, .5, 8, (x, z) => Math.hypot(x, z) < 92 && (off(x, z) > 17 || (off(x, z) > -5 && off(x, z) < -2.5 && Math.abs(z) > 40)));
  return {
    id: 'pass', name: 'Raven Pass', desc: 'One narrow road between cliffs. Every step is contested.', obs: k.obs,
    h: (x, z) => { const o = off(x, z), base = 4 + (fbm(x * .04, z * .04) - .45) * 4 + 2.5 * smooth(70, 0, Math.abs(z)); return shore(x, z, base + smooth(-1, 13, o) * (15 + fbm(x * .05, z * .05) * 15) * smooth(96, 78, Math.abs(z))); },
    surf: (x, z) => { const n = fbm(x * .11, z * .11, 3); return { mud: clamp(smooth(6.5, 1.5, Math.abs(x - mid(z)) + (n - .45) * 8) + .7 * smooth(.55, .7, n), 0, 1), stone: 0 }; },
    flags: [{ n: 'A', x: mid(-52), z: -52 }, { n: 'B', x: 0, z: 0 }, { n: 'C', x: mid(52), z: 52 }],
    spawns: [{ x: mid(-80), z: -80 }, { x: mid(80), z: 80 }], sun: [.35, .5, -.6]
  };
}
export const MAPS = { castle, village, pass };

/* Collision and navigation built from a map */
export const N = HALF * 2; // one metre cells
export function buildNav(map) {
  const inBox = (o, x, z, pad) => { const c = Math.cos(o.rot), s = Math.sin(o.rot), dx = x - o.x, dz = z - o.z; return Math.abs(dx * c - dz * s) < o.w / 2 + pad && Math.abs(dx * s + dz * c) < o.d / 2 + pad; };
  const hit = (o, x, z, pad) => o.r ? Math.hypot(x - o.x, z - o.z) < o.r + pad : inBox(o, x, z, pad);
  const H = new Float32Array((N + 1) * (N + 1));
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) H[j * (N + 1) + i] = map.h(i - HALF, j - HALF);
  const h = (x, z) => { const a = clamp(x + HALF, 0, N - .001), b = clamp(z + HALF, 0, N - .001), i = a | 0, j = b | 0, f = a - i, g = b - j, k = j * (N + 1) + i; return (H[k] * (1 - f) + H[k + 1] * f) * (1 - g) + (H[k + N + 1] * (1 - f) + H[k + N + 2] * f) * g; };
  const block = new Uint8Array(N * N), cells = new Map(), CS = 4, key = (i, j) => i * 1000 + j;
  for (const o of map.obs) {
    o.y = h(o.x, o.z); const R = (o.r || Math.hypot(o.w, o.d) / 2) + 1;
    for (let i = Math.floor((o.x - R + HALF) / CS); i <= (o.x + R + HALF) / CS; i++) for (let j = Math.floor((o.z - R + HALF) / CS); j <= (o.z + R + HALF) / CS; j++) { const q = key(i, j); if (!cells.has(q)) cells.set(q, []); cells.get(q).push(o); }
  }
  const NONE = [], near = (x, z) => cells.get(key(Math.floor((x + HALF) / CS), Math.floor((z + HALF) / CS))) || NONE;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = i - HALF + .5, z = j - HALF + .5, y = h(x, z);
    const sl = Math.hypot(h(x + .7, z) - h(x - .7, z), h(x, z + .7) - h(x, z - .7)) / 1.4;
    if (y < SEA + .35 || sl > .95 || near(x, z).some(o => hit(o, x, z, .5))) block[j * N + i] = 1;
  }
  const blocked = (x, z) => { const i = Math.floor(x + HALF), j = Math.floor(z + HALF); return i < 0 || j < 0 || i >= N || j >= N || block[j * N + i] === 1; };
  // Distance field to a goal. Units walk downhill on it.
  function field(gx, gz) {
    const D = new Float32Array(N * N).fill(1e9), bk = [[]]; let s = Math.floor(gz + HALF) * N + Math.floor(gx + HALF); D[s] = 0; bk[0].push(s);
    for (let d = 0; d < bk.length; d++) { const L = bk[d]; if (!L) continue; for (let q = 0; q < L.length; q++) { const c = L[q]; if (D[c] < d / 5 - .001) continue; const i = c % N, j = (c / N) | 0; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { if (!a && !b) continue; const x = i + a, y = j + b; if (x < 0 || y < 0 || x >= N || y >= N) continue; const n = y * N + x; if (block[n] || (a && b && (block[j * N + x] || block[y * N + i]))) continue; const w = Math.round((D[c] + (a && b ? 1.4 : 1)) * 5); if (w / 5 < D[n] - .001) { D[n] = w / 5; (bk[w] || (bk[w] = [])).push(n); } } } }
    return D;
  }
  const flow = (D, x, z, out) => { const i = clamp(Math.floor(x + HALF), 1, N - 2), j = clamp(Math.floor(z + HALF), 1, N - 2); let bx = 0, bz = 0, best = 1e9; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { if (a && b && (block[j * N + i + a] || block[(j + b) * N + i])) continue; const v = D[(j + b) * N + i + a]; if (v < best) { best = v; bx = a; bz = b; } } const tx = i + bx - HALF + .5 - x, tz = j + bz - HALF + .5 - z, l = Math.hypot(tx, tz) || 1; out.x = tx / l; out.z = tz / l; return best; };
  const clear = (x, z, a, b) => { const d = Math.hypot(a - x, b - z), n = Math.ceil(d / .7); for (let i = 1; i < n; i++) if (blocked(x + (a - x) * i / n, z + (b - z) * i / n)) return false; return true; };
  // Sight line at a height, blocked by tall things and hills
  const sees = (x, y, z, a, b, c) => { const n = Math.ceil(Math.hypot(a - x, c - z) / 1.5); for (let i = 1; i < n; i++) { const t = i / n, px = x + (a - x) * t, py = y + (b - y) * t, pz = z + (c - z) * t; if (h(px, pz) > py) return false; for (const o of near(px, pz)) if (py < o.y + o.h && hit(o, px, pz, 0)) return false; } return true; };
  const solidAt = (x, y, z) => { for (const o of near(x, z)) if (y < o.y + o.h && y > o.y - 2 && hit(o, x, z, 0)) return o; return null; };
  // Push a body of radius r out of anything solid, sliding along it
  function collide(p, r) {
    for (const o of near(p.x, p.z)) {
      if (o.r) { const dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz), m = o.r + r; if (d < m) { p.x = o.x + dx / (d || 1) * m; p.z = o.z + dz / (d || 1) * m; } }
      else { const c = Math.cos(o.rot), s = Math.sin(o.rot), dx = p.x - o.x, dz = p.z - o.z; let lx = dx * c - dz * s, lz = dx * s + dz * c; const w = o.w / 2 + r, d = o.d / 2 + r; if (Math.abs(lx) < w && Math.abs(lz) < d) { if (w - Math.abs(lx) < d - Math.abs(lz)) lx = Math.sign(lx || 1) * w; else lz = Math.sign(lz || 1) * d; p.x = o.x + lx * c + lz * s; p.z = o.z - lx * s + lz * c; } }
    }
  }
  return { h, block, blocked, field, flow, clear, sees, solidAt, collide, near };
}
