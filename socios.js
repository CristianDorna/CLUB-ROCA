(() => {
  // Área de socios: cuenta con DNI y contraseña, alta con foto, cuota por transferencia y carnet.
  // Los datos se guardan en Supabase (ver supabase/setup.sql y socios-config.js).
  const app = document.querySelector("[data-socios-app]");
  if (!app) return;

  // Mismos valores que en supabase/setup.sql (función cuota_de).
  const CATEGORIAS = [
    { nombre: "CADETE I", edadHasta: 4, cuota: 0 },
    { nombre: "CADETE", edadHasta: 14, cuota: 2500 },
    { nombre: "COLABORADOR", edadHasta: Infinity, cuota: 5000 }
  ];
  // Los jugadores pagan solo esta cuota: ya incluye la cuota social (mismo valor que en supabase/setup.sql).
  const CUOTA_JUGADOR = 30000;
  // Disciplinas para el carnet de jugador (mismas claves que en supabase/setup.sql).
  const DISCIPLINAS = {
    "futbol-infantil": "Fútbol infantil",
    "futbol-femenino": "Fútbol femenino",
    "arqueria": "Arquería",
    "taekwondo": "Taekwondo"
  };
  const DOMINIO_CUENTAS = "socios.clubroca.ar"; // La cuenta usa el DNI como usuario: 12345678@socios.clubroca.ar
  const FOTO_LADO_MAX = 900;

  const config = window.CLUB_ROCA_SOCIOS || {};
  const $ = (selector, root = app) => root.querySelector(selector);
  const $$ = (selector, root = app) => Array.from(root.querySelectorAll(selector));
  const pesos = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 });

  const mostrarVista = nombre => $$("[data-view]").forEach(vista => { vista.hidden = vista.dataset.view !== nombre; });

  if (!config.supabaseUrl || !config.supabaseAnonKey || !window.supabase) {
    mostrarVista("sin-configurar");
    return;
  }
  const sb = window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey);

  // ---------- Utilidades ----------
  const edadDe = (fechaNacimiento, hoy = new Date()) => {
    const [anio, mes, dia] = fechaNacimiento.split("-").map(Number);
    let edad = hoy.getFullYear() - anio;
    const mesHoy = hoy.getMonth() + 1;
    if (mesHoy < mes || (mesHoy === mes && hoy.getDate() < dia)) edad--;
    return edad;
  };
  const categoriaDe = fechaNacimiento => {
    const edad = edadDe(fechaNacimiento);
    return CATEGORIAS.find(categoria => edad <= categoria.edadHasta);
  };
  const periodoActual = () => {
    const hoy = new Date();
    return `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, "0")}`;
  };
  const nombreMes = periodo => {
    const [anio, mes] = periodo.split("-").map(Number);
    return new Date(anio, mes - 1, 1).toLocaleDateString("es-AR", { month: "long", year: "numeric" });
  };
  const limpiarDni = valor => valor.replace(/\D/g, "");
  const emailDeDni = dni => `${dni}@${DOMINIO_CUENTAS}`;

  const mostrarError = (form, mensaje) => {
    const salida = $("[data-error]", form);
    salida.textContent = mensaje || "";
  };
  const ocupado = (form, activo, textoOcupado) => {
    const boton = $(".socios-submit", form);
    if (activo) {
      boton.dataset.texto = boton.textContent;
      boton.textContent = textoOcupado;
    } else if (boton.dataset.texto) {
      boton.textContent = boton.dataset.texto;
    }
    boton.disabled = activo;
  };
  const traducirError = error => {
    const mensaje = error?.message || "";
    if (/Invalid login credentials/i.test(mensaje)) return "DNI o contraseña incorrectos.";
    if (/already registered|already exists|duplicate key.*dni/i.test(mensaje)) return "Ya existe una cuenta con ese DNI. Ingresá con tu contraseña.";
    if (/Password should be/i.test(mensaje)) return "La contraseña es demasiado corta.";
    if (/rate limit/i.test(mensaje)) return "Hubo demasiados intentos. Esperá unos minutos y probá de nuevo.";
    if (/pagos_un_pago_por_mes/i.test(mensaje)) return "Ya informaste un pago para ese mes.";
    if (/Failed to fetch|NetworkError/i.test(mensaje)) return "No hay conexión. Revisá internet y probá de nuevo.";
    if (/Database error saving new user/i.test(mensaje)) return "No pudimos crear la cuenta. Revisá los datos o consultá en la secretaría del club.";
    // Mensajes propios de supabase/setup.sql, ya escritos para el socio.
    if (/^(Primero tenés|Tu categoría|Foto inválida|Comprobante inválido|La solicitud ya fue enviada|Solo los directivos|No hay ningún socio|El mes tiene que ser|No existe ese socio|No podés eliminar|No se puede eliminar)/.test(mensaje)) return `${mensaje}.`;
    console.error(error);
    return "Algo salió mal. Probá de nuevo en un rato.";
  };

  // Achica la foto (para que suba rápido) y revisa si el borde de la imagen es parejo (fondo liso).
  const prepararFoto = async archivo => {
    const imagen = await createImageBitmap(archivo);
    const escala = Math.min(1, FOTO_LADO_MAX / Math.max(imagen.width, imagen.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(imagen.width * escala);
    canvas.height = Math.round(imagen.height * escala);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(imagen, 0, 0, canvas.width, canvas.height);
    imagen.close?.();

    const { width, height } = canvas;
    const pixeles = ctx.getImageData(0, 0, width, height).data;
    const banda = Math.max(4, Math.round(Math.min(width, height) * 0.08));
    const suma = [0, 0, 0];
    const sumaCuadrados = [0, 0, 0];
    let cantidad = 0;
    for (let y = 0; y < height; y += 3) {
      for (let x = 0; x < width; x += 3) {
        // Solo los bordes de arriba, izquierda y derecha (abajo suelen estar los hombros).
        if (y >= banda && x >= banda && x < width - banda) continue;
        const i = (y * width + x) * 4;
        for (let c = 0; c < 3; c++) {
          suma[c] += pixeles[i + c];
          sumaCuadrados[c] += pixeles[i + c] ** 2;
        }
        cantidad++;
      }
    }
    const desvio = suma.reduce((total, s, c) => total + Math.sqrt(Math.max(0, sumaCuadrados[c] / cantidad - (s / cantidad) ** 2)), 0) / 3;

    const blob = await new Promise(listo => canvas.toBlob(listo, "image/jpeg", 0.88));
    return { blob, fondoIrregular: desvio > 42, vertical: height >= width };
  };

  // ---------- Ingreso y registro ----------
  const tabs = $$("[data-tab]");
  const elegirTab = nombre => {
    tabs.forEach(tab => {
      const activa = tab.dataset.tab === nombre;
      tab.setAttribute("aria-selected", String(activa));
      tab.tabIndex = activa ? 0 : -1;
      document.getElementById(tab.getAttribute("aria-controls")).hidden = !activa;
    });
  };
  tabs.forEach(tab => {
    tab.addEventListener("click", () => elegirTab(tab.dataset.tab));
    tab.addEventListener("keydown", event => {
      if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
      const siguiente = tabs[(tabs.indexOf(tab) + 1) % tabs.length];
      elegirTab(siguiente.dataset.tab);
      siguiente.focus();
    });
  });

  const formIngresar = $('[data-form="ingresar"]');
  formIngresar.addEventListener("submit", async event => {
    event.preventDefault();
    const dni = limpiarDni(formIngresar.dni.value);
    const password = formIngresar.password.value;
    if (!/^\d{7,8}$/.test(dni) || !password) return mostrarError(formIngresar, "Ingresá tu DNI (sin puntos) y tu contraseña.");
    mostrarError(formIngresar, "");
    ocupado(formIngresar, true, "Ingresando…");
    const { error } = await sb.auth.signInWithPassword({ email: emailDeDni(dni), password });
    ocupado(formIngresar, false);
    if (error) mostrarError(formIngresar, traducirError(error));
  });

  const formRegistro = $('[data-form="registro"]');
  const categoriaPrevia = $("[data-categoria-previa]");
  formRegistro.fecha_nacimiento.max = new Date().toISOString().slice(0, 10);
  formRegistro.fecha_nacimiento.addEventListener("change", () => {
    const fecha = formRegistro.fecha_nacimiento.value;
    if (!fecha || edadDe(fecha) < 0) {
      categoriaPrevia.textContent = "";
      return;
    }
    const categoria = categoriaDe(fecha);
    categoriaPrevia.innerHTML = "";
    const texto = document.createElement("span");
    texto.textContent = "Categoría: ";
    const nombre = document.createElement("strong");
    nombre.textContent = categoria.nombre;
    const cuota = document.createElement("span");
    cuota.textContent = categoria.cuota ? ` · ${pesos.format(categoria.cuota)} por mes` : " · sin cargo";
    categoriaPrevia.append(texto, nombre, cuota);
  });

  formRegistro.addEventListener("submit", async event => {
    event.preventDefault();
    const datos = {
      nombre: formRegistro.nombre.value.trim(),
      apellido: formRegistro.apellido.value.trim(),
      dni: limpiarDni(formRegistro.dni.value),
      fecha_nacimiento: formRegistro.fecha_nacimiento.value,
      telefono: formRegistro.telefono.value.trim()
    };
    const password = formRegistro.password.value;
    if (!datos.nombre || !datos.apellido) return mostrarError(formRegistro, "Completá nombre y apellido.");
    if (!/^\d{7,8}$/.test(datos.dni)) return mostrarError(formRegistro, "El DNI tiene que tener 7 u 8 números, sin puntos.");
    if (!datos.fecha_nacimiento || edadDe(datos.fecha_nacimiento) < 0 || edadDe(datos.fecha_nacimiento) > 120) return mostrarError(formRegistro, "Revisá la fecha de nacimiento.");
    if (password.length < 8) return mostrarError(formRegistro, "La contraseña tiene que tener al menos 8 caracteres.");
    if (password !== formRegistro.password2.value) return mostrarError(formRegistro, "Las contraseñas no coinciden.");

    mostrarError(formRegistro, "");
    ocupado(formRegistro, true, "Creando cuenta…");
    const { data, error } = await sb.auth.signUp({ email: emailDeDni(datos.dni), password, options: { data: datos } });
    ocupado(formRegistro, false);
    if (error) return mostrarError(formRegistro, traducirError(error));
    if (!data.session) {
      // Pasa si en Supabase quedó activada la confirmación por email.
      mostrarError(formRegistro, "La cuenta se creó, pero el club todavía tiene que habilitar el ingreso. Probá más tarde.");
    }
  });

  // ---------- Panel del socio ----------
  let socio = null;
  let pagos = [];

  const urlFirmada = async (bucket, path) => {
    const { data, error } = await sb.storage.from(bucket).createSignedUrl(path, 3600);
    if (error) throw error;
    return data.signedUrl;
  };

  const cargarPanel = async () => {
    // Filtrar por el usuario: un directivo puede ver todas las fichas y todos los pagos.
    const [{ data: ficha, error: errorFicha }, { data: listaPagos, error: errorPagos }, { data: directivo }] = await Promise.all([
      sb.from("socios").select("*").eq("id", usuarioActual).maybeSingle(),
      sb.from("pagos").select("id, periodo, monto, estado, creado_at").eq("socio_id", usuarioActual)
        .order("periodo", { ascending: false }).order("creado_at", { ascending: false }),
      sb.rpc("es_directivo")
    ]);
    window.dispatchEvent(new CustomEvent("socios:directivo", { detail: { esDirectivo: directivo === true } }));
    if (errorFicha || errorPagos || !ficha) {
      console.error(errorFicha || errorPagos || "Sin ficha de socio");
      $("[data-saludo]").textContent = "No pudimos cargar tus datos";
      $("[data-estado-texto]").textContent = "Probá de nuevo en un rato o consultá en la secretaría del club.";
      $$("[data-bloque]").forEach(bloque => { bloque.hidden = true; });
      mostrarVista("panel");
      return;
    }
    socio = ficha;
    pagos = listaPagos || [];
    mostrarVista("panel"); // Visible antes de pintar: el carnet mide sus textos.
    await pintarPanel();
  };

  // Cuota mensual: la de jugador reemplaza a la social (ya la incluye).
  const cuotaDe = ficha => {
    if (ficha.disciplina) {
      return { monto: CUOTA_JUGADOR, detalle: `Jugador de ${DISCIPLINAS[ficha.disciplina]?.toLowerCase()} (incluye la cuota social)` };
    }
    const categoria = categoriaDe(ficha.fecha_nacimiento);
    return { monto: categoria.cuota, detalle: `Categoría ${categoria.nombre}` };
  };
  const cuotaDelSocio = () => cuotaDe(socio);

  const estadoCuotaDelMes = () => {
    const categoria = categoriaDe(socio.fecha_nacimiento);
    if (!cuotaDelSocio().monto) return { texto: "Exento", clase: "ok" };
    const pago = pagos.find(p => p.periodo === periodoActual() && p.estado !== "rechazado");
    if (pago?.estado === "aprobado") return { texto: "Al día", clase: "ok" };
    if (pago?.estado === "en_revision") return { texto: "En revisión", clase: "espera" };
    return { texto: "Pendiente de pago", clase: "debe" };
  };

  const pintarPanel = async () => {
    const categoria = categoriaDe(socio.fecha_nacimiento);
    const estados = {
      registrado: "Todavía no sos socio. Completá la solicitud de alta.",
      rechazado: "Tu solicitud de alta necesita cambios. Revisá el aviso y volvé a enviarla.",
      pendiente: "Recibimos tu solicitud de alta. El club la está revisando.",
      activo: `Socio ${categoria.nombre}${socio.disciplina ? ` · Jugador de ${DISCIPLINAS[socio.disciplina]?.toLowerCase()}` : ""}`
    };
    $("[data-saludo]").textContent = `Hola, ${socio.nombre}`;
    $("[data-estado-texto]").textContent = estados[socio.estado] || "";

    const bloques = {
      alta: socio.estado === "registrado" || socio.estado === "rechazado",
      carnet: socio.estado === "activo",
      cuota: socio.estado === "pendiente" || socio.estado === "activo"
    };
    Object.entries(bloques).forEach(([nombre, visible]) => { $(`[data-bloque="${nombre}"]`).hidden = !visible; });

    if (bloques.alta) pintarAlta(categoria);
    if (bloques.cuota) pintarCuota();
    if (bloques.carnet) await pintarCarnet(categoria);
  };

  // ----- Alta -----
  const formAlta = $('[data-form="alta"]');
  const fotoPrevia = $("[data-foto-previa]");
  const fotoAviso = $("[data-foto-aviso]");
  let fotoLista = null;

  const campoDisciplina = $("[data-disciplina]");
  const esJugador = () => formAlta.tipo.value === "jugador";
  const mostrarDisciplina = () => {
    campoDisciplina.hidden = !esJugador();
    formAlta.disciplina.required = esJugador();
  };
  $$('[name="tipo"]', formAlta).forEach(opcion => opcion.addEventListener("change", mostrarDisciplina));

  const pintarAlta = categoria => {
    $("[data-alta-categoria]").textContent = categoria.cuota
      ? `${categoria.nombre} (${pesos.format(categoria.cuota)} por mes)`
      : `${categoria.nombre} (sin cargo)`;
    const rechazo = $("[data-alta-rechazo]");
    rechazo.hidden = socio.estado !== "rechazado";
    rechazo.textContent = socio.observacion
      ? `Aviso del club: ${socio.observacion}`
      : "El club pidió que vuelvas a enviar la solicitud (por ejemplo, con otra foto).";
    // Si la vuelve a enviar, arranca con lo que había elegido.
    formAlta.tipo.value = socio.disciplina ? "jugador" : "socio";
    formAlta.disciplina.value = socio.disciplina || "";
    mostrarDisciplina();
  };

  formAlta.foto.addEventListener("change", async () => {
    const archivo = formAlta.foto.files[0];
    fotoLista = null;
    fotoAviso.hidden = true;
    mostrarError(formAlta, "");
    if (!archivo) return;
    try {
      const { blob, fondoIrregular, vertical } = await prepararFoto(archivo);
      fotoLista = blob;
      if (fotoPrevia.src) URL.revokeObjectURL(fotoPrevia.src);
      fotoPrevia.src = URL.createObjectURL(blob);
      fotoPrevia.hidden = false;
      $("[data-foto-vacio]").hidden = true;
      const avisos = [];
      if (fondoIrregular) avisos.push("El fondo no parece liso. Probá sacarla frente a una pared lisa.");
      if (!vertical) avisos.push("La foto está apaisada; queda mejor vertical, de frente.");
      fotoAviso.textContent = avisos.join(" ");
      fotoAviso.hidden = avisos.length === 0;
    } catch (error) {
      console.error(error);
      mostrarError(formAlta, "No pudimos leer esa imagen. Probá con otra foto (JPG o PNG).");
    }
  });

  formAlta.addEventListener("submit", async event => {
    event.preventDefault();
    if (!fotoLista) return mostrarError(formAlta, "Elegí o sacá una foto de frente con fondo liso.");
    const disciplina = esJugador() ? formAlta.disciplina.value : null;
    if (esJugador() && !disciplina) return mostrarError(formAlta, "Elegí en qué disciplina vas a jugar.");
    if (!formAlta.confirmo.checked) return mostrarError(formAlta, "Confirmá que la foto es de frente y con fondo liso.");
    mostrarError(formAlta, "");
    ocupado(formAlta, true, "Enviando…");
    try {
      const path = `${socio.id}/foto-${Date.now()}.jpg`;
      const { error: errorSubida } = await sb.storage.from("fotos-socios").upload(path, fotoLista, { contentType: "image/jpeg" });
      if (errorSubida) throw errorSubida;
      const { error } = await sb.rpc("solicitar_alta", { foto: path, disciplina });
      if (error) throw error;
      formAlta.reset();
      mostrarDisciplina();
      await cargarPanel();
    } catch (error) {
      mostrarError(formAlta, traducirError(error));
    } finally {
      ocupado(formAlta, false);
    }
  });

  // ----- Cuota -----
  const formPago = $('[data-form="pago"]');
  const pintarCuota = () => {
    const { monto, detalle } = cuotaDelSocio();
    const exento = !monto;
    $("[data-cuota-pago]").hidden = exento;
    if (exento) {
      $("[data-cuota-resumen]").textContent = "Tu categoría es CADETE I: no paga cuota social.";
    } else {
      const estado = estadoCuotaDelMes();
      $("[data-cuota-resumen]").textContent = `${detalle}: ${pesos.format(monto)} por mes. Cuota de ${nombreMes(periodoActual())}: ${estado.texto.toLowerCase()}.`;
      const t = config.transferencia || {};
      $("[data-alias]").textContent = t.alias || "Consultá en la secretaría";
      $("[data-cbu]").textContent = t.cbu || "—";
      $("[data-titular]").textContent = t.titular || "Club Roca";
      $("[data-monto]").textContent = pesos.format(monto);
      $('[data-copiar="alias"]').hidden = !t.alias;
      $('[data-copiar="cbu"]').hidden = !t.cbu;
      if (!formPago.periodo.value) formPago.periodo.value = periodoActual();
    }

    const lista = $("[data-pagos]");
    lista.replaceChildren(...pagos.map(pago => {
      const item = document.createElement("li");
      const mes = document.createElement("span");
      mes.textContent = `${nombreMes(pago.periodo)} · ${pesos.format(pago.monto)}`;
      const estado = document.createElement("b");
      const textos = { en_revision: "En revisión", aprobado: "Aprobado", rechazado: "Rechazado" };
      estado.textContent = textos[pago.estado];
      estado.className = `socios-pago-${pago.estado}`;
      item.append(mes, estado);
      return item;
    }));
    $("[data-pagos-titulo]").hidden = pagos.length === 0;
  };

  $$("[data-copiar]").forEach(boton => boton.addEventListener("click", async () => {
    const valor = (config.transferencia || {})[boton.dataset.copiar];
    try {
      await navigator.clipboard.writeText(valor);
      boton.textContent = "¡Copiado!";
      setTimeout(() => { boton.textContent = "Copiar"; }, 1800);
    } catch (error) {
      console.error("No se pudo copiar:", error);
    }
  }));

  formPago.comprobante.addEventListener("change", () => {
    $("[data-comprobante-nombre]").textContent = formPago.comprobante.files[0]?.name || "";
  });

  formPago.addEventListener("submit", async event => {
    event.preventDefault();
    const periodo = formPago.periodo.value;
    const archivo = formPago.comprobante.files[0];
    if (!/^\d{4}-\d{2}$/.test(periodo)) return mostrarError(formPago, "Elegí el mes que estás pagando.");
    if (!archivo) return mostrarError(formPago, "Subí el comprobante de la transferencia.");
    if (archivo.size > 5 * 1024 * 1024) return mostrarError(formPago, "El comprobante pesa más de 5 MB. Probá con una captura de pantalla.");
    if (pagos.some(p => p.periodo === periodo && p.estado !== "rechazado")) return mostrarError(formPago, "Ya informaste un pago para ese mes.");
    mostrarError(formPago, "");
    ocupado(formPago, true, "Enviando…");
    try {
      const extension = archivo.type === "application/pdf" ? "pdf" : (archivo.name.split(".").pop() || "jpg").toLowerCase();
      const path = `${socio.id}/${periodo}-${Date.now()}.${extension}`;
      const { error: errorSubida } = await sb.storage.from("comprobantes").upload(path, archivo, { contentType: archivo.type });
      if (errorSubida) throw errorSubida;
      // El monto lo calcula la base de datos según la categoría.
      const { error } = await sb.from("pagos").insert({ periodo, monto: 0, comprobante_path: path });
      if (error) throw error;
      formPago.reset();
      $("[data-comprobante-nombre]").textContent = "";
      await cargarPanel();
    } catch (error) {
      mostrarError(formPago, traducirError(error));
    } finally {
      ocupado(formPago, false);
    }
  });

  // ----- Carnet -----
  // "CADETE I" → "Cadete I", "maría DE LOS ángeles" → "María de los Ángeles" (como en el carnet impreso).
  const PARTICULAS = new Set(["de", "del", "la", "las", "los", "y"]);
  const tipoTitulo = texto => texto.trim().toLowerCase().split(/\s+/)
    .map((palabra, i) => i > 0 && PARTICULAS.has(palabra) ? palabra : palabra.replace(/(^|-)(\p{L})/gu, (_, sep, letra) => sep + letra.toUpperCase()))
    .join(" ");

  // Escribe un dato del carnet; si no entra, achica la letra para que no se salga de la tarjeta.
  const escribirEnCarnet = (texto, valor) => {
    texto.style.fontSize = "";
    texto.style.strokeWidth = "";
    texto.textContent = valor;
    const largo = texto.getComputedTextLength();
    const maximo = Number(texto.dataset.max);
    if (largo > maximo) {
      const escala = maximo / largo;
      const estilo = getComputedStyle(texto);
      texto.style.fontSize = `${(parseFloat(estilo.fontSize) * escala).toFixed(1)}px`;
      texto.style.strokeWidth = `${Math.max(4, parseFloat(estilo.strokeWidth) * escala).toFixed(1)}px`;
    }
  };

  const pintarCarnet = async categoria => {
    const nombreCompleto = tipoTitulo(`${socio.apellido} ${socio.nombre}`);
    const numero = socio.numero_carnet || String(socio.numero);
    const datos = [
      ["[data-carnet-categoria]", tipoTitulo(categoria.nombre)],
      ["[data-carnet-numero]", numero],
      ["[data-carnet-nombre]", nombreCompleto]
    ];
    $("[data-carnet-titulo]").textContent = `Carnet de socio ${tipoTitulo(categoria.nombre)} N.º ${numero}, ${nombreCompleto}`;
    // Esperar la letra del carnet para medir bien los textos largos.
    await document.fonts.load('italic 700 46px "Arimo"').catch(() => {});
    datos.forEach(([selector, valor]) => escribirEnCarnet($(selector), valor));

    // Carnet de jugador: solo si eligió una disciplina.
    const carnetJugador = $("[data-carnet-jugador]");
    carnetJugador.toggleAttribute("hidden", !socio.disciplina); // en SVG, .hidden no existe
    $(".carnets").classList.toggle("carnets-dos", Boolean(socio.disciplina));
    if (socio.disciplina) {
      const disciplina = (DISCIPLINAS[socio.disciplina] || socio.disciplina)
        .toUpperCase().normalize("NFD").replace(/\p{Diacritic}/gu, ""); // "FUTBOL INFANTIL", sin tildes como el impreso
      const [anio, mes, dia] = socio.fecha_nacimiento.split("-");
      const jugador = [
        ["[data-jugador-disciplina]", disciplina],
        ["[data-jugador-nombre]", nombreCompleto],
        ["[data-jugador-dni]", `D.N.I.: ${Number(socio.dni).toLocaleString("es-AR")}`],
        ["[data-jugador-nacimiento]", `Nac.: ${dia}/${mes}/${anio}`]
      ];
      jugador.forEach(([selector, valor]) => escribirEnCarnet($(selector), valor));
      $("[data-carnet-jugador-titulo]").textContent = `Carnet de jugador de ${DISCIPLINAS[socio.disciplina]}, ${nombreCompleto}`;
    }

    $("[data-carnet-mes]").textContent = nombreMes(periodoActual());
    const estado = estadoCuotaDelMes();
    const cuota = $("[data-carnet-cuota]");
    cuota.textContent = estado.texto;
    cuota.className = `carnet-estado carnet-estado-${estado.clase}`;

    let fotoUrl = "";
    try {
      if (socio.foto_path) fotoUrl = await urlFirmada("fotos-socios", socio.foto_path);
    } catch (error) {
      console.error("No se pudo cargar la foto del carnet:", error);
    }
    $$("[data-carnet-foto]").forEach(foto => foto.setAttribute("href", fotoUrl));
  };

  $("[data-imprimir]").addEventListener("click", () => window.print());

  // ----- Cambiar contraseña (útil si un directivo le cargó la cuenta) -----
  const formClave = $('[data-form="clave"]');
  formClave.addEventListener("submit", async event => {
    event.preventDefault();
    const password = formClave.password.value;
    if (password.length < 8) return mostrarError(formClave, "La contraseña tiene que tener al menos 8 caracteres.");
    if (password !== formClave.password2.value) return mostrarError(formClave, "Las contraseñas no coinciden.");
    mostrarError(formClave, "");
    ocupado(formClave, true, "Guardando…");
    const { error } = await sb.auth.updateUser({ password });
    ocupado(formClave, false);
    if (error) return mostrarError(formClave, /different from the old/i.test(error.message) ? "La contraseña nueva tiene que ser distinta de la actual." : traducirError(error));
    formClave.reset();
    $("[data-clave-ok]").hidden = false;
    setTimeout(() => { $("[data-clave-ok]").hidden = true; formClave.closest("details").open = false; }, 2500);
  });

  // Lo que usa el panel de directivos (socios-directivos.js).
  window.ClubRocaSocios = {
    sb, config, DISCIPLINAS, CUOTA_JUGADOR, pesos, edadDe, categoriaDe, cuotaDe, periodoActual, nombreMes,
    limpiarDni, emailDeDni, mostrarError, ocupado, traducirError, prepararFoto, urlFirmada, tipoTitulo
  };

  $("[data-salir]").addEventListener("click", async () => {
    await sb.auth.signOut();
  });

  // ---------- Sesión ----------
  let usuarioActual;
  sb.auth.onAuthStateChange((evento, session) => {
    const usuario = session?.user?.id || null;
    if (usuario === usuarioActual) return;
    usuarioActual = usuario;
    // Fuera del callback: Supabase recomienda no llamar a la base dentro de onAuthStateChange.
    setTimeout(() => {
      if (usuario) {
        cargarPanel();
      } else {
        socio = null;
        pagos = [];
        window.dispatchEvent(new CustomEvent("socios:directivo", { detail: { esDirectivo: false } }));
        formClave.reset();
        mostrarError(formClave, "");
        $("[data-clave-ok]").hidden = true;
        formClave.closest("details").open = false;
        formIngresar.reset();
        formRegistro.reset();
        categoriaPrevia.textContent = "";
        elegirTab("ingresar");
        mostrarVista("acceso");
      }
    }, 0);
  });
})();
