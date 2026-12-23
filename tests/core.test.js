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
test('block costs stamina, a timed block parries', () => { const { S, p, e } = duel(); e.fixBlock = 1; e.block = true; e.blkT = 1; assert.equal(S.strike(p, e, 0, WEAPONS.sword, false), 'block'); assert.equal(e.hp, 100); assert(e.st < 100); e.blkT = .1; assert.equal(S.strike(p, e, 0, WEAPONS.sword, false), 'parry'); assert.equal(p.act.k, 'stun'); });
test('a heavy mace blow from behind knocks down', () => { const { S, p, e } = duel({ prim: 'mace' }); e.yaw = 0; S.strike(p, e, 0, WEAPONS.mace, true); assert.equal(e.act.k, 'down'); });
test('a kick opens a guard', () => { const { S, p, e } = duel(); e.fixBlock = 1; e.block = true; e.blkT = 1; S.act.kick(p); run(S, .3); assert.equal(e.act?.k, 'stun'); assert(e.hp < 100); });
test('arrows hit, and a raised shield stops them', () => { for (const sh of [false, true]) { const { S, p, e } = duel({ sec: 'bow' }); e.z = -60; if (sh) { e.fixBlock = 1; e.block = true; } S.act.slot(p, 2); run(S, .4); S.inp.pitch = p.pitch = Math.atan2(e.y + 1.1 - p.y - 1.4, 10) + .02; tap(S, 1); run(S, .9); S.inp.atk = false; run(S, .6); sh ? assert.equal(e.hp, 100) : assert(e.hp < 100); assert.equal(p.ammo, 19); } });
test('thrown weapon disarms you and can be picked up', () => { const { S, p, e } = duel(); e.x = 30; S.act.hurlWeapon(p); run(S, 2); assert(p.disarmed); const it = S.items.find(i => i.k === 'weapon'); assert(it); p.x = it.x; p.z = it.z; assert.equal(S.act.interact(p), 'sword'); assert(!p.disarmed); });
test('barrel explodes when struck', () => { const { S, p, e } = duel(); e.z = -66; S.act.gadget(p, 1); run(S, 1); assert(S.items.some(i => i.k === 'barrel')); tap(S); run(S, 2); assert(e.dead || e.hp < 60); });
test('elixir heals', () => { const { S, p } = duel(); p.hp = 20; S.act.gadget(p, 0); run(S, .8); assert.equal(p.hp, 100); });
test('standing on a flag captures it', () => { const { S, p } = duel(); const f = S.flags[0]; run(S, 16, () => { p.x = f.x; p.z = f.z; }); assert.equal(f.own, 0); assert(p.score >= 200); });
for (const m of ['castle', 'village', 'pass']) test(`${m}: every flag can be reached from both camps`, () => { const S = createBattle({ map: m, per: 1, seed: 1 }); for (const s of S.map.spawns) { assert(!S.nav.blocked(s.x, s.z), 'spawn blocked'); for (const f of S.flags) { assert(!S.nav.blocked(f.x, f.z), f.n + ' blocked'); const d = f.D[Math.floor(s.z + HALF) * HALF * 2 + Math.floor(s.x + HALF)]; assert(d < 400, `${f.n} unreachable ${d}`); } } });
