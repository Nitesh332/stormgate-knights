// The soldiers. One detailed armoured body is built in code, then drawn many times.
// Every body is posed on the CPU each frame (two-bone IK) and skinned on the GPU from a bone texture.
import * as T from 'three';
import { GUARD, aimPitch, ease, isStab, jab, jabHand, swingPose } from './swing.js'; import { NP, Ragdoll } from './ragdoll.js';
import { WEAPONS } from './sim.js';
import { clamp, noise } from './maps.js';

export const NB = 20; // bones
const B = { pelvis: 0, chest: 1, head: 2, uaL: 3, faL: 4, haL: 5, uaR: 6, faR: 7, haR: 8, thL: 9, shL: 10, ftL: 11, thR: 12, shR: 13, ftR: 14, itR: 15, itL: 16, skF: 17, skB: 18, nock: 19 };
// joint positions in the bind pose. +Z is forward, +X is the body's left
const J = { pelvis: [0, .97, 0], chest: [0, 1.12, 0], head: [0, 1.53, .005], sh: [.205, 1.425, -.01], el: [.225, 1.135, -.01], wr: [.225, .875, -.01], hip: [.098, .93, 0], kn: [.105, .5, .01], an: [.105, .085, -.015], skF: [0, .98, .09], skB: [0, .98, -.1] };
const LUA = J.sh[1] - J.el[1], LFA = J.el[1] - J.wr[1], LTH = J.hip[1] - J.kn[1], LSH = J.kn[1] - J.an[1];
// variant categories: a vertex belongs to every body (0) or only to those carrying the matching item
const V = { all: 0, helm: 1, right: 2, left: 3, back: 4, tier: 5, hip: 6, dress: 7 };
/* What the player can wear. The place in the list is the costume's number; helm is the helmet that goes with it. */
export const COSTUMES = [
  { id: 'knight', n: 'Knight', d: 'Plain steel in the colours of your side', helm: 1 },
  { id: 'black', n: 'Black Knight', d: 'Black armour, horns and a long cape', helm: 0 },
  { id: 'king', n: 'Golden King', d: 'Gold armour, a crown and a red cape', helm: 1 },
  { id: 'wolf', n: 'North Wolf', d: 'Dark iron and a heavy fur cloak', helm: 3 },
  { id: 'white', n: 'White Guard', d: 'Bright steel, white cloth and a plume', helm: 2 }
];
const WEAR = (...l) => [V.dress, l.reduce((a, k) => a + (1 << k), 0)]; // parts shown with these costumes
export const RIGHT = { none: 0, longsword: 1, sword: 2, mace: 3, spear: 4, crossbow: 5, knife: 6 }, LEFT = { none: 0, shield: 1, bow: 2 };

/* ---------- mesh building ---------- */
class Mesh {
  constructor() { this.p = []; this.n = []; this.uv = []; this.sk = []; this.va = []; this.c = []; this.i = []; }
  get count() { return this.p.length / 3; }
}
class Builder {
  constructor(q) { this.q = q; this.m = { steel: new Mesh(), mail: new Mesh(), cloth: new Mesh(), leather: new Mesh(), wood: new Mesh(), skin: new Mesh() }; this.var = [0, 0]; this.uvs = 3; }
  seg(n) { return Math.max(5, Math.round(n * this.q)); }
  /* Loft a tube through rings {y,rx,rz,cx,cz,b0,b1,w,pw,c}. a0..a1 limits the sweep, so plates can wrap only part of a limb. */
  loft(mat, rings, o = {}) {
    const m = this.m[mat], n = this.seg(o.n || 20), a0 = o.a0 ?? 0, a1 = o.a1 ?? Math.PI * 2, full = Math.abs(a1 - a0 - Math.PI * 2) < 1e-4, us = o.uv || this.uvs, base = m.count, P = [], sub = this.q < .6 && rings.length > 6 ? rings.filter((_, k) => k % 2 === 0 || k === rings.length - 1) : rings;
    let v = 0; const per = Math.max(...sub.map(r => (r.rx + r.rz) / 2)) * (a1 - a0);
    sub.forEach((r, k) => {
      if (k) v += Math.hypot(r.y - sub[k - 1].y, r.rx - sub[k - 1].rx, (r.cz || 0) - (sub[k - 1].cz || 0)); const e = 2 / (r.pw || o.pw || 2);
      for (let i = 0; i <= n; i++) {
        const a = a0 + (a1 - a0) * i / n, s = Math.sin(a), c = Math.cos(a); let x = Math.sign(s) * Math.abs(s) ** e * r.rx, z = Math.sign(c) * Math.abs(c) ** e * r.rz;
        if (r.ridge) z += r.ridge * Math.max(0, 1 - Math.abs(s) * 2.6) * (c > 0 ? 1 : -.2); if (r.f) { const f = r.f(a); x *= f; z *= f; }
        let q = [(r.cx || 0) + x, r.y, (r.cz || 0) + z]; if (o.t) q = o.t(q); P.push(q); m.p.push(...q); m.n.push(0, 0, 0); m.uv.push((i / n) * per * us + (o.u || 0), v * us); m.sk.push(r.b0 ?? o.b ?? 0, r.b1 ?? r.b0 ?? o.b ?? 0, r.w || 0); m.va.push(...this.var);
        const k2 = r.c ?? 1; m.c.push(k2, o.emb && c > 0 ? 1 : 0, o.trim && (k === 0 || k === sub.length - 1) ? 1 : 0);
      }
    });
    const W = n + 1; for (let k = 0; k < sub.length - 1; k++) for (let i = 0; i < n; i++) { const a = base + k * W + i, b = a + 1, c = a + W, d = c + 1; const up = sub[k + 1].y > sub[k].y || (sub[k + 1].y === sub[k].y && sub[k + 1].rx < sub[k].rx); if (up !== !!o.flip) m.i.push(a, b, c, b, d, c); else m.i.push(a, c, b, b, c, d); }
    this.norm(m, base, full ? W : 0, sub.length); return this;
  }
  norm(m, base, wrap, rows) { // smooth normals for the vertices added since base
    const from = m.lastI || 0, p = m.p, n = m.n; for (let k = from; k < m.i.length; k += 3) { const [a, b, c] = [m.i[k] * 3, m.i[k + 1] * 3, m.i[k + 2] * 3], ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (const q of [a, b, c]) { n[q] += x; n[q + 1] += y; n[q + 2] += z; } }
    if (wrap) for (let r = 0; r < rows; r++) { const a = (base + r * wrap) * 3, b = a + (wrap - 1) * 3; for (let k = 0; k < 3; k++) { const s = n[a + k] + n[b + k]; n[a + k] = n[b + k] = s; } }
    for (let k = base * 3; k < n.length; k += 3) { const l = Math.hypot(n[k], n[k + 1], n[k + 2]) || 1; n[k] /= l; n[k + 1] /= l; n[k + 2] /= l; } m.lastI = m.i.length;
  }
  /* add a ready three.js geometry, moved by matrix */
  geo(mat, g, mx, b, o = {}) {
    const m = this.m[mat], base = m.count; g = g.index ? g : g; if (mx) g.applyMatrix4(mx); const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv, s = o.uv || 1;
    for (let i = 0; i < p.count; i++) { m.p.push(p.getX(i), p.getY(i), p.getZ(i)); m.n.push(n.getX(i), n.getY(i), n.getZ(i)); m.uv.push(u.getX(i) * s, u.getY(i) * s); m.sk.push(b, b, 0); m.va.push(...this.var); m.c.push(o.c ?? 1, o.emb ? 1 : 0, o.trim ? 1 : 0); }
    if (g.index) for (let i = 0; i < g.index.count; i++) m.i.push(base + g.index.getX(i)); else for (let i = 0; i < p.count; i++) m.i.push(base + i); m.lastI = m.i.length; return this;
  }
  box(mat, w, h, d, x, y, z, b, o = {}) { const g = new T.BoxGeometry(w, h, d); const M = new T.Matrix4().makeRotationFromEuler(new T.Euler(o.rx || 0, o.ry || 0, o.rz || 0)).setPosition(x, y, z); return this.geo(mat, g, M, b, { uv: .3, ...o }); }
  ball(mat, r, x, y, z, b, o = {}) { const g = new T.SphereGeometry(r, this.seg(o.n || 14), this.seg(o.m || 10), 0, Math.PI * 2, o.t0 || 0, o.t1 ?? Math.PI); const M = new T.Matrix4().makeRotationFromEuler(new T.Euler(o.rx || 0, o.ry || 0, o.rz || 0)).scale(new T.Vector3(o.sx || 1, o.sy || 1, o.sz || 1)).setPosition(x, y, z); return this.geo(mat, g, M, b, { uv: .6, ...o }); }
  cyl(mat, r0, r1, h, x, y, z, b, o = {}) { const g = new T.CylinderGeometry(r1, r0, h, this.seg(o.n || 12), 1); const M = new T.Matrix4().makeRotationFromEuler(new T.Euler(o.rx || 0, o.ry || 0, o.rz || 0)).setPosition(x, y, z); return this.geo(mat, g, M, b, { uv: .5, ...o }); }
}

/* A human head. The shape is a sphere pushed into brow, nose, lips, cheeks and chin; its colours are painted by the skin shader from the same heights (EYE) */
export const EYE = 1.645;
const bump = (v, m, w) => Math.exp(-(((v - m) / w) ** 2)), sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function headAt(a, ph) { // a: angle from the front, ph: 0 crown .. PI chin
  const c = Math.cos(ph), y = .013 + .117 * c, s = Math.sin(ph) ** (y < 0 ? .6 : .82), jaw = 1 - .27 * sm(-.025, -.1, y), ca = Math.cos(a), sa = Math.sin(a); let x = .0765 * s * jaw * Math.sign(sa) * Math.abs(sa) ** .92, z = (ca > 0 ? .087 : .1) * s * (ca > 0 ? 1 - .02 * sm(-.03, -.1, y) : 1 - .3 * sm(-.01, -.1, y)) * Math.sign(ca) * Math.abs(ca) ** .86;
  if (ca > 0) { const m = Math.abs(x), nose = y > -.034 ? sm(.045, -.03, y) : sm(-.045, -.034, y);
    z += .032 * bump(x, 0, .0066 + .0055 * nose) * nose + .008 * bump(m, .0115, .006) * bump(y, -.034, .007) - .0125 * bump(m, .031, .0155) * bump(y, .001, .0125) - .003 * bump(m, .012, .006) * bump(y, .012, .012) + .0065 * bump(m, .027, .021) * bump(y, .021, .0075) + .0055 * bump(m, .046, .016) * bump(y, -.022, .014) + .0062 * bump(x, 0, .019) * (bump(y, -.0525, .0042) + 1.1 * bump(y, -.0615, .0048)) - .003 * bump(x, 0, .022) * bump(y, -.057, .0022) - .003 * bump(x, 0, .02) * bump(y, -.071, .005) + .009 * bump(x, 0, .02) * bump(y, -.088, .012) - .0035 * bump(m, .036, .012) * bump(y, -.05, .014); }
  return [x, y, z]; }
