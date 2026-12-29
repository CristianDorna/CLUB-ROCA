// Compatibilidad con navegadores viejos (tablets y celulares sin actualizar): lo que les falta, hecho a mano.
if (!Array.prototype.flatMap) Array.prototype.flatMap = function (funcion, este) { return [].concat(...this.map(funcion, este)); };
if (!Element.prototype.replaceChildren) Element.prototype.replaceChildren = function (...hijos) { while (this.firstChild) this.removeChild(this.firstChild); this.append(...hijos); };
if (!window.ResizeObserver) window.ResizeObserver = class {
  constructor(funcion) { this.avisar = () => funcion([]); }
  observe() { window.removeEventListener("resize", this.avisar); window.addEventListener("resize", this.avisar); setTimeout(this.avisar, 0); }
  unobserve() {}
  disconnect() { window.removeEventListener("resize", this.avisar); }
};
(() => {
  const consulta = window.matchMedia && window.matchMedia("all");
  if (!consulta || consulta.addEventListener) return;
  const molde = Object.getPrototypeOf(consulta);
  molde.addEventListener = function (tipo, funcion) { this.addListener(funcion); };
  molde.removeEventListener = function (tipo, funcion) { this.removeListener(funcion); };
})();
// Separación entre elementos (gap) en navegadores que no la tienen en flex (Chrome anterior al 84): se pone con márgenes.
(() => {
  const prueba = document.createElement("div");
  prueba.style.cssText = "display:flex;flex-direction:column;row-gap:1px;position:absolute;visibility:hidden";
  prueba.append(document.createElement("div"), document.createElement("div"));
  document.documentElement.append(prueba);
  const tieneGap = prueba.scrollHeight === 1;
  prueba.remove();
  if (tieneGap) return;
  const hechos = new WeakSet();
  // Suma la separación al margen que ya tiene; un margen grande es «auto» (empuja hacia un costado) y ya separa solo.
  const sumar = (elemento, lado, extra) => {
    const actual = parseFloat(getComputedStyle(elemento)[lado.replace(/-(.)/, (x, letra) => letra.toUpperCase())]) || 0;
    if (actual > 30) return;
    elemento.style.setProperty(lado, `${actual + extra}px`, "important");
  };
  const separar = () => {
    for (const caja of document.body.querySelectorAll("*")) {
      const estilo = getComputedStyle(caja);
      if (!/flex/.test(estilo.display)) continue;
      const columnas = parseFloat(estilo.columnGap) || 0, filas = parseFloat(estilo.rowGap) || 0;
      if (!columnas && !filas) continue;
      const vertical = /column/.test(estilo.flexDirection), envuelve = estilo.flexWrap !== "nowrap";
      // También cuenta el texto suelto (como «Nuestra historia» al lado del escudo): el margen va en el elemento de al lado.
      const partes = [...caja.childNodes].filter(nodo => nodo.nodeType === 3 ? nodo.textContent.trim() : nodo.nodeType === 1 && getComputedStyle(nodo).display !== "none" && getComputedStyle(nodo).position !== "absolute");
      if (!envuelve) partes.forEach((nodo, i) => {
        if (nodo.nodeType !== 3 || i === 0 || partes[i - 1].nodeType !== 1 || hechos.has(partes[i - 1])) return;
        const antes = partes[i - 1];
        hechos.add(antes);
        sumar(antes, vertical ? "margin-bottom" : "margin-right", vertical ? filas : columnas);
      });
      const hijos = partes.filter(nodo => nodo.nodeType === 1);
      hijos.forEach((hijo, i) => {
        if (hechos.has(hijo)) return;
        hechos.add(hijo);
        if (envuelve) {
          if (i < hijos.length - 1) sumar(hijo, "margin-right", columnas);
          sumar(hijo, "margin-bottom", filas);
        } else if (i > 0) {
          if (vertical) sumar(hijo, "margin-top", filas);
          else sumar(hijo, "margin-left", columnas);
        }
      });
    }
  };
  let espera;
  const pronto = () => { clearTimeout(espera); espera = setTimeout(separar, 120); };
  if (document.body) pronto(); else document.addEventListener("DOMContentLoaded", pronto);
  window.addEventListener("load", pronto);
  new MutationObserver(cambios => { if (cambios.some(cambio => [...cambio.addedNodes].some(nodo => nodo.nodeType === 1))) pronto(); }).observe(document.documentElement, { childList: true, subtree: true });
})();

