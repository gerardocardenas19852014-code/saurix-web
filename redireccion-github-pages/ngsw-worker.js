// Retiro de la copia guardada por versiones anteriores: borra su caché, se da de baja y recarga las pestañas abiertas,
// que entonces reciben la página de cambio de dirección. Debe conservar este nombre: es el que buscan los navegadores.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const c of await caches.keys()) if (c.startsWith('ngsw:')) await caches.delete(c);
  await self.registration.unregister();
  for (const p of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) p.navigate(p.url).catch(() => undefined);
})()));