function face(b, bare) {
  const hd = B.head, nu = Math.max(8, Math.round(46 * b.q)), nv = Math.max(8, Math.round(48 * b.q)), grid = f => { const P = [], U = [], I = [], W = nu + 1; for (let j = 0; j <= nv; j++) { let t = j / nv; const ph = Math.PI * (t + .055 * Math.sin(t * Math.PI * 2) * -1); for (let i = 0; i <= nu; i++) { const u = i / nu * 2 - 1, a = Math.PI * Math.sign(u) * Math.abs(u) ** 1.55; const [x, y, z] = f(a, ph); P.push(x, y + EYE, z); U.push(i / nu, j / nv); if (i < nu && j < nv) { const k = j * W + i; I.push(k, k + W, k + 1, k + 1, k + W, k + W + 1); } } } const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(U, 2)); g.setIndex(I); g.computeVertexNormals(); return g; };
  // c: which paint the shader uses. 1 skin, 2 eyeball, 3 hair
  b.geo('skin', grid(headAt), null, hd, { c: 1 }); b.loft('skin', [{ y: 1.47, rx: .056, rz: .06, cz: -.012 }, { y: 1.52, rx: .054, rz: .058, cz: -.012 }, { y: 1.585, rx: .055, rz: .062, cz: -.018 }], { n: 16, b: hd });
  if (b.q > .4) for (const s of [-1, 1]) { b.ball('skin', .0142, s * .031, EYE + .001, .0645, hd, { c: 2, n: 18, m: 16 }); b.ball('skin', .0155, s * .031, EYE + .0012, .064, hd, { n: 18, m: 10, t1: Math.PI * .41, rx: .2 }).ball('skin', .0153, s * .031, EYE + .0008, .0637, hd, { n: 18, m: 10, t0: Math.PI * .715, t1: Math.PI * .285, rx: .06 });
    b.ball('skin', .021, s * .0765, EYE - .008, -.006, hd, { sx: .36, sy: 1.35, sz: .8, ry: s * -.35 }).ball('skin', .012, s * .082, EYE - .01, -.003, hd, { sx: .3, sy: 1.4, sz: .7, c: .55 }); }
  if (bare) b.geo('skin', grid((a, ph) => { const p = headAt(a, ph), A = Math.abs(a), line = A < .9 ? lerp(.083, .062, sm(.25, .9, A)) : A < 1.75 ? lerp(.062, .004, sm(.95, 1.4, A)) : lerp(.004, -.07, sm(1.75, 2.3, A)), m = sm(-.006, .012, p[1] - line), l = Math.hypot(...p) || 1, k = 1 + (m * (.0125 + .004 * Math.sin(a * 7 + ph * 5) + .003 * Math.sin(a * 17 - ph * 9)) - (1 - m) * .012) / l; return p.map(v => v * k); }), null, hd, { c: 3 });
}

