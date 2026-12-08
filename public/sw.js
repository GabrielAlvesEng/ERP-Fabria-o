// ERP Fabriaço: serviço que recebe os avisos (comunicados) com o ERP fechado (src/modules/comunicacao/push.ts).
// Decisão 150: o ERP também abre sem internet (o operador do munck aponta na obra sem sinal).
// Páginas: tenta a rede e guarda a última cópia; sem rede, usa a cópia. Arquivos do app (js, css, fontes, ícones,
// com nome único a cada versão): usa a cópia e guarda na primeira vez. Só o próprio site; o banco nunca é guardado aqui.
const CACHE = 'erp-app-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !url.href.startsWith(self.registration.scope)) return;
  if (req.mode === 'navigate') {
    // Todas as telas são o mesmo index.html (o roteamento é no navegador).
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const r = await fetch(req);
        if (r.ok) await cache.put(self.registration.scope, r.clone());
        return r;
      } catch {
        return (await cache.match(self.registration.scope)) || (await cache.match(req)) || Response.error();
      }
    })());
    return;
  }
  if (/\.(js|css|woff2?|png|svg|ico|webmanifest|json)$/.test(url.pathname)) {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const guardado = await cache.match(req);
      const buscar = fetch(req).then((r) => { if (r.ok) cache.put(req, r.clone()); return r; });
      if (guardado) { buscar.catch(() => {}); return guardado; }
      return buscar;
    })());
  }
});

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { corpo: e.data ? e.data.text() : '' }; }
  const url = new URL(d.url || '', self.registration.scope).href;
  e.waitUntil(self.registration.showNotification(d.titulo || 'ERP Fabriaço', {
    body: d.corpo || '',
    icon: new URL('icones/icone-192.png', self.registration.scope).href,
    badge: new URL('icones/badge-96.png', self.registration.scope).href,
    tag: d.tag || undefined,
    renotify: Boolean(d.tag),
    requireInteraction: Boolean(d.urgente),
    data: { url },
  }));
});

// Tocar no aviso: usa a janela do ERP que já estiver aberta (o app vai até o comunicado) ou abre uma nova.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || self.registration.scope;
  e.waitUntil((async () => {
    const janelas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const erp = janelas.find((j) => j.url.startsWith(self.registration.scope));
    if (erp) {
      erp.postMessage({ tipo: 'abrir', url });
      return erp.focus();
    }
    return self.clients.openWindow(url);
  })());
});
