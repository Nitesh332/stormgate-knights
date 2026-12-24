// A falling body: joints joined by rigid bones, pulled down by gravity, stopped by the ground and walls (Verlet integration)
export const P = { hipL: 0, knL: 1, ftL: 2, hipR: 3, knR: 4, ftR: 5, shL: 6, elL: 7, haL: 8, shR: 9, elR: 10, haR: 11, head: 12, grip: 13, tip: 14 }, NP = 15;
const RAD = [.13, .08, .09, .13, .08, .09, .13, .07, .07, .13, .07, .07, .13, .03, .03], MASS = [9, 5, 3, 9, 5, 3, 9, 3, 2, 9, 3, 2, 5, 1, .7];
// rigid pairs: limbs, the box of the trunk, the neck
const STICK = [[0, 1], [1, 2], [3, 4], [4, 5], [6, 7], [7, 8], [9, 10], [10, 11], [0, 3], [6, 9], [0, 6], [3, 9], [0, 9], [3, 6], [12, 6], [12, 9], [13, 14]];
// pairs that may not come closer than this: no limb folds through the body
const APART = [[12, 0, .68], [12, 3, .68], [1, 4, .17], [2, 5, .16], [1, 5, .14], [4, 2, .14], [0, 2, .34], [3, 5, .34], [6, 8, .24], [9, 11, .24], [1, 6, .36], [4, 9, .36], [8, 0, .2], [11, 3, .2], [8, 3, .2], [11, 0, .2], [7, 3, .24], [10, 0, .24], [8, 12, .22], [11, 12, .22]];
const H = 1 / 120, G = 9.8;

