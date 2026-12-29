(() => {
  // Contador de visitas del pie de la portada. Cada navegador suma una sola visita por día;
  // las demás veces solo se lee el total. La base guarda únicamente el número (ver setup.sql: «Contador de visitas»).
  const contador = document.querySelector("[data-contador]");
  if (!contador) return;
  const BASE = "https://skcbwurgsxtchsbqlwyt.supabase.co/rest/v1/rpc/";
  const CLAVE = "sb_publishable_iRyzAOCJt450rgGeWrmdMQ_vWyVa-pV"; // clave pública de la base (se puede mostrar en el sitio)
  const MARCA = "club-roca-visita";
  const hoy = new Date().toLocaleDateString("en-CA"); // fecha local, por ejemplo 2026-12-18

  let yaSumada = false;
  try {
    yaSumada = localStorage.getItem(MARCA) === hoy;
  } catch (error) {}
  // En la computadora (localhost) no suma: así las pruebas no inflan el número.
  const local = ["localhost", "127.0.0.1"].includes(location.hostname);
  const sumar = !yaSumada && !local;

  fetch(BASE + (sumar ? "sumar_visita" : "ver_visitas"), {
    method: "POST",
    headers: { apikey: CLAVE, "Content-Type": "application/json" },
    body: "{}"
  })
    .then(respuesta => respuesta.ok ? respuesta.json() : Promise.reject(new Error(`Respuesta ${respuesta.status}`)))
    .then(total => {
      if (sumar) {
        try {
          localStorage.setItem(MARCA, hoy);
        } catch (error) {}
      }
      if (typeof total !== "number") return;
      contador.querySelector("[data-contador-numero]").textContent = total.toLocaleString("es-AR");
      contador.hidden = false;
    })
    .catch(error => console.info("No se pudo cargar el contador de visitas:", error));
})();
