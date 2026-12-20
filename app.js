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
    thumbs.children[actual]?.scrollIntoView({ block: "nearest", inline: "center" });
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
    volverA?.focus();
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
  sonido?.addEventListener("click", () => {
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
      solapas[i + 1]?.style.setProperty("--carga", carga.toFixed(3));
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
    alto = encabezado.offsetHeight + barra.offsetHeight; // las solapitas van arriba, debajo de la bandera
    espera = conEfecto ? Math.round(raiz.clientHeight * (celular.matches ? PAUSA_CELULAR : PAUSA)) : 0;
    raiz.style.setProperty("--alto-barra", `${encabezado.offsetHeight}px`);
    raiz.style.setProperty("--alto-encabezado", `${alto}px`);
    raiz.style.setProperty("--alto-solapas", `${barra.offsetHeight}px`);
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
      tira.width = Math.ceil((lugar.width + margen * 2) * escala);
      tira.height = Math.ceil((lugar.height + margen * 2) * escala);
      const pincel = tira.getContext("2d");
      pincel.scale(escala, escala);
      pincel.font = `${letra.fontWeight} ${letra.fontSize} ${letra.fontFamily}`;
      pincel.fillStyle = letra.color;
      const { fontBoundingBoxAscent: sube, fontBoundingBoxDescent: baja } = pincel.measureText("M");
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
    const lugar = escudo?.getBoundingClientRect();
    const listo = Boolean(lugar?.width && escudo.complete && escudo.naturalWidth);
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
    tiras.forEach(({ tira, x, y, medio }) => {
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
  document.fonts?.ready.then(copiarDeNuevo);
  escudo?.addEventListener("load", copiarDeNuevo);
})();