function buildBody(q, wear) {
  const b = new Builder(q), R = (y, rx, rz, o = {}) => ({ y, rx, rz, ...o });
  /* torso: mail shirt under a cloth surcoat, breastplate on top for the heavily armoured */
  const ch = B.chest, pe = B.pelvis;
  b.uvs = 9;
  b.loft('mail', [R(.8, .185, .15, { b0: pe }), R(.9, .178, .14, { b0: pe }), R(1.0, .163, .125, { b0: pe }), R(1.08, .16, .12, { b0: pe, b1: ch, w: .5 }), R(1.2, .172, .125, { b0: ch }), R(1.32, .19, .13, { b0: ch }), R(1.41, .185, .115, { b0: ch }), R(1.47, .13, .09, { b0: ch }), R(1.5, .085, .08, { b0: ch })], { n: 26, pw: 2.3 });
  b.uvs = 2.2; // surcoat, with the emblem on the chest
  b.loft('cloth', [R(.99, .178, .142, { b0: pe, c: .8 }), R(1.06, .172, .138, { b0: pe, b1: ch, w: .5, c: .8 }), R(1.14, .178, .142, { b0: ch }), R(1.24, .19, .15, { b0: ch }), R(1.34, .197, .15, { b0: ch }), R(1.42, .18, .13, { b0: ch }), R(1.475, .12, .098, { b0: ch, c: .75 })], { n: 30, pw: 2.4, emb: 1 });
  // skirt panels, split at the sides so the legs can move
  for (const [s, bo] of [[0, B.skF], [Math.PI, B.skB]]) {
    const fold = k => a => 1 + (Math.sin(a * 11 + 1) * .05 + Math.sin(a * 17 + 2) * .026) * k; const L = s ? .52 : .56;
    b.loft('cloth', [0, 1, 2, 3, 4, 5].map(k => { const t = k / 5; return R(1.0 - t * (1 - L), .182 + t * .075, .146 + t * .07, { b0: pe, b1: bo, w: Math.min(1, t * 1.6), f: fold(t * 1.6), c: .7 + .3 * t }); }), { n: 44, a0: s - 1.32, a1: s + 1.32, pw: 2.3, trim: 1 });
    b.loft('cloth', [0, 1, 2, 3, 4, 5].map(k => { const t = k / 5; return R(1.0 - t * (1 - L), .177 + t * .075, .141 + t * .07, { b0: pe, b1: bo, w: Math.min(1, t * 1.6), f: fold(t * 1.6), c: .4 }); }), { n: 30, a0: s - 1.32, a1: s + 1.32, pw: 2.3, flip: 1 });
  }
  // belt, buckle, pouch
  b.uvs = 4; b.loft('leather', [R(.985, .183, .147, { b0: pe }), R(.988, .19, .154, { b0: pe }), R(1.03, .189, .153, { b0: pe }), R(1.033, .181, .145, { b0: pe })], { n: 28, pw: 2.4 });
  b.box('steel', .052, .056, .012, .0, 1.009, .158, pe).box('leather', .012, .2, .006, .03, .93, .162, pe).box('leather', .075, .085, .045, -.17, .95, -.06, pe, { ry: .9 });
  /* plate cuirass (tier 1) */
  b.var = [V.tier, 1]; b.uvs = 1.6;
  b.loft('steel', [R(1.045, .176, .142, { b0: pe, b1: ch, w: .6, ridge: .004 }), R(1.05, .184, .152, { b0: pe, b1: ch, w: .6, ridge: .006 }), R(1.12, .184, .158, { b0: ch, ridge: .012 }), R(1.2, .195, .172, { b0: ch, ridge: .018 }), R(1.28, .204, .178, { b0: ch, ridge: .018 }), R(1.36, .198, .164, { b0: ch, ridge: .012 }), R(1.42, .168, .138, { b0: ch, ridge: .004 }), R(1.445, .14, .12, { b0: ch }), R(1.447, .134, .112, { b0: ch })], { n: 34, a0: -1.45, a1: 1.45, pw: 2.35 });
  b.loft('steel', [R(1.05, .182, .15, { b0: pe, b1: ch, w: .6 }), R(1.2, .193, .152, { b0: ch }), R(1.34, .2, .152, { b0: ch }), R(1.44, .15, .125, { b0: ch }), R(1.46, .14, .11, { b0: ch })], { n: 24, a0: Math.PI - 1.62, a1: Math.PI + 1.62, pw: 2.4 });
  for (let k = 0; k < 3; k++) { const y = 1.05 - k * .042, w = .188 + k * .011; b.loft('steel', [R(y - .05, w + .012, .16 + k * .011, { b0: pe }), R(y - .046, w + .014, .163 + k * .011, { b0: pe }), R(y, w, .152 + k * .01, { b0: pe })], { n: 26, a0: -1.35, a1: 1.35, pw: 2.4 }); }
  for (const s of [-1, 1]) for (const y of [1.17, 1.3]) b.box('leather', .012, .026, .11, s * .19, y, 0, ch);
  b.var = [0, 0];
  /* gorget and mail collar */
  b.uvs = 9; b.loft('mail', [R(1.43, .172, .13, { b0: ch, c: .85 }), R(1.475, .135, .115, { b0: ch }), R(1.515, .092, .1, { b0: ch, b1: B.head, w: .4 }), R(1.548, .08, .09, { b0: B.head })], { n: 24 });
  /* arms */
  for (const s of [-1, 1]) {
    const L = s > 0, ua = L ? B.uaL : B.uaR, fa = L ? B.faL : B.faR, ha = L ? B.haL : B.haR, sx = s * J.sh[0], ex = s * J.el[0], wx = s * J.wr[0], z = -.01;
    b.uvs = 9;
    b.loft('mail', [R(1.0, .046, .048, { cx: ex, cz: z, b0: fa }), R(1.08, .051, .053, { cx: ex, cz: z, b0: fa }), R(1.135, .053, .057, { cx: ex, cz: z - .004, b0: ua, b1: fa, w: .5 }), R(1.19, .056, .058, { cx: ex, cz: z, b0: ua }), R(1.3, .063, .066, { cx: sx + s * .01, cz: z, b0: ua }), R(1.39, .069, .073, { cx: sx, cz: z, b0: ua, b1: ch, w: .25 }), R(1.45, .058, .068, { cx: sx - s * .025, cz: z, b0: ch, b1: ua, w: .5 }), R(1.475, .03, .045, { cx: sx - s * .055, cz: z, b0: ch })], { n: 18 });
    b.uvs = 2.2; b.loft('cloth', [R(1.225, .074, .078, { cx: sx + s * .012, cz: z, b0: ua, c: .8 }), R(1.3, .075, .079, { cx: sx + s * .008, cz: z, b0: ua }), R(1.4, .078, .082, { cx: sx, cz: z, b0: ua, b1: ch, w: .3 }), R(1.462, .058, .07, { cx: sx - s * .03, cz: z, b0: ch, b1: ua, w: .4 })], { n: 16, trim: 1 });
    b.uvs = 2;
    // forearm guard, all tiers
    b.loft('steel', [R(.885, .038, .037, { cx: wx, cz: z, b0: fa }), R(.888, .043, .042, { cx: wx, cz: z, b0: fa }), R(.95, .046, .047, { cx: wx, cz: z, b0: fa }), R(1.04, .054, .056, { cx: ex, cz: z, b0: fa }), R(1.085, .057, .059, { cx: ex, cz: z, b0: fa }), R(1.088, .052, .054, { cx: ex, cz: z, b0: fa })], { n: 18 });
    for (const y of [.925, 1.05]) b.loft('leather', [R(y - .011, .0535 + (y - .9) * .05, .053 + (y - .9) * .06, { cx: wx, cz: z, b0: fa }), R(y + .011, .0535 + (y - .9) * .05, .053 + (y - .9) * .06, { cx: wx, cz: z, b0: fa })], { n: 14, uv: 6 });
    // gauntlet: hand closed round a grip that runs front to back
    b.loft('steel', [R(.845, .036, .05, { cx: wx, cz: z, b0: ha }), R(.875, .041, .046, { cx: wx, cz: z, b0: ha }), R(.915, .05, .054, { cx: wx, cz: z, b0: ha, b1: fa, w: .4 }), R(.918, .046, .05, { cx: wx, cz: z, b0: ha, b1: fa, w: .4 })], { n: 16 });
    b.ball('leather', .036, wx, .842, z, ha, { sx: .75, sz: 1.28, sy: 1.1 });
    for (let f = 0; f < 4; f++) { const fz = z + .036 - f * .0235, l = f === 0 || f === 3 ? .9 : 1; b.box('steel', .017, .034 * l, .0205, wx + s * .018, .812, fz, ha, { rz: s * .15 }).box('steel', .031 * l, .016, .02, wx + s * .003, .789, fz, ha, { rz: -s * .12 }).box('leather', .015, .03, .019, wx - s * .021, .802, fz, ha, { rz: s * .1 }); }
    b.box('leather', .018, .042, .02, wx - s * .03, .834, z + .034, ha, { rx: .5, rz: s * .35 });
    // shoulder and elbow plates (tier 1)
    b.var = [V.tier, 1];
    for (let k = 0; k < 4; k++) { const y = 1.432 - k * .043, r = .083 + (k === 0 ? 0 : .004) - k * .0025; b.loft('steel', [R(y - .045, r + .007, r + .01, { cx: sx + s * (.012 + k * .003), cz: z, b0: ua, b1: ch, w: k === 0 ? .35 : 0 }), R(y - .041, r + .009, r + .012, { cx: sx + s * (.012 + k * .003), cz: z, b0: ua, b1: ch, w: k === 0 ? .35 : 0 }), R(y, r, r + .004, { cx: sx + s * .004, cz: z, b0: ua, b1: ch, w: k === 0 ? .35 : 0 }), ...(k === 0 ? [R(y + .03, r * .72, r * .8, { cx: sx - s * .012, cz: z, b0: ua, b1: ch, w: .4 }), R(y + .05, r * .3, r * .4, { cx: sx - s * .03, cz: z, b0: ua, b1: ch, w: .4 })] : [])], { n: 20, a0: s * Math.PI / 2 - 1.75, a1: s * Math.PI / 2 + 1.75 }); }
    b.loft('steel', [R(1.09, .054, .056, { cx: ex, cz: z, b0: fa }), R(1.115, .062, .066, { cx: ex, cz: z - .004, b0: ua, b1: fa, w: .6 }), R(1.135, .067, .073, { cx: ex, cz: z - .008, b0: ua, b1: fa, w: .5 }), R(1.155, .062, .066, { cx: ex, cz: z - .004, b0: ua, b1: fa, w: .4 }), R(1.185, .058, .06, { cx: ex, cz: z, b0: ua })], { n: 18 });
    b.cyl('steel', .036, .012, .014, ex + s * .068, 1.135, z, ua, { rz: -s * Math.PI / 2, n: 14 });
    b.var = [0, 0];
    /* legs */
    const th = L ? B.thL : B.thR, sh = L ? B.shL : B.shR, ft = L ? B.ftL : B.ftR, hx = s * J.hip[0], kx = s * J.kn[0], ax = s * J.an[0];
    b.uvs = 2.6;
    b.loft('cloth', [R(.44, .055, .06, { cx: kx, cz: 0, b0: sh, c: .42 }), R(.5, .061, .066, { cx: kx, cz: .006, b0: th, b1: sh, w: .5, c: .42 }), R(.58, .066, .071, { cx: kx, cz: .004, b0: th, c: .45 }), R(.72, .079, .085, { cx: hx, cz: 0, b0: th, c: .45 }), R(.85, .09, .097, { cx: hx, cz: -.003, b0: th, c: .4 }), R(.95, .092, .1, { cx: hx * .95, cz: -.005, b0: th, b1: pe, w: .5, c: .35 })], { n: 18 });
    // leather boot
    b.uvs = 3;
    b.loft('leather', [R(.075, .04, .052, { cx: ax, cz: -.012, b0: ft, b1: sh, w: .5 }), R(.13, .042, .05, { cx: ax, cz: -.012, b0: sh }), R(.2, .047, .053, { cx: ax, cz: -.014, b0: sh }), R(.31, .057, .064, { cx: kx, cz: -.016, b0: sh }), R(.39, .058, .063, { cx: kx, cz: -.008, b0: sh }), R(.43, .06, .064, { cx: kx, cz: -.002, b0: sh }), R(.433, .054, .058, { cx: kx, cz: -.002, b0: sh })], { n: 18 });
    const foot = (mat, g, y0) => b.loft(mat, [[-.085, .024, .03, .036], [-.075, .036, .052, .046], [-.02, .042, .078, .052], [.05, .046, .068, .044], [.11, .049, .05, .034], [.16, .043, .038, .028], [.19, .026, .028, .022], [.2, .008, .018, .016]].map(([zz, w, hh]) => R(zz, w + g, hh / 1 + g, {})), { n: 14, b: ft, pw: 2.4, t: p => [ax + p[0], Math.max(y0, p[2] * .98 + .022), p[1]], flip: 0 });
    foot('leather', 0, .004);
    b.var = [V.tier, 1]; b.uvs = 2;
    // greave, knee cop with fan, thigh plate, foot lames
    b.loft('steel', [R(.1, .044, .056, { cx: ax, cz: -.01, b0: sh }), R(.104, .05, .062, { cx: ax, cz: -.01, b0: sh }), R(.18, .052, .06, { cx: ax, cz: -.012, b0: sh, ridge: .005 }), R(.3, .064, .071, { cx: kx, cz: -.014, b0: sh, ridge: .008 }), R(.4, .064, .07, { cx: kx, cz: -.004, b0: sh, ridge: .006 }), R(.445, .066, .072, { cx: kx, cz: .004, b0: sh }), R(.448, .06, .066, { cx: kx, cz: .004, b0: sh })], { n: 22 });
    b.loft('steel', [R(.428, .067, .074, { cx: kx, cz: .006, b0: sh }), R(.462, .073, .085, { cx: kx, cz: .01, b0: th, b1: sh, w: .6 }), R(.5, .076, .094, { cx: kx, cz: .014, b0: th, b1: sh, w: .5, ridge: .008 }), R(.538, .073, .086, { cx: kx, cz: .01, b0: th, b1: sh, w: .4 }), R(.575, .072, .078, { cx: kx, cz: .006, b0: th })], { n: 22, a0: -1.7, a1: 1.7 });
    b.ball('steel', .04, kx + s * .072, .5, .0, th, { sx: .3, sz: 1.15 });
    b.loft('steel', [R(.555, .073, .08, { cx: kx, cz: .004, b0: th }), R(.56, .077, .084, { cx: kx, cz: .004, b0: th }), R(.68, .084, .092, { cx: hx, cz: .003, b0: th, ridge: .005 }), R(.79, .093, .101, { cx: hx, cz: 0, b0: th, ridge: .004 }), R(.835, .097, .105, { cx: hx, cz: 0, b0: th }), R(.838, .09, .098, { cx: hx, cz: 0, b0: th })], { n: 22, a0: -1.9, a1: 1.9 });
    foot('steel', .006, .012);
    for (let k = 0; k < 4; k++) b.cyl('steel', .053 - k * .001, .05 - k * .002, .034, ax, .046 - k * .009, .03 + k * .036, ft, { rx: Math.PI / 2 - .16, n: 14 });
    b.var = [0, 0];
  }
  /* helmets */
  const hd = B.head, dark = { c: .02 }, slit = (y, h, rx, rz, cz, ridge, pw) => { for (const s of [-1, 1]) b.loft('leather', [y - h, y + h].map(q => R(q, rx, rz, { cz, ridge, c: .02 })), { n: 18, b: hd, pw, a0: s > 0 ? .13 : -.8, a1: s > 0 ? .8 : -.13 }); }; // eye slits that follow the helmet
  b.uvs = 1.6; b.var = [V.helm, 0]; // great helm
  b.loft('steel', [R(1.475, .098, .122, { ridge: .012 }), R(1.479, .104, .128, { ridge: .014 }), R(1.53, .106, .13, { ridge: .014 }), R(1.62, .106, .128, { ridge: .012 }), R(1.645, .109, .132, { ridge: .01 }), R(1.665, .109, .131, { ridge: .008 }), R(1.67, .105, .126, { ridge: .008 }), R(1.74, .098, .116, { ridge: .004 }), R(1.785, .08, .094), R(1.81, .045, .055), R(1.817, .002, .002)], { n: 30, b: hd, pw: 2.3 });
  b.box('steel', .016, .2, .012, 0, 1.585, .143, hd).loft('steel', [R(1.645, .109, .132), R(1.6455, .113, .137), R(1.6645, .113, .137), R(1.665, .109, .131)], { n: 24, b: hd, pw: 2.3, a0: -1.1, a1: 1.1 });
  for (const s of [-1, 1]) { for (let i = 0; i < 9; i++) b.cyl('leather', .0042, .0042, .012, s * (.028 + (i % 3) * .018), 1.505 + (i / 3 | 0) * .024, .13 - (i % 3) * .009, hd, { rx: Math.PI / 2, n: 6, ...dark }); }
  slit(1.634, .005, .1105, .1335, 0, .011, 2.3);
  b.var = [V.helm, 1]; // bascinet with a pointed visor
  b.loft('steel', [R(1.49, .098, .112, { cz: -.008 }), R(1.494, .104, .118, { cz: -.008 }), R(1.58, .106, .122, { cz: -.008 }), R(1.68, .104, .122, { cz: -.008 }), R(1.75, .088, .104, { cz: -.014 }), R(1.8, .056, .068, { cz: -.024 }), R(1.835, .018, .024, { cz: -.034 }), R(1.842, .002, .002, { cz: -.036 })], { n: 30, b: hd });
  b.loft('steel', [R(1.5, .07, .11, { cz: .01 }), R(1.505, .08, .125, { cz: .01, ridge: .012 }), R(1.54, .1, .15, { cz: .01, ridge: .045 }), R(1.575, .108, .152, { cz: .008, ridge: .066 }), R(1.605, .111, .142, { cz: .004, ridge: .04 }), R(1.625, .112, .134, { cz: 0, ridge: .012 }), R(1.648, .112, .133, { cz: 0, ridge: .006 }), R(1.69, .109, .127, { cz: -.004 }), R(1.695, .104, .121, { cz: -.004 })], { n: 34, a0: -1.45, a1: 1.45, b: hd });
  for (const s of [-1, 1]) { b.cyl('steel', .015, .012, .014, s * .11, 1.655, .012, hd, { rz: Math.PI / 2, n: 12 }); for (let i = 0; i < 10; i++) b.cyl('leather', .0036, .0036, .014, s * (.034 + (i % 5) * .009), 1.545 + (i / 5 | 0) * .018, .176 - (i % 5) * .0105, hd, { rx: Math.PI / 2, n: 6, ...dark }); }
  slit(1.637, .0045, .1135, .1355, 0, .01, 2);
  b.var = [V.helm, 2]; // sallet with a tail and bevor
  b.loft('steel', [R(1.565, .118, .16, { cz: -.03 }), R(1.57, .122, .164, { cz: -.03 }), R(1.61, .112, .142, { cz: -.014 }), R(1.66, .108, .131, { cz: -.004, ridge: .006 }), R(1.73, .094, .115, { cz: -.006, ridge: .008 }), R(1.785, .066, .083, { cz: -.008, ridge: .006 }), R(1.812, .03, .04, { cz: -.01 }), R(1.819, .002, .002, { cz: -.01 })], { n: 30, b: hd });
  b.loft('steel', [R(1.44, .1, .125, { b0: ch, b1: hd, w: .5 }), R(1.445, .108, .134, { b0: ch, b1: hd, w: .5 }), R(1.52, .094, .128, { ridge: .014 }), R(1.585, .098, .128, { ridge: .012 }), R(1.605, .1, .126, { ridge: .008 }), R(1.608, .094, .12)], { n: 26, a0: -1.6, a1: 1.6, b: hd });
  slit(1.628, .006, .1125, .1405, -.0105, .003, 2);
  b.loft('leather', [R(1.54, .09, .116, dark), R(1.64, .09, .116, dark)], { n: 18, b: hd });
  b.var = [V.helm, 3]; // kettle hat over a mail coif
  const up = p => [p[0], p[1] + .024, p[2]];
  b.loft('steel', [R(1.645, .168, .186), R(1.649, .171, .189), R(1.672, .13, .146), R(1.684, .107, .124), R(1.74, .098, .114, { ridge: .003 }), R(1.79, .07, .083), R(1.813, .03, .036), R(1.818, .002, .002)], { n: 32, b: hd, t: up });
  b.loft('steel', [R(1.645, .168, .186), R(1.668, .11, .126)], { n: 32, b: hd, flip: 1, t: up });
  b.uvs = 9; b.loft('mail', [R(1.5, .098, .108, { b0: hd }), R(1.56, .09, .112), R(1.62, .091, .113), R(1.7, .09, .112)], { n: 24, b: hd, a0: .82, a1: Math.PI * 2 - .82 }); b.uvs = 3; b.loft('leather', [R(1.55, .082, .1), R(1.62, .084, .099), R(1.68, .085, .1)], { n: 10, b: hd, a0: .74, a1: .9 }); b.loft('leather', [R(1.55, .082, .1), R(1.62, .084, .099), R(1.68, .085, .1)], { n: 10, b: hd, a0: -.9, a1: -.74 });
  face(b, false); b.var = [V.helm, 4]; face(b, true); // bare-headed, for those who stand before the court
  b.var = [0, 0];

  /* ---------- items. Right-hand items: grip at the origin, blade along +Y, edge along Z ---------- */
  const blade = (bn, y0, len, w, th) => { // diamond section with a fuller
    const g = new T.BufferGeometry(), P = [], I = [], N = 14; for (let k = 0; k <= N; k++) { const t = k / N, tip = t > .86 ? 1 - (t - .86) / .14 : 1, ww = w * (1 - t * .32) * Math.max(.02, Math.sqrt(tip)), tt = th * (1 - t * .45) * Math.max(.15, tip), y = y0 + len * t, f = t < .62 ? .42 : 1; const q = [[0, ww], [tt, ww * .38], [tt * f, 0], [tt, -ww * .38], [0, -ww], [-tt, -ww * .38], [-tt * f, 0], [-tt, ww * .38]]; for (const [x, z] of q) P.push(x, y, z); }
    for (let k = 0; k < N; k++) for (let i = 0; i < 8; i++) { const a = k * 8 + i, c = k * 8 + (i + 1) % 8; I.push(a, a + 8, c, c, a + 8, c + 8); } g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setIndex(I); const f = g.toNonIndexed(); f.computeVertexNormals(); const p = f.attributes.position, uv = []; for (let i = 0; i < p.count; i++) uv.push(p.getZ(i) * 3, p.getY(i) * 1.2); f.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); b.geo('steel', f, null, bn, { c: 1.25 });
  };
  const it = B.itR;
  const longsword = (bn) => { blade(bn, .06, .98, .026, .0048); b.box('steel', .02, .02, .25, 0, .05, 0, bn).ball('steel', .014, 0, .05, .126, bn).ball('steel', .014, 0, .05, -.126, bn).cyl('leather', .0135, .016, .25, 0, -.085, 0, bn, { uv: 2 }).cyl('steel', .028, .028, .026, 0, -.228, 0, bn, { rz: Math.PI / 2, n: 18 }).cyl('steel', .017, .017, .034, 0, -.228, 0, bn, { rz: Math.PI / 2, n: 14 }); };
  const sword = (bn) => { blade(bn, .055, .76, .027, .0045); b.box('steel', .02, .018, .19, 0, .048, 0, bn).ball('steel', .012, 0, .05, .096, bn).ball('steel', .012, 0, .05, -.096, bn).cyl('leather', .0135, .015, .1, 0, -.008, 0, bn, { uv: 2 }).cyl('steel', .025, .025, .024, 0, -.08, 0, bn, { rz: Math.PI / 2, n: 18 }); };
  const mace = (bn) => { b.cyl('wood', .015, .0135, .52, 0, .17, 0, bn, { uv: 1 }).cyl('leather', .0175, .0175, .15, 0, 0, 0, bn, { uv: 2 }).cyl('steel', .02, .02, .02, 0, -.09, 0, bn).cyl('steel', .021, .021, .17, 0, .47, 0, bn).cyl('steel', .012, .002, .05, 0, .578, 0, bn).cyl('steel', .024, .024, .014, 0, .37, 0, bn); for (let k = 0; k < 7; k++) { const a = k / 7 * Math.PI * 2, sh = new T.Shape(); sh.moveTo(.012, -.07); sh.lineTo(.045, -.04); sh.lineTo(.07, .004); sh.lineTo(.047, .045); sh.lineTo(.012, .07); const g = new T.ExtrudeGeometry(sh, { depth: .006, bevelEnabled: true, bevelSize: .002, bevelThickness: .002, bevelSegments: 1 }); g.translate(0, 0, -.003); b.geo('steel', g, new T.Matrix4().makeRotationY(a).setPosition(0, .475, 0), bn, { uv: 1.5 }); } };
  const spear = (bn) => { b.cyl('wood', .0165, .014, 2.35, 0, .42, 0, bn, { uv: 1, n: 10 }).cyl('steel', .013, .018, .16, 0, 1.6, 0, bn).cyl('steel', .003, .017, .1, 0, -.79, 0, bn).box('steel', .012, .014, .12, 0, 1.68, 0, bn); blade(bn, 1.66, .32, .036, .008); };
  const crossbow = (bn) => { b.box('wood', .04, .72, .05, 0, .2, .02, bn, { uv: 1 }).box('wood', .034, .2, .075, 0, -.16, .0, bn, { uv: 1 }).box('steel', .05, .03, .06, 0, .54, .02, bn).cyl('steel', .012, .012, .05, 0, .1, .05, bn, { rz: Math.PI / 2 }).box('steel', .008, .09, .012, 0, .04, -.035, bn, { rx: .4 }); for (const s of [-1, 1]) { for (let k = 0; k < 5; k++) b.box('steel', .078, .022 - k * .0025, .034 - k * .004, s * (.036 + k * .068), .55 - k * k * .0085, .02, bn, { rz: -s * (.05 + k * .11) }); b.cyl('leather', .0022, .0022, .42, s * .17, .275, .048, bn, { rz: s * .93, n: 5 }); } b.cyl('wood', .005, .005, .4, 0, .36, .054, bn, { n: 6 }).cyl('steel', .008, .001, .05, 0, .585, .054, bn, { n: 6 }); };
  const items = [[RIGHT.longsword, longsword], [RIGHT.sword, sword], [RIGHT.mace, mace], [RIGHT.spear, spear], [RIGHT.crossbow, crossbow]];
  for (const [id, f] of items) { b.var = [V.right, id]; f(it); }
  b.var = [V.right, RIGHT.knife]; blade(it, .03, .17, .014, .003); b.box('leather', .014, .09, .02, 0, -.015, 0, it);
  /* shield: curved heater with the emblem. Lies in local XY, facing +Z */
  const shield = (bn, off) => { const g = new T.PlaneGeometry(1, 1, this_(14), this_(18)), p = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < p.count; i++) { const u = p.getX(i) * 2, v = p.getY(i) + .5; const w = v > .5 ? .29 : .29 * Math.sqrt(Math.max(0, 1 - ((.5 - v) / .5) ** 2.1)); const x = u * Math.max(w, .001); p.setXYZ(i, x, (v - .56) * .82 + (v > .98 ? .012 * (1 - u * u) : 0), .055 * Math.cos(x / .29 * 1.25) - .02); uv.setXY(i, x / .58 + .5, v); } g.computeVertexNormals(); const back = g.clone(); back.index.array.reverse(); back.computeVertexNormals(); back.translate(0, 0, -.014);
    const rim = []; for (let k = 0; k <= 40; k++) { const t = k / 40 * 2 - 1, v = Math.abs(t) > .7 ? 1 : 1; rim.push(t); } b.geo('cloth', g, off, bn, { emb: 1, c: 1, uv: 1 }); b.geo('wood', back, off, bn, { uv: .8, c: .8 });
    const pts = []; for (let k = 0; k <= 36; k++) { const v = 1 - k / 36, w = v > .5 ? .29 : .29 * Math.sqrt(Math.max(0, 1 - ((.5 - v) / .5) ** 2.1)); pts.push([w, v]); } const loop = [...pts.map(([w, v]) => [w, v]), ...pts.slice(0, -1).reverse().map(([w, v]) => [-w, v])]; for (let k = 5; k > -6; k--) loop.push([-.29 * k / 6 * -1 * -1, 1]); const cur = new T.CatmullRomCurve3(loop.map(([x, v]) => new T.Vector3(x, (v - .56) * .82 + (v > .98 ? .012 * (1 - (x / .29) ** 2) : 0), .055 * Math.cos(x / .29 * 1.25) - .027)), true); b.geo('steel', new T.TubeGeometry(cur, Math.round(110 * Math.max(.5, q)), .0095, 6, true), off, bn, { uv: 1 });
    for (const y of [.12, -.1]) b.geo('leather', new T.TorusGeometry(.055, .009, 6, 12, Math.PI).rotateZ(-Math.PI / 2), new T.Matrix4().makeRotationY(Math.PI / 2).setPosition(0, y, -.0).premultiply(off || new T.Matrix4()), bn); };
  function this_(n) { return Math.max(6, Math.round(n * q)); }
  b.var = [V.left, LEFT.shield]; shield(B.itL, null);
  b.var = [V.back, 1]; shield(ch, new T.Matrix4().makeRotationY(Math.PI).setPosition(0, 1.22, -.2));
  /* bow: grip at the origin, limbs along Y, belly towards the archer. The string bends to the nock bone */
  const bow = (bn, off, str) => { const cur = new T.CatmullRomCurve3([-.86, -.6, -.3, 0, .3, .6, .86].map(y => new T.Vector3(0, y, -.3 * (y * y) / .74))), g = new T.TubeGeometry(cur, this_(28), .0145, 7); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i), k = 1 - .55 * Math.min(1, Math.abs(y) / .86), z0 = -.3 * (y * y) / .74; p.setXYZ(i, p.getX(i) * k, y, z0 + (p.getZ(i) - z0) * k); } b.geo('wood', g, off, bn, { uv: 1 }); b.cyl('leather', .0175, .0175, .12, off ? off.elements[12] : 0, off ? off.elements[13] : 0, off ? off.elements[14] : 0, bn, { uv: 2 }); if (str) { const m = b.m.leather; for (const s of [-1, 1]) { const at = m.count; b.cyl('leather', .0016, .0016, 1, 0, 0, 0, bn, { n: 5, c: 2.2 }); for (let i = at; i < m.count; i++) { const top = m.p[i * 3 + 1] > 0; if (top) { m.p[i * 3 + 1] = s * .86; m.p[i * 3 + 2] += -.3; } else { m.p[i * 3 + 1] = 0; m.sk[i * 3] = m.sk[i * 3 + 1] = B.nock; } } } } };
  b.var = [V.left, LEFT.bow]; bow(B.itL, null, true);
  b.var = [V.right, 7]; b.cyl('wood', .0042, .0042, .74, 0, .37, 0, B.nock, { n: 6 }).cyl('steel', .008, .001, .045, 0, .76, 0, B.nock, { n: 6 }); for (let k = 0; k < 3; k++) b.box('cloth', .0015, .09, .024, 0, .06, 0, B.nock, { ry: k * Math.PI / 3, c: 1.4 });
  /* carried on the back or belt when not in use */
  b.var = [V.back, 2]; bow(ch, new T.Matrix4().makeRotationZ(.6).setPosition(.02, 1.2, -.2), false);
  b.var = [V.back, 2]; b.cyl('leather', .042, .05, .5, -.1, 1.2, -.19, ch, { rz: -.35, uv: 1.4, n: 14 }); for (let k = 0; k < 7; k++) { const a = k * 2.4; b.cyl('wood', .004, .004, .2, -.0 + Math.cos(a) * .024 - .005, 1.46, -.19 + Math.sin(a) * .024, ch, { rz: -.35, n: 5 }).box('cloth', .022, .06, .002, .03 + Math.cos(a) * .024, 1.52, -.19 + Math.sin(a) * .024, ch, { rz: -.35, ry: a, c: 1.4 }); }
  // scabbard on the left hip, for everyone with a blade
  b.var = [V.hip, 1]; b.cyl('leather', .016, .024, .72, .225, .66, -.12, pe, { rx: .42, uv: 1 }).cyl('steel', .012, .019, .06, .225, .335, -.266, pe, { rx: .42 });
  /* only the player's own body carries these, so the army stays light */
  if (wear) {
  /* costumes: capes, fur, horns, crown, plume. Fur is marked by a shade above 2 */
  const drape = a => 1 + .035 * Math.sin(a * 13) + .025 * Math.sin(a * 21 + 1), cape = (c, end, grow) => b.loft('cloth', [[1.465, .15, .125, 0], [1.43, .205, .15, 0], [1.34, .222, .178, 0], [1.22, .224, .188, 0], [1.1, .228, .194, .05], [1.0, .236, .2, .4], [.9, .248, .21, .75], [.78, .262, .222, 1], [.64, .278, .236, 1], [end + .02, .292 + grow, .25 + grow, 1], [end, .294 + grow, .252 + grow, 1]].map(([y, rx, rz, w], k) => R(y, rx, rz, { b0: ch, b1: B.skB, w, c, f: k > 1 ? a => 1 + (drape(a) - 1) * Math.min(1, k / 6) : undefined })), { n: 46, a0: Math.PI - 1.42, a1: Math.PI + 1.42, pw: 2.2, trim: 1 });
  b.uvs = 2.2; b.var = WEAR(1, 2, 4); cape(1, .34, .02); for (const s of [-1, 1]) b.cyl('steel', .026, .022, .014, s * .125, 1.43, .125, ch, { rx: Math.PI / 2, n: 14 }); b.box('steel', .23, .009, .007, 0, 1.428, .134, ch);
  const shag = (k, amp) => a => 1 + amp * (Math.sin(a * 23 + k * 2.1) * .5 + Math.sin(a * 37 + k * 4.7) * .5); b.var = WEAR(3); cape(2.6, .46, .03);
  b.loft('cloth', [[1.25, .262, .19], [1.255, .285, .205], [1.33, .29, .2], [1.41, .262, .18], [1.47, .195, .152], [1.52, .14, .135], [1.535, .115, .12]].map(([y, rx, rz], k) => R(y, rx, rz, { b0: ch, cz: .035 * (1 - k / 7), c: 2.6, f: shag(k, .055) })), { n: 60, pw: 2.2 });
  b.var = WEAR(2); b.loft('cloth', [[1.39, .215, .165], [1.395, .235, .185], [1.44, .222, .175], [1.485, .17, .145], [1.5, .135, .12]].map(([y, rx, rz], k) => R(y, rx, rz, { b0: ch, c: 3.6, f: shag(k, .04) })), { n: 56, pw: 2.2 }); // white fur collar
  b.uvs = 1.6; b.loft('steel', [R(1.685, .108, .127, { cz: -.008 }), R(1.687, .115, .134, { cz: -.008 }), R(1.72, .117, .136, { cz: -.01 }), R(1.722, .11, .129, { cz: -.01 })], { n: 30, b: hd });
  for (let k = 0; k < 10; k++) { const a = k / 10 * Math.PI * 2, x = Math.sin(a) * .115, z = Math.cos(a) * .134 - .01; b.cyl('steel', .017, .002, .062, x, 1.75, z, hd, { n: 6 }).ball('steel', .008, x, 1.783, z, hd, { n: 8, m: 6 }); }
  b.var = WEAR(1); for (const s of [-1, 1]) { let x = s * .098, y = 1.72, z = -.005, a = .95; for (let k = 0; k < 9; k++) { const l = .034, r = .023 * (1 - k / 9.3), nx = x + s * Math.sin(a) * l, ny = y + Math.cos(a) * l; b.cyl('steel', r, r * .86, l * 1.2, (x + nx) / 2, (y + ny) / 2, z, hd, { rz: -s * a, n: 12 }); x = nx; y = ny; a -= .15; } }
  b.var = WEAR(4); for (let k = 0; k < 15; k++) { const a = -.55 + k * .15, r = .135 + .03 * Math.sin(k / 14 * Math.PI); b.box('cloth', .02, .085 + (k % 3) * .008, .045, 0, 1.69 + Math.cos(a) * r * 1.02, -.01 - Math.sin(a) * r * 1.08, hd, { rx: -a, c: 1.3 }); } b.box('cloth', .024, .2, .05, 0, 1.56, -.2, hd, { rx: .16, c: 1.3 });
  }
  b.var = [0, 0];
  const res = {}; for (const k in b.m) { const m = b.m[k], ct = cutSeams(m), g = new T.BufferGeometry(); g.setAttribute('aCt', new T.Float32BufferAttribute(ct, 2)); g.setAttribute('position', new T.Float32BufferAttribute(m.p, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(m.n, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(m.uv, 2)); g.setAttribute('aSk', new T.Float32BufferAttribute(m.sk, 3)); g.setAttribute('aVa', new T.Float32BufferAttribute(m.va, 2)); g.setAttribute('aC', new T.Float32BufferAttribute(m.c, 3)); g.setIndex(m.i); res[k] = g; }
  return res;
}

/* Where head, forearm or shin can come off: triangles across the seam get their own corners, so they can vanish when it parts */
const PART = { [B.head]: 1, [B.faL]: 2, [B.haL]: 2, [B.itL]: 2, [B.faR]: 3, [B.haR]: 3, [B.shL]: 4, [B.ftL]: 4, [B.shR]: 5, [B.ftR]: 5 };
function cutSeams(m) {
  const part = b => PART[b] || 0, n = m.count, side = [], ct = []; for (let i = 0; i < n; i++) { const a = part(m.sk[i * 3]), b = part(m.sk[i * 3 + 1]); side.push(m.sk[i * 3 + 2] > .5 ? b : a); ct.push(0, a === b ? 0 : Math.max(a, b)); }
  for (let t = 0; t < m.i.length; t += 3) { const q = [m.i[t], m.i[t + 1], m.i[t + 2]], g = Math.max(...q.map(i => side[i])); if (q.every(i => side[i] === g)) continue; q.forEach((i, k) => { m.i[t + k] = m.count; m.p.push(...m.p.slice(i * 3, i * 3 + 3)); m.n.push(...m.n.slice(i * 3, i * 3 + 3)); m.uv.push(...m.uv.slice(i * 2, i * 2 + 2)); m.sk.push(...m.sk.slice(i * 3, i * 3 + 3)); m.va.push(...m.va.slice(i * 2, i * 2 + 2)); m.c.push(...m.c.slice(i * 3, i * 3 + 3)); ct.push(g, ct[i * 2 + 1]); }); }
  return ct;
}

/* ---------- pose maths ---------- */
const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z), lerp = (a, b, t) => a + (b - a) * t;
const X = v(), Y = v(), Z = v(), t1 = v(), t2 = v(), t3 = v(), t4 = v(), pole = v();
// 3x3 bone frame stored as a Matrix4 basis; bind origin removed when written out
class Frame { constructor() { this.x = v(1); this.y = v(0, 1); this.z = v(0, 0, 1); this.p = v(); }
  euler(rx, ry, rz) { _e.set(rx, ry, rz, 'YXZ'); _q.setFromEuler(_e); return this.quat(_q); }
  quat(q) { this.x.set(1, 0, 0).applyQuaternion(q); this.y.set(0, 1, 0).applyQuaternion(q); this.z.set(0, 0, 1).applyQuaternion(q); return this; }
  at(o, l) { return o.copy(this.p).addScaledVector(this.x, l[0]).addScaledVector(this.y, l[1]).addScaledVector(this.z, l[2]); }
  yz(y, zHint) { this.y.copy(y).normalize(); this.z.copy(zHint).addScaledVector(this.y, -zHint.dot(this.y)); if (this.z.lengthSq() < 1e-6) this.z.set(this.y.y, -this.y.x, .1).addScaledVector(this.y, 0); this.z.normalize(); this.x.crossVectors(this.y, this.z); return this; } }
