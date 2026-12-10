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
    if (!menu.contains(event.target)) setOpen(false);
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

  // Entre cada sponsor van los dos logos del Roca.
  const makeClubSeparator = () => {
    const separator = document.createElement("div");
    separator.className = "sponsor-club";
    separator.setAttribute("aria-hidden", "true");
    separator.innerHTML = '<img src="fotos/escudo.svg" alt=""><img src="fotos/logo%20ferrocarril%20gral%20roca.jpg" alt="">';
    return separator;
  };
  const originals = Array.from(track.children).flatMap(sponsor => [sponsor, makeClubSeparator()]);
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
  const albums = document.querySelectorAll("[data-album]");
  if (!albums.length) return;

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

  const abrir = (lista, indice = 0) => {
    fotos = Array.from(lista.querySelectorAll("a")).map(a => ({ src: a.href, alt: a.textContent.trim() }));
    $(".album-title").textContent = lista.dataset.album;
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
})();
