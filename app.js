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