(() => {
  // Menú desplegable del encabezado.
  const toggle = document.querySelector("[data-page-menu-toggle]");
  if (!toggle) return;
  const list = document.getElementById(toggle.getAttribute("aria-controls"));
  const menu = toggle.closest(".page-menu");

  const setOpen = open => {
    list.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
  };

  toggle.addEventListener("click", () => setOpen(list.hidden));
  document.addEventListener("click", event => {
    // Se cierra al tocar afuera y también al elegir una opción (puede ser una sección de esta misma página).
    if (!menu.contains(event.target) || event.target.closest("a")) setOpen(false);
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !list.hidden) {
      setOpen(false);
      toggle.focus();
    }
  });
})();
(() => {
  // Franja de sponsors: repite los logos hasta llenar el ancho y los desplaza hacia la derecha sin cortes.
  const track = document.querySelector("[data-sponsor-track]");
  if (!track) return;

  // Entre cada sponsor va un logo del Roca, alternando: escudo, sponsor, logo del ferrocarril, sponsor, escudo…
  const LOGOS_CLUB = ["fotos/escudo.svg", "fotos/logo%20ferrocarril%20gral%20roca.jpg"];
  const makeClubSeparator = src => {
    const separator = document.createElement("div");
    separator.className = "sponsor-club";
    separator.setAttribute("aria-hidden", "true");
    separator.innerHTML = `<img src="${src}" alt="">`;
    return separator;
  };
  const sponsors = Array.from(track.children);
  // Con una cantidad impar de sponsors se repite la lista, para que al volver a empezar siga la alternancia.
  const ronda = sponsors.length % 2 ? [...sponsors, ...sponsors.map(sponsor => sponsor.cloneNode(true))] : sponsors;
  const originals = ronda.flatMap((sponsor, i) => [makeClubSeparator(LOGOS_CLUB[i % 2]), sponsor]);
  const build = () => {
    track.replaceChildren(...originals.map(item => item.cloneNode(true)));
    const viewportWidth = track.parentElement.offsetWidth;
    let guard = 0;
    while (track.scrollWidth < viewportWidth && guard++ < 50) {
      originals.forEach(item => track.append(item.cloneNode(true)));
    }
    const group = Array.from(track.children);
    group.forEach(item => {
      const copy = item.cloneNode(true);
      copy.setAttribute("aria-hidden", "true");
      copy.tabIndex = -1;
      track.append(copy);
    });
    track.style.setProperty("--sponsor-duration", `${Math.max(group.length * 4, 12)}s`);
    track.classList.add("is-moving");
  };

  const images = originals.flatMap(item => Array.from(item.querySelectorAll("img")));
  Promise.all(images.map(img => img.complete ? null : new Promise(done => { img.onload = img.onerror = done; }))).then(build);

  let resizeTimer;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(build, 250);
  });
})();
(() => {
  const installButton = document.querySelector("[data-install-app]");
  if (!installButton) return;

  const installStateKey = "club-roca-installed";
  const standaloneQuery = window.matchMedia("(display-mode: standalone)");
  const hasInstallRecord = () => {
    try {
      return localStorage.getItem(installStateKey) === "true";
    } catch (error) {
      console.error("No se pudo consultar el estado de instalación:", error);
      return false;
    }
  };
  const saveInstallRecord = installed => {
    try {
      if (installed) {
        localStorage.setItem(installStateKey, "true");
      } else {
        localStorage.removeItem(installStateKey);
      }
    } catch (error) {
      console.error("No se pudo guardar el estado de instalación:", error);
    }
  };
  const isInstalled = () =>
    standaloneQuery.matches || navigator.standalone === true || hasInstallRecord();
  let installPrompt = null;

  const updateInstallButton = () => {
    installButton.hidden = isInstalled();
  };

  updateInstallButton();
  standaloneQuery.addEventListener("change", updateInstallButton);

  if ("serviceWorker" in navigator && window.isSecureContext && window.location.protocol !== "file:") {
    navigator.serviceWorker.register("./service-worker.js")
      .catch(error => console.error("No se pudo registrar la app sin conexión:", error));
  }

  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    installPrompt = event;
    saveInstallRecord(false);
    updateInstallButton();
  });

  window.addEventListener("appinstalled", () => {
    installPrompt = null;
    saveInstallRecord(true);
    installButton.hidden = true;
  });

  installButton.addEventListener("click", async () => {
    if (isInstalled()) {
      updateInstallButton();
      return;
    }

    if (!window.isSecureContext || window.location.protocol === "file:") {
      window.alert("Para instalar Club Roca, abrí el sitio desde localhost o desde una dirección HTTPS.");
      return;
    }

    if (!installPrompt) {
      const isAppleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent);
      const instructions = isAppleMobile
        ? "En Safari, tocá Compartir y elegí «Agregar a pantalla de inicio»."
        : "Abrí el menú del navegador y elegí «Instalar Club Roca» o «Instalar aplicación».";
      window.alert(instructions);
      return;
    }

    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    installPrompt = null;

    if (choice.outcome === "accepted") {
      saveInstallRecord(true);
      installButton.hidden = true;
    }
  });
})();
(() => {
  // Álbum de fotos: cada tarjeta con una lista [data-album] se abre a pantalla completa.
  // Los horarios de la semana y los avisos de pileta se ven en el mismo visor, sin salir de la página.
  const albums = document.querySelectorAll("[data-album]");
  const GRUPOS = [
    { titulo: "Actividades de la semana", tarjetas: Array.from(document.querySelectorAll(".schedule-card")) },
    { titulo: "Pileta, temporada 2026/2027", tarjetas: Array.from(document.querySelectorAll(".pool-poster")) }
  ].filter(grupo => grupo.tarjetas.length);
  if (!albums.length && !GRUPOS.length) return;

  const dialog = document.createElement("dialog");
  dialog.className = "album";
  dialog.innerHTML = `
    <div class="album-head">
      <strong class="album-title"></strong>
      <span class="album-count" aria-live="polite"></span>
      <button type="button" class="album-close" aria-label="Cerrar álbum">✕</button>
    </div>
    <figure class="album-stage">
      <img class="album-photo" alt="">
      <figcaption class="album-caption"></figcaption>
    </figure>
    <button type="button" class="album-nav album-prev" aria-label="Foto anterior">‹</button>
    <button type="button" class="album-nav album-next" aria-label="Foto siguiente">›</button>
    <div class="album-thumbs"></div>`;
  document.body.append(dialog);

  const $ = selector => dialog.querySelector(selector);
  const photo = $(".album-photo");
  const thumbs = $(".album-thumbs");
  let fotos = [];
  let actual = 0;
  let volverA = null;

  const mostrar = indice => {
    actual = (indice + fotos.length) % fotos.length;
    const foto = fotos[actual];
    photo.src = foto.src;
    photo.alt = foto.alt;
    $(".album-caption").textContent = foto.alt;
    $(".album-count").textContent = fotos.length > 1 ? `${actual + 1} / ${fotos.length}` : "";
    thumbs.querySelectorAll("button").forEach((boton, i) => boton.setAttribute("aria-current", String(i === actual)));
    if (thumbs.children[actual]) thumbs.children[actual].scrollIntoView({ block: "nearest", inline: "center" });
  };

  const abrir = (lista, indice = 0) => abrirFotos(
    lista.dataset.album,
    Array.from(lista.querySelectorAll("a")).map(a => ({ src: a.href, alt: a.textContent.trim() })),
    indice
  );
  const abrirFotos = (titulo, lista, indice = 0) => {
    fotos = lista;
    $(".album-title").textContent = titulo;
    dialog.classList.toggle("album-una", fotos.length < 2);
    thumbs.replaceChildren(...fotos.map((foto, i) => {
      const boton = document.createElement("button");
      boton.type = "button";
      boton.setAttribute("aria-label", `Foto ${i + 1}: ${foto.alt}`);
      boton.innerHTML = `<img src="${foto.src}" alt="" loading="lazy">`;
      boton.addEventListener("click", () => mostrar(i));
      return boton;
    }));
    volverA = document.activeElement;
    dialog.showModal();
    document.documentElement.classList.add("album-abierto");
    mostrar(indice);
  };

  $(".album-close").addEventListener("click", () => dialog.close());
  $(".album-prev").addEventListener("click", () => mostrar(actual - 1));
  $(".album-next").addEventListener("click", () => mostrar(actual + 1));
  dialog.addEventListener("close", () => {
    document.documentElement.classList.remove("album-abierto");
    photo.removeAttribute("src");
    if (volverA) volverA.focus();
  });
  // Tocar el fondo oscuro cierra el álbum.
  dialog.addEventListener("click", event => {
    if (event.target === dialog || event.target.classList.contains("album-stage")) dialog.close();
  });
  dialog.addEventListener("keydown", event => {
    if (event.key === "ArrowLeft") mostrar(actual - 1);
    if (event.key === "ArrowRight") mostrar(actual + 1);
  });
  // Deslizar con el dedo para pasar de foto.
  let inicioX = null;
  photo.addEventListener("touchstart", event => { inicioX = event.touches[0].clientX; }, { passive: true });
  photo.addEventListener("touchend", event => {
    if (inicioX === null) return;
    const dx = event.changedTouches[0].clientX - inicioX;
    inicioX = null;
    if (Math.abs(dx) > 40) mostrar(actual + (dx < 0 ? 1 : -1));
  });

  albums.forEach(lista => {
    const tarjeta = lista.closest("article") || lista.parentElement;
    const cantidad = lista.querySelectorAll("a").length;
    const boton = document.createElement("button");
    boton.type = "button";
    boton.className = "album-open";
    boton.setAttribute("aria-label", `Ver ${cantidad === 1 ? "la foto" : `las ${cantidad} fotos`} de ${lista.dataset.album}`);
    if (cantidad > 1) boton.innerHTML = `<span class="album-badge" aria-hidden="true">${cantidad} fotos</span>`;
    boton.addEventListener("click", () => abrir(lista));
    tarjeta.append(boton);
    // Los enlaces de la lista quedan para quien navega sin JavaScript; con el álbum se abren adentro.
    lista.addEventListener("click", event => {
      const enlace = event.target.closest("a");
      if (!enlace) return;
      event.preventDefault();
      abrir(lista, Array.from(lista.querySelectorAll("a")).indexOf(enlace));
    });
  });

  // Horarios y avisos: se abren en el visor, con las demás imágenes del grupo para pasar de una a otra.
  GRUPOS.forEach(({ titulo, tarjetas }) => {
    const imagenes = tarjetas.map(tarjeta => ({ src: tarjeta.href, alt: tarjeta.querySelector("img").alt }));
    tarjetas.forEach((tarjeta, i) => tarjeta.addEventListener("click", event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.button) return; // abrir en otra pestaña, si lo piden
      event.preventDefault();
      abrirFotos(titulo, imagenes, i);
    }));
  });
})();
(() => {
  // Video de fondo de la portada: botón para pausarlo y, si la persona pidió menos movimiento, queda quieto.
  const video = document.querySelector("[data-hero-video]");
  const boton = document.querySelector("[data-hero-pausa]");
  const sonido = document.querySelector("[data-hero-sonido]");
  if (!video || !boton) return;
  // Los navegadores no dejan arrancar con sonido: empieza en silencio y se activa con el botón.
  const pintarSonido = () => {
    if (!sonido) return;
    sonido.innerHTML = video.muted ? '<span class="boton-pileta-icono" aria-hidden="true"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M15.5 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11"/></svg></span>Activar' : '<span class="boton-pileta-icono" aria-hidden="true"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M16 9.5l5 5M21 9.5l-5 5"/></svg></span>Silenciar';
    sonido.setAttribute("aria-label", video.muted ? "Activar sonido" : "Silenciar");
    sonido.setAttribute("aria-pressed", String(!video.muted));
  };
  if (sonido) sonido.addEventListener("click", () => {
    video.muted = !video.muted;
    if (!video.muted && video.paused) video.play().catch(() => {});
    pintarSonido();
  });
  let silenciado = video.muted;
  video.addEventListener("volumechange", () => {
    if (silenciado === video.muted) return; // la transición del final también mueve el volumen
    silenciado = video.muted;
    pintarSonido();
  });
  pintarSonido();
  const pintar = () => {
    const pausado = video.paused;
    boton.innerHTML = pausado ? '<span class="boton-pileta-icono" aria-hidden="true"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/></svg></span>Reproducir video' : '<span class="boton-pileta-icono" aria-hidden="true"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8.5 6v12M15.5 6v12" stroke-width="3"/></svg></span>Pausar video';
    boton.setAttribute("aria-pressed", String(pausado));
  };
  const menosMovimiento = window.matchMedia("(prefers-reduced-motion: reduce)");
  if (menosMovimiento.matches) {
    video.removeAttribute("autoplay");
    video.pause();
  } else {
    video.play().catch(() => {}); // algunos celulares en ahorro de batería no lo dejan arrancar solo
  }
  boton.addEventListener("click", () => {
    if (video.paused) video.play().catch(() => {}); else video.pause();
  });
  video.addEventListener("play", pintar);
  video.addEventListener("pause", pintar);

  // Antes de terminar, el video se funde con el azul del fondo (y baja el sonido) y vuelve a
  // aparecer desde el principio, en lugar de cortar de golpe (ver .hero-video-fundido en styles.css).
  const FUNDIDO = 1.5; // segundos; el mismo valor que la transición de .hero-video
  let fundido = false;
  let cambioVolumen;
  const fundir = activo => {
    if (fundido === activo) return;
    fundido = activo;
    video.classList.toggle("hero-video-fundido", activo);
    const desde = video.volume;
    const hasta = activo ? 0 : 1;
    const inicio = performance.now();
    clearInterval(cambioVolumen);
    cambioVolumen = setInterval(() => {
      const avance = Math.min((performance.now() - inicio) / (FUNDIDO * 1000), 1);
      video.volume = desde + (hasta - desde) * avance;
      if (avance === 1) clearInterval(cambioVolumen);
    }, 50);
  };
  // Con margen: este aviso llega unas 4 veces por segundo.
  video.addEventListener("timeupdate", () => fundir(!video.paused && video.duration - video.currentTime < FUNDIDO + .3));
  video.addEventListener("pause", () => fundir(false)); // si se pausa justo ahí, que no quede el fondo vacío

  // A los 5 segundos de video los textos se van como un tren (ver .hero-vagon en styles.css).
  // Vuelven si se pausa el video, se mueve el mouse o se toca la pantalla.
  const portada = video.closest(".hero");
  let salida;
  const programarSalida = () => {
    clearTimeout(salida);
    salida = setTimeout(() => portada.classList.add("hero-en-viaje"), 5000);
  };
  video.addEventListener("playing", () => {
    if (!portada.classList.contains("hero-en-viaje")) programarSalida();
  });
  video.addEventListener("pause", () => {
    clearTimeout(salida);
    portada.classList.remove("hero-en-viaje");
  });
  const traerTextos = () => {
    portada.classList.remove("hero-en-viaje");
    if (!video.paused) programarSalida();
  };
  // El navegador también avisa "movimiento" cuando algo se desplaza bajo un mouse quieto: se ignora.
  let mouseX, mouseY;
  document.addEventListener("pointermove", ({ pointerType, screenX, screenY }) => {
    if (pointerType !== "mouse" || (screenX === mouseX && screenY === mouseY)) return;
    mouseX = screenX;
    mouseY = screenY;
    traerTextos();
  });
  document.addEventListener("click", traerTextos);
  if (!video.paused && video.readyState > 2) programarSalida();
  pintar();
})();
(() => {
  // Video completo de los 50 años en una ventana sobre la página: un archivo del sitio o YouTube.
  const enlace = document.querySelector("[data-video-completo]");
  const dialogo = document.querySelector("[data-video-dialogo]");
  if (!enlace || !dialogo) return;
  const url = enlace.getAttribute("href") || "";
  const id = (url.match(/(?:youtu\.be\/|v=|embed\/|shorts\/|live\/)([\w-]{11})/) || [])[1];
  const esArchivo = /\.mp4($|\?)/i.test(url);
  if (!id && !esArchivo) return; // sin video el botón sigue oculto
  enlace.hidden = false;
  const marco = dialogo.querySelector("[data-video-marco]");
  enlace.addEventListener("click", event => {
    event.preventDefault();
    let reproductor;
    if (esArchivo) {
      reproductor = document.createElement("video");
      reproductor.src = url;
      reproductor.controls = true;
      reproductor.autoplay = true;
      reproductor.playsInline = true;
      reproductor.preload = "auto";
      reproductor.poster = "fotos/video-portada.jpg";
      reproductor.setAttribute("aria-label", "Video de los 50 años del Club Roca");
    } else {
      reproductor = document.createElement("iframe");
      reproductor.src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`;
      reproductor.title = "Video de los 50 años del Club Roca";
      reproductor.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
      reproductor.allowFullscreen = true;
    }
    marco.replaceChildren(reproductor);
    const fondo = document.querySelector("[data-hero-video]");
    if (fondo) { fondo.muted = true; fondo.pause(); }
    dialogo.showModal();
  });
  dialogo.querySelector("[data-video-cerrar]").addEventListener("click", () => dialogo.close());
  dialogo.addEventListener("click", event => { if (event.target === dialogo) dialogo.close(); });
  dialogo.addEventListener("close", () => marco.replaceChildren()); // corta el sonido al cerrar
})();
(() => {
  // Teléfonos útiles: arma las tarjetas con la lista de telefonos.js. Cada una tiene un botón de WhatsApp y otro de Instagram.
  const seccion = document.querySelector("[data-telefonos]");
  if (!seccion || !Array.isArray(window.CLUB_ROCA_TELEFONOS)) return;
  const el = (tag, clase, texto) => {
    const nodo = document.createElement(tag);
    if (clase) nodo.className = clase;
    if (texto) nodo.textContent = texto;
    return nodo;
  };
  const LOGOS = {
    WhatsApp: '<path d="M3 21l1.6-4.8A9 9 0 1 1 8 19.5z"/><path fill="currentColor" stroke="none" d="M9.3 7.2c-.9.3-1.6 1.2-1.4 2.3.5 3.3 3.3 6.2 6.6 6.7 1.1.2 2-.5 2.3-1.400l.1-.7-2.3-1.2-1.1 1.200a6 6 0 0 1-2.9-2.900l1.1-1.1-1.1-2.400z"/>',
    Instagram: '<rect x="3" y="3" width="18" height="18" rx="5.5"/><circle cx="12" cy="12" r="4.2"/><circle cx="17.2" cy="6.8" r="1.2" fill="currentColor" stroke="none"/>'
  };
  const tarjetas = window.CLUB_ROCA_TELEFONOS.flatMap(({ nombre, detalle, whatsapp, mensaje, instagram = "club_roca" }) => {
    const cifras = String(whatsapp || "").replace(/\D/g, "");
    if (!cifras) return [];
    const numero = cifras.startsWith("549") ? cifras : `549${cifras}`;
    if (numero.length !== 13) {
      console.error(`telefonos.js: revisá el número de ${nombre}. Va con característica, sin 0 y sin 15.`);
      return [];
    }
    const boton = (red, url, descripcion) => {
      const nodo = el("a", `telefono-boton telefono-${red.toLowerCase()}`);
      nodo.innerHTML = `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true">${LOGOS[red]}</svg>${red}`;
      nodo.href = url;
      nodo.target = "_blank";
      nodo.rel = "noreferrer";
      nodo.setAttribute("aria-label", descripcion);
      return nodo;
    };
    const cuenta = instagram.replace(/^@/, "");
    const datos = el("div", "telefono-datos");
    datos.append(el("strong", "", nombre), el("small", "", detalle));
    const botones = el("div", "telefono-botones");
    botones.append(
      boton("WhatsApp", `https://wa.me/${numero}${mensaje ? `?text=${encodeURIComponent(mensaje)}` : ""}`, `WhatsApp de ${nombre}`),
      boton("Instagram", `https://www.instagram.com/${cuenta}/`, `Instagram de ${nombre}`));
    const item = el("li", "telefono");
    item.append(datos, botones);
    return [item];
  });
  if (!tarjetas.length) return;
  seccion.querySelector("[data-telefonos-lista]").append(...tarjetas);
  seccion.hidden = false;
})();
(() => {
  // Hojas de la portada: cada sección queda quieta cuando se terminó de ver y la siguiente sube por encima.
  const contenedor = document.querySelector("[data-hojas]");
  if (!contenedor || !window.ResizeObserver) return;
  // Con «reducir movimiento» la página baja normal, pero las solapitas funcionan igual.
  const conEfecto = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // Pausa antes de que aparezca la hoja siguiente, en pantallas de recorrido: más alto = tarda más.
  const PAUSA = .2;
  const PAUSA_CELULAR = 0; // con el dedo la hoja siguiente aparece enseguida
  const celular = window.matchMedia("(max-width: 600px), (pointer: coarse)");
  const raiz = document.documentElement;
  const encabezado = document.querySelector(".site-header");
  const hojas = Array.from(contenedor.querySelectorAll(":scope > .hoja"));
  const barra = document.querySelector("[data-solapas]");
  const solapas = Array.from(barra.querySelectorAll("a"));
  let medidas = [];
  let alto = 0;
  let espera = 0;
  let actual = -1;
  let pendiente = false;

  const sombrear = () => {
    pendiente = false;
    const y = window.scrollY;
    const entre = (desde, hasta) => hasta > desde ? Math.min(Math.max((y - desde) / (hasta - desde), 0), 1) : 0;
    // La solapita marcada es la de la hoja que ocupa más de media pantalla.
    const mitad = y + alto + (raiz.clientHeight - alto) / 2;
    const nueva = Math.max(medidas.filter(medida => medida.inicio <= mitad).length - 1, 0);
    hojas.forEach((hoja, i) => {
      const { quieta, tapa, tapada } = medidas[i];
      if (conEfecto) hoja.style.setProperty("--hoja-sombra", (entre(tapa, tapada) * .28).toFixed(3));
      const carga = conEfecto && i === nueva ? entre(quieta, tapa) : 0;
      if (solapas[i + 1]) solapas[i + 1].style.setProperty("--carga", carga.toFixed(3));
    });
    if (nueva === actual) return;
    actual = nueva;
    solapas.forEach((solapa, i) => {
      if (i === actual) solapa.setAttribute("aria-current", "true"); else solapa.removeAttribute("aria-current");
    });
    const marcada = solapas[actual];
    barra.scrollTo({ left: marcada.offsetLeft - (barra.clientWidth - marcada.offsetWidth) / 2, behavior: "smooth" });
  };
  const medir = () => {
    alto = encabezado.offsetHeight + barra.offsetHeight - (parseFloat(getComputedStyle(barra).getPropertyValue("--solapas-extra")) || 0); // las solapitas van arriba, debajo de la bandera
    espera = conEfecto ? Math.round(raiz.clientHeight * (celular.matches ? PAUSA_CELULAR : PAUSA)) : 0;
    raiz.style.setProperty("--alto-barra", `${encabezado.offsetHeight}px`);
    raiz.style.setProperty("--alto-encabezado", `${alto}px`);
    raiz.style.setProperty("--alto-solapas", `${barra.offsetHeight - (parseFloat(getComputedStyle(barra).getPropertyValue("--solapas-extra")) || 0)}px`);   // sin el lugar extra para el gorrito
    raiz.style.setProperty("--hoja-espera", `${espera}px`);
    let inicio = contenedor.offsetTop;
    medidas = hojas.map((hoja, i) => {
      // Una hoja más alta que la pantalla se detiene recién cuando se ve su final.
      const tope = Math.min(alto, raiz.clientHeight - hoja.offsetHeight);
      hoja.style.setProperty("--hoja-tope", `${tope}px`);
      const quieta = inicio - tope;
      const medida = { inicio, quieta, tapa: quieta + espera, tapada: inicio + hoja.offsetHeight + espera - alto };
      if (i === hojas.length - 1) medida.tapa = medida.tapada = quieta; // a la última no la tapa nadie
      inicio += hoja.offsetHeight + espera;
      return medida;
    });
    sombrear();
  };

  // Lugar real de un elemento en la página, aunque su hoja esté quieta o tapada.
  const lugar = elemento => {
    const i = hojas.findIndex(hoja => hoja.contains(elemento));
    if (i < 0) return null;
    return medidas[i].inicio + elemento.getBoundingClientRect().top - hojas[i].getBoundingClientRect().top;
  };

  raiz.classList.add("con-solapas");
  if (conEfecto) raiz.classList.add("hojas-activas");
  medir();
  const observador = new ResizeObserver(medir);
  [encabezado, barra, ...hojas].forEach(elemento => observador.observe(elemento));
  window.addEventListener("resize", medir);
  window.addEventListener("scroll", () => {
    if (pendiente) return;
    pendiente = true;
    requestAnimationFrame(sombrear);
  }, { passive: true });

  // Los enlaces del menú van al lugar real de la sección.
  document.addEventListener("click", event => {
    const enlace = event.target.closest("a[href*='#']");
    if (!enlace || event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (enlace.target === "_blank" || enlace.origin !== location.origin) return;
    const pagina = ruta => ruta.replace(/index\.html$/, "");
    if (pagina(enlace.pathname) !== pagina(location.pathname)) return;
    const destino = document.getElementById(decodeURIComponent(enlace.hash.slice(1)));
    const y = destino && lugar(destino);
    if (y === null) return;
    event.preventDefault();
    if (location.hash !== enlace.hash) history.pushState(null, "", enlace.hash);
    // Si está lejos, se saltea el camino y solo se anima el último tramo: así llega rápido.
    const llegada = y - alto;
    const tramo = raiz.clientHeight * .6;
    const falta = llegada - window.scrollY;
    if (conEfecto && Math.abs(falta) > tramo) window.scrollTo({ top: llegada - Math.sign(falta) * tramo, behavior: "instant" });
    window.scrollTo({ top: llegada });
    destino.setAttribute("tabindex", "-1");
    destino.focus({ preventScroll: true });
  });
  // Al recorrer con el teclado, si lo elegido quedó debajo de otra hoja, se vuelve hasta ahí.
  contenedor.addEventListener("focusin", ({ target }) => {
    const i = hojas.findIndex(hoja => hoja.contains(target));
    if (i < 0 || target.id && target.getAttribute("tabindex") === "-1" || !target.matches(":focus-visible")) return;
    if (conEfecto && window.scrollY > medidas[i].tapa) window.scrollTo({ top: Math.min(medidas[i].quieta, lugar(target) - alto - 40) });
  });
})();
(() => {
  // Encabezado como una bandera: los colores del club flamean, con pliegues y brillo de tela.
  // Está sujeta del lado izquierdo (como a un mástil), así el escudo y el nombre del club, que ondulan con ella, se ven siempre.
  const encabezado = document.querySelector(".site-header");
  const tela = document.createElement("canvas");
  const ctx = encabezado && tela.getContext("2d");
  if (!ctx) return; // quedan las franjas lisas de styles.css
  tela.className = "bandera";
  tela.setAttribute("aria-hidden", "true");
  encabezado.prepend(tela);
  encabezado.classList.add("con-bandera");

  const estilo = getComputedStyle(document.documentElement);
  const color = nombre => estilo.getPropertyValue(nombre).trim();
  const FRANJAS = [[0, color("--navy")], [.36, color("--white")], [.64, color("--red")]]; // donde empieza cada una
  const CAIDA = 20;      // lo que la tela puede bajar del encabezado (igual que en styles.css)
  const INCLINACION = .5; // los pliegues van en diagonal
  const PASO = 5;
  const quieta = window.matchMedia("(prefers-reduced-motion: reduce)");
  let ancho = 0, alto = 0, largoOnda = 0, pedido = 0, anterior = 0;

  // Altura de la ola (-1 a 1) en un punto de la tela; avanza desde el mástil hacia la punta.
  // Otras partes de la página pueden pintarse sobre la tela y flamear con ella (por ejemplo, el año nuevo):
  // cada cuadro se les pide su dibujo, como una tira más del nombre.
  const encima = [];
  // Con la bandera quieta (menos movimiento) se vuelve a pintar cuando ellos cambian.
  window.ClubRocaBandera = { pintarEncima: funcion => encima.push(funcion), redibujar: () => { if (ancho && quieta.matches) dibujar(1.2); }, recopiar: () => copiarDeNuevo() };
  const ola = (u, t) => (Math.sin(u / largoOnda * 6.283 - t * 2.6) + .45 * Math.sin(u / largoOnda * 10.7 - t * 3.7 + 1.3)) / 1.45;
  const fuerza = x => .2 + .8 * Math.min(1, x / (ancho * .55)); // poca junto al mástil, toda en la punta

  // Escudo y nombre del club: se copian de la página a tiras (el escudo y cada renglón), que ondulan con la tela.
  // Los originales siguen en su lugar, transparentes (.nombre-en-tela y .escudo-en-tela en styles.css).
  const escudo = encabezado.querySelector(".brand img");
  const renglones = Array.from(encabezado.querySelectorAll(".brand strong, .brand small"));
  let escala = 1;
  let tiras = [];
  const escribirNombre = () => {
    encabezado.classList.remove("nombre-en-tela"); // para leer los colores verdaderos
    const origen = encabezado.getBoundingClientRect();
    tiras = renglones.flatMap(renglon => {
      const lugar = renglon.getBoundingClientRect();
      if (!lugar.width) return []; // en celulares chicos el nombre no se muestra
      const letra = getComputedStyle(renglon);
      const tira = document.createElement("canvas");
      const margen = 2;
      // Ancho del texto medido letra por letra: en navegadores viejos la caja puede quedar más angosta que el texto.
      const regla = tira.getContext("2d");
      regla.font = `${letra.fontWeight} ${letra.fontSize} ${letra.fontFamily}`;
      const anchoTexto = [...renglon.textContent].reduce((suma, signo) => suma + regla.measureText(signo).width + (parseFloat(letra.letterSpacing) || 0), 0);
      tira.width = Math.ceil((Math.max(lugar.width, anchoTexto) + margen * 2) * escala);
      tira.height = Math.ceil((lugar.height + margen * 2) * escala);
      const pincel = tira.getContext("2d");
      pincel.scale(escala, escala);
      pincel.font = `${letra.fontWeight} ${letra.fontSize} ${letra.fontFamily}`;
      pincel.fillStyle = letra.color;
      const medida = pincel.measureText("M"), tamaño = parseFloat(letra.fontSize) || 16;
      // Navegadores viejos (antes de Chrome 87) no tienen fontBoundingBox: se estima con el tamaño de la letra.
      const sube = Number.isFinite(medida.fontBoundingBoxAscent) ? medida.fontBoundingBoxAscent : tamaño * .8;
      const baja = Number.isFinite(medida.fontBoundingBoxDescent) ? medida.fontBoundingBoxDescent : tamaño * .2;
      const base = margen + (lugar.height + sube - baja) / 2;
      const espacio = parseFloat(letra.letterSpacing) || 0;
      let x = margen;
      for (const signo of renglon.textContent) {
        pincel.fillText(signo, x, base);
        x += pincel.measureText(signo).width + espacio;
      }
      return [{ tira, x: lugar.left - origen.left - margen, y: lugar.top - origen.top - margen, medio: lugar.top - origen.top + lugar.height / 2 }];
    });
    encabezado.classList.toggle("nombre-en-tela", tiras.length > 0);
    copiarEscudo(origen);
  };
  const copiarEscudo = origen => {
    const lugar = escudo && escudo.getBoundingClientRect();
    const listo = Boolean(lugar && lugar.width && escudo.complete && escudo.naturalWidth);
    encabezado.classList.toggle("escudo-en-tela", listo); // mientras no cargue, queda el de la página
    if (!listo) return;
    const margen = 4;
    const tira = document.createElement("canvas");
    tira.width = Math.ceil((lugar.width + margen * 2) * escala);
    tira.height = Math.ceil((lugar.height + margen * 2) * escala);
    const pincel = tira.getContext("2d");
    // Entero y centrado en su lugar, como en la página (object-fit: contain).
    const medida = Math.min(lugar.width / escudo.naturalWidth, lugar.height / escudo.naturalHeight) * escala;
    const w = escudo.naturalWidth * medida, h = escudo.naturalHeight * medida;
    pincel.imageSmoothingQuality = "high";
    pincel.shadowColor = "#fff"; // el bordecito blanco que lo separa de los colores
    pincel.shadowBlur = 2.5 * escala;
    for (let i = 0; i < 3; i++) pincel.drawImage(escudo, (tira.width - w) / 2, (tira.height - h) / 2, w, h);
    tiras.push({ tira, x: lugar.left - origen.left - margen, y: lugar.top - origen.top - margen, medio: lugar.top - origen.top + lugar.height / 2 });
  };
  const pasarNombre = borde => {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    [...tiras, ...encima.map(funcion => funcion(escala)).filter(Boolean)].forEach(({ tira, x, y, medio }) => {
      const izquierda = Math.round(x * escala);
      for (let i = 0; i < tira.width; i += 2) {
        const corrido = borde(medio / alto, (izquierda + i) / escala) - medio; // cuánto sube o baja la tela ahí
        ctx.drawImage(tira, i, 0, 2, tira.height, izquierda + i, (y + corrido) * escala, 2, tira.height);
      }
    });
    ctx.restore();
  };

  const dibujar = t => {
    const amplitud = CAIDA / 2 - 1;
    // Borde de una franja: y en reposo + ola. El de abajo nunca sube más que el encabezado.
    const borde = (parte, x) => {
      const y = parte * alto;
      return y + fuerza(x) * amplitud * (ola(x + y * INCLINACION, t) + parte);
    };
    const trazar = (parte, mas = 0) => {
      ctx.beginPath();
      ctx.moveTo(0, parte ? borde(parte, 0) : 0);
      if (parte) for (let x = PASO; x <= ancho + PASO; x += PASO) ctx.lineTo(x, borde(parte, x));
      else ctx.lineTo(ancho, 0);
      for (let x = ancho + PASO; x >= -PASO; x -= PASO) ctx.lineTo(x, borde(1, x) + mas);
      ctx.closePath();
    };
    ctx.clearRect(0, 0, ancho, alto + CAIDA);
    ctx.fillStyle = "rgba(10, 18, 46, .16)"; // sombra fina debajo de la tela
    trazar(0, 2);
    ctx.fill();
    FRANJAS.forEach(([parte, relleno]) => {
      ctx.fillStyle = relleno;
      trazar(parte);
      ctx.fill();
    });
    pasarNombre(borde); // antes de la luz, para que también tome los pliegues

    // Luz y sombra de los pliegues, según hacia dónde mira la tela en cada punto.
    const largo = ancho + (alto + CAIDA) * INCLINACION;
    const c = largo / (1 + INCLINACION ** 2);
    const sombra = ctx.createLinearGradient(0, 0, c, c * INCLINACION);
    const brillo = ctx.createLinearGradient(0, 0, c, c * INCLINACION);
    const cortes = Math.min(240, Math.ceil(largo / 8));
    for (let i = 0; i <= cortes; i++) {
      const u = largo * i / cortes;
      const pendiente = (ola(u + 4, t) - ola(u - 4, t)) / 8 * largoOnda / 6.283;
      const f = .2 + .8 * fuerza(u);
      sombra.addColorStop(i / cortes, `rgba(8, 14, 40, ${(Math.max(0, -pendiente) * .42 * f).toFixed(3)})`);
      brillo.addColorStop(i / cortes, `rgba(255, 255, 255, ${((Math.max(0, pendiente) * .13 + Math.max(0, pendiente) ** 5 * .24) * f).toFixed(3)})`);
    }
    trazar(0);
    ctx.fillStyle = sombra;
    ctx.fill();
    ctx.fillStyle = brillo;
    ctx.fill();
  };

  const cuadro = ahora => {
    pedido = requestAnimationFrame(cuadro);
    if (ahora - anterior < 30) return; // unas 30 veces por segundo: alcanza y gasta menos batería
    anterior = ahora;
    dibujar(ahora / 1000);
  };
  const arrancar = () => {
    cancelAnimationFrame(pedido);
    if (!ancho) return;
    if (quieta.matches) dibujar(1.2); // quien pidió menos movimiento ve la bandera quieta
    else pedido = requestAnimationFrame(cuadro);
  };
  new ResizeObserver(() => {
    ancho = encabezado.offsetWidth;
    alto = encabezado.offsetHeight;
    largoOnda = Math.min(185, Math.max(115, ancho * .2));
    escala = Math.min(2, window.devicePixelRatio || 1);
    tela.width = Math.round(ancho * escala);
    tela.height = Math.round((alto + CAIDA) * escala);
    ctx.setTransform(escala, 0, 0, escala, 0, 0);
    if (ancho) escribirNombre();
    if (ancho) dibujar(quieta.matches ? 1.2 : performance.now() / 1000); // al cambiar el tamaño se borra
    arrancar();
  }).observe(encabezado);
  quieta.addEventListener("change", arrancar);
  // Las letras y el escudo pueden llegar después: se vuelven a copiar.
  const copiarDeNuevo = () => {
    if (!ancho) return;
    escribirNombre();
    arrancar();
  };
  if (document.fonts) document.fonts.ready.then(copiarDeNuevo);
  if (escudo) escudo.addEventListener("load", copiarDeNuevo);
})();

// Bienvenida al 2027: un «2026» rojo cuyo 6 se va agrietando hasta Año Nuevo, con cuenta regresiva.
// En pantallas anchas va pintado en la bandera y flamea con ella; en las angostas, arriba del video de inicio.
// A las 00:00 del 1/1/2027 (hora de Argentina) el 6 se rompe y sale el 7. Después queda el 2027 una semana (hasta el 8/1), con papel picado para cada uno que entra, y se va solo.
// Para probarlo: index.html?prueba2027=15 hace como si faltaran 15 segundos (con un número negativo, como si ya hubiera pasado).
(() => {
  const header = document.querySelector(".site-header");
  const hero = document.querySelector(".hero");
  if (!header || !hero || !document.querySelector(".solapas")) return;
  const AÑO_NUEVO = Date.UTC(2027, 0, 1, 3);         // 00:00 en Argentina
  const DESDE = Date.UTC(2026, 11, 20, 3);           // empieza a verse y a agrietarse
  const HASTA = Date.UTC(2027, 0, 8, 3);             // 7 días con el 2027 y después ya no aparece
  const prueba = Number(new URLSearchParams(location.search).get("prueba2027"));
  const corrimiento = Number.isFinite(prueba) && prueba !== 0 ? AÑO_NUEVO - prueba * 1000 - Date.now() : 0;
  const ahora = () => Date.now() + corrimiento;
  if (ahora() < DESDE || ahora() >= HASTA) return;
  const menosMovimiento = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // Durante las fiestas el nombre del club también va con la fuente navideña: se vuelve a pasar a la bandera cuando carga.
  document.documentElement.classList.add("fiestas");
  if (document.fonts) document.fonts.load('20px "Christmas Matcha"').then(() => window.ClubRocaBandera && window.ClubRocaBandera.recopiar(), () => {});

  // El 6 está partido en 8 pedazos: las grietas salen de un golpe en el trazo izquierdo y van en zigzag
  // hasta el borde; los pedazos son lo que queda entre dos grietas. Medidas en unidades del dibujo (240 × 80).
  const C = [194, 50];
  // Bien amplio: esta fuente es alta y la punta del 6 sube mucho (si el borde la tocara, la cortaría).
  const BORDE = [[174, -24], [212, -24], [250, -24], [250, 36], [250, 92], [214, 92], [174, 92], [174, 30]];
  const ZIGZAG = [[3.5, -3], [-3, 2.5], [2.5, -3.5], [-3.5, 3], [3, -2.5], [-2.5, 3.5], [3.5, -3], [-3, 2.5]];
  const QUIEBRE = BORDE.map(([x, y], i) => {
    const dx = x - C[0], dy = y - C[1], largo = Math.hypot(dx, dy), px = -dy / largo, py = dx / largo;
    return [.33, .66].map((t, k) => [+(C[0] + dx * t + px * ZIGZAG[i][k]).toFixed(1), +(C[1] + dy * t + py * ZIGZAG[i][k]).toFixed(1)]);
  });
  const ORDEN_GRIETAS = [2, 5, 0, 3, 6, 1, 4, 7];
  const GRIETAS = QUIEBRE.map(([a, b], i) => [C, a, b, BORDE[i]]);
  const PEDAZOS = BORDE.map((p, i) => {
    const j = (i + 1) % BORDE.length;
    return [C, ...QUIEBRE[i], p, BORDE[j], QUIEBRE[j][1], QUIEBRE[j][0]];
  });
  // Hacia dónde vuela cada pedazo al romperse (x, y, giro en grados).
  const VUELO = [[-40, -46, -70], [-6, -60, 35], [44, -50, 80], [62, -8, -45], [48, 52, 110], [6, 66, -90], [-46, 50, 60], [-60, 4, -120]];
  const direccion = i => {
    const j = (i + 1) % BORDE.length;
    const dx = (BORDE[i][0] + BORDE[j][0]) / 2 - C[0], dy = (BORDE[i][1] + BORDE[j][1]) / 2 - C[1];
    const largo = Math.hypot(dx, dy) || 1;
    return [dx / largo, dy / largo];
  };
  const punto = p => p.join(" ");

  // Versión de la página (para celulares y para lectores de pantalla): números en SVG y el cartel de la cuenta.
  const svg = `
    <svg class="año-cifras" viewBox="-8 -14 256 100" aria-hidden="true" focusable="false">
      <defs>
        <clipPath id="año-forma-6"><text x="210" y="68" class="año-digito">6</text></clipPath>
        ${PEDAZOS.map((p, i) => `<clipPath id="año-pedazo-${i}"><polygon points="${p.map(punto).join(", ")}"/></clipPath>`).join("")}
      </defs>
      <text x="30" y="68" class="año-digito">2</text>
      <text x="90" y="68" class="año-digito">0</text>
      <text x="150" y="68" class="año-digito">2</text>
      <text x="210" y="68" class="año-digito año-siete">7</text>
      <g class="año-seis">
        ${PEDAZOS.map((_, i) => `<g class="año-pedazo" clip-path="url(#año-pedazo-${i})"><text x="210" y="68" class="año-digito">6</text></g>`).join("")}
        <g class="año-grietas" clip-path="url(#año-forma-6)">
          ${GRIETAS.map(g => `<path d="M${g.map(punto).join(" L")}" pathLength="1"/>`).join("")}
        </g>
      </g>
    </svg>`;
  const caja = document.createElement("div");
  caja.className = "año-nuevo";
  // Con el 2027 aparecen los dos logos del club, uno a cada lado del año.
  caja.innerHTML = `<div class="año-fila"><img class="año-logo" src="fotos/logo-club-recortado.png" alt="" width="40" height="40">${svg}`
    + `<img class="año-logo" src="fotos/escudo.svg" alt="" width="40" height="40"></div><p class="año-cuenta" aria-live="off"></p>`;
  const logos = [...caja.querySelectorAll(".año-logo")];
  const cifras = caja.querySelector(".año-cifras");
  const cuenta = caja.querySelector(".año-cuenta");
  const pedazosNodos = [...caja.querySelectorAll(".año-pedazo")];
  const grietasNodos = [...caja.querySelectorAll(".año-grietas path")];

  // En la bandera si hay lugar (pantallas anchas); si no, arriba del video de inicio.
  const ancha = window.matchMedia("(min-width: 980px)");
  const enBandera = () => ancha.matches && Boolean(window.ClubRocaBandera);
  const ubicar = () => {
    (enBandera() ? header : hero).append(caja);
    caja.classList.toggle("año-en-bandera", enBandera());
    hero.classList.toggle("con-año-nuevo", !enBandera());   // le hace lugar arriba del texto del video
  };
  ubicar();
  ancha.addEventListener("change", ubicar);

  // Estado de la cuenta: cuánto se agrietó, cuándo apareció cada grieta y cuándo se rompió.
  const estado = { avance: 0, separa: 0, tiembla: false, visibles: 0, aparecio: [], rotoDesde: null };

  // ---------- Pintado sobre la tela (pantallas anchas) ----------
  // La bandera lo pasa a tiras finitas que suben y bajan con cada pliegue, como el escudo y el nombre.
  // Los números van con la fuente Christmas Matcha (si todavía no cargó, con la de los títulos).
  const fuente = `"Christmas Matcha", ${getComputedStyle(document.documentElement).getPropertyValue("--font-display").trim() || "sans-serif"}`;
  if (document.fonts) document.fonts.load('80px "Christmas Matcha"').then(() => window.ClubRocaBandera && window.ClubRocaBandera.redibujar(), () => {});
  const ROJO = "#df302b", AZUL = "#101f4d";
  const tira = document.createElement("canvas");
  const capa6 = document.createElement("canvas");
  const MARGEN = 46;   // lugar alrededor para los pedazos que salen volando
  const suave = t => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3;
  const rebote = t => { t = Math.min(1, Math.max(0, t)); const c = 1.7; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2; };
  const digito = (p, signo, x, y, u) => {
    p.lineJoin = "round";
    p.lineWidth = 7 * u;
    p.strokeStyle = "#fff";
    p.strokeText(signo, x, y);
    p.fillStyle = ROJO;
    p.fillText(signo, x, y);
  };
  const pintar = escala => {
    if (!caja.classList.contains("año-en-bandera")) return null;
    const origen = header.getBoundingClientRect();
    const lugar = caja.getBoundingClientRect();
    const zona = cifras.getBoundingClientRect();
    if (!lugar.width || !zona.width) return null;
    // El dibujo mide 240 × 80, con un borde de 8 a los costados y 14 arriba y abajo para que no se corte nada.
    const u = zona.width / 256;                    // px por unidad del dibujo
    const ox = zona.left - lugar.left + MARGEN + 8 * u, oy = zona.top - lugar.top + MARGEN + 14 * u;
    tira.width = Math.ceil((lugar.width + MARGEN * 2) * escala);
    tira.height = Math.ceil((lugar.height + MARGEN * 2) * escala);
    const p = tira.getContext("2d");
    p.setTransform(escala, 0, 0, escala, 0, 0);
    p.font = `${94 * u}px ${fuente}`;   // esta fuente es más chica: se agranda un poco
    p.textAlign = "center";
    p.textBaseline = "alphabetic";
    const ya = performance.now();
    const roto = estado.rotoDesde === null ? -1 : (ya - estado.rotoDesde) / 1000;   // segundos desde que se rompió
    // 2 0 2
    [["2", 30], ["0", 90], ["2", 150]].forEach(([signo, x]) => digito(p, signo, ox + x * u, oy + 68 * u, u));
    // El 7 que sale de adentro
    if (roto >= 0) {
      const t = (roto - .35) / .9;
      if (t > 0) {
        p.save();
        p.globalAlpha = Math.min(1, t * 1.8);
        const s = .25 + .75 * rebote(t);
        p.translate(ox + 210 * u, oy + 42 * u);
        p.scale(s, s);
        p.shadowColor = "#ffc533";
        p.shadowBlur = 10 * u;
        digito(p, "7", 0, 26 * u, u);
        p.restore();
      }
    }
    // El 6 con sus grietas, en una capa aparte (las grietas solo se ven sobre el número)
    if (roto < 1.6) {
      capa6.width = tira.width;
      capa6.height = tira.height;
      const c = capa6.getContext("2d");
      c.setTransform(escala, 0, 0, escala, 0, 0);
      c.font = p.font;
      c.textAlign = "center";
      digito(c, "6", ox + 210 * u, oy + 68 * u, u);
      c.globalCompositeOperation = "source-atop";
      c.strokeStyle = "#fff";
      c.lineWidth = 2.4 * u;
      c.lineCap = c.lineJoin = "round";
      ORDEN_GRIETAS.slice(0, estado.visibles).forEach(n => {
        const g = GRIETAS[n];
        const largo = g.slice(1).reduce((suma, q, k) => suma + Math.hypot(q[0] - g[k][0], q[1] - g[k][1]), 0) * u;
        const avance = roto >= 0 ? 1 : suave((ya - (estado.aparecio[n] != null ? estado.aparecio[n] : -1e9)) / 1600);
        c.setLineDash([largo * avance, largo]);
        c.beginPath();
        g.forEach(([x, y], k) => c[k ? "lineTo" : "moveTo"](ox + x * u, oy + y * u));
        c.stroke();
      });
      // Los pedazos: se separan de a poco, tiemblan al final y vuelan al romperse
      const temblor = estado.tiembla ? [(Math.random() - .5) * 3 * u, (Math.random() - .5) * 2 * u] : [0, 0];
      p.save();
      p.setTransform(1, 0, 0, 1, 0, 0);
      PEDAZOS.forEach((forma, i) => {
        const [dx, dy] = direccion(i);
        let mx = dx * estado.separa * u + temblor[0], my = dy * estado.separa * u + temblor[1], giro = 0, alfa = 1;
        if (roto >= 0) {
          const t = suave(roto / 1.3);
          mx += VUELO[i][0] * u * t; my += VUELO[i][1] * u * t; giro = VUELO[i][2] * t;
          alfa = 1 - Math.min(1, Math.max(0, (roto - .15) / 1.1));
        }
        if (alfa <= 0) return;
        const cx = forma.reduce((s, q) => s + q[0], 0) / forma.length, cy = forma.reduce((s, q) => s + q[1], 0) / forma.length;
        p.save();
        p.globalAlpha = alfa;
        p.scale(escala, escala);
        p.translate(ox + cx * u + mx, oy + cy * u + my);
        p.rotate(giro * Math.PI / 180);
        p.translate(-(ox + cx * u), -(oy + cy * u));
        p.beginPath();
        forma.forEach(([x, y], k) => p[k ? "lineTo" : "moveTo"](ox + x * u, oy + y * u));
        p.closePath();
        p.clip();
        p.drawImage(capa6, 0, 0, capa6.width / escala, capa6.height / escala);
        p.restore();
      });
      p.restore();
    }
    // El cartel de la cuenta
    const texto = cuenta.textContent;
    // Los logos del club, a los costados del 2027
    if (roto >= 0) {
      p.save();
      p.globalAlpha = Math.min(1, Math.max(0, (roto - .5) / .6));
      p.shadowColor = "#fff";
      p.shadowBlur = 3;
      logos.forEach(logo => {
        if (!logo.complete || !logo.naturalWidth) return;
        const r = logo.getBoundingClientRect();
        const medida = Math.min(r.width / logo.naturalWidth, r.height / logo.naturalHeight);
        const w = logo.naturalWidth * medida, h = logo.naturalHeight * medida;
        for (let i = 0; i < 2; i++) p.drawImage(logo, r.left - lugar.left + MARGEN + (r.width - w) / 2, r.top - lugar.top + MARGEN + (r.height - h) / 2, w, h);
      });
      p.restore();
    }
    const cx = cuenta.offsetLeft + MARGEN, cy = cuenta.offsetTop + MARGEN, cw = cuenta.offsetWidth, ch = cuenta.offsetHeight;
    p.beginPath();
    p.roundRect(cx, cy, cw, ch, ch / 2);
    p.fillStyle = roto >= 0 ? ROJO : AZUL;
    p.fill();
    p.lineWidth = 2;
    p.strokeStyle = "#fff";
    p.stroke();
    const letra = getComputedStyle(cuenta);
    p.font = `${letra.fontWeight} ${letra.fontSize} ${letra.fontFamily}`;
    p.fillStyle = "#fff";
    p.textBaseline = "middle";
    p.fillText(texto, cx + cw / 2, cy + ch / 2 + .5);
    return { tira, x: lugar.left - origen.left - MARGEN, y: lugar.top - origen.top - MARGEN, medio: zona.top - origen.top + zona.height * .55 };
  };
  if (window.ClubRocaBandera) window.ClubRocaBandera.pintarEncima(pintar);

  // ---------- Gorrito de Papá Noel en el escudo y arbolito después de «CLUB ROCA» ----------
  // Se pintan en la bandera (flamean con ella) y se van con el resto de los adornos.
  const nombreClub = header.querySelector(".brand strong");
  const adorno = (ancho, alto, dibujo) => {
    let guardado = null, clave = "";
    return (escala, lugar) => {
      const nueva = `${escala}|${ancho}|${alto}`;
      if (clave !== nueva) {
        clave = nueva;
        guardado = document.createElement("canvas");
        const margen = 6;
        guardado.width = Math.ceil((ancho + margen * 2) * escala);
        guardado.height = Math.ceil((alto + margen * 2) * escala);
        const p = guardado.getContext("2d");
        p.setTransform(escala, 0, 0, escala, margen * escala, margen * escala);
        p.shadowColor = "rgba(255, 255, 255, .9)";   // un bordecito claro, como el escudo
        p.shadowBlur = 2.5 * escala;
        dibujo(p);
      }
      return { tira: guardado, x: lugar.x - 6, y: lugar.y - 6, medio: lugar.y + alto / 2 };
    };
  };
  // Los adornos de Navidad (gorro, arbolito, guirnaldas y regalos) se van a las 00:00 del 26; el 2027 sigue.
  // Para probarlo: index.html?pruebaNavidad=10 hace como si faltaran 10 segundos (negativo: como si ya hubiera pasado).
  const NAVIDAD = Date.UTC(2026, 11, 25, 3);   // 00:00 en Argentina
  const pruebaNavidad = Number(new URLSearchParams(location.search).get("pruebaNavidad"));
  const corrimientoNavidad = Number.isFinite(pruebaNavidad) && pruebaNavidad !== 0 ? NAVIDAD - pruebaNavidad * 1000 - Date.now() : 0;
  const FIN_NAVIDAD = Date.UTC(2026, 11, 26, 3);   // 00:00 del 26 en Argentina
  let enNavidad = Date.now() + corrimientoNavidad < FIN_NAVIDAD;
  if (enNavidad) setTimeout(() => {
    enNavidad = false;
    document.querySelectorAll(".gorrito, .guirnalda").forEach(e => e.remove());
    if (window.ClubRocaBandera) window.ClubRocaBandera.redibujar();
  }, Math.min(FIN_NAVIDAD - Date.now() - corrimientoNavidad, 2 ** 31 - 1));
  // Gorrito de Papá Noel: en la solapa «Inicio» en la compu y en «Contacto» en el celular (el CSS muestra uno u otro).
  for (const [destino, cual] of [["#inicio", "pc"], ["#contacto", "movil"]]) {
    const solapa = enNavidad && document.querySelector(`.solapas a[href="${destino}"]`);
    if (!solapa) continue;
    const gorro = document.createElement("span");
    gorro.className = `gorrito gorrito-${cual}`;
    gorro.setAttribute("aria-hidden", "true");
    gorro.innerHTML = `<svg viewBox="0 0 100 66" focusable="false">
      <defs><linearGradient id="gorrito-rojo-${cual}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f25550"/><stop offset=".6" stop-color="#d42a25"/><stop offset="1" stop-color="#9c1814"/></linearGradient></defs>
      <path d="M8 55C10 30 26 6 50 4C68 2 83 14 90 34L83 37C79 27 73 21 66 21C73 33 81 45 92 55Z" fill="url(#gorrito-rojo-${cual})" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/>
      <path d="M66 21C73 33 81 45 92 55" fill="none" stroke="#7d120f" stroke-width="1.4" opacity=".5"/>
      <path d="M18 40C24 20 36 11 50 9" fill="none" stroke="#ff8d88" stroke-width="2.2" stroke-linecap="round" opacity=".55"/>
      <rect x="1.5" y="52.5" width="97" height="12" rx="6" fill="#fff" stroke="rgba(16,31,77,.22)" stroke-width=".8"/>
      <circle cx="87" cy="37" r="7" fill="#fff" stroke="rgba(16,31,77,.22)" stroke-width=".8"/>
    </svg>`;
    solapa.classList.add(`con-gorrito-${cual}`);
    solapa.append(gorro);
  }
  // Guirnaldas a los dos costados, a lo largo de toda la página.
  if (enNavidad) for (const lado of ["izquierda", "derecha"]) {
    const guirnalda = document.createElement("div");
    guirnalda.className = `guirnalda guirnalda-${lado}`;
    guirnalda.setAttribute("aria-hidden", "true");
    document.body.append(guirnalda);
  }
  // Lluvia de regalos en Navidad: a las 00:00 del 25 para quien tenga la página abierta, y durante todo el 25 a cada uno que entra.
  const estilosRegalo = [["#263dba", "#df302b"], ["#df302b", "#ffffff"], ["#ffffff", "#df302b"], ["#263dba", "#ffffff"], ["#df302b", "#263dba"], ["#ffffff", "#263dba"]];   // solo azul, blanco y rojo, como el club
  // Un paquete con los dos escudos del club, uno a cada lado de la cinta.
  const regaloNuevo = (i, tam) => {
    const [caja, cinta] = estilosRegalo[i % estilosRegalo.length];
    const regalo = document.createElement("span");
    regalo.style.width = `${tam}px`;
    regalo.style.height = `${tam}px`;
    regalo.innerHTML = `<svg viewBox="0 0 40 40" focusable="false">
      <path d="M20 11C15 3 7 4 9 9C10 12 16 12 20 11C24 12 30 12 31 9C33 4 25 3 20 11Z" fill="none" stroke="${cinta}" stroke-width="2.6" stroke-linejoin="round"/>
      <rect x="4" y="11" width="32" height="8" rx="1.5" fill="${caja}" stroke="rgba(14,26,65,.35)" stroke-width=".8"/>
      <rect x="6" y="19" width="28" height="18" rx="1.5" fill="${caja}" stroke="rgba(14,26,65,.35)" stroke-width=".8"/>
      <rect x="17" y="11" width="6" height="26" fill="${cinta}"/>
      <rect x="6" y="19" width="28" height="2.2" fill="rgba(14,26,65,.18)"/>
      <image href="fotos/logo-club-recortado.png" x="6.6" y="22" width="10" height="13" preserveAspectRatio="xMidYMid meet"/>
      <image href="fotos/escudo.svg" x="23.4" y="22" width="10" height="13" preserveAspectRatio="xMidYMid meet"/>
    </svg>`;
    return regalo;
  };
  const lluviaDeRegalos = () => {
    if (menosMovimiento) return;
    const lluvia = document.createElement("div");
    lluvia.className = "regalos";
    lluvia.setAttribute("aria-hidden", "true");
    for (let i = 0; i < 70; i++) {
      const regalo = regaloNuevo(i, 46 + Math.random() * 30);   // grandes, para que se vean los dos escudos
      regalo.style.left = `${Math.random() * 100}%`;
      regalo.style.animationDuration = `${4 + Math.random() * 3}s`;
      regalo.style.animationDelay = `${Math.random() * 7}s`;
      regalo.style.setProperty("--giro", `${Math.random() > .5 ? "" : "-"}${60 + Math.random() * 240}deg`);
      regalo.style.setProperty("--vaiven", `${(Math.random() - .5) * 160}px`);
      lluvia.append(regalo);
    }
    document.body.append(lluvia);
    setTimeout(() => lluvia.remove(), 16000);
  };
  // Regalos que caen todo el tiempo al lado de las guirnaldas, mientras dure la Navidad.
  if (enNavidad && !menosMovimiento) {
    const costados = document.createElement("div");
    costados.className = "regalos regalos-costados";
    costados.setAttribute("aria-hidden", "true");
    document.body.append(costados);
    const celu = window.matchMedia("(max-width: 600px)");
    let cuenta = 0;
    const soltar = () => {
      if (!enNavidad) { clearInterval(goteo); costados.remove(); return; }
      if (document.hidden) return;
      const regalo = regaloNuevo(cuenta, celu.matches ? 17 + Math.random() * 4 : 34 + Math.random() * 14);
      regalo.style[cuenta++ % 2 ? "right" : "left"] = `${celu.matches ? 2 + Math.random() * 3 : 46 + Math.random() * 18}px`;
      regalo.style.animationDuration = `${7 + Math.random() * 4}s`;
      regalo.style.setProperty("--giro", `${Math.random() > .5 ? "" : "-"}${90 + Math.random() * 180}deg`);
      regalo.style.setProperty("--vaiven", `${(Math.random() - .5) * 24}px`);
      regalo.addEventListener("animationend", () => regalo.remove());
      costados.append(regalo);
    };
    const goteo = setInterval(soltar, 1100);
    soltar();
  }
  const faltaNavidad = NAVIDAD - (Date.now() + corrimientoNavidad);
  if (faltaNavidad <= 0 && faltaNavidad > -864e5) lluviaDeRegalos();
  else if (faltaNavidad > 0 && faltaNavidad < 864e5) setTimeout(lluviaDeRegalos, faltaNavidad);
  // Arbolito con estrella y bolitas (dibujado en 26 × 34), al lado del nombre: alto como la bandera, de la franja azul a la roja.
  const arbolito = escala => {
    if (!enNavidad) return null;
    const r = nombreClub && nombreClub.getBoundingClientRect();
    if (!r || !r.width) return null;
    const origen = header.getBoundingClientRect();
    // Después del renglón más largo del nombre, para no taparlo.
    const derecha = Math.max(...[...header.querySelectorAll(".brand strong, .brand small")].map(e => e.getBoundingClientRect().right));
    const alto = Math.round(origen.height - 10), ancho = Math.round(alto * 26 / 34);
    const pintor = adorno(ancho, alto, p => {
      p.scale(ancho / 26, alto / 34);
      p.fillStyle = "#6b3f1d";
      p.fillRect(11, 28, 4, 5);                // tronco
      const verde = p.createLinearGradient(0, 4, 0, 30);
      verde.addColorStop(0, "#2fb35a");
      verde.addColorStop(1, "#126b31");
      p.fillStyle = verde;
      [[13, 4, 7, 13], [13, 9, 10, 21], [13, 15, 13, 29]].forEach(([x, arriba, mitad, abajo]) => {
        p.beginPath();
        p.moveTo(x, arriba);
        p.lineTo(x + mitad, abajo);
        p.lineTo(x - mitad, abajo);
        p.closePath();
        p.fill();
      });
      p.shadowBlur = 0;
      [[9, 13, "#df302b"], [16, 18, "#263dba"], [10, 22, "#ffc533"], [18, 25, "#df302b"], [7, 27, "#263dba"], [14, 11, "#ffc533"]].forEach(([x, y, color]) => {
        p.fillStyle = color;
        p.beginPath();
        p.arc(x, y, 1.5, 0, Math.PI * 2);
        p.fill();
      });
      // Estrella
      p.fillStyle = "#ffc533";
      p.beginPath();
      for (let i = 0; i < 10; i++) {
        const radio = i % 2 ? 1.6 : 4, angulo = -Math.PI / 2 + i * Math.PI / 5;
        p[i ? "lineTo" : "moveTo"](13 + radio * Math.cos(angulo), 4 + radio * Math.sin(angulo));
      }
      p.closePath();
      p.fill();
    });
    return pintor(escala, { x: derecha - origen.left + 10, y: 4 });
  };
  if (window.ClubRocaBandera) window.ClubRocaBandera.pintarEncima(arbolito);

  // ---------- Cuenta regresiva ----------
  const dos = n => String(n).padStart(2, "0");
  const papelPicado = () => {
    if (menosMovimiento) return;
    const lluvia = document.createElement("div");
    lluvia.className = "año-papelitos";
    lluvia.setAttribute("aria-hidden", "true");
    const colores = ["#263dba", "#ffffff", "#df302b"];   // solo los colores del club: azul, blanco y rojo
    for (let i = 0; i < 650; i++) {   // bastantes, y van cayendo durante unos segundos
      const papel = document.createElement("span");
      papel.style.left = `${Math.random() * 100}%`;
      papel.style.background = colores[i % colores.length];
      papel.style.animationDuration = `${2.8 + Math.random() * 2.4}s`;
      papel.style.animationDelay = `${Math.random() * 4.5}s`;
      papel.style.setProperty("--giro", `${Math.random() > .5 ? "" : "-"}${360 + Math.random() * 540}deg`);
      lluvia.append(papel);
    }
    document.body.append(lluvia);
    setTimeout(() => lluvia.remove(), 11000);
  };
  // animar: se ve cómo se rompe el 6 (justo a las 00:00). Los papelitos caen siempre: también a cada uno que entra después.
  const romper = animar => {
    estado.rotoDesde = animar && !menosMovimiento ? performance.now() : -1e9;
    estado.tiembla = false;
    caja.classList.remove("año-tiembla");
    caja.classList.add("año-roto");
    cuenta.textContent = "¡Feliz 2027! Te desea el Club Roca";
    caja.setAttribute("aria-label", "¡Feliz 2027! Te desea el Club Roca");
    papelPicado();
  };

  let reloj;
  let primera = true;
  const actualizar = () => {
    const falta = AÑO_NUEVO - ahora();
    if (falta <= 0) {
      clearInterval(reloj);
      romper(!primera);   // si se abre la página después, ya aparece el 2027 y caen los papelitos
      return;
    }
    // Cuánto se agrietó el 6: de 0 (20/12) a 1 (Año Nuevo).
    estado.avance = Math.min(1, Math.max(0, (ahora() - DESDE) / (AÑO_NUEVO - DESDE)));
    const visibles = Math.ceil(estado.avance * GRIETAS.length);
    for (let i = estado.visibles; i < visibles; i++) estado.aparecio[ORDEN_GRIETAS[i]] = primera ? -1e9 : performance.now();
    estado.visibles = visibles;
    ORDEN_GRIETAS.forEach((n, i) => grietasNodos[n].classList.toggle("año-grieta-visible", i < visibles));
    // Ya cerca del final, los pedazos se empiezan a separar.
    estado.separa = Math.max(0, estado.avance - .75) * 6 + (falta < 60000 ? 1.2 : 0);
    pedazosNodos.forEach((p, i) => {
      const [dx, dy] = direccion(i);
      p.style.transform = `translate(${(dx * estado.separa).toFixed(2)}px, ${(dy * estado.separa).toFixed(2)}px)`;
    });
    estado.tiembla = falta <= 10000 && !menosMovimiento;
    caja.classList.toggle("año-tiembla", estado.tiembla);
    const s = Math.floor(falta / 1000);
    const dias = Math.floor(s / 86400);
    cuenta.textContent = falta <= 10000 ? `¡${Math.ceil(falta / 1000)}!`
      : `Faltan ${dias ? `${dias} ${dias === 1 ? "día" : "días"} · ` : ""}${dos(Math.floor(s / 3600) % 24)}:${dos(Math.floor(s / 60) % 60)}:${dos(s % 60)} para el 2027`;
    caja.setAttribute("aria-label", cuenta.textContent);
    if (window.ClubRocaBandera) window.ClubRocaBandera.redibujar();
    primera = false;
  };
  actualizar();
  if (!caja.classList.contains("año-roto")) reloj = setInterval(actualizar, 250);
})();