const _e = new T.Euler(), _q = new T.Quaternion(), _q2 = new T.Quaternion();
const F = Array.from({ length: NB }, () => new Frame());
const bind = [J.pelvis, J.chest, J.head, J.sh, J.el, J.wr, m3(J.sh), m3(J.el), m3(J.wr), J.hip, J.kn, J.an, m3(J.hip), m3(J.kn), m3(J.an), [0, 0, 0], [0, 0, 0], J.skF, J.skB, [0, 0, 0]];
function m3(a) { return [-a[0], a[1], a[2]]; }
const root = new Frame();

// Poses for the right hand: position relative to the chest joint, blade direction, body twist and lean
const K = (x, y, z, dx, dy, dz, tw = 0, le = 0) => [x, y, z, dx, dy, dz, tw, le];
const pk = new Float64Array(8), mixK = (a, b, t) => { for (let i = 0; i < 8; i++) pk[i] = a[i] + (b[i] - a[i]) * t; };
const RP = new Float64Array(NP * 3), LP = new Float64Array(NP * 3), spring = (s, k, v, tg, K, D, dt) => { const n = Math.ceil(dt / .012); for (let i = 0, h = dt / n; i < n; i++) { s[v] += ((tg - s[k]) * K - s[v] * D) * h; s[k] += s[v] * h; } };

