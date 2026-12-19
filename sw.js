// Tiene una copia dell'app sul dispositivo: senza rete si apre comunque.
// Prima prova la rete (così gli aggiornamenti arrivano subito), poi usa la copia salvata.
const NOME = 'mnt-app-1';
const ESTERNI = ['cdn.sheetjs.com', 'cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(k => Promise.all(k.filter(n => n !== NOME).map(n => caches.delete(n)))).then(() => self.clients.claim())
));

self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET') return;
  const mio = u.origin === self.location.origin;
  if (!mio && !ESTERNI.includes(u.hostname)) return;   // database e mappe: sempre in rete
  if (mio && u.pathname.endsWith('/versione.json')) return; // il controllo aggiornamenti non usa la copia
  e.respondWith((async () => {
    const cache = await caches.open(NOME);
    const chiave = mio ? u.origin + u.pathname : r.url;
    const salvata = await cache.match(chiave, { ignoreSearch: false }) || (r.mode === 'navigate' ? await cache.match(u.origin + u.pathname.replace(/[^/]*$/, '')) : null);
    const rete = fetch(r).then(res => { if (res.ok || res.type === 'opaque') cache.put(chiave, res.clone()); return res; });
    if (!salvata) return rete;
    // con poco segnale non si aspetta all'infinito: dopo 4 secondi si usa la copia
    return Promise.race([rete.catch(() => salvata), new Promise(ok => setTimeout(() => ok(salvata), 4000))]);
  })());
});
