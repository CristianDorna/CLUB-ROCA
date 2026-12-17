(() => {
  // Panel de directivos (directivos.html): aprobar altas y pagos, buscar y editar socios, registrar pagos
  // y cargar socios nuevos. Solo se muestra a las cuentas que están en la tabla "directivos";
  // los permisos los controla la base (supabase/setup.sql), no esta página.
  const C = window.ClubRocaSocios;
  const panel = document.querySelector("[data-directivos]");
  if (!C || !panel) return;
  const { sb, config, DISCIPLINAS, disciplinasDe, pesos, edadDe, categoriaDe, cuotaDe, periodoActual, fechaHoy, nombreMes,
    limpiarDni, emailDeDni, problemaClave, mostrarError, ocupado, traducirError, prepararFoto, urlFirmada, tipoTitulo, crearCarnets } = C;

  const $ = (selector, root = panel) => root.querySelector(selector);
  const $$ = (selector, root = panel) => Array.from(root.querySelectorAll(selector));

  // Crea un elemento con atributos y contenido (texto o elementos), sin usar innerHTML.
  const el = (tag, attrs = {}, ...hijos) => {
    const nodo = document.createElement(tag);
    Object.entries(attrs).forEach(([clave, valor]) => {
      if (valor === undefined || valor === null || valor === false) return;
      if (clave.startsWith("on")) nodo.addEventListener(clave.slice(2), valor);
      else if (clave === "class") nodo.className = valor;
      else nodo.setAttribute(clave, valor === true ? "" : valor);
    });
    nodo.append(...hijos.flat().filter(hijo => hijo !== null && hijo !== undefined && hijo !== false));
    return nodo;
  };
  const vacio = texto => el("li", { class: "directivos-vacio" }, texto);
  const nombreDe = s => tipoTitulo(`${s.apellido} ${s.nombre}`);
  const dniLindo = dni => Number(dni).toLocaleString("es-AR");
  const tipoDe = s => disciplinasDe(s).length ? `Jugador · ${disciplinasDe(s).map(clave => DISCIPLINAS[clave]).join(", ")}` : "Solo socio";
  // Casillas para elegir disciplinas (una o varias); las marcadas son las de la ficha.
  const casillasDisciplinas = (marcadas = []) => el("fieldset", { class: "socios-disciplina" },
    el("legend", {}, "Juega en (vacío = solo socio)"),
    el("div", { class: "socios-disciplinas" }, Object.entries(DISCIPLINAS).map(([clave, nombre]) =>
      el("label", {}, el("input", { type: "checkbox", name: "disciplinas", value: clave, checked: marcadas.includes(clave) }), ` ${nombre}`))));
  const disciplinasMarcadas = form => Array.from(form.querySelectorAll('[name="disciplinas"]:checked')).map(casilla => casilla.value);
  const ESTADOS = { registrado: "Sin pedir alta", pendiente: "Alta pendiente", activo: "Activo", rechazado: "Rechazado" };
  const ESTADOS_PAGO = { en_revision: "En revisión", aprobado: "Aprobado", rechazado: "Rechazado" };

  const avisar = (mensaje, error) => {
    if (error) console.error(error);
    window.alert(mensaje);
  };

  // Abre un archivo privado (foto o comprobante) en otra pestaña.
  const abrirArchivo = async (bucket, path) => {
    const ventana = window.open("", "_blank"); // se abre ya, si no el navegador la bloquea
    try {
      const url = await urlFirmada(bucket, path);
      if (ventana) ventana.location = url; else window.location.href = url;
    } catch (error) {
      ventana?.close();
      avisar("No se pudo abrir el archivo.", error);
    }
  };

  // urlLista (opcional): la dirección ya pedida, para no hacer un pedido por cada foto.
  const fotoMiniatura = (s, urlLista) => {
    const img = el("img", { class: "directivos-miniatura", alt: `Foto de ${nombreDe(s)}`, src: "fotos/escudo.svg" });
    if (!s.foto_path) {
      console.info(`${nombreDe(s)} no tiene foto cargada.`);
      return img;
    }
    img.addEventListener("error", () => {
      console.error(`No se pudo mostrar la foto de ${nombreDe(s)} (${s.foto_path}).`);
      img.src = "fotos/escudo.svg";
    }, { once: true });
    (urlLista || urlFirmada("fotos-socios", s.foto_path))
      .then(url => { img.src = url; })
      .catch(error => console.error(`No se pudo pedir la foto de ${nombreDe(s)} (${s.foto_path}):`, error));
    return img;
  };

  Object.assign(C, { el, avisar, abrirArchivo }); // también los usa socios-turnos.js

  // ---------- Pestañas ----------
  const tabs = $$("[data-dtab]");
  const elegirTab = nombre => tabs.forEach(tab => {
    const activa = tab.dataset.dtab === nombre;
    tab.setAttribute("aria-selected", String(activa));
    tab.tabIndex = activa ? 0 : -1;
    $(`[data-dpanel="${tab.dataset.dtab}"]`).hidden = !activa;
  });
  tabs.forEach(tab => {
    tab.addEventListener("click", () => {
      elegirTab(tab.dataset.dtab);
      if (tab.dataset.dtab === "revisar") cargarRevisar();
      if (tab.dataset.dtab === "actividad") cargarActividad();
    });
    tab.addEventListener("keydown", event => {
      if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
      const paso = event.key === "ArrowRight" ? 1 : tabs.length - 1;
      const siguiente = tabs[(tabs.indexOf(tab) + paso) % tabs.length];
      siguiente.click();
      siguiente.focus();
    });
  });

  // ---------- Para revisar: altas y pagos ----------
  const cargarRevisar = async () => {
    const listaAltas = $("[data-altas]");
    const listaPagos = $("[data-pagos-revisar]");
    const [{ data: altas, error: errorAltas }, { data: pagos, error: errorPagos }] = await Promise.all([
      sb.from("socios").select("*").eq("estado", "pendiente").order("solicitado_at", { ascending: true }),
      sb.from("pagos").select("*, socios(id, nombre, apellido, dni)")
        .eq("estado", "en_revision").order("creado_at", { ascending: true })
    ]);
    if (errorAltas || errorPagos) {
      console.error(errorAltas || errorPagos);
      listaAltas.replaceChildren(vacio("No se pudo cargar. Probá de nuevo."));
      listaPagos.replaceChildren();
      return;
    }
    const total = altas.length + pagos.length;
    $("[data-contador]").textContent = total ? String(total) : "";

    listaAltas.replaceChildren(...(altas.length ? altas.map(itemAlta) : [vacio("No hay solicitudes de alta pendientes.")]));
    listaPagos.replaceChildren(...(pagos.length ? pagos.map(itemPago) : [vacio("No hay pagos para revisar.")]));
  };

  const itemAlta = s => {
    const numero = el("input", { class: "directivos-input-corto", placeholder: "N.º de carnet", "aria-label": `Número de carnet de ${nombreDe(s)}`, value: s.numero_carnet || "", maxlength: 20 });
    const categoria = categoriaDe(s.fecha_nacimiento);
    return el("li", { class: "directivos-item" },
      fotoMiniatura(s),
      el("div", { class: "directivos-item-datos" },
        el("strong", {}, nombreDe(s)),
        el("span", {}, `DNI ${dniLindo(s.dni)} · ${edadDe(s.fecha_nacimiento)} años · ${categoria.nombre}`),
        el("span", {}, `${tipoDe(s)} · ${cuotaDe(s).monto ? `${pesos.format(cuotaDe(s).monto)} por mes` : "sin cargo"}`)
      ),
      el("div", { class: "directivos-acciones" },
        s.foto_path && el("button", { type: "button", class: "socios-link", onclick: () => abrirArchivo("fotos-socios", s.foto_path) }, "Ver foto"),
        numero,
        el("button", { type: "button", class: "directivos-aprobar", onclick: async event => {
          event.currentTarget.disabled = true;
          const { error } = await sb.from("socios").update({ estado: "activo", numero_carnet: numero.value.trim() || null, observacion: null }).eq("id", s.id);
          if (error) return avisar(traducirError(error), error);
          cargarRevisar();
        } }, "Aprobar alta"),
        el("button", { type: "button", class: "directivos-rechazar", onclick: async () => {
          const motivo = window.prompt(`¿Por qué se rechaza el alta de ${nombreDe(s)}? El socio va a ver este aviso.`, "La foto tiene que ser de frente y con fondo liso.");
          if (motivo === null) return;
          const { error } = await sb.from("socios").update({ estado: "rechazado", observacion: motivo.trim() || null }).eq("id", s.id);
          if (error) return avisar(traducirError(error), error);
          cargarRevisar();
        } }, "Rechazar")
      )
    );
  };

  const MEDIOS = { efectivo: "efectivo", transferencia: "transferencia" };
  // "transferencia · N.º 123 · pagó Juan Pérez"
  const detallePago = pago => [
    MEDIOS[pago.medio] || (pago.comprobante_path ? "transferencia" : "pagado en el club"),
    pago.numero_comprobante && `N.º ${pago.numero_comprobante}`,
    pago.pagador && `pagó ${pago.pagador}`
  ].filter(Boolean).join(" · ");

  // Ver comprobante, número (se puede corregir mirando el comprobante), aprobar y rechazar.
  const accionesRevision = (pago, alTerminar) => {
    const numero = el("input", { class: "directivos-input-corto", placeholder: "N.º de comprobante", "aria-label": `Número de comprobante de ${nombreMes(pago.periodo)}`, value: pago.numero_comprobante || "", maxlength: 40 });
    return [
      pago.comprobante_path && el("button", { type: "button", class: "socios-link", onclick: () => abrirArchivo("comprobantes", pago.comprobante_path) }, "Ver comprobante"),
      numero,
      el("button", { type: "button", class: "directivos-aprobar", onclick: () => {
        if (!numero.value.trim()) {
          avisar("Escribí el número de comprobante: hace falta para el libro contable.");
          return numero.focus();
        }
        cambiarEstadoPago(pago, { estado: "aprobado", medio: "transferencia", numero_comprobante: numero.value.trim() }, alTerminar);
      } }, "Aprobar"),
      el("button", { type: "button", class: "directivos-rechazar", onclick: () => cambiarEstadoPago(pago, { estado: "rechazado" }, alTerminar) }, "Rechazar")
    ];
  };

  const cambiarEstadoPago = async (pago, cambios, alTerminar) => {
    const { error } = await sb.from("pagos").update(cambios).eq("id", pago.id);
    if (error) return avisar(traducirError(error), error);
    alTerminar();
  };

  // Borra un pago (por ejemplo, uno aprobado por error) y su comprobante, si tiene.
  const eliminarPago = async (pago, socio, boton) => {
    const detalle = `${nombreMes(pago.periodo)} · ${pesos.format(pago.monto)} · ${ESTADOS_PAGO[pago.estado]}`;
    if (!window.confirm(`¿Eliminar el pago de ${nombreDe(socio)}?\n\n${detalle}\n\n${pago.estado === "aprobado" ? "En el libro contable queda anotada la anulación. " : ""}No se puede deshacer.`)) return;
    boton.disabled = true;
    const { data: borrados, error } = await sb.from("pagos").delete().eq("id", pago.id).select("id");
    if (error || !borrados?.length) {
      boton.disabled = false;
      const sinPermiso = !error || error.code === "42501";
      return avisar(sinPermiso
        ? "La base todavía no permite eliminar pagos. Ejecutá de nuevo supabase/setup.sql en Supabase (SQL Editor → Run) y probá otra vez."
        : traducirError(error), error);
    }
    if (pago.comprobante_path) {
      const { error: errorArchivo } = await sb.storage.from("comprobantes").remove([pago.comprobante_path]);
      if (errorArchivo) console.error(errorArchivo); // el pago ya se borró; el archivo suelto no molesta
    }
    await abrirFicha(socio.id, `Se eliminó el pago de ${nombreMes(pago.periodo)}.`);
    cargarRevisar();
  };

  const itemPago = pago => el("li", { class: "directivos-item" },
    el("div", { class: "directivos-item-datos" },
      el("strong", {}, nombreDe(pago.socios)),
      el("span", {}, `DNI ${dniLindo(pago.socios.dni)} · ${nombreMes(pago.periodo)} · ${pesos.format(pago.monto)}`),
      el("span", {}, detallePago(pago))
    ),
    el("div", { class: "directivos-acciones" }, accionesRevision(pago, cargarRevisar))
  );

  // ---------- Actividad: qué hizo cada directivo y cuándo (lo anota la base) ----------
  const cargarActividad = async () => {
    const lista = $("[data-actividad]");
    const { data, error } = await sb.from("actividad").select("id, creado_at, autor, accion, socio, detalle")
      .order("creado_at", { ascending: false }).order("id", { ascending: false }).limit(100);
    if (error) {
      console.error(error);
      lista.replaceChildren(vacio("No se pudo cargar la actividad. Si es la primera vez, falta ejecutar supabase/setup.sql en Supabase."));
      return;
    }
    const fecha = valor => new Date(valor).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
    lista.replaceChildren(...(data.length ? data.map(a => el("li", { class: "directivos-item" },
      el("div", { class: "directivos-item-datos" },
        el("strong", {}, `${a.accion}${a.socio ? `: ${a.socio}` : ""}`),
        a.detalle && el("span", {}, a.detalle),
        el("span", {}, `${fecha(a.creado_at)} · ${a.autor}`)
      )
    )) : [vacio("Todavía no hay actividad anotada.")]));
  };

  // ---------- Buscar y editar socio ----------
  const formBuscar = $('[data-form="buscar"]');
  const resultados = $("[data-resultados]");
  const ficha = $("[data-ficha]");

  formBuscar.addEventListener("submit", async event => {
    event.preventDefault();
    // Solo letras, números y espacios: el texto va dentro de un filtro de la base.
    const q = formBuscar.q.value.normalize("NFC").replace(/[^\p{L}\p{N} ]/gu, " ").trim();
    ficha.hidden = true;
    // «todos» muestra la lista completa de socios.
    const todos = q.toLowerCase() === "todos";
    if (!todos && q.length < 2) {
      resultados.replaceChildren(vacio("Escribí al menos 2 letras o números, o «todos» para ver la lista completa."));
      return;
    }
    let consulta = sb.from("socios").select("*");
    if (!todos) {
      const dni = limpiarDni(q);
      consulta = consulta.or(dni.length >= 3
        ? `dni.ilike.%${dni}%`
        : q.split(/\s+/).map(palabra => `apellido.ilike.%${palabra}%,nombre.ilike.%${palabra}%`).join(","));
    }
    const { data, error } = await consulta.order("apellido").order("nombre").limit(todos ? 1000 : 40);
    if (error) {
      console.error(error);
      resultados.replaceChildren(vacio("No se pudo buscar. Probá de nuevo."));
      return;
    }
    // Las direcciones de todas las fotos se piden juntas, en un solo pedido.
    const conFoto = data.filter(s => s.foto_path);
    const urls = conFoto.length
      ? sb.storage.from("fotos-socios").createSignedUrls(conFoto.map(s => s.foto_path), 3600)
          .then(({ data: firmadas, error: errorUrls }) => {
            if (errorUrls) throw errorUrls;
            return new Map(firmadas.map(f => [f.path, f.signedUrl]));
          })
      : Promise.resolve(new Map());
    const urlDe = s => urls.then(mapa => {
      if (!mapa.get(s.foto_path)) throw new Error("Sin dirección para la foto");
      return mapa.get(s.foto_path);
    });
    const encabezado = todos && data.length
      ? [el("li", { class: "directivos-vacio", role: "status" }, `${data.length} ${data.length === 1 ? "socio" : "socios"} en total.`)]
      : [];
    resultados.replaceChildren(...encabezado, ...(data.length ? data.map(s => el("li", {},
      el("button", { type: "button", class: "directivos-resultado", onclick: () => abrirFicha(s.id) },
        fotoMiniatura(s, s.foto_path ? urlDe(s) : undefined),
        el("span", { class: "directivos-item-datos" },
          el("strong", {}, nombreDe(s)),
          el("span", {}, `DNI ${dniLindo(s.dni)} · ${ESTADOS[s.estado]} · ${tipoDe(s)}${s.numero_carnet ? ` · N.º ${s.numero_carnet}` : ""}`)
        )
      )
    )) : [vacio(todos ? "Todavía no hay socios cargados." : "No se encontró ningún socio. Podés cargarlo en «Cargar socio».")]));
  });

  const opciones = (valores, actual) => Object.entries(valores).map(([valor, texto]) =>
    el("option", { value: valor, selected: valor === (actual ?? "") }, texto));

  const abrirFicha = async (id, avisoPago) => {
    const [{ data: s, error }, { data: pagos, error: errorPagos }] = await Promise.all([
      sb.from("socios").select("*").eq("id", id).maybeSingle(),
      sb.from("pagos").select("*").eq("socio_id", id)
        .order("periodo", { ascending: false }).order("creado_at", { ascending: false })
    ]);
    if (error || errorPagos || !s) return avisar("No se pudo abrir la ficha.", error || errorPagos);
    resultados.replaceChildren();
    ficha.hidden = false;

    const form = el("form", { class: "socios-form", novalidate: true },
      el("div", { class: "socios-form-grid" },
        el("label", {}, "Nombre", el("input", { name: "nombre", value: s.nombre, maxlength: 60, required: true })),
        el("label", {}, "Apellido", el("input", { name: "apellido", value: s.apellido, maxlength: 60, required: true })),
        el("label", {}, "Fecha de nacimiento", el("input", { name: "fecha_nacimiento", type: "date", value: s.fecha_nacimiento, required: true })),
        el("label", {}, "Teléfono", el("input", { name: "telefono", type: "tel", value: s.telefono || "", maxlength: 30 })),
        el("label", {}, "Estado", el("select", { name: "estado" }, opciones(ESTADOS, s.estado))),
        el("label", {}, "N.º de carnet", el("input", { name: "numero_carnet", value: s.numero_carnet || "", maxlength: 20, placeholder: "Ej. 962/3" })),
        el("label", {}, "Aviso para el socio", el("input", { name: "observacion", value: s.observacion || "", maxlength: 300, placeholder: "Opcional (se muestra si está rechazado)" })),
        casillasDisciplinas(disciplinasDe(s))
      ),
      el("label", { class: "socios-archivo" }, "Cambiar foto", el("input", { name: "foto", type: "file", accept: "image/*" })),
      el("p", { class: "socios-error", role: "alert", "data-error": true }),
      el("p", { class: "socios-ok", role: "status", "data-ficha-ok": true, hidden: true }, "Cambios guardados."),
      el("button", { class: "socios-submit", type: "submit" }, "Guardar cambios")
    );

    form.addEventListener("submit", async event => {
      event.preventDefault();
      const cambios = {
        nombre: form.nombre.value.trim(),
        apellido: form.apellido.value.trim(),
        fecha_nacimiento: form.fecha_nacimiento.value,
        telefono: form.telefono.value.trim() || null,
        estado: form.estado.value,
        numero_carnet: form.numero_carnet.value.trim() || null,
        disciplinas: disciplinasMarcadas(form),
        observacion: form.observacion.value.trim() || null
      };
      if (!cambios.nombre || !cambios.apellido || !cambios.fecha_nacimiento) return mostrarError(form, "Completá nombre, apellido y fecha de nacimiento.");
      mostrarError(form, "");
      ocupado(form, true, "Guardando…");
      try {
        // Primero los datos y después la foto: si la foto falla, el socio igual queda guardado.
        const { error: errorGuardar } = await sb.from("socios").update(cambios).eq("id", s.id);
        if (errorGuardar) throw errorGuardar;
        const problemaFoto = await guardarFoto(s.id, form.foto.files[0]);
        await abrirFicha(s.id);
        if (problemaFoto) mostrarError($("form", ficha), `Se guardaron los datos, pero no la foto. ${problemaFoto}`);
        else $("[data-ficha-ok]", ficha).hidden = false;
      } catch (errorGuardar) {
        mostrarError(form, traducirError(errorGuardar));
      } finally {
        ocupado(form, false);
      }
    });

    // Pagos del socio y registrar uno nuevo
    const cuota = cuotaDe(s);
    const mesPago = el("input", { type: "month", value: periodoActual(), "aria-label": "Mes que pagó" });
    const medioPago = el("select", { onchange: () => { campoNumero.hidden = medioPago.value !== "transferencia"; } },
      el("option", { value: "" }, "Elegí…"), el("option", { value: "efectivo" }, "Efectivo"), el("option", { value: "transferencia" }, "Transferencia"));
    const numeroPago = el("input", { maxlength: 40, autocomplete: "off" });
    const campoNumero = el("label", { hidden: true }, "N.º de comprobante", numeroPago);
    const fechaPago = el("input", { type: "date", value: fechaHoy(), max: fechaHoy() });
    const pagadorPago = el("input", { value: tipoTitulo(`${s.nombre} ${s.apellido}`), maxlength: 120 });
    const errorPago = el("p", { class: "socios-error", role: "alert" });
    const okPago = el("p", { class: "socios-ok", role: "status", hidden: true });
    const botonRegistrar = el("button", { type: "button", class: "socios-submit", onclick: async () => {
      if (!/^\d{4}-\d{2}$/.test(mesPago.value)) return void (errorPago.textContent = "Elegí el mes.");
      if (!medioPago.value) return void (errorPago.textContent = "Elegí si pagó en efectivo o por transferencia.");
      const esTransferencia = medioPago.value === "transferencia";
      if (esTransferencia && !numeroPago.value.trim()) return void (errorPago.textContent = "Escribí el número de comprobante de la transferencia.");
      if (!fechaPago.value || fechaPago.value > fechaHoy()) return void (errorPago.textContent = "Revisá la fecha del pago.");
      if (!pagadorPago.value.trim()) return void (errorPago.textContent = "Escribí quién pagó.");
      errorPago.textContent = "";
      botonRegistrar.disabled = true;
      const { data: mensaje, error: errorRegistrar } = await sb.rpc("registrar_pago", {
        dni: s.dni, periodo: mesPago.value, medio: medioPago.value, numero_comprobante: esTransferencia ? numeroPago.value.trim() : null,
        pagador: pagadorPago.value.trim(), fecha_pago: fechaPago.value
      });
      botonRegistrar.disabled = false;
      if (errorRegistrar) return void (errorPago.textContent = traducirError(errorRegistrar));
      await abrirFicha(s.id, `${mensaje || "Pago registrado"}.`);
    } }, "Registrar pago");

    const listaPagos = el("ul", { class: "socios-pagos" }, pagos.map(pago => el("li", {},
      el("span", {}, `${nombreMes(pago.periodo)} · ${pesos.format(pago.monto)} · ${detallePago(pago)}`),
      el("span", { class: "directivos-acciones" },
        pago.estado === "en_revision"
          ? accionesRevision(pago, () => abrirFicha(s.id))
          : pago.comprobante_path && el("button", { type: "button", class: "socios-link", onclick: () => abrirArchivo("comprobantes", pago.comprobante_path) }, "Comprobante"),
        el("b", { class: `socios-pago-${pago.estado}` }, ESTADOS_PAGO[pago.estado]),
        el("button", { type: "button", class: "directivos-quitar-pago", "aria-label": `Eliminar pago de ${nombreMes(pago.periodo)}`, onclick: event => eliminarPago(pago, s, event.currentTarget) }, "Eliminar")
      )
    )));

    const carnets = el("div", { class: "directivos-carnets" });
    ficha.replaceChildren(
      el("div", { class: "directivos-ficha-head" },
        fotoMiniatura(s),
        el("div", {},
          el("h3", {}, nombreDe(s)),
          el("p", {}, `DNI ${dniLindo(s.dni)} · ${edadDe(s.fecha_nacimiento)} años · ${categoriaDe(s.fecha_nacimiento).nombre} · ${ESTADOS[s.estado]}`),
          el("p", {}, cuota.monto ? `${cuota.detalle}: ${pesos.format(cuota.monto)} por mes` : "No paga cuota (CADETE I)")
        ),
        el("button", { type: "button", class: "socios-link directivos-volver", onclick: () => { ficha.hidden = true; formBuscar.q.focus(); } }, "Cerrar ficha")
      ),
      form,
      el("h3", { class: "socios-subtitulo" }, "Carnet"),
      ...(s.estado === "activo" ? [] : [el("p", { class: "socios-aviso" }, "Este socio todavía no está activo: el carnet se ve igual, pero conviene aprobar el alta antes de entregarlo.")]),
      carnets,
      el("h3", { class: "socios-subtitulo" }, "Pagos"),
      cuota.monto
        ? el("div", { class: "directivos-registrar" },
            el("label", {}, "Mes que pagó", mesPago),
            el("label", {}, "Medio de pago", medioPago),
            campoNumero,
            el("label", {}, "Fecha del pago", fechaPago),
            el("label", {}, "Quién pagó", pagadorPago),
            botonRegistrar,
            el("span", { class: "socios-ayuda" }, `Queda aprobado por ${pesos.format(cuota.monto)}. Si el socio ya subió un comprobante para ese mes, se aprueba ese. Se anota solo en el libro contable.`),
            errorPago,
            okPago)
        : el("p", { class: "socios-ayuda" }, "Esta categoría no paga cuota."),
      pagos.length ? listaPagos : el("p", { class: "socios-ayuda" }, "Todavía no hay pagos."),
      el("div", { class: "directivos-peligro" },
        el("div", {},
          el("strong", {}, "Eliminar socio"),
          el("p", { class: "socios-ayuda" }, "Borra su cuenta, sus pagos, su foto y sus comprobantes. Lo anotado en el libro contable queda. No se puede deshacer.")
        ),
        el("button", { type: "button", class: "directivos-eliminar", onclick: event => eliminarSocio(s, event.currentTarget) }, "Eliminar socio")
      )
    );
    crearCarnets(carnets, s).catch(error => {
      console.error(error);
      carnets.replaceChildren(el("p", { class: "socios-error" }, "No se pudo armar el carnet."));
    });
    if (avisoPago) {
      okPago.textContent = avisoPago;
      okPago.hidden = false;
      okPago.scrollIntoView({ behavior: "smooth", block: "center" });
    } else {
      ficha.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  // Borra los archivos del socio (Storage) y después su cuenta, ficha y pagos (función de la base).
  const borrarCarpeta = async (bucket, socioId) => {
    const { data, error } = await sb.storage.from(bucket).list(socioId, { limit: 1000 });
    if (error) throw error;
    if (data?.length) {
      const { error: errorBorrar } = await sb.storage.from(bucket).remove(data.map(archivo => `${socioId}/${archivo.name}`));
      if (errorBorrar) throw errorBorrar;
    }
  };

  const eliminarSocio = async (s, boton) => {
    const escrito = window.prompt(`Vas a eliminar a ${nombreDe(s)} con su cuenta, pagos y fotos. No se puede deshacer.\n\nPara confirmar, escribí su DNI (${s.dni}):`);
    if (escrito === null) return;
    if (limpiarDni(escrito) !== s.dni) return avisar("El DNI no coincide. No se eliminó nada.");
    boton.disabled = true;
    boton.textContent = "Eliminando…";
    try {
      // Primero se revisa que se pueda (no es directivo, no es uno mismo) para no borrar fotos en vano.
      const { data: directivo } = await sb.from("directivos").select("id").eq("id", s.id).maybeSingle();
      if (directivo || s.id === (await sb.auth.getUser()).data.user?.id) throw new Error("No se puede eliminar a un directivo");
      await borrarCarpeta("fotos-socios", s.id);
      await borrarCarpeta("comprobantes", s.id);
      const { data: mensaje, error } = await sb.rpc("eliminar_socio", { socio: s.id });
      if (error) throw error;
      ficha.hidden = true;
      ficha.replaceChildren();
      resultados.replaceChildren(el("li", { class: "directivos-vacio directivos-eliminado", role: "status" }, `${mensaje || "Socio eliminado"}.`));
      cargarRevisar();
    } catch (error) {
      boton.disabled = false;
      boton.textContent = "Eliminar socio";
      if (/No se puede eliminar|No podés eliminar/.test(error.message)) avisar("No se puede eliminar a un directivo (ni a uno mismo).");
      else avisar(traducirError(error), error);
    }
  };

  // Sube la foto y la asigna al socio. Devuelve el problema (texto) o null si salió bien.
  const guardarFoto = async (socioId, archivo) => {
    if (!archivo) return null;
    try {
      const foto_path = await subirFoto(socioId, archivo);
      const { error } = await sb.from("socios").update({ foto_path }).eq("id", socioId);
      if (error) throw error;
      return null;
    } catch (error) {
      return traducirError(error);
    }
  };

  const subirFoto = async (socioId, archivo) => {
    const { blob, extension } = await prepararFoto(archivo);
    const path = `${socioId}/foto-${Date.now()}.${extension}`;
    const { error } = await sb.storage.from("fotos-socios").upload(path, blob, { contentType: blob.type });
    if (error) throw error;
    return path;
  };

  // ---------- Cargar socio nuevo ----------
  const formCargar = $('[data-form="cargar"]');
  const previa = $("[data-cargar-foto-previa]");
  // Contraseña inicial al azar (el socio la cambia en su primer ingreso). Sin letras ni números
  // que se confundan al escribirlos (0/o, 1/l/i). Ejemplo: "kf7m-x2pq-9hnd".
  const claveAlAzar = () => {
    const letras = "abcdefghjkmnpqrstuvwxyz23456789";
    const azar = crypto.getRandomValues(new Uint32Array(12));
    return Array.from(azar, n => letras[n % letras.length]).join("").replace(/(.{4})(?=.)/g, "$1-");
  };
  formCargar.dni.addEventListener("input", () => {
    if (!formCargar.password.value) formCargar.password.value = claveAlAzar();
  });
  formCargar.foto.addEventListener("change", async () => {
    const archivo = formCargar.foto.files[0];
    const vacio = $("[data-cargar-foto-vacio]");
    previa.hidden = true;
    vacio.hidden = false;
    vacio.textContent = archivo ? "Quitando el fondo…" : "Foto";
    if (!archivo) return;
    try {
      const { blob } = await prepararFoto(archivo);
      if (formCargar.foto.files[0] !== archivo) return; // mientras tanto eligió otra
      if (previa.src) URL.revokeObjectURL(previa.src);
      previa.src = URL.createObjectURL(blob);
      previa.hidden = false;
      vacio.hidden = true;
    } catch (error) {
      console.error(error);
      if (formCargar.foto.files[0] === archivo) vacio.textContent = "No pudimos leer esa imagen";
    }
  });

  // La cuenta del socio se crea con un cliente aparte para no cerrar la sesión del directivo.
  const clienteAltas = () => window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "club-roca-alta-directivo" }
  });

  formCargar.addEventListener("submit", async event => {
    event.preventDefault();
    const ok = $("[data-cargar-ok]");
    ok.hidden = true;
    const datos = {
      nombre: formCargar.nombre.value.trim(),
      apellido: formCargar.apellido.value.trim(),
      dni: limpiarDni(formCargar.dni.value),
      fecha_nacimiento: formCargar.fecha_nacimiento.value,
      telefono: formCargar.telefono.value.trim()
    };
    const password = formCargar.password.value;
    if (!datos.nombre || !datos.apellido) return mostrarError(formCargar, "Completá nombre y apellido.");
    if (!/^\d{7,8}$/.test(datos.dni)) return mostrarError(formCargar, "El DNI tiene que tener 7 u 8 números, sin puntos.");
    if (!datos.fecha_nacimiento || edadDe(datos.fecha_nacimiento) < 0 || edadDe(datos.fecha_nacimiento) > 120) return mostrarError(formCargar, "Revisá la fecha de nacimiento.");
    if (problemaClave(password, datos.dni)) return mostrarError(formCargar, problemaClave(password, datos.dni));
    mostrarError(formCargar, "");
    ocupado(formCargar, true, "Cargando…");
    try {
      const { data, error } = await clienteAltas().auth.signUp({ email: emailDeDni(datos.dni), password, options: { data: { ...datos, clave_temporal: true } } });
      if (error) {
        if (/already registered|already exists/i.test(error.message)) throw new Error("Ya existe una cuenta con ese DNI. Buscalo en «Buscar socio».");
        throw error;
      }
      const id = data.user?.id;
      if (!id) throw new Error("No se pudo crear la cuenta.");
      const cambios = {
        estado: "activo",
        numero_carnet: formCargar.numero_carnet.value.trim() || null,
        disciplinas: disciplinasMarcadas(formCargar)
      };
      const { error: errorAlta } = await sb.from("socios").update(cambios).eq("id", id);
      if (errorAlta) throw errorAlta;
      const problemaFoto = await guardarFoto(id, formCargar.foto.files[0]);

      ok.textContent = `Listo: ${tipoTitulo(`${datos.nombre} ${datos.apellido}`)} quedó cargado y activo. Entra con DNI ${datos.dni} y contraseña ${password} (anotala: no se vuelve a mostrar).`
        + (problemaFoto ? ` La foto no se pudo subir (${problemaFoto}): cargala después desde su ficha.` : "");
      ok.hidden = false;
      formCargar.reset();
      previa.hidden = true;
      $("[data-cargar-foto-vacio]").textContent = "Foto";
      $("[data-cargar-foto-vacio]").hidden = false;
    } catch (error) {
      mostrarError(formCargar, /Ya existe|No se pudo crear/.test(error.message) ? error.message : traducirError(error));
    } finally {
      ocupado(formCargar, false);
    }
  });

  // ---------- Mostrar u ocultar según la cuenta ----------
  window.addEventListener("socios:directivo", event => {
    panel.hidden = !event.detail.esDirectivo;
    if (event.detail.esDirectivo) {
      elegirTab("revisar");
      cargarRevisar();
    } else {
      ficha.hidden = true;
      resultados.replaceChildren();
      $("[data-actividad]").replaceChildren();
    }
  });
})();