export class Army {
  constructor(max, mats, q = 1) {
    this.max = max; this.rows = max + 48; this.data = new Float32Array(NB * 3 * 4 * this.rows); this.tex = new T.DataTexture(this.data, NB * 3, this.rows, T.RGBAFormat, T.FloatType); this.tex.needsUpdate = true;
    this.state = Array.from({ length: this.rows }, () => null); this.dead = 0; this.group = new T.Group(); this.lods = [buildBody(q), buildBody(.5 * q), buildBody(.24), buildBody(q, true)].map(g => this.make(g, mats)); const far = this.lods[2], own = this.lods[3]; for (const l of this.lods) for (const m of l.meshes) m.castShadow = l === far || l === own; for (const m of far.meshes) { m.onBeforeShadow = () => { m.geometry.instanceCount = far.cast; }; m.onAfterShadow = () => { m.geometry.instanceCount = far.n; }; } // the simplest body casts everyone's shadow
    this.u = { tBones: { value: this.tex } };
    for (const m of new Set(Object.values(mats))) skinMaterial(m, this.tex);
    this.depth = new T.MeshDepthMaterial({ side: T.DoubleSide }); skinMaterial(this.depth, this.tex); for (const l of this.lods) for (const m of l.meshes) m.customDepthMaterial = this.depth;
  }
  make(geos, mats) {
    const A = new T.InstancedBufferAttribute(new Float32Array(this.rows * 4), 4), C = new T.InstancedBufferAttribute(new Float32Array(this.rows * 4), 4); A.setUsage(T.DynamicDrawUsage); C.setUsage(T.DynamicDrawUsage); const meshes = [];
    let tris = 0; for (const k in geos) { const g = new T.InstancedBufferGeometry(); g.index = geos[k].index; for (const a in geos[k].attributes) g.setAttribute(a, geos[k].attributes[a]); g.setAttribute('iA', A); g.setAttribute('iC', C); g.instanceCount = 0; const m = new T.Mesh(g, mats[k]); m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true; meshes.push(m); this.group.add(m); tris += g.index.count / 3; }
    return { A, C, meshes, n: 0, tris };
  }
  st(row) { return this.state[row] || (this.state[row] = { cur: null, ph: Math.random() * 6, y: 0, amp: 0, dirX: 0, dirZ: 1, skF: 0, skB: 0, skFv: 0, skBv: 0, lt: 0, bl: 0, bp: 0, bpv: 0, br: 0, brv: 0, bt: 0, btv: 0, hp: 0, hpv: 0, hr: 0, hrv: 0, gb: 0, gbv: 0, lu: 0, wb: 0, hitN: 0, pvx: 0, pvz: 0, ax: 0, az: 0, rag: null }); }

