// Keeps the game smooth: draws fewer pixels when frames come late, more again when there is room.
const STEPS = [1, .85, .72, .62, .54];
export class Adapt {
  constructor() { this.i = 0; this.floor = STEPS.length - 1; this.top = 0; this.slow = 0; this.good = 0; this.wait = 2; this.from = null; }
  get scale() { return STEPS[this.i]; }
  /** Call once a second with the frame rate. True when the scale has changed. */
  second(fps) {
    if (this.wait > 0) { this.wait--; return false; }
    if (this.from) { const { fps: f0, i } = this.from; if (this.i - i >= 2 || this.i === this.floor) { this.from = null; if (fps < f0 * 1.08) { this.i = i; this.floor = i; this.wait = 1; this.slow = 0; return true; } } } // fewer pixels did not help, so give them back
    if (fps < 50) { this.good = 0; if (++this.slow >= 2 && this.i < this.floor) { this.from = this.from || { fps, i: this.i }; if (this.raised) { this.top = this.i + 1; this.raised = false; } this.i = Math.min(this.floor, this.i + (fps < 38 ? 2 : 1)); this.slow = 0; this.wait = 1; return true; } return false; }
    this.slow = 0; this.from = null; if (fps >= 57 && ++this.good >= 12 && this.i > this.top) { this.i--; this.good = 0; this.wait = 1; this.raised = true; return true; } return false;
  }
}
