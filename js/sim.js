// The battle itself: soldiers, weapons, flags, AI. No rendering, so it also runs headless in tests.
import { MAPS, buildNav, clamp, HALF, SEA } from './maps.js';
import { EDGE, bladeWorld, isStab, jab, jabHand, progress, styles, swingPose } from './swing.js';
export const TAU = Math.PI * 2;
export const adiff = (a, b) => { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
const hyp = Math.hypot, G9 = 9.8;

export const WEAPONS = {
  longsword: { n: 'Two-handed longsword', d: 'Wide, versatile swings.', dmg: 44, reach: 2.05, cut: .23, wind: .32, rec: .25, two: 1, spd: 1 },
  sword: { n: 'One-handed sword', d: 'Fast cuts. Pairs with a shield.', dmg: 31, reach: 1.8, cut: .19, wind: .23, rec: .2, spd: 1.04 },
  mace: { n: 'Flanged mace', d: 'Hold to knock down foes struck from behind.', dmg: 38, reach: 1.6, cut: .21, wind: .29, rec: .24, spd: 1.02 },
  fists: { n: 'Fists', d: 'You move much faster.', dmg: 15, reach: 1.08, cut: .14, wind: .12, rec: .13, spd: 1.2 },
  spear: { n: 'Long spear', d: 'Keeps enemies at a distance.', dmg: 37, reach: 2.75, cut: .18, wind: .27, rec: .23, two: 1, spd: .98 }
};
export const SECOND = {
  bow: { n: 'Longbow', d: 'Quick to draw, best up close.', dmg: 46, v: 58, draw: .7, rel: .45, mine: [.18, .1], ammo: 20 },
  crossbow: { n: 'Crossbow', d: 'Hits hard at long range, slow to reload.', dmg: 82, v: 86, draw: .25, rel: 2.1, mine: [.08, .55], ammo: 12 },
  shield: { n: 'Heater shield', d: 'Stops arrows and covers you from the sides.' }
};
export const GADGETS = {
  apothecary: { n: 'Apothecary', d: 'Heals every ally nearby.', c: 2 }, banner: { n: 'Banner', d: 'Planted: allies nearby heal slowly.', c: 1 },
  barrel: { n: 'Explosive barrel', d: 'Explodes when struck, shot or burned.', c: 2 }, fire: { n: 'Fire arrows', d: 'Next 10 shots set foes alight.', c: 1 },
  crate: { n: 'Ammunition crate', d: 'Allies refill arrows and throwables.', c: 1 }, elixir: { n: 'Elixir', d: 'Restores your health at once.', c: 2 }
};
export const THROWN = { knives: { n: 'Throwing knives', d: 'Reach beyond your blade.', c: 5 }, fireball: { n: 'Fireball', d: 'Bursts and burns those near it.', c: 2 } };
export const TEAMS = [{ n: 'Island', c: '#2f62b8' }, { n: 'Coast', c: '#b32a22' }];
export const FLAG_R = 9;

export function createBattle(opt = {}) {
  let seed = opt.seed ?? (Math.random() * 1e9 | 0);
  const rnd = () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const R = (a, b) => a + rnd() * (b - a), pick = a => a[rnd() * a.length | 0];
  const map = MAPS[opt.map || 'castle'](), nav = buildNav(map), per = opt.per || 30, skill = opt.skill ?? .5;
  const S = { map, nav, units: [], shots: [], items: [], fires: [], tickets: [0, 0], maxT: 0, time: 0, over: null, player: null, emit: opt.emit || (() => {}), inp: { mx: 0, mz: 0, yaw: 0, pitch: 0, run: false, crouch: false, jump: 0, atk: false, block: false }, per };
  /* In a battle with a player the fallen stay dead and only the player returns: each side's number is its men still standing.
     Without a player (the title screen), or with opt.tickets, a side has a stock of lives and its men come back. */
  const once = S.once = opt.team != null && !opt.tickets;
  S.maxT = once ? per : opt.tickets || Math.round(per * 9); S.tickets = [S.maxT, S.maxT];
  S.flags = map.flags.map((f, i) => { const D = nav.field(f.x, f.z); return { ...f, i, y: nav.h(f.x, f.z), own: -1, p: 0, D, cnt: [0, 0] }; }); // p: -1 Island .. +1 Coast
  const baseD = map.spawns.map(s => nav.field(s.x, s.z));
  const out = { x: 0, z: 0 };

  /* ---- soldiers ---- */
  function kitFor(u, k) {
    u.prim = k.prim; u.sec = k.sec; u.gad = (k.gad || []).map(g => ({ k: g, c: GADGETS[g].c })); u.thr = k.thr ? { k: k.thr, c: THROWN[k.thr].c } : null;
    u.ammo = SECOND[k.sec]?.ammo || 0; u.fireAmmo = 0; u.slot = 1;
  }
  function aiKit() {
    const r = rnd(), prim = r < .36 ? 'sword' : r < .6 ? 'longsword' : r < .8 ? 'mace' : 'spear';
    const s = rnd(), sec = prim === 'sword' || prim === 'mace' ? (s < .86 ? 'shield' : s < .95 ? 'bow' : 'crossbow') : s < .13 ? 'bow' : s < .2 ? 'crossbow' : 'shield';
    return { prim, sec, thr: rnd() < .25 ? 'knives' : null, gad: rnd() < .12 ? ['apothecary'] : [] };
  }
  function mk(team, i) {
    const u = { id: S.units.length, team, ai: true, x: 0, y: 0, z: 0, vx: 0, vz: 0, kx: 0, kz: 0, yaw: 0, pitch: 0, hp: 100, dead: true, deadT: 99, resp: 0, act: null, combo: 0, comboT: 0, block: false, blkT: 0, crouch: false, burn: 0, burnBy: null, inv: 0, r: .38, spd: 0, helm: [0, 1, 2, 3, 3][rnd() * 5 | 0], log: { fled: 0, post: 0, cruel: 0 }, flee: 0, shaken: false, skin: rnd(), hurtT: 0, cry: 0, kickT: 0, buff: 0, kills: 0, deaths: 0, score: 0, rel: 0, draw: 0, runN: false, tgt: null, thT: rnd() * .2, obj: -1, objT: 0, side: rnd() < .5 ? -1 : 1, atkCd: 0, skill: clamp(skill + R(-.2, .2), .05, .95), role: i % 4 === 3 ? 'guard' : 'attack', wantYaw: 0, mvx: 0, mvz: 0, wantRun: false, wantBlock: false, disarmed: false, stuck: 0 };
    kitFor(u, aiKit()); S.units.push(u); return u;
  }
  const full = u => u === S.player && !u.ai ? 200 : 100; S.full = full; // the player can take twice what a soldier can
  function place(u, at) { u.jy = u.jv = 0;
    let x = at.x, z = at.z; for (let k = 0; k < 40; k++) { const a = R(0, TAU), d = R(1, at.r || 10); x = at.x + Math.cos(a) * d * 1.4; z = at.z + Math.sin(a) * d * .7; if (!nav.blocked(x, z)) break; }
    if (nav.blocked(x, z)) { x = at.x; z = at.z; }
    Object.assign(u, { x, z, y: nav.h(x, z), vx: 0, vz: 0, kx: 0, kz: 0, hp: full(u), dead: false, act: null, block: false, burn: 0, inv: 1.5, tgt: null, obj: -1, objT: 0, slot: 1, rel: 0, draw: 0, disarmed: false, buff: 0, crouch: false, wantSlot: 0, flee: 0, shaken: false });
    u.yaw = u.wantYaw = Math.atan2(-x * .2, (u.team ? -1 : 1) * 40); S.emit('spawn', { u });
  }
  const spawnOpts = t => [{ x: map.spawns[t].x, z: map.spawns[t].z, n: 'Camp', r: 10 }, ...S.flags.filter(f => f.own === t).map(f => ({ x: f.x, z: f.z, n: f.n, r: 7, hot: f.cnt[1 - t] > 0 }))];
  function respawnAI(u) { const o = spawnOpts(u.team).filter(s => !s.hot); kitFor(u, aiKit()); place(u, rnd() < .45 || o.length < 2 ? o[0] : pick(o.slice(1))); }

  for (let t = 0; t < 2; t++) for (let i = 0; i < per; i++) mk(t, i);
  if (opt.team != null) { const p = S.units.find(u => u.team === opt.team); p.ai = false; S.player = p; }
  for (const u of S.units) if (u.ai) place(u, { ...map.spawns[u.team], r: 14 });
  S.spawnPlayer = (k, at) => { const p = S.player; kitFor(p, k); place(p, at || spawnOpts(p.team)[0]); };
  S.spawnOpts = spawnOpts; S.place = place; S.kitFor = kitFor;

  /* ---- neighbours ---- */
  const CS = 3, GW = Math.ceil(HALF * 2 / CS) + 1, grid = Array.from({ length: GW * GW }, () => []);
  const cell = v => clamp(Math.floor((v + HALF) / CS), 0, GW - 1);
  function regrid() { for (const g of grid) g.length = 0; for (const u of S.units) if (!u.dead) grid[cell(u.z) * GW + cell(u.x)].push(u); }
  function around(x, z, r, f) { const a = cell(x - r), b = cell(x + r), c = cell(z - r), d = cell(z + r); for (let j = c; j <= d; j++) for (let i = a; i <= b; i++) for (const u of grid[j * GW + i]) if (!u.dead) { const q = hyp(u.x - x, u.z - z); if (q < r) f(u, q); } }

  /* ---- damage ---- */
  const usesShield = u => u.sec === 'shield' && !(WEAPONS[u.prim].two && u.slot === 1);
  const weap = u => u.disarmed ? WEAPONS.fists : WEAPONS[u.prim];
  const ranged = u => u.slot === 2 && u.sec !== 'shield' ? SECOND[u.sec] : null;
  S.weap = weap; S.ranged = ranged; S.usesShield = usesShield;
  /* A killing cut from a sword can take off what it meets. One bit each: head 1, left arm 2, right arm 4, left leg 8, right leg 16 */
  function severs(u, by, src, c) {
    if (S.mild || src !== 'blade' || !c || c.stab || !by || by.disarmed || !['sword', 'longsword'].includes(by.prim)) return 0; const h = (u.id * 7.31 + u.deaths * 13.7 + (u.hitN || 0) * 3.17) % 1, head = c.part === 'head' || c.part === 'body' && c.y > u.y + 1.38 && !(u.act?.k === 'down');
    if (!c.sure && h > (by.ai ? .65 : 1)) return 0; if (head) return 1; const l = hyp(c.vx, c.vz) || 1, cs = Math.cos(u.yaw), sn = Math.sin(u.yaw), left = (c.x - u.x - c.vx / l * .15) * cs - (c.z - u.z - c.vz / l * .15) * sn > 0; return c.part === 'leg' ? left ? 8 : 16 : left ? 2 : 4; }
  function kill(u, by, ang, cut = 0) {
    const helpless = u.act?.k === 'down' || u.act?.k === 'stun' && u.act.t > 0 || u.flee > 0; u.dead = true; u.deadT = 0; u.act = null; u.flee = 0; u.block = false; u.deathA = adiff(ang, u.yaw); u.deaths++; u.resp = u.ai ? R(5, 9) : 5; S.tickets[u.team] = once ? S.units.reduce((n, e) => n + (e.team === u.team && !e.dead), 0) : Math.max(0, S.tickets[u.team] - 1);
    if (by && by.team !== u.team) { if (helpless) by.log.cruel++; by.kills++; by.score += 100; }
    u.body = { prim: false, sec: false, cut }; const lay = (w, s, part) => S.items.push({ k: 'weapon', w, x: u.x + Math.cos(u.yaw) * s, z: u.z - Math.sin(u.yaw) * s, y: u.y, t: 70, body: u.body, part, ammo: Math.max(6, u.ammo) }); // what he carried can be taken from him
    if (!u.disarmed && u.prim !== 'fists') lay(u.prim, -.5, 'prim'); lay(u.sec, .5, 'sec');
    S.emit('die', { u, by });
  }
  function hurt(u, dmg, by, ang, kb = 0, src = 'blade', c = null) {
    if (u.dead || u.inv > 0 || S.over) return false;
    if (by && !by.ai) dmg *= 1.1; else if (u === S.player) dmg *= .5 + skill * .5;
    if (by && by.buff > 0) dmg *= 1.2;
    u.hp -= dmg; u.hurtT = .3; u.kx += Math.sin(ang) * kb; u.kz += Math.cos(ang) * kb; u.lastBy = by; if (src !== 'burn') knock(u, c, ang, .5 + kb * .22);
    if (u.act && (u.act.k === 'use' || u.act.k === 'draw')) u.act = null;
    S.emit('hurt', { u, by, dmg, ang, src, c });
    if (u.hp <= 0) { u.hp = 0; kill(u, by, ang, severs(u, by, src, c)); } else if (u.ai && by && !by.dead && (!u.tgt || rnd() < .35)) u.tgt = by;
    return true;
  }
  // remember where and how hard a body was struck, so it can be drawn giving way there
  function knock(u, c, ang, m) { const l = c ? hyp(c.vx, c.vy, c.vz) || 1 : 1; u.hitN = (u.hitN || 0) + 1; u.hit = c ? { x: c.x, y: c.y, z: c.z, dx: c.vx / l * .75 + Math.sin(ang) * .45, dy: c.vy / l * .6, dz: c.vz / l * .75 + Math.cos(ang) * .45, m } : { x: u.x, y: u.y + 1.15, z: u.z, dx: Math.sin(ang), dy: .1, dz: Math.cos(ang), m }; }
  const stun = (u, t) => { u.act = { k: 'stun', t: 0, dur: t }; u.block = false; }, down = u => { u.act = { k: 'down', t: 0, dur: 1.9 }; u.block = false; S.emit('down', { u }); };
  // ang = direction the blow travels. Returns what happened.
  function strike(a, b, ang, w, heavy, c = null) {
    const pow = c ? c.pow : 1;
    const front = Math.abs(adiff(b.yaw, ang + Math.PI)) < (usesShield(b) ? 1.35 : 1.05);
    if (b.block && front && !b.dead) {
      if (b.blkT < .22) { stun(a, .85); knock(b, c, ang, .35); S.emit('parry', { u: b, by: a, c }); return 'parry'; }
      knock(b, c, ang, heavy ? 1.1 : .6); const push = heavy ? 2.8 : 1.5; b.kx += Math.sin(ang) * push; b.kz += Math.cos(ang) * push;
      if (heavy) { stun(b, usesShield(b) ? .65 : .9); // a heavy blow smashes a guard open
        S.emit('break', { u: b, by: a, c }); return 'break'; }
      S.emit('clang', { u: b, by: a, c }); return 'block';
    }
    const behind = Math.abs(adiff(b.yaw, ang)) < 1.1, lying = b.act?.k === 'down';
    const did = hurt(b, w.dmg * (heavy ? 1.65 : 1) * (behind ? 1.25 : 1) * (lying ? 1.3 : 1) * pow, a, c && !c.stab ? ang + clamp(adiff(Math.atan2(c.vx, c.vz), ang), -.7, .7) : ang, (heavy ? 4.6 : 2.2) * (w === WEAPONS.mace ? 1.25 : 1), 'blade', c);
    if (did && !b.dead) { if (heavy && behind && a.prim === 'mace' && !a.disarmed) down(b); else if (b.act?.k !== 'down' && (heavy || !(b.act?.k === 'atk' && b.act.t > b.act.wind * .6))) stun(b, heavy ? .55 : .2 + .1 * pow); }
    return did ? 'hit' : 'miss';
  }
  function boom(x, y, z, r, dmg, by, team) {
    S.emit('boom', { x, y, z, r });
    around(x, z, r, (u, d) => { if (u.team === team && u !== by) return; const f = 1 - d / r * .7, a = Math.atan2(u.x - x, u.z - z); if (hurt(u, dmg * f * (u === by ? .5 : 1), by, a, 7 * f, 'boom') && !u.dead) { if (d < r * .6) down(u); u.burn = 2.5; u.burnBy = by; } });
    for (const it of S.items) if (it.k === 'barrel' && !it.gone && !it.lit && hyp(it.x - x, it.z - z) < r) it.lit = .25;
    S.fires.push({ x, z, y, r: r * .5, t: 5, by, team });
  }

  /* ---- actions, shared by the player and the AI ---- */
  const free = u => !u.dead && (!u.act || u.act.k === 'draw');
  const A = S.act = {
    attack(u) { // begins a swing. While u.hold stays true it charges into a heavy blow
      if (u.act || u.dead || u.rel > 0 && ranged(u)) return false; const rg = ranged(u);
      if (rg) { if (u.ammo <= 0) return false; u.act = { k: 'draw', t: 0, dur: u.ai ? rg.draw : rg.mine[0] }; u.block = false; return true; }
      const w = weap(u); const ns = styles(u.disarmed ? 'fists' : u.prim).length; u.combo = u.comboT > 0 ? (u.combo + 1) % Math.min(3, ns) : u.ai ? rnd() * Math.min(3, ns) | 0 : 0; if (u === S.player && S.inp.dir != null) u.combo = S.inp.dir % ns; else if (u.ai && ns > 3 && rnd() < .14) u.combo = 3; u.block = false;
      const slow = u.buff > 0 ? .85 : 1;
      u.act = { k: 'atk', t: 0, wind: w.wind * slow, wu: w.wind * .8 * slow, cut: w.cut * slow, rec: w.rec * slow, n: u.combo, heavy: false, charge: 0, hit: new Set(), pow: 1, drag: 0, w }; return true;
    },
    loose(u) { const rg = ranged(u); if (!rg || u.act?.k !== 'draw') return; const p = clamp(u.act.t / u.act.dur, 0, 1); u.act = null; if (p < .35) return; u.ammo--; u.rel = u.ai ? rg.rel * 1.9 : rg.mine[1]; const fire = u.fireAmmo > 0; if (fire) u.fireAmmo--;
      shoot(u, { k: u.sec === 'bow' ? 'arrow' : 'bolt', v: rg.v * (.55 + .45 * p), dmg: rg.dmg * (.4 + .6 * p), fire }); S.emit('loose', { u, k: u.sec }); },
    kick(u) { if (!free(u) || u.kickT > 0) return false; u.act = { k: 'kick', t: 0, dur: .6, hit: false }; u.kickT = 1.2; u.block = false; return true; },
    hurl(u) { if (!free(u) || !u.thr || u.thr.c <= 0) return false; u.act = { k: 'throw', t: 0, dur: .55, what: u.thr.k, done: false }; u.block = false; return true; },
    hurlWeapon(u) { if (!free(u) || u.disarmed || u.prim === 'fists' || u.slot !== 1) return false; u.act = { k: 'throw', t: 0, dur: .6, what: 'weapon', done: false }; u.block = false; return true; },
    cry(u) { if (!free(u) || u.cry > 0) return false; u.cry = 18; u.act = { k: 'cry', t: 0, dur: 1.1 }; let n = 0; around(u.x, u.z, 14, a => { if (a.team === u.team) { a.buff = 8; n++; if (a.ai && u === S.player) { a.lead = 14; } } }); S.emit('cry', { u, n }); return true; },
    gadget(u, i) { const g = u.gad[i]; if (!g || g.c <= 0 || !free(u)) return false; if (g.k === 'elixir' && u.hp >= full(u)) return false; g.c--; u.act = { k: 'use', t: 0, dur: .7, g: g.k, done: false }; u.block = false; return true; },
    interact(u) { const b = find(u); if (!b || !free(u)) return null;
      if (b.k === 'crate') { refill(u); S.emit('pick', { u, k: 'crate' }); return 'crate'; }
      b.gone = true; if (b.body) b.body[b.part] = true; u.act = null; u.block = false;
      if (WEAPONS[b.w]) { if (!u.disarmed && u.prim !== 'fists') drop(u, u.x, u.z); u.prim = b.w; u.disarmed = false; u.slot = 1; }
      else if (b.w === u.sec) u.ammo = SECOND[b.w].ammo; // the same bow: take his arrows
      else { drop(u, u.x, u.z, u.sec); u.sec = b.w; u.fireAmmo = 0; u.ammo = SECOND[b.w].ammo ? b.ammo || 8 : 0; u.slot = SECOND[b.w].ammo ? 2 : 1; }
      S.emit('pick', { u, k: b.w }); return b.w; },
    slot(u, n) { if (u.slot === n || u.act && u.act.k !== 'draw' || u.dead) return; u.act = null; u.slot = n; u.draw = .3; S.emit('swap', { u }); }
  };
  const useful = (u, it) => it.k === 'crate' || it.k === 'weapon' && (WEAPONS[it.w] ? u.disarmed || it.w !== u.prim : it.w !== u.sec || SECOND[it.w].ammo > u.ammo);
  function find(u) { // the item within reach that he is looking at most directly
    let b = null, bs = 1e9; for (const it of S.items) if (!it.gone && useful(u, it)) { const d = hyp(it.x - u.x, it.z - u.z); if (d > 2.6) continue; const s = d + Math.abs(adiff(Math.atan2(it.x - u.x, it.z - u.z), u.yaw)) * .7 + (it.w === 'shield' ? 1 : 0) - (u.disarmed && WEAPONS[it.w] ? 3 : 0); if (s < bs) { bs = s; b = it; } } return b; }
  const refill = u => { const s = SECOND[u.sec]; if (s?.ammo) u.ammo = s.ammo; if (u.thr) u.thr.c = THROWN[u.thr.k].c; };
  const drop = (u, x, z, w = u.prim) => S.items.push({ k: 'weapon', w, ammo: u.ammo, x, z, y: nav.h(x, z), t: 40, rot: R(0, TAU) });
  function shoot(u, o) {
    const cy = Math.cos(u.pitch), h = u.crouch ? 1.05 : 1.5; let dx = Math.sin(u.yaw) * cy, dy = Math.sin(u.pitch), dz = Math.cos(u.yaw) * cy;
    if (u.aimAt) { const sx = u.x, sy = u.y + h, sz = u.z; dx = u.aimAt.x - sx; dy = u.aimAt.y - sy; dz = u.aimAt.z - sz; const l = hyp(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l; }
    S.shots.push({ x: u.x + dx * .7, y: u.y + h + dy * .7, z: u.z + dz * .7, vx: dx * o.v, vy: dy * o.v + (o.up || 0), vz: dz * o.v, by: u, team: u.team, t: 0, ...o });
  }

  /* A swing carries the body with it: a short step, longer when a foe is just out of reach */
  function stepIn(u, a) {
    let gap = .12, best = a.w.reach + .95; around(u.x, u.z, best, (e, d) => { if (e.team !== u.team && d < best && Math.abs(adiff(Math.atan2(e.x - u.x, e.z - u.z), u.yaw)) < .6) { best = d; gap = clamp(d - a.w.reach * .78, 0, .75); } });
    const f = (gap + (a.heavy ? .22 : .08)) * 8.5; u.kx += Math.sin(u.yaw) * f; u.kz += Math.cos(u.yaw) * f;
  }
  /* Moves the real blade along its path and finds what it touches on the way */
  const po = new Float64Array(8), bw = new Float64Array(6), near = []; S.blade = (u, a) => { const wn = u.disarmed ? 'fists' : u.prim; swingPose(a, wn, po); if (wn === 'fists' && a.n === 1) { const h = jabHand(jab(a)); po[0] = h[0]; po[1] = h[1]; po[2] = h[2]; } return bladeWorld(u, po, bw); };
  function sweep(u, a, dt) {
    const wn = u.disarmed ? 'fists' : u.prim, stab = isStab(wn, a.n), [e0, e1] = EDGE[wn], p1 = progress(a), p0 = a.p ?? 0, n = Math.max(1, Math.ceil((p1 - p0) / .05)), sdt = dt / n, NS = 6; a.pv = a.pv || new Float64Array(NS * 3).fill(NaN);
    near.length = 0; around(u.x, u.z, a.w.reach + 1.1, (e, d) => { if (e.team !== u.team && !a.hit.has(e.id)) near.push(e); });
    for (let i = 1; i <= n; i++) {
      const p = p0 + (p1 - p0) * i / n; a.endP = p; const b = S.blade(u, a); a.endP = undefined; a.p = p; const live = p > .14 && p < .95, spd = .55 + .5 * Math.sin(Math.PI * p);
      for (let k = NS - 1; k >= 0; k--) {
        const q = e0 + (e1 - e0) * k / (NS - 1), x = b[0] + b[3] * q, y = b[1] + b[4] * q, z = b[2] + b[5] * q, vx = (x - a.pv[k * 3]) / sdt, vy = (y - a.pv[k * 3 + 1]) / sdt, vz = (z - a.pv[k * 3 + 2]) / sdt; a.pv[k * 3] = x; a.pv[k * 3 + 1] = y; a.pv[k * 3 + 2] = z; if (!live || vx !== vx) continue;
        if (k > 1 && nav.solidAt(x, y, z)) { a.endP = p; a.bn = 0; S.emit('scrape', { u, x, y, z }); return; } // stone and timber stop a sword
        for (const e of near) {
          if (e.dead || a.hit.has(e.id)) continue; const g = Math.atan2(e.x - u.x, e.z - u.z), lie = e.act?.k === 'down', guard = e.block && Math.abs(adiff(e.yaw, g + Math.PI)) < (usesShield(e) ? 1.35 : 1.05);
          const d = hyp(e.x - x, e.z - z), top = e.y + (lie ? .6 : e.crouch ? 1.38 : 1.86); if (d > (lie ? .65 : guard ? usesShield(e) ? .52 : .44 : y > e.y + 1.5 ? .22 : .3) || y > top || y < e.y - .1) continue;
          a.hit.add(e.id); const part = lie ? 'body' : y > e.y + 1.5 ? 'head' : y < e.y + .8 ? 'leg' : 'body', close = clamp(((u.vx - e.vx) * Math.sin(g) + (u.vz - e.vz) * Math.cos(g)) * .045, -.15, .25), haft = wn !== 'fists' && (stab ? k < NS - 2 : k === 0);
          const sh = guard ? 0 : .3, c = { x: x + (e.x - x) * sh, y, z: z + (e.z - z) * sh, vx, vy, vz, part, stab, pow: a.pow * (spd + close) * (haft ? .5 : 1) * (part === 'head' ? 1.4 : part === 'leg' ? .75 : 1) }, r = strike(u, e, g, a.w, a.heavy, c);
          if (r === 'miss') continue; if (u.act !== a) return;
          if (r === 'block' || r === 'break') { a.endP = p; a.bn = 0; u.kx -= Math.sin(g) * 1.2; u.kz -= Math.cos(g) * 1.2; return; }
          a.pow *= .6; a.drag = e.dead ? .035 : a.heavy ? .085 : .06; if (stab || a.pow < .3) { a.endP = p; a.t = a.wu + a.cut; return; } // it cut in; whatever is left carries on
        }
      }
      if (u === S.player && live) for (const it of S.items) if (it.k === 'barrel' && !it.gone && !it.lit) { const q = e0 + (e1 - e0) * .7; if (hyp(it.x - b[0] - b[3] * q, it.z - b[2] - b[5] * q) < .75 && b[1] + b[4] * q < it.y + 1.35) it.lit = .9; }
    }
  }

  function stepAct(u, dt) {
    const a = u.act; if (!a) return; a.t += dt;
    if (a.k === 'atk') {
      if (a.bn != null) { a.bn += dt; if (a.bn > .46) { u.act = null; u.comboT = .2; } return; }
      if (a.drag > 0) { const d = Math.min(dt, a.drag); a.drag -= d; a.t -= d * .86; } // the blade bites and slows
      if (a.t >= a.wu && u.hold && a.charge < .6 && !a.rel) { a.t = a.wu; a.charge += dt; if (a.charge > .22) a.heavy = true; return; }
      if (a.t < a.wu) return;
      if (!a.rel) { a.rel = true; S.emit('swing', { u, heavy: a.heavy }); stepIn(u, a); }
      if (a.p !== 1 && a.endP == null) sweep(u, a, dt); if (u.act !== a || a.bn != null) return;
      if (a.t > a.wu + a.cut + a.rec) { u.act = null; u.comboT = .45; }
    } else if (a.k === 'draw') { if (u.ai && a.t >= a.dur + .15) A.loose(u); }
    else if (a.k === 'kick') { if (!a.hit && a.t > .22) { a.hit = true; around(u.x, u.z, 1.9, e => { if (e.team === u.team) return; const g = Math.atan2(e.x - u.x, e.z - u.z); if (Math.abs(adiff(g, u.yaw)) > .8) return; const b = e.block; if (hurt(e, 8, u, g, 5.5, 'kick', { x: e.x, y: e.y + .95, z: e.z, vx: Math.sin(g), vy: .1, vz: Math.cos(g) }) && !e.dead) { stun(e, b ? 1.1 : .45); S.emit('kick', { u: e, by: u }); } }); } if (a.t > a.dur) u.act = null; }
    else if (a.k === 'throw') { if (!a.done && a.t > .3) { a.done = true; if (a.what === 'weapon') { shoot(u, { k: 'weapon', w: u.prim, v: 19, dmg: 70, up: 1.2 }); u.disarmed = true; } else { u.thr.c--; a.what === 'knives' ? shoot(u, { k: 'knife', v: 26, dmg: 34, up: .8 }) : shoot(u, { k: 'fireball', v: 19, dmg: 10, up: 2 }); } S.emit('throw', { u, k: a.what }); } if (a.t > a.dur) u.act = null; }
    else if (a.k === 'use') {
      if (!a.done && a.t > .45) { a.done = true; const fx = u.x + Math.sin(u.yaw) * 1.1, fz = u.z + Math.cos(u.yaw) * 1.1, y = nav.h(fx, fz), it = o => S.items.push({ x: fx, z: fz, y, team: u.team, by: u, rot: u.yaw, ...o });
        if (a.g === 'elixir') u.hp = full(u); if (a.g === 'fire') { u.fireAmmo = 10; if (u.sec !== 'shield') u.slot = 2; }
        if (a.g === 'apothecary') around(u.x, u.z, 8, e => { if (e.team === u.team && e.hp < full(e)) { if (e !== u) u.score += 15; e.hp = Math.min(full(e), e.hp + 55); } });
        if (a.g === 'banner') it({ k: 'banner', t: 45 }); if (a.g === 'crate') it({ k: 'crate', t: 90 }); if (a.g === 'barrel') it({ k: 'barrel', t: 120 }); S.emit('gadget', { u, k: a.g }); }
      if (a.t > a.dur) u.act = null;
    } else if (a.t > a.dur) { u.act = null; if (a.k === 'down') u.inv = .4; }
  }

  /* ---- movement ---- */
  const tmp = { x: 0, z: 0 };
  function move(u, dt) {
    const w = weap(u), k = u.act?.k; let mx = u.mvx, mz = u.mvz; const l = hyp(mx, mz); if (l > 1) { mx /= l; mz /= l; }
    const fwd = l > .1 ? Math.cos(adiff(Math.atan2(mx, mz), u.yaw)) : 0;
    u.runN = u.wantRun && l > .3 && fwd > .35 && !u.block && !u.crouch && (!k || k === 'atk') && !(ranged(u) && k === 'draw');
    let sp = (u.runN ? 5.7 : 3.1) * (u.slot === 1 ? w.spd : 1.02) * (u.sec === 'shield' && u.slot === 2 ? 1.06 : 1);
    if (u.crouch) sp *= .5; if (u.block) sp *= .62; if (fwd < -.2) sp *= .75; if (k === 'atk') sp *= .72; if (k === 'draw' || k === 'use') sp *= u.ai || k === 'use' ? .45 : .7; if (k === 'stun' || k === 'kick') sp *= .15; if (k === 'down') sp = 0; if (k === 'cry') sp *= .4; if (u.buff > 0) sp *= 1.08;
    const c = 1 - Math.exp(-(u.jy ? 2 : l > .1 ? 7.5 : 10) * dt); u.vx += (mx * sp - u.vx) * c; u.vz += (mz * sp - u.vz) * c;
    const q = Math.exp(-7 * dt); u.kx *= q; u.kz *= q;
    tmp.x = u.x + (u.vx + u.kx) * dt; tmp.z = u.z + (u.vz + u.kz) * dt; nav.collide(tmp, u.r);
    const ok = (x, z) => { const y = nav.h(x, z), d = hyp(x - u.x, z - u.z); return y > SEA + .15 && (y - u.y + (u.jy || 0)) < d * 1.25 + .02; };
    if (!ok(tmp.x, tmp.z)) { if (ok(tmp.x, u.z)) tmp.z = u.z; else if (ok(u.x, tmp.z)) tmp.x = u.x; else { tmp.x = u.x; tmp.z = u.z; } }
    const ox = u.x, oz = u.z; u.x = tmp.x; u.z = tmp.z; if (u.jy || u.jv) { u.jv -= 14 * dt; u.jy += u.jv * dt; if (u.jy <= 0) { u.jy = u.jv = 0; S.emit('land', { u }); } } u.y = nav.h(u.x, u.z) + (u.jy || 0); u.spd = hyp(u.x - ox, u.z - oz) / dt;
  }
  function separate() {
    for (const u of S.units) if (!u.dead) around(u.x, u.z, .95, (e, d) => { if (e.id <= u.id || d < .001) return; const m = u.r + e.r + .08; if (d < m) { const o = (m - d) * .5, ax = (e.x - u.x) / d * o, az = (e.z - u.z) / d * o; if (!nav.blocked(u.x - ax, u.z - az)) { u.x -= ax; u.z -= az; } if (!nav.blocked(e.x + ax, e.z + az)) { e.x += ax; e.z += az; } } });
  }

  /* ---- AI ---- */
  function choose(u) {
    let b = 0, bs = 1e9; for (const f of S.flags) { let d = f.D[Math.floor(u.z + HALF) * HALF * 2 + Math.floor(u.x + HALF)]; if (d > 1e8) d = hyp(f.x - u.x, f.z - u.z) * 1.5; let s = d + R(0, 45); const mine = f.own === u.team && Math.abs(f.p) > .99; if (mine) s += f.cnt[1 - u.team] ? 5 : u.role === 'guard' ? 25 : 95; s += Math.max(0, f.cnt[u.team] - 6) * 6; if (s < bs) { bs = s; b = f.i; } }
    u.obj = b; u.objT = R(9, 18);
  }
  function think(u) {
    const rg = SECOND[u.sec]?.ammo && u.ammo > 0;
    if (u.objT <= 0 || u.obj < 0) choose(u);
    if (u.tgt && (u.tgt.dead || hyp(u.tgt.x - u.x, u.tgt.z - u.z) > (rg ? 52 : 17))) u.tgt = null;
    let best = null, bd = 1e9; const view = rg ? 42 : 13; around(u.x, u.z, view, (e, d) => { if (e.team === u.team) return; const s = d + (e.mobbed || 0) * 1.6 + (e === u.tgt ? -2 : 0) + Math.abs(e.y - u.y) * 2; if (s < bd && (d < 7 || (e.id + u.id + (S.time * 5 | 0)) % 3 === 0 || e === u.tgt)) { bd = s; best = e; } });
    if (best) u.tgt = best;
    const t = u.tgt; u.d = t ? hyp(t.x - u.x, t.z - u.z) : 99; u.los = !!t && (u.d < 3 || nav.clear(u.x, u.z, t.x, t.z));
    if (rg) { u.canShoot = t && u.d > 6.5 && nav.sees(u.x, u.y + 1.55, u.z, t.x, t.y + 1.2, t.z); if (u.act === null) A.slot(u, u.canShoot ? 2 : 1); } else if (u.slot !== 1) A.slot(u, 1);
    if (u.gad[0]?.c && !u.act && (!t || u.d > 6)) { let n = 0; around(u.x, u.z, 8, e => { if (e.team === u.team && e.hp < 60) n++; }); if (n > 1) A.gadget(u, 0); }
    if (t && u.thr?.c && u.d > 5 && u.d < 13 && u.los && rnd() < .04 && !u.act && u.slot === 1) { aim(u, t, 26, .8); A.hurl(u); }
    // read the foe: block, or kick a guard open
    u.wantBlock = false;
    if (t && u.d < 4 && u.slot === 1) { const ta = t.act; if (ta?.k === 'atk' && !ta.stop && ta.bn == null && ta.t < ta.wu + ta.cut * .7 && Math.abs(adiff(Math.atan2(u.x - t.x, u.z - t.z), t.yaw)) < .9) { if (u.guess !== ta) { u.guess = ta; u.guessOk = rnd() < .22 + u.skill * .6; } u.wantBlock = u.guessOk; } else if (usesShield(u) && u.atkCd > .25 && rnd() < .5) u.wantBlock = true; if (t.block && u.d < 1.7 && rnd() < .06 + u.skill * .1) A.kick(u); }
    else if (usesShield(u) && t && ranged(t) && u.d < 30) u.wantBlock = true;
  }
  function aim(u, t, v, up = 0) { const d = Math.max(.1, hyp(t.x - u.x, t.z - u.z)), T = d / v, e = (1.15 - u.skill) * .035; const tx = t.x + t.vx * T * .9, tz = t.z + t.vz * T * .9; u.wantYaw = Math.atan2(tx - u.x, tz - u.z) + R(-e, e); const dy = t.y + 1.15 - (u.y + 1.5) + .5 * G9 * T * T - up * T; u.pitch = Math.atan2(dy, d) + R(-e, e) * .6; }
  /* When a side is down to its last men, both leave their flags and seek each other, so a battle always ends. One path field at a time. */
  const hunt = [null, null]; let huntT = 0, huntSide = 0;
  function seek(dt) {
    if (!once || S.over || Math.min(...S.tickets) > Math.max(3, S.maxT * .2) || (huntT -= dt) > 0) return; huntT = .8; const t = huntSide = 1 - huntSide; let best = null, bd = 1e9;
    for (const a of S.units) if (a.team === t && !a.dead) for (const e of S.units) if (e.team !== t && !e.dead) { const d = hyp(a.x - e.x, a.z - e.z); if (d < bd) { bd = d; best = e; } }
    if (best) hunt[t] = nav.field(best.x, best.z);
  }
  function stepAI(u, dt) {
    u.thT -= dt; u.objT -= dt; u.atkCd -= dt; u.lead = Math.max(0, (u.lead || 0) - dt);
    if (u.thT <= 0) { u.thT = .14 + rnd() * .08; think(u); }
    const t = u.tgt && !u.tgt.dead ? u.tgt : null; let mx = 0, mz = 0, run = false; u.hold = false;
    // a badly hurt man may lose his nerve, once in a life
    if (t && !u.shaken && u.hp < 30 && u.d < 6) { u.shaken = true; if ((u.id * .618 + u.deaths * .37) % 1 < .4) u.flee = 4 + (u.id % 5); }
    if (u.flee > 0) { u.flee -= dt; u.log.fled += dt; const D = baseD[u.team]; nav.flow(D, u.x, u.z, out); mx = out.x; mz = out.z; u.wantYaw = Math.atan2(mx, mz); run = true; u.wantBlock = false; }
    else if (t && u.slot === 2 && ranged(u)) {
      if (!u.act && u.rel <= 0 && u.canShoot) A.attack(u); if (u.act?.k === 'draw') aim(u, t, SECOND[u.sec].v); else u.wantYaw = Math.atan2(t.x - u.x, t.z - u.z);
      if (u.d > 34) { mx = Math.sin(u.wantYaw) * .7; mz = Math.cos(u.wantYaw) * .7; }
    } else if (t && u.los && (u.d < 12 || !S.flags[u.obj] || u.d < 5)) {
      const g = Math.atan2(t.x - u.x, t.z - u.z), w = weap(u), want = w.reach * .88; u.wantYaw = g; u.pitch = Math.atan2(t.y - u.y - (t.act?.k === 'down' ? .75 : 0), Math.max(u.d, .8)); const s = Math.sin(g), c = Math.cos(g);
      const go = u.atkCd < .35 ? want : want + 1.2;
      if (u.d > go) { const f = u.d > 4.5 ? 1 : .8; mx = s * f; mz = c * f; run = u.d > 5; } else if (u.d < go * .6) { mx = -s * .7; mz = -c * .7; }
      if (u.d < 5) { mx += c * u.side * .38; mz -= s * u.side * .38; if (rnd() < dt * .5) u.side *= -1; }
      if (!u.act && u.atkCd <= 0 && u.d < w.reach + .15 && !u.block && Math.abs(adiff(g, u.yaw)) < .5) { if (A.attack(u)) { u.heavyAI = rnd() < .16; u.atkCd = w.wind * .8 + w.cut + w.rec + (rnd() < .35 + u.skill * .25 ? .05 : R(.45, 1.5) * (1.4 - u.skill * .7)); } }
      u.hold = u.heavyAI && u.act?.k === 'atk' && u.act.charge < .5;
    } else {
      const f = S.flags[u.obj], p = S.player, H = hunt[u.team];
      if (u.lead > 0 && p && !p.dead && hyp(p.x - u.x, p.z - u.z) > 4 && nav.clear(u.x, u.z, p.x, p.z)) { const g = Math.atan2(p.x - u.x, p.z - u.z); mx = Math.sin(g); mz = Math.cos(g); run = true; u.wantYaw = g; }
      else if (H) { nav.flow(H, u.x, u.z, out); mx = out.x; mz = out.z; u.wantYaw = Math.atan2(mx, mz); run = true;
        if (u.spd < .3) { u.stuck += dt; if (u.stuck > .7) { u.jink = .6; u.jinkA = R(0, TAU); u.stuck = 0; } } else u.stuck = 0;
        if (u.jink > 0) { u.jink -= dt; mx = Math.sin(u.jinkA); mz = Math.cos(u.jinkA); } }
      else if (f) { const d = hyp(f.x - u.x, f.z - u.z), hold = 2.5 + (u.id % 5) * 1.2;
        if (d > hold) { nav.flow(f.D, u.x, u.z, out); mx = out.x; mz = out.z; u.wantYaw = Math.atan2(mx, mz); run = true; }
        else { u.wantYaw += Math.sin(S.time * .4 + u.id) * dt * .6; if (f.own === u.team && Math.abs(f.p) > .99 && u.role === 'attack') u.objT = Math.min(u.objT, 1); }
        if (u.spd < .3 && d > hold) { u.stuck += dt; if (u.stuck > .7) { u.jink = .6; u.jinkA = R(0, TAU); u.stuck = 0; } } else u.stuck = 0;
        if (u.jink > 0) { u.jink -= dt; mx = Math.sin(u.jinkA); mz = Math.cos(u.jinkA); } }
    }
    around(u.x, u.z, 1.5, (e, d) => { if (e !== u && e.team === u.team && d > .01) { const f = (1.5 - d) * .55 / d; mx += (u.x - e.x) * f; mz += (u.z - e.z) * f; } });
    u.mvx = mx; u.mvz = mz; u.wantRun = run;
    const wb = u.wantBlock && !u.act; if (wb && !u.block) u.blkT = rnd() < u.skill * .3 ? 0 : .3; u.block = wb; if (u.block) u.blkT += dt;
    const ty = adiff(u.wantYaw, u.yaw), lim = (u.act?.k === 'atk' && u.act.rel ? 2 : 8) * dt; if (u.act?.k !== 'stun' && u.act?.k !== 'down') u.yaw += clamp(ty, -lim, lim);
  }
  function stepPlayer(p, dt) {
    const I = S.inp; p.mvx = I.mx; p.mvz = I.mz; p.wantRun = I.run; p.crouch = I.crouch && !I.run; p.pitch = I.pitch;
    if (p.act?.k !== 'down') { const cutting = p.act?.k === 'atk' && p.act.rel, lim = (cutting ? 3.2 : p.act?.k === 'stun' ? 5 : 13) * dt; p.yaw += clamp(adiff(I.yaw, p.yaw), -lim, lim); }
    if (I.jump > 0) { I.jump -= dt; if (!p.jy && !p.jv && !p.block && !['down', 'stun', 'use', 'cry'].includes(p.act?.k)) { p.jv = 4.7; I.jump = 0; S.emit('jump', { u: p }); } }
    if (p.wantSlot && (!p.act || p.act.k === 'draw')) { A.slot(p, p.wantSlot); p.wantSlot = 0; } const rg = ranged(p); p.hold = I.atk;
    if (I.atkP > 0) { I.atkP -= dt; if (A.attack(p)) I.atkP = 0; }
    if (rg && p.act?.k === 'draw' && !I.atk && p.act.t >= p.act.dur * .7) A.loose(p);
    const wb = I.block && !rg && (!p.act); if (wb && !p.block) p.blkT = 0; p.block = wb; if (wb) p.blkT += dt;
  }

  /* ---- frame ---- */
  S.step = dt => {
    S.time += dt; regrid();
    for (const u of S.units) u.mobbed = 0; for (const u of S.units) if (!u.dead && u.tgt) u.tgt.mobbed++;
    for (const u of S.units) {
      if (u.dead) { u.deadT += dt; u.resp -= dt; if (u.ai && (!once || u === S.player) && u.resp <= 0 && !S.over && S.tickets[u.team] > 0) respawnAI(u); continue; }
      u.inv -= dt; u.hurtT -= dt; u.kickT -= dt; u.comboT -= dt; u.rel -= dt; u.cry -= dt; u.buff -= dt; u.draw -= dt;
      if (u.burn > 0) { u.burn -= dt; hurt(u, 7 * dt, u.burnBy, u.yaw, 0, 'burn'); if (u.dead) continue; }
      if (!S.over || u.ai) u.ai ? stepAI(u, dt) : stepPlayer(u, dt); else { u.mvx = u.mvz = 0; u.block = false; }
      stepAct(u, dt); if (!u.dead) move(u, dt);
    }
    separate();
    for (const s of S.shots) {
      s.t += dt; const px = s.x, py = s.y, pz = s.z, k = s.k === 'arrow' || s.k === 'bolt'; s.vy -= G9 * dt * (k ? 1 : 1.2);
      const L = hyp(s.vx, s.vy, s.vz) * dt, n = Math.max(1, Math.ceil(L / .35));
      for (let i = 1; i <= n && !s.gone; i++) {
        s.x = px + s.vx * dt * i / n; s.y = py + s.vy * dt * i / n; s.z = pz + s.vz * dt * i / n;
        around(s.x, s.z, .4, e => { if (s.gone || e.team === s.team || e.inv > 0) return; const lie = e.act?.k === 'down', top = e.y + (lie ? .5 : e.crouch ? 1.3 : 1.88); if (s.y < e.y || s.y > top) return; s.gone = true; const a = Math.atan2(s.vx, s.vz), front = Math.abs(adiff(e.yaw, a + Math.PI)) < 1.1;
          if (s.k === 'fireball') return;
          if ((e.block && front && usesShield(e)) || (e.sec === 'shield' && !usesShield(e) && !front && Math.abs(adiff(e.yaw, a)) < .8 && rnd() < .7)) { knock(e, { x: s.x, y: s.y, z: s.z, vx: s.vx, vy: s.vy, vz: s.vz }, a, .3); S.emit('lodge', { u: e, s, shield: usesShield(e) ? 1 : 2 }); S.emit('clang', { u: e, shot: 1, c: s }); return; }
          const head = s.y > e.y + 1.52 && !e.crouch; hurt(e, s.dmg * (head ? 1.6 : 1), s.by, a, 1.8, s.k, { x: s.x, y: s.y, z: s.z, vx: s.vx, vy: s.vy, vz: s.vz }); S.emit('lodge', { u: e, s, shield: 0 }); if (head && s.by === S.player) S.emit('head', { u: e }); if (!e.dead) { if (s.fire) { e.burn = 4; e.burnBy = s.by; } if (s.dmg > 30 && !e.act) stun(e, .25); } });
        if (s.gone) break;
        for (const it of S.items) if (it.k === 'barrel' && !it.gone && !it.lit && hyp(it.x - s.x, it.z - s.z) < .5 && s.y < it.y + 1) { it.lit = .1; s.gone = true; }
        const gy = nav.h(s.x, s.z); if (!s.gone && (s.y < gy || nav.solidAt(s.x, s.y, s.z))) { s.gone = true; S.emit('stick', { s, ground: s.y < gy + .05 }); if (s.k === 'weapon') S.items.push({ k: 'weapon', w: s.w, x: px, z: pz, y: nav.h(px, pz), t: 40, rot: rnd() * TAU }); }
      }
      if (s.gone && s.k === 'fireball') boom(s.x, s.y, s.z, 3.6, 48, s.by, s.team); else if (s.gone && s.fire) S.fires.push({ x: s.x, z: s.z, y: s.y, r: .7, t: 3, by: s.by, team: s.team });
      if (s.gone && s.k === 'weapon' && !S.items.some(i => !i.body && i.w === s.w && hyp(i.x - s.x, i.z - s.z) < 1.5)) S.items.push({ k: 'weapon', w: s.w, x: s.x, z: s.z, y: nav.h(s.x, s.z), t: 40, rot: rnd() * TAU });
      if (s.t > 6 || s.y < -3) s.gone = true;
    }
    S.shots = S.shots.filter(s => !s.gone);
    for (const it of S.items) { it.t -= dt; if (it.t <= 0) it.gone = true; if (it.lit != null) { it.lit -= dt; if (it.lit <= 0 && !it.gone) { it.gone = true; boom(it.x, it.y + .4, it.z, 6, 105, it.by, it.team); } }
      if (it.k === 'banner') around(it.x, it.z, 9, e => { if (e.team === it.team) e.hp = Math.min(full(e), e.hp + 5 * dt); }); if (it.k === 'crate') around(it.x, it.z, 2, e => { if (e.ai && e.team === it.team) refill(e); }); }
    S.items = S.items.filter(i => !i.gone);
    for (const f of S.fires) { f.t -= dt; around(f.x, f.z, f.r, e => { if (e.team !== f.team && Math.abs(e.y - f.y) < 1.5) { e.burn = Math.max(e.burn, 1.5); e.burnBy = f.by; } }); for (const it of S.items) if (it.k === 'barrel' && !it.lit && hyp(it.x - f.x, it.z - f.z) < f.r) it.lit = .5; } S.fires = S.fires.filter(f => f.t > 0);
    seek(dt);
    /* flags */
    if (!S.over) {
      const own = [0, 0];
      for (const f of S.flags) {
        f.cnt[0] = f.cnt[1] = 0; around(f.x, f.z, FLAG_R, u => { f.cnt[u.team]++; u.log.post += dt; }); const d = clamp(f.cnt[1] - f.cnt[0], -4, 4), was = f.own; f.p = clamp(f.p + d * dt / 14, -1, 1);
        if (f.own === 0 && f.p >= 0 || f.own === 1 && f.p <= 0) { f.own = -1; S.emit('lost', { f, team: was }); } if (f.own < 0 && Math.abs(f.p) >= 1) { f.own = f.p > 0 ? 1 : 0; around(f.x, f.z, FLAG_R, u => { if (u.team === f.own) u.score += 200; }); S.emit('taken', { f, team: f.own }); }
        if (f.own >= 0) own[f.own]++;
      }
      S.own = own; const lead = own[0] - own[1]; if (once) S.tickets = [0, 1].map(t => S.units.reduce((n, u) => n + (u.team === t && !u.dead), 0)); else if (lead) S.tickets[lead > 0 ? 1 : 0] = Math.max(0, S.tickets[lead > 0 ? 1 : 0] - Math.abs(lead) * dt * .16);
      let win = S.tickets[0] <= 0 ? 1 : S.tickets[1] <= 0 ? 0 : null; for (const t of [0, 1]) if (own[t] === S.flags.length) win = t; if (win != null) { S.over = { win, all: own[win] === S.flags.length }; S.emit('over', S.over); }
    }
  };
  S.around = around; S.hurt = hurt; S.strike = strike; S.boom = boom; S.baseD = baseD; S.nearItem = u => find(u);
  regrid(); return S;
}
