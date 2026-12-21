(() => {
  // Turnos de canchas (panel de directivos): confirmar reservas, agenda, cargar y quitar horarios,
  // anotar reservas hechas en el club, cobrar el saldo y cambiar los valores.
  // Los permisos y los cálculos los hace la base (supabase/setup.sql); cada cobro va solo al libro contable.
  const C = window.ClubRocaSocios;
  const panel = document.querySelector('[data-dpanel="turnos"]');
  const panelFijos = document.querySelector('[data-dpanel="fijos"]');   // solapa propia de las canchas fijas
  const panelReservadas = document.querySelector('[data-dpanel="reservadas"]');   // reservas confirmadas que no son fijas
  if (!C?.el || !panel || !panelFijos || !panelReservadas) return;
  const { sb, pesos, traducirError, fechaHoy, el, avisar, abrirArchivo } = C;

  const $ = selector => panel.querySelector(selector) || panelFijos.querySelector(selector) || panelReservadas.querySelector(selector);
  const listaRevisar = $("[data-turnos-revisar]");
  const agenda = $("[data-turnos-agenda]");
  const contador = document.querySelector("[data-turnos-contador]");
  const formAgenda = $('[data-form="turnos-agenda"]');
  const formAgregar = $('[data-form="turnos-agregar"]');
  const formValores = $('[data-form="turnos-valores"]');
  const formFijo = $('[data-form="turnos-fijo"]');
  const listaFijos = $("[data-turnos-fijos]");
  const listaReservadas = $("[data-turnos-reservadas]");
  const DIAS_AGENDA = 30; // lo mismo que se puede reservar desde la página
  let canchas = [];
  let pedido = 0;

  const traducir = error => error?.code === "P0001" ? `${error.message}.` : traducirError(error);
  const vacio = texto => el("li", { class: "directivos-vacio" }, texto);
  const hora = valor => valor.slice(0, 5).replace("24:00", "00:00");
  const aFecha = iso => { const [anio, mes, dia] = iso.split("-").map(Number); return new Date(anio, mes - 1, dia); };
  const aIso = fecha => `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, "0")}-${String(fecha.getDate()).padStart(2, "0")}`;
  const sumarDias = (iso, dias) => { const fecha = aFecha(iso); fecha.setDate(fecha.getDate() + dias); return aIso(fecha); };
  const diaLindo = iso => {
    const texto = aFecha(iso).toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" });
    return texto.charAt(0).toUpperCase() + texto.slice(1);
  };
  const nombreCancha = id => canchas.find(c => c.id === id)?.nombre || id;
  const persona = r => `${r.apellido} ${r.nombre}${r.dni ? ` · DNI ${r.dni}` : ""} · Tel. ${r.telefono}`;
  const cuando = r => `${nombreCancha(r.cancha)} · ${diaLindo(r.fecha)}, ${hora(r.desde)} a ${hora(r.hasta)}`;

  // Llama a una función de la base; al terminar vuelve a cargar todo. Devuelve si salió bien.
  const hacer = async (funcion, datos, boton) => {
    if (boton) boton.disabled = true;
    const { error } = await sb.rpc(funcion, datos);
    if (boton) boton.disabled = false;
    if (error) {
      avisar(traducir(error), error);
      return false;
    }
    await cargar();
    return true;
  };

  const enlaceWhatsapp = (r, texto) => el("a", {
    class: "socios-link", target: "_blank", rel: "noreferrer",
    href: `https://wa.me/549${r.telefono}?text=${encodeURIComponent(texto)}`
  }, "Avisar por WhatsApp");
  const boton = (clase, texto, accion) => el("button", { type: "button", class: clase, onclick: event => accion(event.currentTarget) }, texto);

  // ---------- Listas separadas por cancha y por día ----------
  // Cada grupo se despliega al tocarlo. Lo que se abrió (o se cerró) se recuerda al volver a cargar.
  const abiertos = new Set();
  const cerrados = new Set();
  const desplegable = (clave, clase, cabecera, extras, hijos, abiertoDeEntrada = false) => {
    let abierto = abiertoDeEntrada ? !cerrados.has(clave) : abiertos.has(clave);
    const lista = el("ul", { class: "directivos-lista turnos-sublista" }, hijos);
    lista.hidden = !abierto;
    const tocar = el("button", { type: "button", class: clase, "aria-expanded": String(abierto), onclick: () => {
      abierto = !abierto;
      (abierto ? abiertos : cerrados).add(clave);
      (abierto ? cerrados : abiertos).delete(clave);
      tocar.setAttribute("aria-expanded", String(abierto));
      lista.hidden = !abierto;
    } }, cabecera);
    return el("li", { class: "turnos-grupo" }, tocar, extras, lista);
  };
  // [[cancha, elementos de esa cancha], …] en el orden de las canchas; las que no tienen nada no aparecen.
  const porCancha = (lista, deCancha) => {
    const ids = [...canchas.map(c => c.id), ...new Set(lista.map(deCancha).filter(id => !canchas.some(c => c.id === id)))];
    return ids.map(id => [id, lista.filter(x => deCancha(x) === id)]).filter(([, xs]) => xs.length);
  };
  const porDia = (lista, deFecha) => [...new Set(lista.map(deFecha))].sort().map(dia => [dia, lista.filter(x => deFecha(x) === dia)]);
  const cabeceraCancha = (id, texto) => [el("strong", {}, nombreCancha(id)), el("span", {}, texto)];
  const cabeceraDia = (dia, texto) => [el("strong", {}, diaLindo(dia)), el("span", {}, texto)];
  const cuantas = (n, una, varias) => `${n} ${n === 1 ? una : varias}`;

  // Efectivo o transferencia (no se pide número de comprobante).
  const campoMedio = () => {
    const medio = el("select", {},
      el("option", { value: "" }, "Elegí…"), el("option", { value: "efectivo" }, "Efectivo"), el("option", { value: "transferencia" }, "Transferencia"));
    return {
      nodos: [el("label", {}, "Medio de pago", medio)],
      datos: () => ({ medio: medio.value || null, numero_comprobante: null })
    };
  };

  // ---------- Reservas para revisar ----------
  const itemRevisar = r => {
    return el("li", { class: "directivos-item" },
      el("div", { class: "directivos-item-datos" },
        el("strong", {}, `${diaLindo(r.fecha)} · ${hora(r.desde)} a ${hora(r.hasta)}`),
        el("span", {}, persona(r)),
        el("span", {}, `Reserva N.º ${r.numero} · informó ${pesos.format(r.monto)} (${r.tipo === "sena" ? `seña de ${pesos.format(r.precio)}` : "total"})`),
        r.pide_fijo && el("span", { class: "turnos-pide-fijo" }, "Pide la cancha fija todas las semanas: al confirmar, la seña queda guardada y se reservan las semanas siguientes.")
      ),
      el("div", { class: "directivos-acciones" },
        boton("socios-link", "Ver comprobante", () => abrirArchivo("comprobantes-turnos", r.comprobante_path)),
        boton("directivos-aprobar", r.pide_fijo ? "Confirmar cancha fija" : "Confirmar", b => hacer("confirmar_reserva", { reserva: r.id, numero_comprobante: null }, b)),
        boton("directivos-rechazar", "Rechazar", b => {
          if (window.confirm(`¿Rechazar la reserva de ${r.nombre} ${r.apellido}? El horario queda libre. Si ya te transfirió, acordate de avisarle.`)) hacer("rechazar_reserva", { reserva: r.id }, b);
        }),
        enlaceWhatsapp(r, `Hola ${r.nombre}, te escribimos del Club Roca por tu reserva: ${cuando(r)}.`)
      )
    );
  };

  // ---------- Agenda ----------
  // Una reserva puesta como renglón de agenda (para las solapas Reservadas y Canchas fijas).
  const comoTurno = r => ({ id: r.turno_id, cancha: r.cancha, fecha: r.fecha, desde: r.desde, hasta: r.hasta, reservas: [r] });
  const formAnotar = turno => {
    const campo = (texto, datos) => {
      const entrada = el("input", datos);
      return { nodo: el("label", {}, texto, entrada), valor: () => entrada.value.trim() };
    };
    const nombre = campo("Nombre", { maxlength: 60 });
    const apellido = campo("Apellido", { maxlength: 60 });
    const dni = campo("DNI (opcional)", { inputmode: "numeric", maxlength: 12 });
    const telefono = campo("Teléfono", { type: "tel", maxlength: 20, placeholder: "11 1234-5678" });
    const cancha = canchas.find(c => c.id === turno.cancha);
    const tipo = el("select", {}, el("option", { value: "sena" }, `Seña (${pesos.format(cancha.sena)})`), el("option", { value: "total" }, `Total (${pesos.format(cancha.precio)})`));
    const medio = campoMedio();
    return el("div", { class: "directivos-registrar turnos-detalle" },
      nombre.nodo, apellido.nodo, dni.nodo, telefono.nodo, el("label", {}, "Qué pagó", tipo), medio.nodos,
      boton("directivos-aprobar", "Anotar reserva", b => hacer("anotar_reserva", {
        turno: turno.id, nombre: nombre.valor(), apellido: apellido.valor(), dni: dni.valor(), telefono: telefono.valor(), tipo: tipo.value, ...medio.datos()
      }, b))
    );
  };
  // Seña guardada de cada cancha fija (id → importe): pasa de una semana a la siguiente.
  let senasFijas = new Map();
  const senaDe = r => senasFijas.get(r.fijo) || 0;
  const formSaldo = r => {
    const medio = campoMedio();
    return el("div", { class: "directivos-registrar turnos-detalle" },
      r.fijo && el("p", { class: "socios-ayuda" }, `Cancha fija: se cobra el total de la cancha. La seña de ${pesos.format(senaDe(r))} no se descuenta: queda guardada y pasa a la semana siguiente.`),
      medio.nodos,
      boton("directivos-aprobar", `${r.fijo ? "Cobrar el total" : "Cobrar"} ${pesos.format(r.precio - r.pagado)}`, b => hacer("cobrar_saldo", { reserva: r.id, ...medio.datos() }, b)));
  };
  const formCancelar = r => el("div", { class: "directivos-registrar turnos-detalle" },
    el("p", { class: "socios-ayuda" }, `El horario queda libre. El club ya cobró ${pesos.format(r.pagado)}. Si lo devolvés, el libro contable anota la anulación.`),
    boton("directivos-rechazar", "Cancelar y devolver el dinero", b => hacer("cancelar_reserva", { reserva: r.id, devolver: true }, b)),
    boton("directivos-rechazar", "Cancelar sin devolver", b => hacer("cancelar_reserva", { reserva: r.id, devolver: false }, b)));

  const itemAgenda = (turno, conFecha = false) => {
    const r = turno.reservas.find(x => x.estado === "confirmada" || x.estado === "en_revision"
      || (x.estado === "iniciada" && Date.now() - Date.parse(x.creado_at) < 15 * 60000));
    const item = el("li", { class: `directivos-item turnos-item${r ? " turnos-ocupado" : ""}` });
    // Abre o cierra el formulario de abajo del renglón.
    const abrir = (nombre, armar) => {
      const actual = item.querySelector(".turnos-detalle");
      actual?.remove();
      if (actual?.dataset.nombre === nombre) return;
      const nuevo = armar();
      nuevo.dataset.nombre = nombre;
      item.append(nuevo);
      nuevo.querySelector("input, select, button").focus();
    };
    const saldo = r ? r.precio - r.pagado : 0;
    const estado = !r ? "Libre"
      : r.estado === "iniciada" ? "Alguien lo está reservando ahora"
      : `${persona(r)}${r.fijo ? " · Cancha fija" : ""}`;
    const pago = r?.estado === "confirmada" && r.fijo
      ? (saldo > 0 ? `Debe el total: ${pesos.format(saldo)} · la seña de ${pesos.format(senaDe(r))} pasa a la semana siguiente`
        : `Pagó el total: ${pesos.format(r.pagado)} · la seña de ${pesos.format(senaDe(r))} pasa a la semana siguiente`)
      : r?.estado === "confirmada" ? (saldo > 0 ? `Pagó ${pesos.format(r.pagado)} · debe ${pesos.format(saldo)}` : `Pagado: ${pesos.format(r.pagado)}`)
      : r?.estado === "en_revision" ? "Falta revisar el comprobante (solapa Turnos)" : null;
    item.append(
      el("div", { class: "directivos-item-datos" },
        el("strong", {}, `${conFecha ? `${diaLindo(turno.fecha)} · ` : ""}${hora(turno.desde)} a ${hora(turno.hasta)}`),
        el("span", {}, estado),
        pago && el("span", { class: saldo > 0 && r.estado === "confirmada" ? "turnos-debe" : null }, pago)),
      el("div", { class: "directivos-acciones" },
        !r && [
          boton("directivos-aprobar", "Anotar reserva", () => abrir("anotar", () => formAnotar(turno))),
          boton("directivos-quitar-pago", "Quitar", b => hacer("quitar_turnos", { ids: [turno.id] }, b))
        ],
        r?.estado === "confirmada" && [
          saldo > 0 && boton("directivos-aprobar", r.fijo ? "Cobrar el total" : "Cobrar saldo", () => abrir("saldo", () => formSaldo(r))),
          enlaceWhatsapp(r, `Hola ${r.nombre}, tu reserva en el Club Roca está confirmada: ${cuando(r)}.${saldo > 0 ? (r.fijo ? ` Se paga el total de la cancha, ${pesos.format(saldo)}; tu seña queda guardada para la semana siguiente.` : ` Resta pagar ${pesos.format(saldo)}.`) : ""} Por favor, llegá 10 minutos antes. ¡Te esperamos!`),
          boton("directivos-quitar-pago", "Cancelar", () => abrir("cancelar", () => formCancelar(r)))
        ].filter(Boolean))
    );
    return { item, libre: !r };
  };

  const cuantosTurnos = n => `${n} ${n === 1 ? "turno" : "turnos"}`;
  const diaCorto = iso => iso.split("-").reverse().join("/");
  // Turnos cargados que no entran en las fechas elegidas: se avisa, para que no parezca que no hay.
  const avisoOtros = (otros, texto) => otros.count > 0 && el("li", { class: "turnos-aviso" },
    el("span", {}, `Hay ${cuantosTurnos(otros.count)} más ${texto}, desde el ${diaLindo(otros.data[0].fecha).toLowerCase()}.`),
    boton("socios-link", "Ver esas fechas", () => {
      formAgenda.desde.value = otros.data[0].fecha;
      formAgenda.hasta.value = sumarDias(otros.data[0].fecha, DIAS_AGENDA);
      cargar();
    }));
  const quitarTodos = libres => {
    const detalle = canchas.map(c => [c.nombre, libres.filter(t => t.cancha === c.id).length]).filter(([, n]) => n)
      .map(([nombre, n]) => `• ${nombre}: ${n}`).join("\n");
    return el("li", { class: "turnos-aviso" },
      el("span", {}, `En estas fechas hay ${cuantosTurnos(libres.length)} ${libres.length === 1 ? "libre" : "libres"}.`),
      boton("directivos-rechazar", "Quitar todos los libres", b => {
        if (window.confirm(`¿Quitar ${cuantosTurnos(libres.length)} ${libres.length === 1 ? "libre" : "libres"}, del ${diaCorto(libres[0].fecha)} al ${diaCorto(libres.at(-1).fecha)}?\n\n${detalle}\n\nYa no se van a poder reservar desde la página. Los que tienen una reserva no se tocan.`)) {
          hacer("quitar_turnos", { ids: libres.map(t => t.id) }, b);
        }
      }));
  };

  // Turnos disponibles: solo los libres, separados por cancha y, dentro, por día.
  const pintarAgenda = (turnos, antes, despues) => {
    const libres = turnos.map(t => ({ turno: t, ...itemAgenda(t) })).filter(x => x.libre);
    const grupos = porCancha(libres, x => x.turno.cancha).map(([cancha, deCancha]) => desplegable(`libres:${cancha}`, "turnos-cancha-boton",
      cabeceraCancha(cancha, cuantas(deCancha.length, "turno libre", "turnos libres")), null,
      porDia(deCancha, x => x.turno.fecha).map(([dia, delDia]) => desplegable(`libres:${cancha}:${dia}`, "turnos-dia-boton",
        cabeceraDia(dia, cuantas(delDia.length, "libre", "libres")),
        boton("socios-link turnos-quitar-dia", "Quitar los libres de este día", b => {
          if (window.confirm(`¿Quitar los ${delDia.length} turnos libres de ${nombreCancha(cancha)} del ${diaLindo(dia).toLowerCase()}?`)) hacer("quitar_turnos", { ids: delDia.map(x => x.turno.id) }, b);
        }),
        delDia.map(x => x.item)))));
    const desdeTexto = diaCorto(formAgenda.desde.value), hastaTexto = diaCorto(formAgenda.hasta.value);
    agenda.replaceChildren(...[
      avisoOtros(antes, "antes de estas fechas"),
      avisoOtros(despues, "después de estas fechas"),
      libres.length > 0 && quitarTodos(libres.map(x => x.turno)),
      ...(grupos.length ? grupos : [vacio(turnos.length
        ? `No quedan turnos libres del ${desdeTexto} al ${hastaTexto}: están todos reservados.`
        : `No hay turnos cargados del ${desdeTexto} al ${hastaTexto}.${antes.count || despues.count ? "" : " Agregalos más abajo."}`)])
    ].filter(Boolean));
  };

  // Reservas por revisar, separadas por cancha (abiertas de entrada: son las urgentes).
  const pintarRevisar = pendientes => {
    listaRevisar.replaceChildren(...(pendientes.length
      ? porCancha(pendientes, r => r.cancha).map(([cancha, deCancha]) => desplegable(`revisar:${cancha}`, "turnos-cancha-boton",
        cabeceraCancha(cancha, cuantas(deCancha.length, "reserva para revisar", "reservas para revisar")), null, deCancha.map(itemRevisar), true))
      : [vacio("No hay reservas para revisar.")]));
  };

  // Reservadas: las confirmadas, separadas por cancha y por día. Las semanas de canchas fijas
  // aparecen cuando su día ya está cargado con «Agregar turnos».
  const pintarReservadas = reservas => {
    listaReservadas.replaceChildren(...(reservas.length
      ? porCancha(reservas, r => r.cancha).map(([cancha, deCancha]) => {
        const deben = deCancha.filter(r => r.precio > r.pagado).length;
        const fijas = deCancha.filter(r => r.fijo).length;
        return desplegable(`reservadas:${cancha}`, "turnos-cancha-boton",
          cabeceraCancha(cancha, `${cuantas(deCancha.length, "reservada", "reservadas")}${fijas ? ` (${cuantas(fijas, "fija", "fijas")})` : ""}${deben ? ` · ${cuantas(deben, "debe", "deben")} plata` : ""}`), null,
          porDia(deCancha, r => r.fecha).map(([dia, delDia]) => desplegable(`reservadas:${cancha}:${dia}`, "turnos-dia-boton",
            cabeceraDia(dia, cuantas(delDia.length, "reservada", "reservadas")), null,
            delDia.map(r => itemAgenda(comoTurno(r)).item))));
      })
      : [vacio("No hay canchas reservadas de hoy en adelante.")]));
  };

  // ---------- Valores ----------
  const pintarValores = () => {
    $("[data-turnos-valores]").replaceChildren(...canchas.map(c => el("fieldset", { class: "socios-disciplina", "data-cancha": c.id },
      el("legend", {}, c.nombre),
      el("div", { class: "socios-form-grid" },
        el("label", {}, "Valor del turno ($)", el("input", { name: `precio-${c.id}`, type: "number", min: 1, step: 1, value: c.precio, required: true })),
        el("label", {}, "Seña ($)", el("input", { name: `sena-${c.id}`, type: "number", min: 1, step: 1, value: c.sena, required: true }))))));
    [formAgregar, formFijo].forEach(form => {
      const elegida = form.cancha.value;
      form.cancha.replaceChildren(...canchas.map(c => el("option", { value: c.id }, c.nombre)));
      if (elegida) form.cancha.value = elegida;
    });
    pintarSenaFijo();
  };

  // ---------- Turnos fijos ----------
  // La seña se cobra una vez y queda guardada; cada semana se cobra el total. Al terminar se elige qué pasa con la seña.
  const DIAS_SEMANA = ["domingos", "lunes", "martes", "miércoles", "jueves", "viernes", "sábados"];
  const pintarSenaFijo = () => {
    const cancha = canchas.find(c => c.id === formFijo.cancha.value);
    formFijo.querySelector("[data-sena-fijo]").textContent = cancha ? `(${pesos.format(cancha.sena)})` : "";
  };
  formFijo.cancha.addEventListener("change", pintarSenaFijo);
  const FALTA_SQL = "Para usar los turnos fijos falta correr en Supabase el SQL de turnos fijos.";
  const cargarFijos = async este => {
    const hoy = fechaHoy();
    // Las semanas de hace hasta 2 meses también, para ver las que todavía no se cobraron.
    const [fijos, semanas] = await Promise.all([
      sb.from("turnos_fijos").select("*").eq("activo", true).order("creado_at"),
      sb.from("reservas").select("*").not("fijo", "is", null).eq("estado", "confirmada").gte("fecha", sumarDias(hoy, -62)).order("fecha")
    ]);
    if (este !== pedido) return;
    const error = fijos.error || semanas.error;
    if (error) {
      listaFijos.replaceChildren(vacio(["42P01", "42703", "PGRST205"].includes(error.code) ? FALTA_SQL : traducir(error)));
      return;
    }
    const porFijo = new Map();
    semanas.data.forEach(r => { if (!porFijo.has(r.fijo)) porFijo.set(r.fijo, []); porFijo.get(r.fijo).push(r); });
    listaFijos.replaceChildren(...(fijos.data.length
      ? porCancha(fijos.data, f => f.cancha).map(([cancha, deCancha]) => desplegable(`fijos:${cancha}`, "turnos-cancha-boton",
        cabeceraCancha(cancha, cuantas(deCancha.length, "cancha fija", "canchas fijas")), null,
        deCancha.map(f => itemFijo(f, porFijo.get(f.id) || [], hoy))))
      : [vacio("No hay canchas fijas.")]));
  };
  const itemFijo = (f, todas, hoy) => {
    // Para cobrar: las semanas que ya pasaron y deben, y la próxima.
    const semanas = todas.filter(x => x.fecha >= hoy);
    const r = semanas[0];
    const paraCobrar = [...todas.filter(x => x.fecha < hoy && x.precio > x.pagado), ...(r ? [r] : [])];
    const item = el("li", { class: "directivos-item turnos-item" });
    const cuandoJuega = r ? `todos los ${DIAS_SEMANA[aFecha(r.fecha).getDay()]}, ${hora(r.desde)} a ${hora(r.hasta)}` : "ya no le quedan semanas anotadas";
    const terminar = devolver => async b => {
      b.disabled = true;
      const { data: res, error } = await sb.rpc("terminar_turno_fijo", { fijo: f.id, devolver_sena: devolver });
      b.disabled = false;
      if (error) return avisar(traducir(error), error);
      if (res?.pagadas) window.alert(`Cancha fija dada de baja. Quedan ${res.pagadas === 1 ? "1 semana ya pagada" : `${res.pagadas} semanas ya pagadas`} en la agenda: si hace falta, cancelalas una por una.`);
      cargar();
    };
    item.append(
      el("div", { class: "directivos-item-datos" },
        el("strong", {}, `${nombreCancha(f.cancha)} · ${cuandoJuega}`),
        el("span", {}, persona(f)),
        el("span", {}, `Seña guardada: ${pesos.format(f.sena)} (${f.sena_medio}). Cada semana se cobra el total de la cancha y la seña pasa a la semana siguiente.`),
        r && el("span", {}, `Próxima: ${diaLindo(r.fecha).toLowerCase()}. Reservada hasta el ${diaCorto(semanas.at(-1).fecha)} y se renueva sola hasta que la den de baja.`)),
      el("div", { class: "directivos-acciones" },
        enlaceWhatsapp(f, `Hola ${f.nombre}, te escribimos del Club Roca por tu cancha fija${r ? `: ${nombreCancha(f.cancha)}, ${cuandoJuega}` : ""}.`),
        boton("directivos-rechazar", "Dar de baja", () => {
          const actual = item.querySelector(".turnos-detalle");
          if (actual) return actual.remove();
          const detalle = el("div", { class: "directivos-registrar turnos-detalle" },
            el("p", { class: "socios-ayuda" }, `Se cancelan las semanas que faltan y que todavía no se pagaron. ¿Qué pasa con la seña de ${pesos.format(f.sena)}? Si se devuelve, el libro contable anota la anulación.`),
            boton("directivos-rechazar", "Dar de baja y devolver la seña", terminar(true)),
            boton("directivos-rechazar", "Dar de baja sin devolver la seña", terminar(false)));
          item.append(detalle);
          detalle.querySelector("button").focus();
        })),
      paraCobrar.length > 0 && el("div", { class: "turnos-fijo-semanas" },
        el("p", { class: "socios-ayuda" }, "Semanas para cobrar (el total de la cancha; la seña pasa a la semana siguiente):"),
        el("ul", { class: "directivos-lista" }, paraCobrar.map(x => itemAgenda(comoTurno(x), true).item))));
    return item;
  };

  // ---------- Carga ----------
  const cargar = async () => {
    const este = ++pedido;
    // Las canchas fijas se renuevan solas: se reservan las semanas que faltan (si falta el SQL, se sigue igual).
    await sb.rpc("extender_turnos_fijos").then(() => {}, () => {});
    if (este !== pedido) return;
    const hoy = fechaHoy();
    formAgenda.desde.value ||= hoy;
    formAgenda.hasta.value ||= sumarDias(formAgenda.desde.value, DIAS_AGENDA);
    const desde = formAgenda.desde.value;
    // Hasta un mes por vez, para que entre todo en un solo pedido.
    if (formAgenda.hasta.value < desde) formAgenda.hasta.value = desde;
    if (formAgenda.hasta.value > sumarDias(desde, 31)) formAgenda.hasta.value = sumarDias(desde, 31);
    const hasta = formAgenda.hasta.value;
    const [respuestaCanchas, respuestaRevisar, respuestaTurnos, antes, despues, respuestaFijos, respuestaReservadas, diasCargados] = await Promise.all([
      sb.from("canchas").select("*").order("orden"),
      sb.from("reservas").select("*").eq("estado", "en_revision").order("creado_at"),
      sb.from("turnos").select("*, reservas(*)").gte("fecha", desde).lte("fecha", hasta).order("fecha").order("desde").order("cancha"),
      sb.from("turnos").select("fecha", { count: "exact" }).gte("fecha", hoy).lt("fecha", desde).order("fecha").limit(1),
      sb.from("turnos").select("fecha", { count: "exact" }).gt("fecha", hasta).order("fecha").limit(1),
      sb.from("turnos_fijos").select("id, sena"),
      // Reservadas: las confirmadas (también las semanas de canchas fijas), de hoy en adelante y las anteriores que todavía deben.
      sb.from("reservas").select("*").eq("estado", "confirmada").gte("fecha", sumarDias(hoy, -62)).order("fecha").order("desde"),
      // Días ya cargados con «Agregar turnos» (por cancha): las semanas de una cancha fija se suman a Reservadas cuando su día está cargado.
      sb.from("turnos").select("cancha, fecha").eq("de_fijo", false).gte("fecha", sumarDias(hoy, -62)).limit(5000)
    ]);
    if (este !== pedido) return; // se pidió otra cosa o se cerró la sesión
    const error = respuestaCanchas.error || respuestaRevisar.error || respuestaTurnos.error || antes.error || despues.error;
    if (error) {
      listaRevisar.replaceChildren(vacio(traducir(error)));
      agenda.replaceChildren();
      listaReservadas.replaceChildren(vacio(traducir(error)));
      return;
    }
    canchas = respuestaCanchas.data;
    // Si todavía falta el SQL de canchas fijas, esta consulta falla y simplemente no hay señas guardadas.
    senasFijas = new Map((respuestaFijos.data || []).map(x => [x.id, x.sena]));
    const pendientes = respuestaRevisar.data;
    contador.textContent = pendientes.length ? String(pendientes.length) : "";
    pintarRevisar(pendientes);
    pintarAgenda(respuestaTurnos.data, antes, despues);
    // Si todavía falta el SQL de canchas fijas, no hay días ocultos: se muestran todas.
    const cargados = diasCargados.error ? null : new Set(diasCargados.data.map(t => `${t.cancha}|${t.fecha}`));
    if (respuestaReservadas.error) listaReservadas.replaceChildren(vacio(traducir(respuestaReservadas.error)));
    else pintarReservadas(respuestaReservadas.data.filter(r => (r.fecha >= hoy || r.precio > r.pagado)
      && (!r.fijo || !cargados || cargados.has(`${r.cancha}|${r.fecha}`))));
    pintarValores();
    formAgregar.fecha.min = hoy;
    formFijo.fecha_desde.min = hoy;
    formFijo.fecha_desde.value ||= hoy;
    cargarFijos(este);
  };

  const mostrar = (form, mensaje, bien) => {
    const error = form.querySelector("[data-error]");
    const ok = form.querySelector("[data-ok]");
    error.textContent = bien ? "" : mensaje;
    ok.textContent = bien ? mensaje : "";
    ok.hidden = !bien;
  };

  formAgenda.addEventListener("submit", event => {
    event.preventDefault();
    cargar();
  });
  // Solo se cargan los días elegidos uno por uno (no un mes entero).
  const diasElegidos = new Set();
  const listaDias = formAgregar.querySelector("[data-turnos-dias]");
  const sinDias = formAgregar.querySelector("[data-turnos-dias-vacio]");
  const pintarDias = () => {
    listaDias.replaceChildren(...[...diasElegidos].sort().map(dia => el("li", {},
      el("span", {}, diaLindo(dia)),
      el("button", { type: "button", class: "turnos-dia-quitar", "aria-label": `Sacar el ${diaLindo(dia).toLowerCase()}`,
        onclick: () => { diasElegidos.delete(dia); pintarDias(); } }, "×"))));
    sinDias.hidden = diasElegidos.size > 0;
  };
  const sumarDia = () => {
    const dia = formAgregar.fecha.value;
    if (!dia) return mostrar(formAgregar, "Elegí un día en el calendario y tocá «Sumar este día».");
    if (dia < fechaHoy()) {
      formAgregar.fecha.value = "";
      return mostrar(formAgregar, "Ese día ya pasó: elegí uno de hoy en adelante.");
    }
    mostrar(formAgregar, "");
    diasElegidos.add(dia);
    formAgregar.fecha.value = "";
    pintarDias();
  };
  // La semana del día elegido, de lunes a domingo (sin los días que ya pasaron). Después se puede sacar alguno.
  const sumarSemana = () => {
    const dia = formAgregar.fecha.value;
    if (!dia) return mostrar(formAgregar, "Elegí en el calendario un día de esa semana y tocá «Sumar toda la semana».");
    const lunes = sumarDias(dia, -((aFecha(dia).getDay() + 6) % 7));
    const hoy = fechaHoy();
    const semana = Array.from({ length: 7 }, (_, i) => sumarDias(lunes, i)).filter(d => d >= hoy);
    if (!semana.length) return mostrar(formAgregar, "Esa semana ya pasó: elegí una de hoy en adelante.");
    mostrar(formAgregar, "");
    semana.forEach(d => diasElegidos.add(d));
    formAgregar.fecha.value = "";
    pintarDias();
  };
  formAgregar.querySelector("[data-sumar-dia]").addEventListener("click", sumarDia);
  formAgregar.querySelector("[data-sumar-semana]").addEventListener("click", sumarSemana);
  formAgregar.fecha.addEventListener("keydown", event => {
    if (event.key === "Enter") { event.preventDefault(); sumarDia(); }
  });
  pintarDias();

  formAgregar.addEventListener("submit", async event => {
    event.preventDefault();
    const enviar = formAgregar.querySelector(".socios-submit");
    if (formAgregar.fecha.value) sumarDia(); // el día que quedó elegido en el calendario también cuenta
    if (!diasElegidos.size) return mostrar(formAgregar, "Sumá al menos un día.");
    if (!formAgregar.hora_desde.value || !formAgregar.hora_hasta.value) return mostrar(formAgregar, "Completá las horas.");
    enviar.disabled = true;
    let cuantos = 0;
    for (const dia of [...diasElegidos].sort()) {
      const { data, error } = await sb.rpc("agregar_turnos", {
        cancha: formAgregar.cancha.value,
        fecha_desde: dia,
        fecha_hasta: dia,
        dias: [1, 2, 3, 4, 5, 6, 7],
        hora_desde: formAgregar.hora_desde.value,
        hora_hasta: formAgregar.hora_hasta.value,
        minutos: Number(formAgregar.minutos.value)
      });
      if (error) {
        enviar.disabled = false;
        pintarDias();
        if (cuantos) cargar();
        return mostrar(formAgregar, `${diaLindo(dia)}: ${traducir(error)}${cuantos ? ` Los días anteriores ya se cargaron (${cuantosTurnos(cuantos)}).` : ""}`);
      }
      cuantos += data || 0;
      diasElegidos.delete(dia); // ya cargado: si algo falla después, no se vuelve a mandar
    }
    enviar.disabled = false;
    pintarDias();
    mostrar(formAgregar, cuantos ? `Listo: se agregaron ${cuantosTurnos(cuantos)}. Ya se pueden reservar.` : "Esos turnos ya estaban cargados: no se agregó ninguno.", true);
    cargar();
  });
  formFijo.addEventListener("submit", async event => {
    event.preventDefault();
    const f = formFijo;
    if (!f.fecha_desde.value || !f.hora_desde.value || !f.hora_hasta.value) return mostrar(f, "Completá la fecha y las horas.");
    if (!f.nombre.value.trim() || !f.apellido.value.trim() || !f.telefono.value.trim()) return mostrar(f, "Completá nombre, apellido y teléfono.");
    if (!f.sena_medio.value) return mostrar(f, "Elegí cómo pagó la seña: efectivo o transferencia.");
    const enviar = f.querySelector(".socios-submit");
    enviar.disabled = true;
    const { data: res, error } = await sb.rpc("anotar_turno_fijo", {
      cancha: f.cancha.value,
      dia_semana: Number(f.dia_semana.value),
      hora_desde: f.hora_desde.value,
      hora_hasta: f.hora_hasta.value,
      fecha_desde: f.fecha_desde.value,
      nombre: f.nombre.value.trim(),
      apellido: f.apellido.value.trim(),
      dni: f.dni.value.trim(),
      telefono: f.telefono.value.trim(),
      sena_medio: f.sena_medio.value
    });
    enviar.disabled = false;
    if (error) return mostrar(f, error.code === "PGRST202" ? "Para usar los turnos fijos falta correr en Supabase el SQL de turnos fijos." : traducir(error));
    const ocupados = res?.ocupados || [];
    if (!res?.reservados) return mostrar(f, `No se anotó ninguna semana: ese horario ya está ocupado${ocupados.length ? ` (${ocupados.join(", ")})` : ""}.`);
    ["nombre", "apellido", "telefono", "dni", "sena_medio"].forEach(campo => { f[campo].value = ""; });
    mostrar(f, `Listo: cancha fija anotada. Ya se reservaron las próximas ${res.reservados === 1 ? "semana" : `${res.reservados} semanas`} y se van renovando solas. Se cobró la seña de ${pesos.format(res.sena)}, que queda guardada.${ocupados.length ? ` Estas semanas no se pudieron anotar porque ya estaban ocupadas: ${ocupados.join(", ")}.` : ""}`, true);
    cargar();
  });
  formValores.addEventListener("submit", async event => {
    event.preventDefault();
    const cambios = canchas.map(c => ({ id: c.id, nombre: c.nombre, precio: Number(formValores[`precio-${c.id}`].value), sena: Number(formValores[`sena-${c.id}`].value) }));
    const mal = cambios.find(c => !Number.isInteger(c.precio) || !Number.isInteger(c.sena) || c.sena <= 0 || c.sena > c.precio);
    if (mal) return mostrar(formValores, `${mal.nombre}: la seña tiene que ser mayor que cero y no puede superar el valor del turno.`);
    const enviar = formValores.querySelector(".socios-submit");
    enviar.disabled = true;
    const respuestas = await Promise.all(cambios.map(({ id, precio, sena }) => sb.from("canchas").update({ precio, sena }).eq("id", id)));
    enviar.disabled = false;
    const error = respuestas.find(r => r.error)?.error;
    if (error) return mostrar(formValores, traducir(error));
    mostrar(formValores, "Valores guardados. Las reservas ya hechas mantienen el valor anterior.", true);
    cargar();
  });

  document.querySelector('[data-dtab="turnos"]').addEventListener("click", cargar);
  document.querySelector('[data-dtab="fijos"]').addEventListener("click", cargar);
  document.querySelector('[data-dtab="reservadas"]').addEventListener("click", cargar);
  window.addEventListener("socios:directivo", event => {
    if (event.detail.esDirectivo) return void cargar();
    // Al cerrar sesión no quedan datos de nadie en la página.
    pedido++;
    contador.textContent = "";
    listaRevisar.replaceChildren();
    agenda.replaceChildren();
    listaFijos.replaceChildren();
    listaReservadas.replaceChildren();
  });
})();
