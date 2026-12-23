// Run all tests: npm test (they run in parallel)
import test from 'node:test'; import assert from 'node:assert/strict';
import { createBattle, WEAPONS } from '../js/sim.js'; import { HALF } from '../js/maps.js';
const DT = 1 / 60, run = (S, s, f) => { for (let i = 0; i < s / DT; i++) { f && f(i); S.step(DT); } };
function duel(kit = {}, foe = {}) { // the player and one frozen foe in the open
  const S = createBattle({ map: 'village', per: 1, team: 0, seed: 5, tickets: 50 }), p = S.player, e = S.units.find(u => u.team === 1);
  S.spawnPlayer({ prim: 'sword', sec: 'shield', gad: ['elixir', 'barrel'], thr: 'knives', ...kit });
  S.kitFor(e, { prim: 'sword', sec: 'shield', ...foe }); Object.assign(p, { x: 0, z: -70, inv: 0, yaw: 0 }); Object.assign(e, { x: 0, z: -68.4, yaw: Math.PI, inv: 0, ai: false }); S.inp.yaw = 0;
  const real = S.step; S.step = dt => { const I = S.inp; e.ai = true; e.thT = 9; e.tgt = null; e.wantBlock = e.fixBlock != null; e.lead = 0; const o = [e.x, e.z]; real(dt); if (e.act?.k !== 'down') { e.x = o[0]; e.z = o[1]; } e.yaw = e.fixYaw ?? Math.PI; if (e.fixBlock != null) { e.block = true; e.blkT = e.fixBlock; } };
  return { S, p, e };
}
const tap = (S, h = 0) => { S.inp.atkP = .2; S.inp.atk = h > 0; };
test('a sword swing hurts a foe in front', () => { const { S, e } = duel(); tap(S); run(S, .6); assert(e.hp < 100 && e.hp > 40); });
test('a foe behind you is not hit', () => { const { S, p, e } = duel(); S.inp.yaw = p.yaw = Math.PI; tap(S); run(S, .6); assert.equal(e.hp, 100); });
test('holding attack gives a heavier blow', () => { const a = duel(); tap(a.S); run(a.S, .6); const b = duel(); tap(b.S, 1); run(b.S, .8); b.S.inp.atk = false; run(b.S, .5); assert(b.e.hp < a.e.hp - 10); });
test('a block stops a blow, a heavy one smashes the guard, a timed block parries', () => { const { S, p, e } = duel(); e.fixBlock = 1; e.block = true; e.blkT = 1; assert.equal(S.strike(p, e, 0, WEAPONS.sword, false), 'block'); assert.equal(e.hp, 100); assert.equal(S.strike(p, e, 0, WEAPONS.sword, true), 'break'); assert.equal(e.act.k, 'stun'); assert.equal(e.hp, 100); e.act = null; e.block = true; e.blkT = .1; assert.equal(S.strike(p, e, 0, WEAPONS.sword, false), 'parry'); assert.equal(p.act.k, 'stun'); });
test('a heavy mace blow from behind knocks down', () => { const { S, p, e } = duel({ prim: 'mace' }); e.yaw = 0; S.strike(p, e, 0, WEAPONS.mace, true); assert.equal(e.act.k, 'down'); });
test('a kick opens a guard', () => { const { S, p, e } = duel(); e.fixBlock = 1; e.block = true; e.blkT = 1; S.act.kick(p); run(S, .3); assert.equal(e.act?.k, 'stun'); assert(e.hp < 100); });
test('arrows hit, and a raised shield stops them', () => { for (const sh of [false, true]) { const { S, p, e } = duel({ sec: 'bow' }); e.z = -60; if (sh) { e.fixBlock = 1; e.block = true; } S.act.slot(p, 2); run(S, .4); S.inp.pitch = p.pitch = Math.atan2(e.y + 1.1 - p.y - 1.4, 10) + .02; tap(S, 1); run(S, .9); S.inp.atk = false; run(S, .6); sh ? assert.equal(e.hp, 100) : assert(e.hp < 100); assert.equal(p.ammo, 19); } });
test('thrown weapon disarms you and can be picked up', () => { const { S, p, e } = duel(); e.x = 30; S.act.hurlWeapon(p); run(S, 2); assert(p.disarmed); const it = S.items.find(i => i.k === 'weapon'); assert(it); p.x = it.x; p.z = it.z; assert.equal(S.act.interact(p), 'sword'); assert(!p.disarmed); });
test('barrel explodes when struck', () => { const { S, p, e } = duel(); e.z = -66; S.act.gadget(p, 1); run(S, 1); assert(S.items.some(i => i.k === 'barrel')); tap(S); run(S, 2); assert(e.dead || e.hp < 60); });
test('elixir heals', () => { const { S, p } = duel(); p.hp = 20; S.act.gadget(p, 0); run(S, .8); assert.equal(p.hp, 100); });
test('standing on a flag captures it', () => { const { S, p } = duel(); const f = S.flags[0]; run(S, 16, () => { p.x = f.x; p.z = f.z; }); assert.equal(f.own, 0); assert(p.score >= 200); });
for (const m of ['castle', 'village', 'pass']) test(`${m}: every flag can be reached from both camps`, () => { const S = createBattle({ map: m, per: 1, seed: 1 }); for (const s of S.map.spawns) { assert(!S.nav.blocked(s.x, s.z), 'spawn blocked'); for (const f of S.flags) { assert(!S.nav.blocked(f.x, f.z), f.n + ' blocked'); const d = f.D[Math.floor(s.z + HALF) * HALF * 2 + Math.floor(s.x + HALF)]; assert(d < 400, `${f.n} unreachable ${d}`); } } });

