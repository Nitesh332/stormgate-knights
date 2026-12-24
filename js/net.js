// Downloads that survive bad internet: a file that stops moving is dropped and asked for again.
const pause = ms => new Promise(r => setTimeout(r, ms));
let active = 0; const queue = [];
const enter = max => active < max ? (active++, null) : new Promise(r => queue.push(r)), leave = () => { const n = queue.shift(); if (n) n(); else active--; };

const moved = [0, 0, 0]; const now = () => performance.now(); // when a file last got a piece, on each connection
/* Three ways to a file. 0: the usual connection. 1: the copy of the site at bootSpare, if there is one. 2: a second connection, which browsers keep for requests without cookies. */
let line = globalThis.bootLine || 0; const next = l => { l = (l + 1) % 3; return l === 1 && !globalThis.bootSpare ? 2 : l; }, via = (url, l) => l === 1 ? url.replace(globalThis.bootHome, globalThis.bootSpare) : url;

/* All files share one connection, and that can go silent as a whole. So a try ends when its own file stands still for idle ms, or when nothing at all has moved for dead ms. */
async function once(url, idle, dead, fetchIt, l) {
  const c = new AbortController(), began = now(); let own = began; const t = setInterval(() => { const n = now(); if (n - own > idle || n - Math.max(moved[l], began) > dead) c.abort(new Error('stalled')); }, Math.min(200, dead / 4)); const stalled = new Promise((_, no) => c.signal.addEventListener('abort', () => no(c.signal.reason))); stalled.catch(() => {});
  try {
    const r = await Promise.race([fetchIt(via(url, l), { signal: c.signal, credentials: l ? 'omit' : 'same-origin' }), stalled]); own = moved[l] = now(); if (!r.ok) throw Object.assign(new Error(`${r.status} ${url}`), { gone: r.status === 404 || r.status === 410 });
    const parts = [], rd = r.body.getReader(); for (;;) { const { done, value } = await Promise.race([rd.read(), stalled]); own = moved[l] = now(); if (done) break; parts.push(value); } return new Blob(parts, { type: r.headers.get('content-type') || '' });
  } finally { clearInterval(t); }
}
/** The file as a Blob. idle and dead, in ms, grow with every try. When a connection stalls, all files after that take the next way. */
export async function get(url, { tries = 6, idle = 4500, dead = Math.min(idle, 2200), rest = 300, max = 8, onRetry = () => {}, fetchIt = (u, o) => fetch(u, o) } = {}) {
  let err; for (let i = 0; i < tries; i++) {
    if (i) { onRetry(url, i); await pause(rest * 2 ** (i - 1) * (.7 + Math.random() * .6)); for (let k = 0; k < 120 && globalThis.navigator?.onLine === false; k++) await pause(1000); }
    await enter(max); const l = line; try { return await once(url, idle * (1 + i * .5), dead * (1 + i), fetchIt, l); } catch (e) { err = e; if (l === line && !e.gone) line = next(l); if (e.gone) break; } finally { leave(); }
  } throw err;
}
