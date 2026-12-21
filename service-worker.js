// Al subir este número, poner el mismo en el "?v=" de styles.css y de los .js en todas las páginas:
// así el navegador y Cloudflare piden los archivos nuevos en vez de usar copias guardadas.
const CACHE_NAME = "club-roca-v132";
const APP_FILES = [
  "./",
  "./index.html",
  "./futbol-infantil.html",
  "./futbol-femenino.html",
  "./arqueria.html",
  "./taekwondo.html",
  "./pileta.html",
  "./tienda.html",
  "./turnos.html",
  "./turnos.js",
  "./tienda-productos.js",
  "./tienda.js",
  "./socios.html",
  "./directivos.html",
  "./socios.js",
  "./socios-config.js",
  "./socios-directivos.js",
  "./socios-libro.js",
  "./socios-turnos.js",
  "./styles.css",
  "./app.js",
  "./telefonos.js",
  "./manifest.webmanifest",
  "./fotos/app-icono-club-180.png",
  "./fotos/app-icono-club-192.png",
  "./fotos/app-icono-club-512.png",
  "./fotos/actividades.jpg",
  "./fotos/actividades lunes.jpg",
  "./fotos/actividades martes.jpg",
  "./fotos/actividades miercoles.jpg",
  "./fotos/actividades jueves.jpg",
  "./fotos/actividades viernes.jpg",
  "./fotos/actividades sabado domingo.jpg",
  "./fotos/buffet-patio.jpg",
  "./fotos/cancha escudo.jpg",
  "./fotos/cartel entrada 2.jpg",
  "./fotos/cartel entrada.jpg",
  "./fotos/casona-jardin.jpg",
  "./fotos/casona.jpg",
  "./fotos/futbol basquet.jpg",
  "./fotos/futbol roca 2.jpg",
  "./fotos/futbol roca.jpg",
  "./fotos/gorra.jpeg",
  "./fotos/sponsor motorarg.png",
  "./fotos/logo ferrocarril gral roca.jpg",
  "./fotos/escudo.svg",
  "./fotos/carnet-plantilla.png",
  "./fotos/carnet-jugador-plantilla.png",
  "./fotos/arqueria-mural.jpg",
  "./fotos/pared arqueria.jpg",
  "./fotos/pared canchita nueva.jpg",
  "./fotos/paddle-cancha.jpg",
  "./fotos/quincho 1.jpeg",
  "./fotos/sintetico 2.jpeg",
  "./fotos/paddle 1.jpeg",
  "./fotos/paddle 3.jpeg",
  "./fotos/pileta no socios temporada 26-27.jpg",
  "./fotos/pileta socios temporada 26-27.jpg",
  "./fotos/taekwondo 2.jpg",
  "./fotos/taekwondo.jpg",
  "./fotos/parrilla y estacionamiento.jpeg",
  "./fotos/parrilla fondo 1.jpeg",
  "./fotos/parrilla fondo 2.jpeg",
  "./fotos/natatorio 1.jpg",
  "./fotos/natatorio 2.jpg",
  "./fotos/video-portada.jpg",
  "./fotos/historia-jardin.jpg",
  "./fotos/historia-casona-2.jpg"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(APP_FILES))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(key => key.startsWith("club-roca-") && key !== CACHE_NAME)
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;

  const requestUrl = new URL(event.request.url);
  if (requestUrl.origin !== self.location.origin) return;
  // Los videos van directo a la red: se piden por partes y no conviene guardarlos.
  if (event.request.destination === "video" || requestUrl.pathname.endsWith(".mp4")) return;

  // Primero la red (para ver siempre la versión nueva); si no hay conexión, la copia guardada.
  // "no-cache" hace que el navegador pregunte siempre al servidor si hay una versión nueva,
  // en lugar de usar la copia que guarda hasta 10 minutos (si no cambió, la respuesta es mínima).
  event.respondWith(
    fetch(new Request(event.request.url, { cache: "no-cache", credentials: "same-origin" }))
      .then(response => {
        if (response.ok) {
          const responseCopy = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(event.request, responseCopy));
        }
        return response;
      })
      .catch(() => caches.match(event.request, { ignoreSearch: true }).then(cachedResponse => cachedResponse || Promise.reject(new Error("Sin conexión"))))
  );
});