// where a body can come apart: [bit, joint above the cut, joint at the cut, joint beyond it]
export const CUTS = [[2, 6, 7, 8], [4, 9, 10, 11], [8, 0, 1, 2], [16, 3, 4, 5]];
export class Ragdoll {
  /** x: joint positions in the world, 3 numbers each. vel: starting speed of a joint. len: true lengths, if the pose is a little off */
  constructor(x, vel) {
    this.n = NP; this.cut = 0; this.g = {}; this.rad = [...RAD]; this.mass = [...MASS]; this.x = Float64Array.from(x); this.o = new Float64Array(NP * 3); this.t = 0; this.acc = 0; this.done = false; this.still = 0; this.free = false;
    for (let i = 0; i < NP; i++) for (let k = 0; k < 3; k++) this.o[i * 3 + k] = x[i * 3 + k] - vel(i, k) * H;
    const d = (a, b) => Math.hypot(x[a * 3] - x[b * 3], x[a * 3 + 1] - x[b * 3 + 1], x[a * 3 + 2] - x[b * 3 + 2]); this.len = STICK.map(([a, b]) => d(a, b)); this.stick = STICK.map(([a, b], i) => [a, b, this.len[i]]); this.apart = APART; this.tone = [[0, 2], [3, 5], [6, 8], [9, 11]].map(([a, b]) => [a, b, d(a, b)]); this.trunk = [[6, 1], [9, 4]].map(([a, b]) => [a, b, Math.max(.8, d(a, b))]);
  }
  add(x, y, z, rad, mass, like) { const i = this.n++, j = like * 3, X = new Float64Array(this.n * 3), O = new Float64Array(this.n * 3); X.set(this.x); O.set(this.o); X.set([x, y, z], i * 3); for (let k = 0; k < 3; k++) O[i * 3 + k] = X[i * 3 + k] - (this.x[j + k] - this.o[j + k]); this.x = X; this.o = O; this.rad.push(rad); this.mass.push(mass); this.gy = null; return i; }
  /** part the body at a joint; what is cut off falls by itself. neck, front: two points of the head. d: which way the blow went */
  sever(bits, neck, front, d) {
    this.cut |= bits; const push = (list, f) => { for (const i of list) { const j = i * 3; this.o[j] -= d[0] * f * H; this.o[j + 1] -= (d[1] * f * .4 + 1.7) * H; this.o[j + 2] -= d[2] * f * H; } }, turn = (end, mid) => (p, w) => p.includes(end) ? p.includes(mid) ? p : null : p.includes(mid) ? [p[0] === mid ? w : p[0], p[1] === mid ? w : p[1], ...p.slice(2)] : p;
    if (bits & 1) { const own = p => !(p[0] === 12 || p[1] === 12); this.stick = this.stick.filter(own); this.apart = this.apart.filter(own); const a = this.g.neck = this.add(...neck, .09, 2, 12), b = this.g.front = this.add(...front, .1, 1.5, 12), x = this.x, L = (i, j) => Math.hypot(x[i * 3] - x[j * 3], x[i * 3 + 1] - x[j * 3 + 1], x[i * 3 + 2] - x[j * 3 + 2]); this.stick.push([12, a, L(12, a)], [12, b, L(12, b)], [a, b, L(a, b)]); push([12, b], 2.6); push([a], 1.6); }
    for (const [bit, a, m, e] of CUTS) if (bits & bit) { const w = this.g[bit] = this.add(this.x[m * 3], this.x[m * 3 + 1], this.x[m * 3 + 2], .07, 2, m), f = turn(e, m), go = l => l.map(p => f(p, w)).filter(Boolean); this.stick = go(this.stick); this.apart = go(this.apart); this.tone = go(this.tone); this.trunk = go(this.trunk); push([m, e], 1.8); push([e], 1.2); }
    this.done = false; this.still = 0; this.t = Math.min(this.t, 1.2);
  }
  pull(a, b, L, k, min) {
    const x = this.x, i = a * 3, j = b * 3, dx = x[j] - x[i], dy = x[j + 1] - x[i + 1], dz = x[j + 2] - x[i + 2], d = Math.hypot(dx, dy, dz) || 1e-6; if (min && d >= L) return;
    const MASS = this.mass, w = MASS[a] + MASS[b], f = (d - L) / d * k, fa = f * MASS[b] / w, fb = f * MASS[a] / w; x[i] += dx * fa; x[i + 1] += dy * fa; x[i + 2] += dz * fa; x[j] -= dx * fb; x[j + 1] -= dy * fb; x[j + 2] -= dz * fb;
  }
  /* knees bend forward and elbows back, never the other way */
  hinge(a, m, b, s) {
    const x = this.x, X = [x[0] - x[9], x[1] - x[10], x[2] - x[11]], U = [x[18] + x[27] - x[0] - x[9], x[19] + x[28] - x[1] - x[10], x[20] + x[29] - x[2] - x[11]]; const fx = (X[1] * U[2] - X[2] * U[1]) * s, fy = (X[2] * U[0] - X[0] * U[2]) * s, fz = (X[0] * U[1] - X[1] * U[0]) * s, l = Math.hypot(fx, fy, fz) || 1;
    const c = ((x[m * 3] - (x[a * 3] + x[b * 3]) / 2) * fx + (x[m * 3 + 1] - (x[a * 3 + 1] + x[b * 3 + 1]) / 2) * fy + (x[m * 3 + 2] - (x[a * 3 + 2] + x[b * 3 + 2]) / 2) * fz) / l; if (c > .015) return; const q = (.015 - c) * .5 / l;
    for (const [i, k] of [[m, 1], [a, -.5], [b, -.5]]) { x[i * 3] += fx * q * k; x[i * 3 + 1] += fy * q * k; x[i * 3 + 2] += fz * q * k; }
  }
  sub(nav) {
    const { x, o, n: N, rad: RAD, cut } = this, tone = Math.max(0, 1 - this.t / .4), back = Math.max(0, 1 - this.t / 1.1), held = this.t < .16 && !this.free; let mv = 0;
    for (let i = 0; i < N; i++) for (let k = 0, j = i * 3; k < 3; k++, j++) { const v = (x[j] - o[j]) * .9965; o[j] = x[j]; x[j] += clampV(v) - (k === 1 ? G * H * H : 0); }
    if (held) this.pull(11, 13, .01, .6); // the grip fails a moment after the man does
    for (let n = 0; n < 7; n++) {
      for (const [a, b, L] of this.stick) this.pull(a, b, L, 1); for (const [a, b, L] of this.apart) this.pull(a, b, L, .7, 1); if (tone) for (const [a, b, L] of this.tone) this.pull(a, b, L, tone * .06); if (back) for (const [a, b, L] of this.trunk) this.pull(a, b, L, back * .12, 1); // the back and hips resist folding
      for (const [bit, a, m, b] of CUTS) if (!(cut & bit)) this.hinge(a, m, b, bit > 4 ? 1 : -1);
      for (let i = 0; i < N; i++) { const j = i * 3, y = this.gy[i] + RAD[i]; if (x[j + 1] < y) x[j + 1] = y; }
    }
    for (let i = 0; i < N; i++) { const j = i * 3; if (x[j + 1] < this.gy[i] + RAD[i] + .004) { const f = i > 12 ? .86 : .8; o[j] = x[j] - (x[j] - o[j]) * f; o[j + 2] = x[j + 2] - (x[j + 2] - o[j + 2]) * f; const v = x[j + 1] - o[j + 1]; o[j + 1] = x[j + 1] + (v < 0 ? v * .12 : -v * .5); } mv = Math.max(mv, Math.abs(x[j] - o[j]) + Math.abs(x[j + 1] - o[j + 1]) + Math.abs(x[j + 2] - o[j + 2])); }
    this.t += H; this.still = mv < .16 * H ? this.still + H : 0; if (this.t > 4 || this.still > .3) this.done = true;
  }
  step(dt, nav) {
    if (this.done) return; const { x } = this; this.gy = this.gy || new Float64Array(this.n); const RAD = this.rad;
    for (let i = 0; i < this.n; i++) { const j = i * 3; if (i < 13 || i > 14) { tmp.x = x[j]; tmp.z = x[j + 2]; const h = nav.near ? nav.solidAt(x[j], x[j + 1], x[j + 2]) : null; if (h) { nav.collide(tmp, RAD[i]); this.o[j] = x[j] = tmp.x; this.o[j + 2] = x[j + 2] = tmp.z; } } this.gy[i] = nav.h(x[j], x[j + 2]); }
    this.acc += dt; while (this.acc >= H && !this.done) { this.acc -= H; this.sub(nav); }
  }
  /** a blow to a body that is already falling or down */
  hit(px, py, pz, dx, dy, dz, m) { for (let i = 0; i < this.n; i++) { if (i === 13 || i === 14) continue; const j = i * 3, d = (this.x[j] - px) ** 2 + (this.x[j + 1] - py) ** 2 + (this.x[j + 2] - pz) ** 2, f = m * Math.exp(-d / .12) * H; this.o[j] -= dx * f; this.o[j + 1] -= dy * f; this.o[j + 2] -= dz * f; } this.done = false; this.still = 0; this.t = Math.min(this.t, 2); }
}
const tmp = { x: 0, z: 0 }, clampV = v => v > .12 ? .12 : v < -.12 ? -.12 : v;
