// Keeps the page itself on the device. The newest page is always asked for first; the kept one opens only when the internet is silent or gone.
const KEEP = 'page-1', key = u => { const p = new URL(u).pathname; return p.endsWith('/index.html') ? p.slice(0, -10) : p; };
addEventListener('install', e => { skipWaiting(); e.waitUntil(caches.open(KEEP).then(c => c.addAll(['./', 'style.css'])).catch(() => {})); });
addEventListener('activate', e => e.waitUntil(Promise.all([clients.claim(), caches.keys().then(l => Promise.all(l.filter(k => k !== KEEP && k.startsWith('page-')).map(k => caches.delete(k))))])));
addEventListener('fetch', e => {
  const { method, url, mode } = e.request, k = key(url), root = new URL('./', location.href); if (method !== 'GET' || new URL(url).origin !== root.origin || !(mode === 'navigate' && k === root.pathname || k === root.pathname + 'style.css')) return;
  const net = fetch(url, { cache: 'no-cache', credentials: 'same-origin' }).then(async r => { if (r.ok) { const b = await r.clone().arrayBuffer(); const c = await caches.open(KEEP); await c.put(k, new Response(b, { headers: r.headers })); return new Response(b, { headers: r.headers }); } return r; }), kept = () => caches.open(KEEP).then(c => c.match(k));
  e.waitUntil(net.catch(() => {})); e.respondWith(Promise.race([net, new Promise(r => setTimeout(r, 2500)).then(kept).then(r => r || net)]).catch(async err => { const r = await kept(); if (r) return r; throw err; }));
});
