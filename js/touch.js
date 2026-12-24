// Thumb controls. The stick starts wherever the thumb lands; every other finger turns the view, also while it holds a button.
// Fingers report in jumps, so both are eased a little each frame: no steps, and too short a delay to feel.
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const REACH = 52, DEAD = .12, RUN_ON = 1.02, RUN_OFF = .85, TRAIL = 1.7, LOCK = 2;
export class Touch {
  constructor() { this.look = new Map(); this.reset(); }
  reset() { this.id = null; this.mx = this.my = this.tx = this.ty = this.kx = this.ky = 0; this.bx = this.by = 0; this.run = this.over = this.locked = false; this.look.clear(); this.px = this.py = 0; }
  stick(id, x, y) { if (this.id != null) return false; this.id = id; this.unlock(); this.bx = x; this.by = y; this.aim(x, y); return true; }
  unlock() { if (this.locked) { this.locked = this.run = false; if (this.id == null) this.ty = 0; } }
  /** slop: how far a finger on a button moves before it turns the view, so a tap never shakes the aim. */
  finger(id, x, y, t = 0, slop = 0) { this.look.set(id, { x, y, t, v: 0, slop }); }
  aim(x, y) {
    let dx = x - this.bx, dy = y - this.by, d = Math.hypot(dx, dy); const far = REACH * (d > 0 && -dy / d > .8 ? 2.6 : TRAIL); // upwards there is room to reach the lock
    if (d > far) { this.bx += dx * (1 - far / d); this.by += dy * (1 - far / d); dx *= far / d; dy *= far / d; d = far; } // the stick follows a thumb that slides away
    const l = d / REACH, u = d ? 1 / d : 0, m = clamp((l - DEAD) / (1 - DEAD), 0, 1), k = Math.min(l, 1); this.tx = dx * u * m; this.ty = dy * u * m; this.kx = dx * u * k; this.ky = dy * u * k;
    const ahead = d > 0 && -dy / d > .6; this.run = ahead && l > (this.run ? RUN_OFF : RUN_ON); // a full push forward runs
    this.over = ahead && l > LOCK; // on the lock: let go here and he keeps running
  }
  /** Returns the finger's movement when it turns the view, else null. */
  move(id, x, y, t = 0) {
    if (id === this.id) { this.aim(x, y); return null; } const f = this.look.get(id); if (!f) return null;
    let dx = x - f.x, dy = y - f.y; if (f.slop) { const d = Math.hypot(dx, dy); if (d < f.slop) return null; dx *= 1 - f.slop / d; dy *= 1 - f.slop / d; f.slop = 0; }
    const ms = clamp(t - f.t, 4, 60), v = Math.hypot(dx, dy) / ms; f.v += (v - f.v) * .5; f.x = x; f.y = y; f.t = t; const g = .72 + .75 * clamp((f.v - .12) / 1.1, 0, 1); // slow finger: fine aim, quick finger: big turn
    this.px += dx * g; this.py += dy * g; return { dx, dy };
  }
  end(id) { if (id === this.id) { this.id = null; this.tx = this.ty = this.kx = this.ky = 0; this.locked = this.run = this.over; this.over = false; if (this.locked) this.ty = -1; } this.look.delete(id); }
  /** One frame: eases the stick and hands out the turn that is due. */
  frame(dt) {
    const a = 1 - Math.exp(-dt / .03), b = 1 - Math.exp(-dt / .02); this.mx += (this.tx - this.mx) * a; this.my += (this.ty - this.my) * a; if (this.id == null && Math.hypot(this.mx, this.my) < .03) this.mx = this.my = 0;
    let x = this.px * b, y = this.py * b; if (Math.abs(this.px) + Math.abs(this.py) < .05) { x = this.px; y = this.py; } this.px -= x; this.py -= y; return { x, y };
  }
}