  /* Pose one soldier into its row */
  pose(row, u, dt, time, S) {
    const s = this.st(row), act = u.act, k = act?.k, w = S.weap(u), rg = S.ranged(u), wn = u.disarmed ? 'fists' : u.prim, limp = u.dead || k === 'down', rise = k === 'down' ? ease(clamp((act.t - 1.15) / .75, 0, 1)) : 0;
    if (u.deaths !== s.life) { s.life = u.deaths; if (!u.dead) { s.cur = null; s.rag = null; } }
    if (!u.dead && s.wasDead) { s.cur = null; s.rag = null; s.hitN = u.hitN || 0; s.bp = s.br = s.bt = s.hp = s.hr = s.gb = s.bpv = s.brv = s.btv = s.hpv = s.hrv = s.gbv = s.lu = 0; } s.wasDead = u.dead;
    if (!limp) s.rag = null;
    if (limp && s.rag && !rise) { if (s.rag.done && s.hitN === (u.hitN || 0)) return; this.limp(row, u, s, dt, S); return; } // falling, or at rest
    const spd = u.dead || k === 'down' ? 0 : Math.hypot(u.vx, u.vz), c = Math.cos(u.yaw), sn = Math.sin(u.yaw);
    s.amp += (clamp(spd / 1.2, 0, 1) - s.amp) * (1 - Math.exp(-10 * dt)); if (spd > .3) { const lx = (u.vx * c - u.vz * sn) / spd, lz = (u.vx * sn + u.vz * c) / spd, q = 1 - Math.exp(-9 * dt); s.dirX += (lx - s.dirX) * q; s.dirZ += (lz - s.dirZ) * q; }
    const run = clamp((spd - 2.6) / 2.6, 0, 1), stride = lerp(1.35, 2.5, run); s.ph += spd * (u.jy ? .2 : 1) * dt / stride * Math.PI * 2; const ph = s.ph, amp = s.amp;
    /* target for the weapon hand */
    let tgt = GUARD[wn], rate = 13; mixK(tgt, tgt, 0); if (run > .3 && !act && !u.block) { const r = wn === 'spear' ? K(-.27, -.2, .02, .05, .55, .85, -.1, .16) : wn === 'fists' ? K(-.24, -.08, .12 + Math.sin(ph) * .18, 0, .5, .9, 0, .18) : wn === 'longsword' ? K(-.26, -.12, .14, -.2, .8, -.45, -.2, .2) : K(-.33, -.18, .1 + Math.sin(ph) * .12, -.1, .8, .5, 0, .18); mixK(pk.slice(), r, run); }
    let pitch = 0, crouch = u.crouch ? .3 : 0, legKick = 0, headP = 0; if (rise) crouch = .42 * Math.sin(rise * Math.PI);
    if (k === 'atk') { swingPose(act, wn, pk); pitch = aimPitch(u.pitch); if (act.charge > 0 && !act.rel) { const j = Math.min(1, act.charge * 2); pk[1] += .05 * j + Math.sin(time * 40) * .003; pk[6] *= 1 + .2 * j; } rate = act.rel ? 240 : 26; }
    else if (u.block) mixK(pk, S.usesShield(u) ? K(-.3, .08, .06, -.1, .8, .3, -.55, .14) : wn === 'spear' ? K(-.22, .1, .28, 1, .35, .15, -.1, .1) : wn === 'fists' ? K(-.08, .34, .26, 0, 1, .1, 0, .15) : wn === 'longsword' ? K(-.17, .2, .36, .72, .7, .1, -.05, .05) : K(-.2, .18, .34, .8, .62, .08, -.05, .06), 1);
    else if (k === 'throw') { const t = act.t / act.dur; rate = 24; mixK(K(-.32, .42, -.18, 0, .6, -.8, -.8, -.12), K(-.05, .2, .55, .1, -.1, 1, .5, .3), ease(clamp((t - .4) / .25, 0, 1))); }
    else if (k === 'cry') { rate = 10; mixK(K(-.3, .62, .1, -.1, 1, .1, -.1, -.16), K(-.3, .7, .12, 0, 1, .15, -.1, -.18), Math.sin(act.t * 14) * .5 + .5); headP = -.35; }
    else if (k === 'use') { rate = 12; mixK(GUARD.fists, K(-.14, -.1, .42, .3, .3, .9, 0, .35), ease(Math.sin(clamp(act.t / act.dur, 0, 1) * Math.PI))); }
    else if (k === 'stun') { rate = 16; const q = Math.sin(clamp(act.t / act.dur, 0, 1) * Math.PI); mixK(GUARD[wn], K(-.33, -.04, .12, -.4, .7, .1, -.25, -.06), q * .8); }
    else if (k === 'kick') { legKick = Math.sin(clamp(act.t / act.dur, 0, 1) * Math.PI); mixK(GUARD[wn], K(-.28, .05, .12, -.1, .9, .2, -.2, -.2), legKick); }
    if (u.rest && !act) mixK(pk, wn === 'spear' ? K(-.31, -.1, .2, .03, 1, .06, 0, 0) : K(-.3, -.3, .16, .03, -.97, .28, 0, .02), 1); // standing easy, weapon at the side
    if (u.bound) mixK(pk, K(-.045, -.34, .23, .1, .4, .9, 0, u.kneel ? .26 : .16), 1); if (u.kneel) { crouch = .415; rate = 6; headP += .12; }
    if (rg) { const d = k === 'draw' ? ease(clamp(act.t / act.dur, 0, 1)) : 0; rate = u.ai ? 16 : 30; pitch = u.pitch; if (u.sec === 'bow') mixK(K(-.06, -.02, .3, 0, 0, 1, -.5, .02), K(-.13, .3, .0, 0, 0, 1, -1.05, -.02), d); else mixK(K(-.14, .06, .2, .3, .1, 1, -.35, .08), K(-.13, .24, .16, .02, 0, 1, -.45, .06), Math.max(d, u === S.player ? .6 : .3)); if (u.sec === 'crossbow' && u.rel > .3) mixK(pk, K(-.1, -.12, .32, .1, -.8, .5, -.1, .35), .85); }
    const cur = s.cur || (s.cur = Float64Array.from([...pk, 0, 0, 0, 0, 0, 0])), q = 1 - Math.exp(-rate * dt), q2 = 1 - Math.exp(-12 * dt); for (let i = 0; i < 8; i++) cur[i] += (pk[i] - cur[i]) * q;
    const blT = u.block && !u.dead ? 1 : 0; cur[8] += (blT - cur[8]) * (1 - Math.exp(-18 * dt)); cur[9] += (crouch - cur[9]) * q2; cur[10] += (pitch - cur[10]) * q2; cur[11] += (headP - cur[11]) * q2; cur[12] += (legKick - cur[12]) * (1 - Math.exp(-30 * dt));
    if (s.hitN !== (u.hitN || 0)) { s.hitN = u.hitN || 0; const h = u.hit; if (h) { const lx = h.dx * c - h.dz * sn, lz = h.dx * sn + h.dz * c, up = clamp((h.y - u.y - .7) / .8, 0, 1.2), m = h.m, ox = (h.x - u.x) * c - (h.z - u.z) * sn, oz = (h.x - u.x) * sn + (h.z - u.z) * c; s.bpv += lz * m * 6.2 * up; s.brv -= lx * m * 6.6 * up; s.btv += (oz * lx - ox * lz) * m * 15; if (up > .95) { s.hpv += lz * m * 9; s.hrv -= lx * m * 9; } if (u.block) s.gbv += m * 4.5; } }
    if (dt > 0) { const e = 1 - Math.exp(-9 * dt); s.ax += (clamp((u.vx - s.pvx) / dt, -25, 25) - s.ax) * e; s.az += (clamp((u.vz - s.pvz) / dt, -25, 25) - s.az) * e; s.pvx = u.vx; s.pvz = u.vz; }
    const al = (s.ax * sn + s.az * c) * .011, as = (s.ax * c - s.az * sn) * .011; spring(s, 'bp', 'bpv', al, 95, 11, dt); spring(s, 'br', 'brv', -as, 95, 11, dt); spring(s, 'bt', 'btv', 0, 110, 12, dt); spring(s, 'hp', 'hpv', -s.bpv * .02, 170, 15, dt); spring(s, 'hr', 'hrv', -s.brv * .02, 170, 15, dt); spring(s, 'gb', 'gbv', 0, 160, 16, dt);
    s.lu += ((k === 'atk' && act.rel && act.t < act.wu + act.cut + .08 ? 1 : 0) - s.lu) * (1 - Math.exp(-(act?.rel ? 27 : 10) * dt)); s.wb += ((k === 'atk' && !act.rel ? 1 : 0) - s.wb) * (1 - Math.exp(-17 * dt)); const wb = s.wb, lu = s.lu, tw = cur[6], lean = cur[7], bp = clamp(s.bp, -.7, .7), bR = clamp(s.br, -.6, .6), bT = clamp(s.bt, -.7, .7);
    /* root and pelvis */
    const hurt = u.dead || limp ? 0 : clamp((48 - u.hp) / 48, 0, 1); s.puff = clamp((s.puff || 0) + (k === 'atk' ? .16 : run > .5 ? .07 : -.05) * dt * 3, 0, 1); s.brp = (s.brp ?? row) + dt * (1.9 + 3.4 * Math.max(s.puff, hurt)); const deep = 1 + 4 * Math.max(s.puff, hurt), wl = hurt * .3 * (k === 'atk' ? .3 : 1), step = hurt * amp * Math.max(0, Math.sin(ph)); // tired men breathe hard, wounded men stoop and favour one leg
    const at = u.look || (u.ai && u.tgt && !u.tgt.dead && !u.flee ? u.tgt : null); let hy = 0; if (at && !limp) { hy = Math.atan2(at.x - u.x, at.z - u.z) - u.yaw; hy = clamp(Math.atan2(Math.sin(hy), Math.cos(hy)), -.85, .85); } s.hy = (s.hy || 0) + (hy - (s.hy || 0)) * (1 - Math.exp(-6 * dt));
    root.euler(0, u.yaw, 0); root.p.set(u.x, u.y, u.z);
    const P = F[B.pelvis], br = Math.sin(s.brp) * .006 * deep, bob = amp * (run * .5 + .5) * .035 * Math.cos(ph * 2 + .6), lunge = lu * .07;
    const stance = (1 - amp), py = J.pelvis[1] - .035 * stance - .02 - run * .035 - cur[9] - lunge - wb * .03 - step * .055 - hurt * .025 + bob - Math.min(.1, (Math.abs(bp) + Math.abs(bR)) * .12);
    _q.setFromEuler(_e.set(lean * .35 + run * .1 + bp * .3 + wl * .4, tw * .42 + Math.sin(ph) * .09 * amp + bT * .3, Math.cos(ph) * .03 * amp + bR * .3 + step * .07, 'YXZ')); P.quat(_q); root.at(P.p, [Math.cos(ph) * .018 * amp - bR * .12, py, lunge * 2 - wb * .1 - cur[12] * .08 + bp * .1]); this.toWorld(P);
    const C = F[B.chest]; _q2.setFromEuler(_e.set(lean * .75 + run * .14 + br - cur[10] * .75 + bp + wl, tw * .63 - Math.sin(ph) * .16 * amp + bT * .8, bR, 'YXZ')); this.child(C, P, J.pelvis, J.chest, _q2);
    const H = F[B.head]; _q2.setFromEuler(_e.set(-(lean * .9 + run * .2) + cur[11] - cur[10] * .2 - bp * .5 + clamp(s.hp, -.6, .6) - wl * .7, s.hy - tw * .95 + Math.sin(ph) * .06 * amp - bT * .5, -bR * .6 + clamp(s.hr, -.5, .5), 'YXZ')); this.child(H, C, J.chest, J.head, _q2);
    /* legs */
    for (let i = 0; i < 2; i++) {
      const sd = i ? -1 : 1, a = ph + (i ? Math.PI : 0), cyc = ((a / (Math.PI * 2)) % 1 + 1) % 1, st = lerp(.58, .38, run); let along, lift = 0, tip = 0;
      if (cyc < st) { along = .5 - cyc / st; tip = along < -.28 ? (-.28 - along) * 2.4 : along > .38 ? -(along - .38) * 2 : 0; } else { const t = (cyc - st) / (1 - st); along = -.5 + ease(t); lift = Math.sin(t * Math.PI) * lerp(.11, .26, run); tip = lerp(.7, -.25, t) * (.6 + run * .8); }
      const reach = stride * st * amp; let fx = sd * (.115 + .035 * stance), fz = sd * .1 * stance * (rg || wn !== 'fists' ? 1 : .8) - .015, fy = J.an[1] + lift * amp; fx += s.dirX * along * reach; fz += s.dirZ * along * reach; fz += lu * (i ? -.16 : .3) + wb * (i ? -.1 : .02); fy += i ? 0 : Math.sin(Math.min(1, lu) * Math.PI) * .07; if (Math.abs(bp) > .12) fz += bp * (sd * bp > 0 ? .55 : .1); if (Math.abs(bR) > .1) fx -= bR * .4;
      if (u.kneel) { const kn = clamp(cur[9] / .4, 0, 1); fz = lerp(fz, -.36, kn); fy = lerp(fy, .11, kn); fx = lerp(fx, sd * .12, kn); tip = lerp(tip, 1.15, kn); }
      if (i && cur[12] > .01) { fz = lerp(fz, .82, cur[12]); fy = lerp(fy, .85, cur[12]); fx = lerp(fx, -.03, cur[12]); tip = -.9 * cur[12]; }
      const T0 = F[B.thL + i * 3], S0 = F[B.shL + i * 3], Ft = F[B.ftL + i * 3], hip = P.at(t1, [sd * J.hip[0], J.hip[1] - J.pelvis[1], 0]); // P.p is world by now
      const foot = t2; root.at(foot, [fx, fy, fz]);
      { const g = S.nav.h(foot.x, foot.z) - u.y + (u.jy || 0); foot.y += clamp(g, -.3, .3) + Math.min(1, (u.jy || 0) / .4) * (i ? .3 : .16); }
      pole.copy(root.z).addScaledVector(root.x, sd * .22); if (cur[9] > .1) pole.addScaledVector(root.x, sd * .2);
      this.ik(T0, S0, hip, foot, LTH, LSH, pole, 1); Ft.p.copy(foot); _q.setFromEuler(_e.set(tip * (u.kneel ? 1 : amp) + (i ? -.9 * cur[12] : 0) * .5, u.yaw + sd * .22 * stance, 0, 'YXZ')); Ft.quat(_q);
    }
    /* right arm and weapon */
    const shR = C.at(t1, [-J.sh[0], J.sh[1] - J.chest[1], J.sh[2]]).clone(), shL = C.at(t1, [J.sh[0], J.sh[1] - J.chest[1], J.sh[2]]).clone();
    const aim = root; _q.setFromEuler(_e.set(-cur[10], u.yaw, 0, 'YXZ')); aimF.quat(_q); aimF.p.copy(C.p); // weapon targets follow the aim, not the twist
    const hR = aimF.at(v(), [cur[0], cur[1], cur[2] + lean * .1]), dir = v().addScaledVector(aimF.x, cur[3]).addScaledVector(aimF.y, cur[4]).addScaledVector(aimF.z, cur[5]).normalize();
    hR.y += bob * .6; if (s.gb) hR.addScaledVector(aimF.z, -clamp(s.gb, -.05, .2));
    const I = F[B.itR]; pole.copy(root.x).multiplyScalar(-.75).addScaledVector(root.y, -1).addScaledVector(root.z, -.35); this.arm(6, shR, hR, pole);
    const eh = t3.copy(F[B.faR].y).multiplyScalar(-1); if (k === 'atk' && !isStab(wn, act.n) && wn !== 'fists') { const n = act.n % 3; t4.copy(aimF.x).multiplyScalar(n === 2 ? 0 : n ? -1 : 1).addScaledVector(aimF.y, n === 2 ? -1 : -.3).addScaledVector(aimF.z, n === 2 ? .35 : 0); } else t4.copy(eh); // the edge leads the cut
    s.edge = s.edge || t4.clone(); s.edge.lerp(t4, 1 - Math.exp(-22 * dt)); I.yz(dir, s.edge.lengthSq() > .01 ? s.edge : t4); I.p.copy(hR); this.grip(F[B.haR], F[B.faR], dir, hR);
    /* left arm: second hand on the weapon, shield, bow or balance */
    const Sh = F[B.itL], two = !rg && w.two && !['throw', 'cry', 'use'].includes(k), hL = v(); pole.copy(root.x).multiplyScalar(.75).addScaledVector(root.y, -1).addScaledVector(root.z, -.3); let gripDir = dir;
    if (rg && u.sec === 'bow') { aimF.at(hL, [lerp(.12, .06, k === 'draw' ? 1 : 0), k === 'draw' ? .3 : .1, k === 'draw' ? .56 : .4]); const up = v().copy(aimF.y).addScaledVector(aimF.x, -.18).normalize(); gripDir = up; Sh.yz(up, aimF.z); Sh.p.copy(hL); pole.copy(root.x).addScaledVector(root.y, -.5); }
    else if (rg) { hL.copy(hR).addScaledVector(dir, .3).addScaledVector(aimF.y, -.02); if (u.rel > .3) hL.addScaledVector(dir, .16 * Math.sin(u.rel * 6)); I.yz(dir, aimF.y); }
    else if (u.rest && !act) { aimF.at(hL, [.25, -.3, .08]); gripDir = v().copy(aimF.z); }
    else if (two) hL.copy(hR).addScaledVector(dir, wn === 'spear' ? .62 : -.16);
    else if (S.usesShield(u)) { const bl = cur[8]; aimF.at(hL, [lerp(.24, .08, bl), lerp(-.04, .17, bl), lerp(.26, .4, bl)]); if (run && !u.block) hL.y -= .05 * run; const nr = v().copy(aimF.z).addScaledVector(aimF.x, lerp(.75, .05, bl)).normalize(), up = v().copy(root.y).addScaledVector(root.x, lerp(.12, -.02, bl)); Sh.yz(up, nr); Sh.p.copy(hL).addScaledVector(Sh.z, .055).addScaledVector(Sh.y, -.03).addScaledVector(Sh.x, .06); gripDir = v().copy(Sh.x).multiplyScalar(-1).addScaledVector(Sh.y, .4).normalize(); pole.copy(root.x).multiplyScalar(1).addScaledVector(root.y, -.8); }
    else if (u.bound) { aimF.at(hL, [cur[0] + .07, cur[1], cur[2]]); gripDir = dir; }
    else if (wn === 'fists') { const o = k === 'atk' ? act.n === 1 : 0, e = o ? jab(act) : 0, h = jabHand(e); if (run && !act) h[2] = .12 - Math.sin(ph) * .18; aimF.at(hL, h); if (run && !act) hL.y -= .24 * run; gripDir = v().copy(aimF.y).addScaledVector(aimF.x, -.3); }
    else { aimF.at(hL, [.27, -.18 + (k === 'cry' ? .1 : 0), .16 - Math.sin(ph) * .2 * amp * run]); gripDir = v().copy(aimF.z).addScaledVector(aimF.y, .5); }
    if (s.gb && !rg) { const b = clamp(s.gb, -.05, .2); hL.addScaledVector(aimF.z, -b); if (S.usesShield(u)) { Sh.p.addScaledVector(aimF.z, -b); t3.copy(Sh.y).addScaledVector(Sh.z, b * 1.6); t4.copy(Sh.z).addScaledVector(Sh.y, -b * 1.6); Sh.yz(t3, t4); } }
    this.arm(3, shL, hL, pole); this.grip(F[B.haL], F[B.faL], gripDir, hL);
    /* bowstring and nocked arrow */
    const Nk = F[B.nock]; if (rg && u.sec === 'bow') { const d = k === 'draw' ? 1 : 0; if (d) { Nk.p.copy(hR).addScaledVector(aimF.z, .03); t3.copy(hL).sub(hR); Nk.yz(t3, Sh.y); } else { Nk.p.copy(Sh.p).addScaledVector(Sh.z, -.3); t3.copy(Sh.z); Nk.yz(t3, Sh.y); } } else { Nk.p.copy(I.p); Nk.yz(I.y, I.z); }
    /* cloth panels swing with the thighs, the wind and momentum */
    this.skirt(s, spd * s.dirZ, time, row, dt); if (limp) { this.fall(row, u, s, dt, S, rise); return; }
    this.write(row); s.tip = (s.tip || v()).copy(I.p).addScaledVector(I.y, wn === 'spear' ? 1.95 : wn === 'longsword' ? 1.02 : wn === 'mace' ? .55 : .8); s.mid = (s.mid || v()).copy(I.p).addScaledVector(I.y, wn === 'spear' ? 1.3 : .3);
  }
  skirt(s, fwd, time, row, dt) { const P = F[B.pelvis], fL = F[B.thL].y.dot(P.z), fR = F[B.thR].y.dot(P.z), wind = Math.sin(time * 2.3 + row * 1.7) * .03 + .03; spring(s, 'skF', 'skFv', Math.max(0, -Math.min(fL, fR)) * .85 + clamp(-fwd * .05, 0, .3) + wind * .5, 130, 15, dt); spring(s, 'skB', 'skBv', Math.max(0, fL, fR) * .8 + clamp(fwd * .09, 0, .55) + wind, 130, 15, dt);
    _q2.setFromEuler(_e.set(-clamp(s.skF, -.1, 1.5), 0, 0)); this.child(F[B.skF], P, J.pelvis, J.skF, _q2); _q2.setFromEuler(_e.set(clamp(s.skB, -.1, 1.4), 0, 0)); this.child(F[B.skB], P, J.pelvis, J.skB, _q2); }
  /* The pose just worked out, as joints */
  joints(o) { const put = (i, f, k = 0) => { o[i * 3] = f.p.x + f.y.x * k; o[i * 3 + 1] = f.p.y + f.y.y * k; o[i * 3 + 2] = f.p.z + f.y.z * k; }; put(0, F[B.thL]); put(1, F[B.shL]); put(2, F[B.ftL]); put(3, F[B.thR]); put(4, F[B.shR]); put(5, F[B.ftR]); put(6, F[B.uaL]); put(7, F[B.faL]); put(8, F[B.faL], -LFA - .055); put(9, F[B.uaR]); put(10, F[B.faR]); put(11, F[B.faR], -LFA - .055); put(12, F[B.head], .13); put(13, F[B.itR]); put(14, F[B.itR], .75); return o; }
  /* From standing to falling: the joints keep the speed they had, and the blow adds its own */
  fall(row, u, s, dt, S, rise) {
    this.joints(LP);
    if (!s.rag) { const h = u.hit, side = u.id % 2 ? 1 : -1, sx = Math.cos(u.yaw), sz = -Math.sin(u.yaw), A = F[B.faL], I = F[B.itL]; s.rag = new Ragdoll(LP, (i, k) => { const j = i * 3, up = clamp((LP[j + 1] - u.y) / 1.5, 0, 1); let v = k === 0 ? u.vx + u.kx * (.3 + .5 * up) + sx * side * .35 * up : k === 2 ? u.vz + u.kz * (.3 + .5 * up) + sz * side * .35 * up : 0; if (h) { const d = (LP[j] - h.x) ** 2 + (LP[j + 1] - h.y) ** 2 + (LP[j + 2] - h.z) ** 2; v += (k === 0 ? h.dx : k === 1 ? h.dy : h.dz) * h.m * 2.6 * Math.exp(-d / .16); } return v; }); s.hitN = u.hitN || 0;
      const wo = o => [o.dot(A.x), o.dot(A.y), o.dot(A.z)]; s.off = [wo(t1.copy(I.p).sub(A.p)), wo(I.y), wo(I.z)]; const late = u.dead ? Math.min(3, u.deadT) : 0; if (late > .25) for (let t = 0; t < late; t += .033) s.rag.step(.033, S.nav); }
    this.limp(row, u, s, dt, S, rise, LP);
  }
  limp(row, u, s, dt, S, rise = 0, to) {
    if (s.hitN !== (u.hitN || 0)) { s.hitN = u.hitN || 0; const h = u.hit; if (h) s.rag.hit(h.x, h.y, h.z, h.dx, h.dy, h.dz, h.m * 3); }
    s.rag.step(dt, S.nav); let x = s.rag.x; if (rise) { for (let i = 0; i < RP.length; i++) RP[i] = lerp(x[i], to[i], rise); x = RP; }
    const g = (i, o) => o.set(x[i * 3], x[i * 3 + 1], x[i * 3 + 2]), hm = g(0, v()).add(g(3, t1)).multiplyScalar(.5), sm = g(6, v()).add(g(9, t1)).multiplyScalar(.5), up = v().copy(sm).sub(hm).normalize(), P = F[B.pelvis], C = F[B.chest], H = F[B.head], zp = v().crossVectors(g(0, t1).sub(g(3, t2)), up), zc = v().crossVectors(g(6, t1).sub(g(9, t2)), up);
    P.yz(up, zp); P.p.copy(hm).addScaledVector(up, .04); C.yz(up, zc); C.p.copy(sm).addScaledVector(up, -.305).addScaledVector(C.z, .01); H.p.copy(sm).addScaledVector(up, .105).addScaledVector(C.z, .015); H.yz(g(12, t1).sub(H.p), C.z);
    const R = s.rag, limb = (A, D, a, m, b, fw, sg, bit) => { g(a, A.p); if (R.cut & bit) { g(R.g[bit], t1); A.yz(t3.copy(A.p).sub(t1), fw); g(m, D.p); g(b, t1); D.yz(t3.copy(D.p).sub(t1), s.hz[bit]); s.hz[bit].copy(D.z); return; } g(m, D.p); g(b, t1); t2.copy(D.p).sub(t3.copy(A.p).add(t1).multiplyScalar(.5)).multiplyScalar(sg).addScaledVector(fw, .1); A.yz(t3.copy(A.p).sub(D.p), t2); D.yz(t3.copy(D.p).sub(t1), t2); };
    limb(F[B.thL], F[B.shL], 0, 1, 2, P.z, 1, 8); limb(F[B.thR], F[B.shR], 3, 4, 5, P.z, 1, 16); limb(F[B.uaL], F[B.faL], 6, 7, 8, C.z, -1, 2); limb(F[B.uaR], F[B.faR], 9, 10, 11, C.z, -1, 4); if (R.cut & 1) { g(R.g.neck, H.p); H.yz(g(12, t1).sub(H.p), g(R.g.front, t2).sub(H.p)); }
    for (const [f, sh, i] of [[F[B.ftL], F[B.shL], 2], [F[B.ftR], F[B.shR], 5]]) { g(i, f.p); f.yz(t1.copy(sh.y).addScaledVector(sh.z, -.35 * (1 - rise)), sh.z); }
    for (const [h, f, i] of [[F[B.haL], F[B.faL], 8], [F[B.haR], F[B.faR], 11]]) { h.y.copy(f.y); h.z.copy(f.z); h.x.copy(f.x); g(i, h.p).addScaledVector(f.y, .058); }
    const I = F[B.itR]; g(13, I.p); I.yz(g(14, t1).sub(I.p), t2.set(0, 1, 0).addScaledVector(C.z, .1)); const A = F[B.faL], L = F[B.itL], o = s.off, un = (q, a) => q.set(0, 0, 0).addScaledVector(A.x, a[0]).addScaledVector(A.y, a[1]).addScaledVector(A.z, a[2]); un(L.p, o[0]).add(A.p); L.yz(un(t1, o[1]), un(t2, o[2])); const N = F[B.nock]; N.p.copy(I.p); N.yz(I.y, I.z);
    const cut = u.dead && u.body?.cut || 0; if (cut && !R.cut) { const h = u.hit; s.hz = { 2: F[B.faL].z.clone(), 4: F[B.faR].z.clone(), 8: F[B.shL].z.clone(), 16: F[B.shR].z.clone() }; H.at(t1, [0, 0, .12]); R.sever(cut, [H.p.x, H.p.y, H.p.z], [t1.x, t1.y, t1.z], h ? [h.dx, h.dy, h.dz] : [0, 0, 0]); }
    this.skirt(s, 0, 0, row, dt); this.write(row);
  }
  toWorld(f) { // local to the root, into the world
    for (const a of [f.x, f.y, f.z]) { const { x, y, z } = a; a.set(0, 0, 0).addScaledVector(root.x, x).addScaledVector(root.y, y).addScaledVector(root.z, z); } }
  child(f, par, pb, jb, q) { par.at(f.p, [jb[0] - pb[0], jb[1] - pb[1], jb[2] - pb[2]]); f.quat(q); for (const a of [f.x, f.y, f.z]) { const { x, y, z } = a; a.set(0, 0, 0).addScaledVector(par.x, x).addScaledVector(par.y, y).addScaledVector(par.z, z); } }
  ik(A, C, a, b, la, lb, pol, zs) { // two-bone reach from a to b; b is moved if out of range
    X.copy(b).sub(a); let d = X.length() || 1e-3; X.divideScalar(d); const mx = (la + lb) * .998; if (d > mx) { d = mx; b.copy(a).addScaledVector(X, d); } if (d < .12) d = .12; const ca = clamp((la * la + d * d - lb * lb) / (2 * la * d), -1, 1), h = la * Math.sqrt(1 - ca * ca);
    Y.copy(pol).addScaledVector(X, -pol.dot(X)).normalize(); const e = Z.copy(a).addScaledVector(X, la * ca).addScaledVector(Y, h); const hint = zs > 0 ? Y : Y.multiplyScalar(-1);
    A.p.copy(a); A.yz(t4.copy(a).sub(e), hint); C.p.copy(e); C.yz(t4.copy(e).sub(b), hint); }
  arm(i, s, h, pol) { this.ik(F[i], F[i + 1], s, h, LUA, LFA + .055, pol, -1); }
  grip(hd, fa, dir, h) { hd.y.copy(fa.y); hd.z.copy(dir).addScaledVector(hd.y, -dir.dot(hd.y)); if (hd.z.lengthSq() < .02) hd.z.copy(fa.z); hd.z.normalize(); hd.x.crossVectors(hd.y, hd.z); hd.p.copy(h).addScaledVector(hd.y, .058); }
  write(row) { const d = this.data; let o = row * NB * 12; for (let i = 0; i < NB; i++) { const f = F[i], b = bind[i], { x, y, z, p } = f; d[o] = x.x; d[o + 1] = y.x; d[o + 2] = z.x; d[o + 3] = p.x - x.x * b[0] - y.x * b[1] - z.x * b[2]; d[o + 4] = x.y; d[o + 5] = y.y; d[o + 6] = z.y; d[o + 7] = p.y - x.y * b[0] - y.y * b[1] - z.y * b[2]; d[o + 8] = x.z; d[o + 9] = y.z; d[o + 10] = z.z; d[o + 11] = p.z - x.z * b[0] - y.z * b[1] - z.z * b[2]; o += 12; } }
  /* keep a body where it fell when its soldier respawns */
  corpse(row, inst, now) { const r = this.max + this.dead++ % 48, n = NB * 12; this.data.copyWithin(r * n, row * n, row * n + n); this.state[r] = { inst: inst.slice(), x: F0.x, t: now }; return r; }
  look(u, S) { // which variants this soldier shows
    const rg = S.ranged(u), th = u.act?.k === 'throw' && !u.act.done, wn = u.disarmed ? 'none' : u.prim; let R0 = rg ? (u.sec === 'crossbow' ? RIGHT.crossbow : u.act?.k === 'draw' && u.sec === 'bow' ? 7 : 0) : RIGHT[wn] || 0; if (th && u.act.what === 'knives') R0 = RIGHT.knife; if (u.act?.k === 'use') R0 = 0;
    const L0 = S.usesShield(u) ? LEFT.shield : rg && u.sec === 'bow' ? LEFT.bow : 0, back = u.sec === 'shield' && !S.usesShield(u) ? 1 : u.sec === 'bow' && !rg ? 2 : 0; const tier = u.sec === 'shield' || u === S.player || u.king || u.prim === 'longsword' ? 1 : 0, hip = u.prim === 'sword' || u.prim === 'longsword' ? 1 : 0;
    const b = u.dead && u.body; if (b?.prim) R0 = 0; if (b?.sec) return [R0 + tier * 1000 + hip * 10000, u.helm];
    return [R0 + L0 * 10 + back * 100 + tier * 1000 + hip * 10000, u.helm]; }
  begin() { for (const l of this.lods) l.n = 0; }
  add(row, lod, bits, helm, team, seed, dirt, flash, gore = 0) { const l = this.lods[team > 1 ? 3 : lod], n = l.n++ * 4; l.A.array[n] = row; l.A.array[n + 1] = bits; l.A.array[n + 2] = helm; l.A.array[n + 3] = team; l.C.array[n] = seed; l.C.array[n + 1] = dirt; l.C.array[n + 2] = flash; l.C.array[n + 3] = gore; }
  end() { const far = this.lods[2], own = this.lods[3]; let k = far.n; for (const l of this.lods) if (l !== far && l !== own) { far.A.array.set(l.A.array.subarray(0, l.n * 4), k * 4); far.C.array.set(l.C.array.subarray(0, l.n * 4), k * 4); k += l.n; } far.cast = k;
    for (const l of this.lods) { l.A.needsUpdate = l.C.needsUpdate = true; for (const m of l.meshes) { m.geometry.instanceCount = l.n; m.visible = (l === far ? far.cast : l.n) > 0; } } this.tex.needsUpdate = true; }
}
const aimF = new Frame(), F0 = v();

