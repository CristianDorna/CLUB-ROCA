(() => {
  // Turnos de canchas (panel de directivos): confirmar reservas, agenda, cargar y quitar horarios,
  // anotar reservas hechas en el club, cobrar el saldo y cambiar los valores.
  // Los permisos y los cálculos los hace la base (supabase/setup.sql); cada cobro va solo al libro contable.
  const C = window.ClubRocaSocios;
  const panel = document.querySelector('[data-dpanel="turnos"]');
  if (!C?.el || !panel) return;
  const { sb, pesos, traducirError, fechaHoy, el, avisar, abrirArchivo } = C;

  const $ = selector => panel.querySelector(selector);
  const listaRevisar = $("[data-turnos-revisar]");
  const agenda = $("[data-turnos-agenda]");
  const contador = document.querySelector("[data-turnos-contador]");
  const formAgenda = $('[data-form="turnos-agenda"]');
  const formAgregar = $('[data-form="turnos-agregar"]');
  const formValores = $('[data-form="turnos-valores"]');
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

  // Efectivo o transferencia, con el número de comprobante solo si hace falta.
  const campoMedio = () => {
    const numero = el("input", { maxlength: 40, autocomplete: "off" });
    const campoNumero = el("label", { hidden: true }, "N.º de comprobante", numero);
    const medio = el("select", { onchange: () => { campoNumero.hidden = medio.value !== "transferencia"; } },
      el("option", { value: "" }, "Elegí…"), el("option", { value: "efectivo" }, "Efectivo"), el("option", { value: "transferencia" }, "Transferencia"));
    return {
      nodos: [el("label", {}, "Medio de pago", medio), campoNumero],
      datos: () => ({ medio: medio.value || null, numero_comprobante: medio.value === "transferencia" ? numero.value.trim() : null })
    };
  };

  // ---------- Reservas para revisar ----------
  const itemRevisar = r => {
    const numero = el("input", { class: "directivos-input-corto", "aria-label": `Número de comprobante de ${r.apellido} ${r.nombre}`, placeholder: "N.º de comprobante", value: r.numero_comprobante || "", maxlength: 40 });
    return el("li", { class: "directivos-item" },
      el("div", { class: "directivos-item-datos" },
        el("strong", {}, cuando(r)),
        el("span", {}, persona(r)),
        el("span", {}, `Reserva N.º ${r.numero} · informó ${pesos.format(r.monto)} (${r.tipo === "sena" ? `seña de ${pesos.format(r.precio)}` : "total"})`)
      ),
      el("div", { class: "directivos-acciones" },
        boton("socios-link", "Ver comprobante", () => abrirArchivo("comprobantes-turnos", r.comprobante_path)),
        numero,
        boton("directivos-aprobar", "Confirmar", b => hacer("confirmar_reserva", { reserva: r.id, numero_comprobante: numero.value.trim() }, b)),
        boton("directivos-rechazar", "Rechazar", b => {
          if (window.confirm(`¿Rechazar la reserva de ${r.nombre} ${r.apellido}? El horario queda libre. Si ya te transfirió, acordate de avisarle.`)) hacer("rechazar_reserva", { reserva: r.id }, b);
        }),
        enlaceWhatsapp(r, `Hola ${r.nombre}, te escribimos del Club Roca por tu reserva: ${cuando(r)}.`)
      )
    );
  };

  // ---------- Agenda ----------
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
  const formSaldo = r => {
    const medio = campoMedio();
    return el("div", { class: "directivos-registrar turnos-detalle" }, medio.nodos,
      boton("directivos-aprobar", `Cobrar ${pesos.format(r.precio - r.pagado)}`, b => hacer("cobrar_saldo", { reserva: r.id, ...medio.datos() }, b)));
  };
  const formCancelar = r => el("div", { class: "directivos-registrar turnos-detalle" },
    el("p", { class: "socios-ayuda" }, `El horario queda libre. El club ya cobró ${pesos.format(r.pagado)}. Si lo devolvés, el libro contable anota la anulación.`),
    boton("directivos-rechazar", "Cancelar y devolver el dinero", b => hacer("cancelar_reserva", { reserva: r.id, devolver: true }, b)),
    boton("directivos-rechazar", "Cancelar sin devolver", b => hacer("cancelar_reserva", { reserva: r.id, devolver: false }, b)));

  const itemAgenda = turno => {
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
      : persona(r);
    const pago = r?.estado === "confirmada" ? (saldo > 0 ? `Pagó ${pesos.format(r.pagado)} · debe ${pesos.format(saldo)}` : `Pagado: ${pesos.format(r.pagado)}`)
      : r?.estado === "en_revision" ? "Falta revisar el comprobante (arriba)" : null;
    item.append(
      el("div", { class: "directivos-item-datos" },
        el("strong", {}, `${hora(turno.desde)} a ${hora(turno.hasta)} · ${nombreCancha(turno.cancha)}`),
        el("span", {}, estado),
        pago && el("span", { class: saldo > 0 && r.estado === "confirmada" ? "turnos-debe" : null }, pago)),
      el("div", { class: "directivos-acciones" },
        !r && [
          boton("directivos-aprobar", "Anotar reserva", () => abrir("anotar", () => formAnotar(turno))),
          boton("directivos-quitar-pago", "Quitar", b => hacer("quitar_turnos", { ids: [turno.id] }, b))
        ],
        r?.estado === "confirmada" && [
          saldo > 0 && boton("directivos-aprobar", "Cobrar saldo", () => abrir("saldo", () => formSaldo(r))),
          enlaceWhatsapp(r, `Hola ${r.nombre}, tu reserva en el Club Roca está confirmada: ${cuando(r)}.${saldo > 0 ? ` Resta pagar ${pesos.format(saldo)}.` : ""} Por favor, llegá 10 minutos antes. ¡Te esperamos!`),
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

  const pintarAgenda = (turnos, antes, despues) => {
    const dias = [...new Set(turnos.map(t => t.fecha))];
    const todosLibres = [];
    const renglones = dias.length ? dias.flatMap(dia => {
      const delDia = turnos.filter(t => t.fecha === dia).map(t => ({ turno: t, ...itemAgenda(t) }));
      const libres = delDia.filter(x => x.libre).map(x => x.turno.id);
      todosLibres.push(...delDia.filter(x => x.libre).map(x => x.turno));
      return [
        el("li", { class: "turnos-dia-titulo" },
          el("strong", {}, diaLindo(dia)),
          el("span", {}, `${delDia.length - libres.length} ocupados · ${libres.length} libres`),
          libres.length > 0 && boton("socios-link", "Quitar los libres", b => {
            if (window.confirm(`¿Quitar los ${libres.length} turnos libres del ${diaLindo(dia).toLowerCase()}?`)) hacer("quitar_turnos", { ids: libres }, b);
          })),
        ...delDia.map(x => x.item)
      ];
    }) : [vacio(`No hay turnos cargados del ${diaCorto(formAgenda.desde.value)} al ${diaCorto(formAgenda.hasta.value)}.${antes.count || despues.count ? "" : " Agregalos más abajo."}`)];
    agenda.replaceChildren(...[
      avisoOtros(antes, "antes de estas fechas"),
      avisoOtros(despues, "después de estas fechas"),
      todosLibres.length > 0 && quitarTodos(todosLibres),
      ...renglones
    ].filter(Boolean));
  };

  // ---------- Valores ----------
  const pintarValores = () => {
    $("[data-turnos-valores]").replaceChildren(...canchas.map(c => el("fieldset", { class: "socios-disciplina", "data-cancha": c.id },
      el("legend", {}, c.nombre),
      el("div", { class: "socios-form-grid" },
        el("label", {}, "Valor del turno ($)", el("input", { name: `precio-${c.id}`, type: "number", min: 1, step: 1, value: c.precio, required: true })),
        el("label", {}, "Seña ($)", el("input", { name: `sena-${c.id}`, type: "number", min: 1, step: 1, value: c.sena, required: true }))))));
    const elegida = formAgregar.cancha.value;
    formAgregar.cancha.replaceChildren(...canchas.map(c => el("option", { value: c.id }, c.nombre)));
    if (elegida) formAgregar.cancha.value = elegida;
  };

  // ---------- Carga ----------
  const cargar = async () => {
    const este = ++pedido;
    const hoy = fechaHoy();
    formAgenda.desde.value ||= hoy;
    formAgenda.hasta.value ||= sumarDias(formAgenda.desde.value, DIAS_AGENDA);
    const desde = formAgenda.desde.value;
    // Hasta un mes por vez, para que entre todo en un solo pedido.
    if (formAgenda.hasta.value < desde) formAgenda.hasta.value = desde;
    if (formAgenda.hasta.value > sumarDias(desde, 31)) formAgenda.hasta.value = sumarDias(desde, 31);
    const hasta = formAgenda.hasta.value;
    const [respuestaCanchas, respuestaRevisar, respuestaTurnos, antes, despues] = await Promise.all([
      sb.from("canchas").select("*").order("orden"),
      sb.from("reservas").select("*").eq("estado", "en_revision").order("creado_at"),
      sb.from("turnos").select("*, reservas(*)").gte("fecha", desde).lte("fecha", hasta).order("fecha").order("desde").order("cancha"),
      sb.from("turnos").select("fecha", { count: "exact" }).gte("fecha", hoy).lt("fecha", desde).order("fecha").limit(1),
      sb.from("turnos").select("fecha", { count: "exact" }).gt("fecha", hasta).order("fecha").limit(1)
    ]);
    if (este !== pedido) return; // se pidió otra cosa o se cerró la sesión
    const error = respuestaCanchas.error || respuestaRevisar.error || respuestaTurnos.error || antes.error || despues.error;
    if (error) {
      listaRevisar.replaceChildren(vacio(traducir(error)));
      agenda.replaceChildren();
      return;
    }
    canchas = respuestaCanchas.data;
    const pendientes = respuestaRevisar.data;
    contador.textContent = pendientes.length ? String(pendientes.length) : "";
    listaRevisar.replaceChildren(...(pendientes.length ? pendientes.map(itemRevisar) : [vacio("No hay reservas para revisar.")]));
    pintarAgenda(respuestaTurnos.data, antes, despues);
    pintarValores();
    formAgregar.fecha_desde.min = hoy;
    formAgregar.fecha_desde.value ||= hoy;
    formAgregar.fecha_hasta.value ||= sumarDias(hoy, 30);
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
  formAgregar.addEventListener("submit", async event => {
    event.preventDefault();
    const enviar = formAgregar.querySelector(".socios-submit");
    if (!formAgregar.fecha_desde.value || !formAgregar.fecha_hasta.value || !formAgregar.hora_desde.value || !formAgregar.hora_hasta.value) return mostrar(formAgregar, "Completá las fechas y las horas.");
    enviar.disabled = true;
    const { data: cuantos, error } = await sb.rpc("agregar_turnos", {
      cancha: formAgregar.cancha.value,
      fecha_desde: formAgregar.fecha_desde.value,
      fecha_hasta: formAgregar.fecha_hasta.value,
      dias: Array.from(formAgregar.querySelectorAll('[name="dias"]:checked'), casilla => Number(casilla.value)),
      hora_desde: formAgregar.hora_desde.value,
      hora_hasta: formAgregar.hora_hasta.value,
      minutos: Number(formAgregar.minutos.value)
    });
    enviar.disabled = false;
    if (error) return mostrar(formAgregar, traducir(error));
    mostrar(formAgregar, cuantos ? `Listo: se agregaron ${cuantos} turnos. Ya se pueden reservar.` : "Esos turnos ya estaban cargados: no se agregó ninguno.", true);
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
  window.addEventListener("socios:directivo", event => {
    if (event.detail.esDirectivo) return void cargar();
    // Al cerrar sesión no quedan datos de nadie en la página.
    pedido++;
    contador.textContent = "";
    listaRevisar.replaceChildren();
    agenda.replaceChildren();
  });
})();
