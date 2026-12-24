// Downloads that survive bad internet: a file that stops moving is dropped and asked for again.
const pause = ms => new Promise(r => setTimeout(r, ms));
let active = 0; const queue = [];
const enter = max => active < max ? (active++, null) : new Promise(r => queue.push(r)), leave = () => { const n = queue.shift(); if (n) n(); else active--; };

async function once(url, idle, fetchIt) {
  const c = new AbortController(); let t; const alive = () => { clearTimeout(t); t = setTimeout(() => c.abort(new Error('stalled')), idle); }; let stop; const stalled = new Promise((_, no) => { stop = () => no(c.signal.reason); c.signal.addEventListener('abort', stop); }); stalled.catch(() => {}); alive();
  try {
    const r = await Promise.race([fetchIt(url, { signal: c.signal }), stalled]); if (!r.ok) throw Object.assign(new Error(`${r.status} ${url}`), { gone: r.status === 404 || r.status === 410 });
    const parts = [], rd = r.body.getReader(); for (;;) { alive(); const { done, value } = await Promise.race([rd.read(), stalled]); if (done) break; parts.push(value); } return new Blob(parts, { type: r.headers.get('content-type') || '' });
  } finally { clearTimeout(t); }
}
/** The file as a Blob. idle: how long it may stand still, in ms; it grows with every try. */
export async function get(url, { tries = 6, idle = 7000, rest = 400, max = 8, onRetry = () => {}, fetchIt = (u, o) => fetch(u, o) } = {}) {
  let err; for (let i = 0; i < tries; i++) {
    if (i) { onRetry(url, i); await pause(rest * 2 ** (i - 1) * (.7 + Math.random() * .6)); for (let k = 0; k < 120 && globalThis.navigator?.onLine === false; k++) await pause(1000); }
    await enter(max); try { return await once(url, idle * (1 + i * .5), fetchIt); } catch (e) { err = e; if (e.gone) break; } finally { leave(); }
  } throw err;
}