/* ---------- shaders ---------- */
const HEAD = `attribute vec3 aSk; attribute vec2 aVa; attribute vec2 aCt; attribute vec3 aC; attribute vec4 iA; attribute vec4 iC; uniform highp sampler2D tBones; varying vec3 vKC; varying vec4 vKI; varying vec4 vKT; varying vec3 vKP; varying float vKS;
mat4 kBone(float b){int r=int(iA.x+.5),c=int(b+.5)*3;vec4 a=texelFetch(tBones,ivec2(c,r),0),d=texelFetch(tBones,ivec2(c+1,r),0),e=texelFetch(tBones,ivec2(c+2,r),0);return mat4(a.x,d.x,e.x,0.,a.y,d.y,e.y,0.,a.z,d.z,e.z,0.,a.w,d.w,e.w,1.);}
bool kOut(float g){return g>.5&&((int(max(-iC.z,0.)+.5)>>(int(g+.5)-1))&1)==1;}
mat4 kSkin(){float w=kOut(aCt.y)?step(.5001,aSk.z):aSk.z;return kBone(aSk.x)*(1.-w)+kBone(aSk.y)*w;}
float dig(float v,float p){return mod(floor(v/p+.0001),10.);}
bool kShow(){if(kOut(aCt.x))return false;float c=aVa.x,b=iA.y+.01;if(c<.5)return true;if(c<1.5)return abs(aVa.y-iA.z)<.1;if(c<2.5)return abs(aVa.y-dig(b,1.))<.1;if(c<3.5)return abs(aVa.y-dig(b,10.))<.1;if(c<4.5)return abs(aVa.y-dig(b,100.))<.1;if(c<5.5)return abs(aVa.y-dig(b,1000.))<.1;if(c<6.5)return abs(aVa.y-dig(b,10000.))<.1;if(iA.z>3.5&&aSk.x>1.5&&aSk.x<2.5)return false;return ((int(aVa.y+.5)>>int(floor(iA.w*.5+.1)))&1)==1;}
`;
export function skinMaterial(m, tex) {
  const prev = m.userData.patch; if (m.userData.bones) { m.userData.bones.value = tex; return; } const bones = m.userData.bones = { value: tex };
  m.onBeforeCompile = sh => {
    sh.uniforms.tBones = bones;
    sh.vertexShader = HEAD + '\n' + sh.vertexShader.replace('#include <beginnormal_vertex>', 'mat4 kM=kSkin();vec3 objectNormal=mat3(kM)*normal;').replace('#include <begin_vertex>', `${m.isMeshDepthMaterial ? 'mat4 kM=kSkin();' : ''}vec3 transformed=kShow()?(kM*vec4(position,1.)).xyz:vec3(0.,-999.,0.);vKC=aC;vKI=iC;vKT=vec4(mod(iA.w,2.),uv,aVa.x);vKS=floor(iA.w*.5+.1);vKP=position;`);
    if (prev) prev(sh);
  }; m.customProgramCacheKey = () => 'knight' + (m.userData.key || m.type);
}
