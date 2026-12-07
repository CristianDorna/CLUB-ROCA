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
