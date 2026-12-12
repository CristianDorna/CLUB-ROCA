// Sitio en construcción: este service worker reemplaza al de la versión anterior,
// borra todo lo que había guardado, se da de baja y recarga las pestañas abiertas.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const claves = await caches.keys();
    await Promise.all(claves.map(clave => caches.delete(clave)));
    await self.registration.unregister();
    const pestañas = await self.clients.matchAll({ type: "window" });
    pestañas.forEach(pestaña => pestaña.navigate(pestaña.url));
  })());
});