/* ---- the physics of a blow ---- */
import { Ragdoll, NP } from '../js/ragdoll.js'; import { EDGE, swingPose, bladeWorld } from '../js/swing.js';
const land = (n, prim = 'longsword', dist = 1.6, side = 0, kit = {}) => { const d = duel({ prim, ...kit }), { S, p, e } = d; e.x = p.x + side; e.z = p.z + dist; let c = null, t = null; S.inp.dir = n; tap(S); run(S, 1.1, i => { if (!c && e.hitN) { c = e.hit; t = i; } }); return { ...d, c, t }; };
test('every blow that lands has its blade on the body', () => { for (const prim of ['longsword', 'sword', 'mace', 'spear', 'fists']) for (const n of [0, 1, 2, 3]) { const { S, p, e } = duel({ prim }), L = EDGE[prim][1]; e.z = p.z + (prim === 'spear' ? 2.2 : prim === 'fists' ? 1.15 : 1.3); let ok = null; S.inp.dir = n; tap(S); run(S, 1.2, () => { if (ok == null && e.hitN) { const a = p.act; const b = S.blade(p, { ...a, endP: a.endP ?? a.p, bn: null, t: a.wu + a.cut * .5 }); let d = 9; for (let q = 0; q <= 1; q += .1) d = Math.min(d, Math.hypot(b[0] + b[3] * L * q - e.x, b[2] + b[5] * L * q - e.z)); ok = d; } }); assert(ok != null, `${prim} ${n} never landed`); assert(ok < .5, `${prim} ${n} hit from ${ok.toFixed(2)} m away`); } });
test('a sword cannot reach past its own length', () => { const { e } = land(0, 'sword', 3.2); assert.equal(e.hp, 100); });
test('a cut from the right pushes left, and the other way round', () => { assert(land(0).c.dx > .2); assert(land(1).c.dx < -.2); assert(land(2).c.dy < -.1); });
test('a cut from the right reaches a foe on the right first', () => { const r = land(0, 'longsword', 1.2, -.7), l = land(0, 'longsword', 1.2, .7); assert(r.t != null && l.t != null); assert(r.t < l.t, `${r.t} ${l.t}`); });
test('a raised shield throws the blade back', () => { const { S, p, e } = duel(); e.fixBlock = 1; e.block = true; e.blkT = 1; let back = false; tap(S); run(S, .7, () => { back ||= p.act?.bn != null; }); assert(back); assert.equal(e.hp, 100); });
test('a head blow hurts more than one to the body', () => assert(land(2, 'longsword', 1.4).e.hp < land(0, 'longsword', 1.4).e.hp));
const stand = [-.1, .93, 0, -.1, .5, .02, -.1, .09, 0, .1, .93, 0, .1, .5, .02, .1, .09, 0, -.2, 1.43, 0, -.23, 1.14, -.03, -.2, .85, .1, .2, 1.43, 0, .23, 1.14, -.03, .2, .85, .1, 0, 1.66, 0, .2, .85, .1, .2, 1.5, .4].map((v, i) => i % 3 ? v : -v);
test('a body falls, keeps its shape, and comes to rest on the ground', () => { for (let s = 0; s < 40; s++) { const a = s * .7, v = 1 + s % 5, r = new Ragdoll(stand, (i, k) => (k === 0 ? Math.sin(a) : k === 2 ? Math.cos(a) : .1) * v * (stand[i * 3 + 1] / 1.6)), nav = { h: (x, z) => x * .15 }, L = [...r.len]; for (let i = 0; i < 260; i++) r.step(1 / 60, nav); assert(r.done, 'still moving'); for (let i = 0; i < NP; i++) { const y = r.x[i * 3 + 1] - nav.h(r.x[i * 3]); assert(Number.isFinite(y) && y > 0 && y < .75, `joint ${i} at ${y}`); } assert(r.x[37] - nav.h(r.x[36]) < .6, 'head still up'); const th = Math.hypot(r.x[0] - r.x[3], r.x[1] - r.x[4], r.x[2] - r.x[5]); assert(Math.abs(th - L[0]) < .05, `thigh ${th} ${L[0]}`); assert(Math.hypot(r.x[0], r.x[2]) < 3.5, 'flew away'); } });
test('a body falls the way it was struck', () => { for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const r = new Ragdoll(stand, (i, k) => (k === 0 ? x : k === 2 ? z : 0) * 3 * stand[i * 3 + 1] / 1.6); for (let i = 0; i < 200; i++) r.step(1 / 60, { h: () => 0 }); assert(r.x[36] * x + r.x[38] * z > .5); } });

import { Adapt } from '../js/adapt.js';
const play = (f, n = 90) => { const a = new Adapt(); let changes = 0; for (let i = 0; i < n; i++) if (a.second(f(a.scale))) changes++; return { a, changes }; };
test('a fast computer keeps full sharpness', () => assert.deepEqual([play(() => 60).a.scale, play(() => 60).changes], [1, 0]));
test('a slow graphics chip gets fewer pixels until it is smooth, and settles', () => { const { a, changes } = play(s => Math.min(60, 34 / s ** 2)); assert(Math.min(60, 34 / a.scale ** 2) >= 50); assert(a.scale > .6); assert(changes < 8, `${changes} changes`); });
test('sharpness is kept where the browser itself limits the frame rate', () => assert.equal(play(() => 30).a.scale, 1));
