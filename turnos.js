(() => {
  // Alquiler de canchas (turnos.html): elegir cancha, día y hora, pagar la seña o el total por
  // transferencia y subir el comprobante. No hace falta tener cuenta.
  // Los horarios los cargan los directivos (socios-turnos.js) y los controles los hace la base (supabase/setup.sql).
  const app = document.querySelector("[data-turnos-app]");
  if (!app) return;
  const $ = selector => app.querySelector(selector);
  const config = window.CLUB_ROCA_SOCIOS || {};
  const aviso = $("[data-turnos-aviso]");
  const elegir = $("[data-turnos-elegir]");
  const form = $('[data-form="reserva"]');
  const listo = $("[data-turnos-listo]");
  if (!config.supabaseUrl || !config.supabaseAnonKey || !window.supabase) {
    aviso.textContent = "No pudimos cargar los turnos. Probá de nuevo en un rato o escribinos por Instagram a @club_roca.";
    return;
  }
  // Aparte de la sesión del área de socios: acá siempre se entra como público.
  const sb = window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "club-roca-turnos" }
  });

  const pesos = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 });
  const el = (tag, clase, texto) => {
    const nodo = document.createElement(tag);
    if (clase) nodo.className = clase;
    if (texto) nodo.textContent = texto;
    return nodo;
  };
  const hora = valor => valor.slice(0, 5).replace("24:00", "00:00");
  const diaLindo = (fecha, opciones) => {
    const [anio, mes, dia] = fecha.split("-").map(Number);
    return new Date(anio, mes - 1, dia).toLocaleDateString("es-AR", opciones);
  };
  const textoTurno = turno => `${diaLindo(turno.fecha, { weekday: "long", day: "numeric", month: "long" })}, de ${hora(turno.desde)} a ${hora(turno.hasta)}`;
  const traducir = error => {
    if (error?.code === "P0001") return `${error.message}.`; // mensajes propios, ya escritos para la persona
    console.error(error);
    if (/Failed to fetch|NetworkError/i.test(error?.message || "")) return "No hay conexión. Revisá internet y probá de nuevo.";
    return "Algo salió mal. Probá de nuevo en un rato o escribinos por Instagram a @club_roca.";
  };

  // Desde la página se reserva con 24 horas de anticipación (la base también lo controla).
  const WHATSAPP = "5491176334362";
  const pronto = t => new Date(`${t.fecha}T${t.desde.slice(0, 5)}`).getTime() < Date.now() + 24 * 3600 * 1000;
  let canchas = [];
  let turnos = [];
  let cancha = null;
  let fecha = null;
  let turno = null;

  const pintarCanchas = () => $("[data-canchas]").replaceChildren(...canchas.map(c => {
    const boton = el("button", "turnos-cancha");
    boton.type = "button";
    boton.setAttribute("aria-pressed", String(c.id === cancha?.id));
    boton.append(el("strong", "", c.nombre), el("b", "", pesos.format(c.precio)), el("small", "", `Seña: ${pesos.format(c.sena)}`));
    boton.addEventListener("click", () => {
      cancha = c;
      fecha = null;
      pintar();
    });
    return boton;
  }));

  const pintarDias = () => {
    const propios = turnos.filter(t => t.cancha === cancha.id);
    const fechas = [...new Set(propios.map(t => t.fecha))];
    if (!fechas.includes(fecha)) fecha = fechas.find(f => propios.some(t => t.fecha === f && t.libre)) || fechas[0] || null;
    $("[data-dias]").replaceChildren(...fechas.map(f => {
      const libres = propios.filter(t => t.fecha === f && t.libre).length;
      const boton = el("button", "turnos-dia");
      boton.type = "button";
      boton.setAttribute("aria-pressed", String(f === fecha));
      boton.append(el("small", "", diaLindo(f, { weekday: "short" })), el("strong", "", diaLindo(f, { day: "numeric", month: "numeric" })),
        el("small", "", libres ? `${libres} ${libres === 1 ? "libre" : "libres"}` : "completo"));
      boton.addEventListener("click", () => { fecha = f; pintar(); });
      return boton;
    }));
    $("[data-horas]").replaceChildren(...propios.filter(t => t.fecha === fecha).map(t => {
      // Falta menos de 24 horas: no se reserva acá, se pide por WhatsApp.
      if (t.libre && pronto(t)) {
        const enlace = el("a", "turnos-hora turnos-hora-whatsapp");
        enlace.href = `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(`Hola, quiero reservar la ${cancha.nombre} el ${textoTurno(t)}.`)}`;
        enlace.target = "_blank";
        enlace.rel = "noreferrer";
        enlace.append(el("strong", "", `${hora(t.desde)} a ${hora(t.hasta)}`), el("small", "", "Reservar por WhatsApp"));
        return enlace;
      }
      const boton = el("button", "turnos-hora");
      boton.type = "button";
      boton.disabled = !t.libre;
      boton.setAttribute("aria-pressed", String(t.id === turno?.id));
      boton.append(el("strong", "", `${hora(t.desde)} a ${hora(t.hasta)}`), el("small", "", t.libre ? "Disponible" : "Reservado"));
      boton.addEventListener("click", () => {
        turno = t;
        pintar(false);
        form.scrollIntoView({ behavior: "smooth", block: "start" });
      });
      return boton;
    }));
    $("[data-sin-turnos]").hidden = fechas.length > 0;
  };

  const DIAS_FIJO = ["domingos", "lunes", "martes", "miércoles", "jueves", "viernes", "sábados"];
  const montoElegido = () => form.tipo.value === "total" ? cancha.precio : cancha.sena;
  const pintarForm = () => {
    form.hidden = !turno;
    if (!turno) return;
    $("[data-resumen]").textContent = `${cancha.nombre}: ${textoTurno(turno)}.`;
    $("[data-monto-sena]").textContent = `${pesos.format(cancha.sena)}. El resto (${pesos.format(cancha.precio - cancha.sena)}) lo pagás en el club.`;
    $("[data-monto-total]").textContent = `${pesos.format(cancha.precio)}. No te queda nada por pagar.`;
    $("[data-monto]").textContent = pesos.format(montoElegido());
    // Cancha fija: se paga solo la seña, que queda guardada; cada semana se paga el total en el club.
    const fijo = form.fijo.checked;
    if (fijo) form.tipo.value = "sena";
    form.querySelector('[name="tipo"][value="total"]').disabled = fijo;
    $("[data-fijo-texto]").textContent = `Todos los ${DIAS_FIJO[new Date(`${turno.fecha}T12:00`).getDay()]} de ${turno.desde.slice(0, 5)} a ${turno.hasta.slice(0, 5).replace("24:00", "00:00")}, sin volver a reservar. Pagás ahora solo la seña (${pesos.format(cancha.sena)}), que queda guardada mientras tengas la cancha, y cada semana abonás el total (${pesos.format(cancha.precio)}) en el club. Sigue hasta que avises que la das de baja.`;
    $("[data-monto]").textContent = pesos.format(montoElegido());
  };
  const pintar = (soltarTurno = true) => {
    if (soltarTurno) turno = null;
    pintarCanchas();
    pintarDias();
    pintarForm();
  };

  const cargar = async () => {
    const [respuestaCanchas, respuestaTurnos] = await Promise.all([
      sb.from("canchas").select("id, nombre, precio, sena").order("orden"),
      sb.rpc("turnos_disponibles")
    ]);
    const error = respuestaCanchas.error || respuestaTurnos.error;
    if (error) {
      aviso.hidden = false;
      aviso.textContent = /^PGRST20[25]$/.test(error.code || "") ? "Los turnos todavía no están disponibles. Escribinos por Instagram a @club_roca." : traducir(error);
      elegir.hidden = true;
      form.hidden = true;
      return;
    }
    canchas = respuestaCanchas.data;
    turnos = respuestaTurnos.data;
    cancha = canchas.find(c => c.id === cancha?.id) || canchas[0];
    aviso.hidden = true;
    elegir.hidden = false;
    pintar();
  };

  const t = config.transferencia || {};
  ["alias", "cbu", "titular", "cuit", "banco"].forEach(dato => { $(`[data-${dato}]`).textContent = t[dato] || "—"; });
  app.querySelectorAll("[data-copiar]").forEach(boton => boton.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(t[boton.dataset.copiar]);
      boton.textContent = "¡Copiado!";
      setTimeout(() => { boton.textContent = "Copiar"; }, 1800);
    } catch (error) {
      console.error("No se pudo copiar:", error);
    }
  }));
  form.querySelectorAll('[name="tipo"]').forEach(opcion => opcion.addEventListener("change", pintarForm));
  form.fijo.addEventListener("change", pintarForm);
  form.comprobante.addEventListener("change", () => { $("[data-comprobante-nombre]").textContent = form.comprobante.files[0]?.name || ""; });

  const error = $("[data-error]");
  const boton = form.querySelector(".socios-submit");
  const TIPOS = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const valor = campo => form[campo].value.trim();
    const archivo = form.comprobante.files[0];
    const problema =
      !valor("nombre") || !valor("apellido") ? "Completá nombre y apellido."
      : valor("dni") && !/^\d{7,8}$/.test(valor("dni").replace(/[\s.-]/g, "")) ? "El DNI es opcional, pero si lo ponés tiene que tener 7 u 8 números."
      : valor("telefono").replace(/\D/g, "").length < 10 ? "Escribí el teléfono con característica, sin 0 y sin 15. Por ejemplo: 11 1234-5678."
      : !archivo ? "Subí el comprobante de la transferencia."
      : !TIPOS[archivo.type] ? "El comprobante tiene que ser una foto (JPG, PNG) o un PDF."
      : archivo.size > 5 * 1024 * 1024 ? "El comprobante pesa más de 5 MB. Probá con una captura de pantalla."
      : "";
    error.textContent = problema;
    if (problema || boton.disabled) return;
    boton.disabled = true;
    boton.textContent = "Enviando…";
    const pedido = { turno, cancha, monto: montoElegido(), fijo: form.fijo.checked };
    let reserva = null;
    try {
      const { data, error: errorReserva } = await sb.rpc("reservar_turno", {
        turno: pedido.turno.id, nombre: valor("nombre"), apellido: valor("apellido"), dni: valor("dni"), telefono: valor("telefono"),
        tipo: form.tipo.value, numero_comprobante: null, monto_visto: pedido.monto, fijo: pedido.fijo
      });
      if (errorReserva) throw errorReserva;
      reserva = data[0];
      const path = `${reserva.id}/comprobante.${TIPOS[archivo.type]}`;
      const { error: errorSubida } = await sb.storage.from("comprobantes-turnos").upload(path, archivo, { contentType: archivo.type });
      if (errorSubida) throw errorSubida;
      const { error: errorEnvio } = await sb.rpc("enviar_reserva", { reserva: reserva.id, comprobante: path });
      if (errorEnvio) throw errorEnvio;
      // Botón para que la persona le avise al club por WhatsApp, con el pedido ya escrito.
      const avisoClub = [
        "Hola, hice una reserva de cancha desde la página.",
        `${pedido.cancha.nombre}: ${textoTurno(pedido.turno)}.`,
        `A nombre de ${valor("nombre")} ${valor("apellido")}, tel. ${valor("telefono")}.`,
        `Pagué ${form.tipo.value === "sena" ? "la seña" : "el total"}: ${pesos.format(pedido.monto)} por transferencia (subí el comprobante).`,
        pedido.fijo ? "Pido la cancha fija todas las semanas." : ""
      ].filter(Boolean).join("\n");
      $("[data-avisar]").href = `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(avisoClub)}`;
      $("[data-listo-texto]").textContent = `${pedido.cancha.nombre}: ${textoTurno(pedido.turno)}. Informaste un pago de ${pesos.format(pedido.monto)}.${pedido.fijo ? " Pediste la cancha fija todas las semanas: cuando el club confirme el pago, queda reservada cada semana a tu nombre hasta que la des de baja." : ""}`;
      form.reset();
      $("[data-comprobante-nombre]").textContent = "";
      form.hidden = true;
      elegir.hidden = true;
      listo.hidden = false;
      listo.focus();
    } catch (fallo) {
      // Si llegó a apartar el horario, se libera para que pueda probar de nuevo.
      if (reserva) await sb.rpc("soltar_reserva", { reserva: reserva.id }).then(() => {}, () => {});
      const mensaje = traducir(fallo);
      error.textContent = mensaje;
      if (/horario|valor cambió/.test(mensaje)) {
        // Quedó viejo lo que se ve: se actualiza y se avisa arriba, porque el formulario se cierra.
        await cargar();
        error.textContent = "";
        aviso.textContent = mensaje;
        aviso.hidden = false;
        aviso.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    } finally {
      boton.disabled = false;
      boton.textContent = "Pedir la reserva";
    }
  });
  $("[data-otra]").addEventListener("click", () => {
    listo.hidden = true;
    cargar();
  });

  cargar().catch(fallo => { aviso.textContent = traducir(fallo); });
})();
