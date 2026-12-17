(() => {
  // Área de socios: cuenta con DNI y contraseña, alta con foto, cuota por transferencia y carnet.
  // Los datos se guardan en Supabase (ver supabase/setup.sql y socios-config.js).
  // También maneja el ingreso en directivos.html: ahí no están el registro, el alta, la cuota ni el carnet propio.
  const app = document.querySelector("[data-socios-app]");
  if (!app) return;
  const EN_DIRECTIVOS = app.dataset.sociosApp === "directivos";

  // Mismos valores que en supabase/setup.sql (función cuota_de).
  const CATEGORIAS = [
    { nombre: "CADETE I", edadHasta: 4, cuota: 0 },
    { nombre: "CADETE", edadHasta: 14, cuota: 2500 },
    { nombre: "COLABORADOR", edadHasta: Infinity, cuota: 5000 }
  ];
  // Los jugadores pagan esto por cada disciplina: ya incluye la cuota social (mismo valor que en supabase/setup.sql).
  const CUOTA_JUGADOR = 30000;
  // Disciplinas para el carnet de jugador (mismas claves que en supabase/setup.sql).
  const DISCIPLINAS = {
    "futbol-infantil": "Fútbol infantil",
    "futbol-femenino": "Fútbol femenino",
    "arqueria": "Arquería",
    "taekwondo": "Taekwondo"
  };
  const DOMINIO_CUENTAS = "socios.club-roca.com.ar"; // La cuenta usa el DNI como usuario: 12345678@socios.club-roca.com.ar (mismo dominio que en supabase/setup.sql)
  const FOTO_LADO_MAX = 900;

  // Disciplinas de una ficha (lista). Lee también la columna vieja de una sola disciplina.
  const disciplinasDe = ficha => (ficha?.disciplinas?.length ? ficha.disciplinas : (ficha?.disciplina ? [ficha.disciplina] : []))
    .filter(clave => DISCIPLINAS[clave]);
  // "fútbol infantil y arquería"
  const listaDisciplinas = claves => {
    const nombres = claves.map(clave => DISCIPLINAS[clave].toLowerCase());
    return nombres.length > 1 ? `${nombres.slice(0, -1).join(", ")} y ${nombres.at(-1)}` : nombres.join("");
  };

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
  const fechaHoy = () => `${periodoActual()}-${String(new Date().getDate()).padStart(2, "0")}`;
  const nombreMes = periodo => {
    const [anio, mes] = periodo.split("-").map(Number);
    return new Date(anio, mes - 1, 1).toLocaleDateString("es-AR", { month: "long", year: "numeric" });
  };
  const limpiarDni = valor => valor.replace(/\D/g, "");
  // Problema de una contraseña elegida (texto) o "" si está bien.
  const problemaClave = (password, dni) => {
    if (password.length < 8) return "La contraseña tiene que tener al menos 8 caracteres.";
    if (dni && password.includes(dni)) return "La contraseña no puede tener el DNI: es fácil de adivinar.";
    return "";
  };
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
    if (/invalid totp|invalid.*code|mfa.*(verif|expired)/i.test(mensaje)) return "El código no es correcto o ya venció. Probá con el que muestra ahora la app.";
    if (/aal2/i.test(mensaje)) return "Tu cuenta usa el código del celular: cambiala desde «Acceso directivos», en el menú.";
    if (/rate limit/i.test(mensaje)) return "Hubo demasiados intentos. Esperá unos minutos y probá de nuevo.";
    if (/pagos_un_pago_por_mes/i.test(mensaje)) return "Ya informaste un pago para ese mes.";
    if (/^PGRST20[245]$|^42703$|^42P01$/.test(error?.code || "")) {
      console.error(error);
      return "Falta actualizar la base de datos del club (ejecutar supabase/setup.sql en Supabase).";
    }
    if (/Failed to fetch|NetworkError/i.test(mensaje)) return "No hay conexión. Revisá internet y probá de nuevo.";
    if (/Database error saving new user/i.test(mensaje)) return "No pudimos crear la cuenta. Revisá los datos o consultá en la secretaría del club.";
    // Mensajes propios de supabase/setup.sql, ya escritos para el socio.
    if (/^(Primero tenés|Tu categoría|Foto inválida|Comprobante inválido|La solicitud ya fue enviada|Solo los directivos|No hay ningún socio|El mes tiene que ser|No existe ese socio|No podés eliminar|No se puede eliminar|El nombre tiene|El apellido tiene|La fecha de nacimiento|El teléfono es|El número de carnet|El aviso es|Falta el número|Elegí el medio|Ya hay un pago|Ese pago ya está|La fecha del pago|El número de comprobante|El nombre de quien)/.test(mensaje)) return `${mensaje}.`;
    if (/row-level security/i.test(mensaje)) return "No se pudo subir el archivo. Se pueden subir hasta 10 por mes: si ya llegaste, consultá en la secretaría.";
    console.error(error);
    // El detalle técnico ayuda a saber qué pasó (y a contárselo a quien arregla la página).
    const detalle = [error?.code, mensaje].filter(Boolean).join(" ");
    return `Algo salió mal. Probá de nuevo en un rato.${detalle ? ` (Detalle: ${detalle})` : ""}`;
  };

  // ---------- Foto sin fondo ----------
  // La persona se recorta en el propio navegador con MediaPipe (carpeta mediapipe/): la foto no pasa por otro servicio.
  const FONDO_FOTO = "rgba(255, 255, 255, 0.7)"; // blanco con 70% de opacidad
  let recortador = null;
  const cargarRecortador = () => {
    recortador ??= (async () => {
      const ruta = archivo => new URL(`mediapipe/${archivo}`, document.baseURI).href;
      const { ImageSegmenter } = await import(ruta("vision_bundle.mjs"));
      return ImageSegmenter.createFromOptions(
        { wasmLoaderPath: ruta("vision_wasm_internal.js"), wasmBinaryPath: ruta("vision_wasm_internal.wasm") },
        {
          baseOptions: { modelAssetPath: ruta("selfie_segmenter.tflite"), delegate: "CPU" },
          runningMode: "IMAGE", outputConfidenceMasks: true, outputCategoryMask: false
        }
      );
    })().catch(error => {
      recortador = null; // para volver a intentar con la próxima foto
      throw error;
    });
    return recortador;
  };

  // Cambia el fondo del lienzo por FONDO_FOTO. Devuelve false (sin tocarlo) si no encuentra a una persona.
  const cambiarFondo = async canvas => {
    const resultado = (await cargarRecortador()).segment(canvas);
    const [mascara] = resultado.confidenceMasks;
    const confianza = mascara.getAsFloat32Array();
    const recorte = document.createElement("canvas");
    recorte.width = mascara.width;
    recorte.height = mascara.height;
    const ctxRecorte = recorte.getContext("2d");
    const datos = ctxRecorte.createImageData(recorte.width, recorte.height);
    let persona = 0;
    confianza.forEach((valor, i) => {
      // Borde suave pero angosto, para que no quede un halo del fondo original.
      const t = Math.min(1, Math.max(0, (valor - 0.35) / 0.45));
      datos.data[i * 4 + 3] = Math.round(255 * t * t * (3 - 2 * t));
      if (valor > 0.5) persona++;
    });
    const encontrada = persona / confianza.length > 0.05;
    resultado.close();
    if (!encontrada) return false;

    ctxRecorte.putImageData(datos, 0, 0);
    const ctx = canvas.getContext("2d");
    ctx.save();
    ctx.globalCompositeOperation = "destination-in";
    ctx.drawImage(recorte, 0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = "destination-over";
    ctx.fillStyle = FONDO_FOTO;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
    return true;
  };

  // Cada foto se prepara una sola vez, aunque se use para la vista previa y después para subirla.
  const fotosPreparadas = new WeakMap();
  const prepararFoto = archivo => {
    if (!fotosPreparadas.has(archivo)) {
      const preparada = procesarFoto(archivo);
      fotosPreparadas.set(archivo, preparada);
      preparada.catch(() => fotosPreparadas.delete(archivo));
    }
    return fotosPreparadas.get(archivo);
  };

  // Achica la foto (para que suba rápido), revisa si el borde es parejo (fondo liso) y le cambia el fondo.
  const procesarFoto = async archivo => {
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

    let sinFondo = false;
    try {
      sinFondo = await cambiarFondo(canvas);
    } catch (error) {
      console.error("No se pudo quitar el fondo; la foto queda como está:", error);
    }
    // El JPG no admite transparencia: WebP, o PNG si el navegador no sabe hacer WebP (Safari).
    const blob = await new Promise(listo => canvas.toBlob(listo, sinFondo ? "image/webp" : "image/jpeg", 0.88));
    const extension = { "image/webp": "webp", "image/png": "png" }[blob.type] || "jpg";
    return { blob, extension, sinFondo, fondoIrregular: desvio > 42, vertical: height >= width };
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

  let claveProvisoria = false; // entró con una contraseña que hay que cambiar
  const formIngresar = $('[data-form="ingresar"]');
  formIngresar.addEventListener("submit", async event => {
    event.preventDefault();
    const dni = limpiarDni(formIngresar.dni.value);
    const password = formIngresar.password.value;
    if (!/^\d{7,8}$/.test(dni) || !password) return mostrarError(formIngresar, "Ingresá tu DNI (sin puntos) y tu contraseña.");
    mostrarError(formIngresar, "");
    ocupado(formIngresar, true, "Ingresando…");
    // Las cuentas viejas tenían "roca" + DNI como contraseña inicial: también se les pide cambiarla.
    const claveConDni = password.includes(dni);
    claveProvisoria = claveConDni;
    const { error } = await sb.auth.signInWithPassword({ email: emailDeDni(dni), password });
    if (!error && claveConDni) await sb.auth.updateUser({ data: { clave_temporal: true } }); // por si recarga la página
    ocupado(formIngresar, false);
    if (error) mostrarError(formIngresar, traducirError(error));
  });

  const formRegistro = $('[data-form="registro"]');
  const categoriaPrevia = $("[data-categoria-previa]");
  if (formRegistro) formRegistro.fecha_nacimiento.max = new Date().toISOString().slice(0, 10);
  formRegistro?.fecha_nacimiento.addEventListener("change", () => {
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

  formRegistro?.addEventListener("submit", async event => {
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
    if (problemaClave(password, datos.dni)) return mostrarError(formRegistro, problemaClave(password, datos.dni));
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
    const [{ data: ficha, error: errorFicha }, { data: listaPagos, error: errorPagos }] = await Promise.all([
      sb.from("socios").select("*").eq("id", usuarioActual).maybeSingle(),
      sb.from("pagos").select("id, periodo, monto, estado, creado_at").eq("socio_id", usuarioActual)
        .order("periodo", { ascending: false }).order("creado_at", { ascending: false })
    ]);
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

  // En directivos.html: el panel se muestra si la base confirma que la cuenta es de un directivo (con el código del celular).
  const mostrarNoDirectivo = error => {
    if (error) console.error(error);
    $("[data-no-directivo]").textContent = error
      ? "No pudimos comprobar tu cuenta. Revisá internet y recargá la página."
      : "Esta página es solo para directivos, y la cuenta con la que entraste no lo es.";
    mostrarVista("no-directivo");
  };
  const cargarDirectivos = async () => {
    const usuario = usuarioActual;
    const [{ data: ficha }, { data: directivo, error }] = await Promise.all([
      sb.from("socios").select("*").eq("id", usuario).maybeSingle(),
      sb.rpc("es_directivo")
    ]);
    if (usuario !== usuarioActual) return; // cerró sesión mientras tanto
    if (error || directivo !== true) return mostrarNoDirectivo(error);
    socio = ficha;
    $("[data-saludo]").textContent = ficha ? `Hola, ${tipoTitulo(ficha.nombre)}` : "Hola";
    mostrarVista("panel");
    window.dispatchEvent(new CustomEvent("socios:directivo", { detail: { esDirectivo: true } }));
  };

  // Cuota mensual: la de jugador ($30.000 por cada disciplina) reemplaza a la social (ya la incluye).
  const cuotaDe = ficha => {
    const disciplinas = disciplinasDe(ficha);
    if (disciplinas.length) {
      const cuantas = disciplinas.length > 1 ? `${disciplinas.length} × ${pesos.format(CUOTA_JUGADOR)}, ` : "";
      return { monto: CUOTA_JUGADOR * disciplinas.length, detalle: `Jugador de ${listaDisciplinas(disciplinas)} (${cuantas}incluye la cuota social)` };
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
      activo: `Socio ${categoria.nombre}${disciplinasDe(socio).length ? ` · Jugador de ${listaDisciplinas(disciplinasDe(socio))}` : ""}`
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
    if (bloques.carnet) await pintarCarnet();
  };

  // ----- Alta -----
  const formAlta = $('[data-form="alta"]');
  const fotoPrevia = $("[data-foto-previa]");
  const fotoAviso = $("[data-foto-aviso]");
  let fotoLista = null;

  const campoDisciplina = $("[data-disciplina]");
  const casillasDisciplina = () => $$('[name="disciplinas"]', formAlta);
  const disciplinasElegidas = () => casillasDisciplina().filter(casilla => casilla.checked).map(casilla => casilla.value);
  const esJugador = () => formAlta.tipo.value === "jugador";
  const mostrarDisciplina = () => {
    campoDisciplina.hidden = !esJugador();
    const elegidas = disciplinasElegidas().length;
    $("[data-disciplina-total]").textContent = elegidas
      ? `${elegidas} ${elegidas === 1 ? "actividad" : "actividades"}: ${pesos.format(CUOTA_JUGADOR * elegidas)} por mes (incluye la cuota social).`
      : `Marcá una o más. Cada actividad suma ${pesos.format(CUOTA_JUGADOR)} por mes.`;
  };
  if (formAlta) [...$$('[name="tipo"]', formAlta), ...casillasDisciplina()].forEach(opcion => opcion.addEventListener("change", mostrarDisciplina));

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
    const anteriores = disciplinasDe(socio);
    formAlta.tipo.value = anteriores.length ? "jugador" : "socio";
    casillasDisciplina().forEach(casilla => { casilla.checked = anteriores.includes(casilla.value); });
    mostrarDisciplina();
  };

  formAlta?.foto.addEventListener("change", async () => {
    const archivo = formAlta.foto.files[0];
    fotoLista = null;
    fotoAviso.hidden = true;
    mostrarError(formAlta, "");
    if (!archivo) return;
    fotoAviso.textContent = "Quitando el fondo… La primera vez puede tardar unos segundos.";
    fotoAviso.hidden = false;
    try {
      const foto = await prepararFoto(archivo);
      if (formAlta.foto.files[0] !== archivo) return; // mientras tanto eligió otra
      const { blob, sinFondo, fondoIrregular, vertical } = foto;
      fotoLista = foto;
      if (fotoPrevia.src) URL.revokeObjectURL(fotoPrevia.src);
      fotoPrevia.src = URL.createObjectURL(blob);
      fotoPrevia.hidden = false;
      $("[data-foto-vacio]").hidden = true;
      const avisos = [];
      if (!sinFondo) avisos.push("No pudimos quitar el fondo: la foto queda como la sacaste.");
      if (!sinFondo && fondoIrregular) avisos.push("El fondo no parece liso. Probá sacarla frente a una pared lisa.");
      if (!vertical) avisos.push("La foto está apaisada; queda mejor vertical, de frente.");
      fotoAviso.textContent = avisos.join(" ");
      fotoAviso.hidden = avisos.length === 0;
    } catch (error) {
      console.error(error);
      if (formAlta.foto.files[0] !== archivo) return;
      fotoAviso.hidden = true;
      mostrarError(formAlta, "No pudimos leer esa imagen. Probá con otra foto (JPG o PNG).");
    }
  });

  formAlta?.addEventListener("submit", async event => {
    event.preventDefault();
    if (!fotoLista && !fotoAviso.hidden) return mostrarError(formAlta, "Esperá un momento: estamos preparando la foto.");
    if (!fotoLista) return mostrarError(formAlta, "Elegí o sacá una foto de frente con fondo liso.");
    const disciplinas = esJugador() ? disciplinasElegidas() : [];
    if (esJugador() && !disciplinas.length) return mostrarError(formAlta, "Marcá al menos una disciplina en la que vas a jugar.");
    if (!formAlta.confirmo.checked) return mostrarError(formAlta, "Confirmá que la foto es de frente y con fondo liso.");
    mostrarError(formAlta, "");
    ocupado(formAlta, true, "Enviando…");
    try {
      const path = `${socio.id}/foto-${Date.now()}.${fotoLista.extension}`;
      const { error: errorSubida } = await sb.storage.from("fotos-socios").upload(path, fotoLista.blob, { contentType: fotoLista.blob.type });
      if (errorSubida) throw errorSubida;
      const { error } = await sb.rpc("solicitar_alta", { foto: path, disciplinas });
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
      $("[data-cuit]").textContent = t.cuit || "—";
      $("[data-banco]").textContent = t.banco || "—";
      $("[data-monto]").textContent = pesos.format(monto);
      $('[data-copiar="alias"]').hidden = !t.alias;
      $('[data-copiar="cbu"]').hidden = !t.cbu;
      if (!formPago.periodo.value) formPago.periodo.value = periodoActual();
      formPago.fecha_pago.max = fechaHoy();
      if (!formPago.fecha_pago.value) formPago.fecha_pago.value = fechaHoy();
      if (!formPago.pagador.value) formPago.pagador.value = tipoTitulo(`${socio.nombre} ${socio.apellido}`);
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

  formPago?.comprobante.addEventListener("change", () => {
    $("[data-comprobante-nombre]").textContent = formPago.comprobante.files[0]?.name || "";
  });

  formPago?.addEventListener("submit", async event => {
    event.preventDefault();
    const periodo = formPago.periodo.value;
    const archivo = formPago.comprobante.files[0];
    if (!/^\d{4}-\d{2}$/.test(periodo)) return mostrarError(formPago, "Elegí el mes que estás pagando.");
    const fecha_pago = formPago.fecha_pago.value;
    const numero_comprobante = formPago.numero_comprobante.value.trim();
    const pagador = formPago.pagador.value.trim();
    if (!fecha_pago || fecha_pago > fechaHoy()) return mostrarError(formPago, "Revisá la fecha de la transferencia.");
    if (!numero_comprobante) return mostrarError(formPago, "Escribí el número de comprobante de la transferencia.");
    if (!pagador) return mostrarError(formPago, "Escribí el nombre y apellido de quien pagó.");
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
      const { error } = await sb.from("pagos").insert({ periodo, monto: 0, comprobante_path: path, medio: "transferencia", numero_comprobante, pagador, fecha_pago });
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

  // Arma los carnets (socio y, si juega, uno de jugador por cada disciplina) de una ficha dentro de un contenedor.
  // Lo usan la cuenta del socio y la ficha del panel de directivos.
  const plantillaCarnets = document.querySelector("[data-plantilla-carnets]");
  const crearCarnets = async (contenedor, ficha) => {
    const nodo = plantillaCarnets.content.firstElementChild.cloneNode(true);
    contenedor.replaceChildren(nodo); // en pantalla antes de escribir: los textos se miden
    const en = selector => nodo.querySelector(selector);
    const categoria = categoriaDe(ficha.fecha_nacimiento);
    const nombreCompleto = tipoTitulo(`${ficha.apellido} ${ficha.nombre}`);
    const numero = ficha.numero_carnet || String(ficha.numero);
    const carnetSocio = en('[data-tipo="socio"]');
    const moldeJugador = en('[data-tipo="jugador"]');
    const disciplinas = disciplinasDe(ficha);
    // Una copia del carnet de jugador por cada disciplina, en el mismo orden.
    const carnetsJugador = disciplinas.map(clave => {
      const copia = moldeJugador.cloneNode(true);
      copia.hidden = false;
      copia.dataset.disciplina = clave;
      moldeJugador.before(copia);
      return copia;
    });
    moldeJugador.remove();

    // Esperar la letra del carnet para medir bien los textos largos.
    await document.fonts.load('italic 700 46px "Arimo"').catch(() => {});
    escribirEnCarnet(en("[data-carnet-categoria]"), tipoTitulo(categoria.nombre));
    escribirEnCarnet(en("[data-carnet-numero]"), numero);
    escribirEnCarnet(en("[data-carnet-nombre]"), nombreCompleto);
    carnetSocio.querySelector("svg").setAttribute("aria-label", `Carnet de socio ${tipoTitulo(categoria.nombre)} N.º ${numero}, ${nombreCompleto}`);

    nodo.classList.toggle("carnets-dos", carnetsJugador.length > 0);
    const [anio, mes, dia] = ficha.fecha_nacimiento.split("-");
    carnetsJugador.forEach(carnet => {
      const clave = carnet.dataset.disciplina;
      const disciplina = DISCIPLINAS[clave].toUpperCase().normalize("NFD").replace(/\p{Diacritic}/gu, ""); // "FUTBOL INFANTIL", sin tildes como el impreso
      const enCarnet = selector => carnet.querySelector(selector);
      escribirEnCarnet(enCarnet("[data-jugador-disciplina]"), disciplina);
      escribirEnCarnet(enCarnet("[data-jugador-nombre]"), nombreCompleto);
      escribirEnCarnet(enCarnet("[data-jugador-dni]"), `D.N.I.: ${Number(ficha.dni).toLocaleString("es-AR")}`);
      escribirEnCarnet(enCarnet("[data-jugador-nacimiento]"), `Nac.: ${dia}/${mes}/${anio}`);
      carnet.querySelector("svg").setAttribute("aria-label", `Carnet de jugador de ${DISCIPLINAS[clave]}, ${nombreCompleto}`);
    });

    let fotoUrl = "";
    try {
      if (ficha.foto_path) fotoUrl = await urlFirmada("fotos-socios", ficha.foto_path);
    } catch (error) {
      console.error("No se pudo cargar la foto del carnet:", error);
    }
    nodo.querySelectorAll("[data-carnet-foto]").forEach(foto => foto.setAttribute("href", fotoUrl));

    const archivo = tipo => `carnet-${tipo}-${ficha.dni}-${nombreCompleto.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/[^a-z0-9]+/g, "-")}.png`;
    carnetSocio.querySelector("[data-descargar]").addEventListener("click", event => descargarCarnet(carnetSocio.querySelector("svg"), archivo("socio"), event.currentTarget));
    carnetsJugador.forEach(carnet => carnet.querySelector("[data-descargar]").addEventListener("click", event =>
      descargarCarnet(carnet.querySelector("svg"), archivo(`jugador-${carnet.dataset.disciplina}`), event.currentTarget)));
    en("[data-imprimir]").addEventListener("click", () => imprimirCarnets(nodo));
    return nodo;
  };

  // Imprime solo estos carnets (los de este socio), en tamaño tarjeta.
  const imprimirCarnets = nodo => {
    document.querySelectorAll(".carnets-imprimir").forEach(otro => otro.classList.remove("carnets-imprimir"));
    nodo.classList.add("carnets-imprimir");
    window.addEventListener("afterprint", () => nodo.classList.remove("carnets-imprimir"), { once: true });
    window.print();
  };

  const cargarImagen = src => new Promise((listo, fallo) => {
    const imagen = new Image();
    imagen.onload = () => listo(imagen);
    imagen.onerror = () => fallo(new Error(`No se pudo cargar ${src}`));
    imagen.src = src;
  });

  // Dibuja el carnet en un lienzo (al doble de tamaño, para imprimir nítido) y lo baja como PNG.
  const descargarCarnet = async (svg, nombreArchivo, boton) => {
    const textoBoton = boton.textContent;
    boton.disabled = true;
    boton.textContent = "Preparando…";
    try {
      const escala = 2;
      const lienzo = document.createElement("canvas");
      lienzo.width = 1134 * escala;
      lienzo.height = 738 * escala;
      const ctx = lienzo.getContext("2d");
      ctx.scale(escala, escala);
      const [fondo, foto] = svg.querySelectorAll("image");
      ctx.drawImage(await cargarImagen(fondo.getAttribute("href")), 0, 0, 1134, 738);

      const fotoUrl = foto.getAttribute("href");
      if (fotoUrl) {
        // La foto se baja como archivo local para que el lienzo se pueda exportar.
        const blob = await (await fetch(fotoUrl)).blob();
        const local = URL.createObjectURL(blob);
        const imagen = await cargarImagen(local).finally(() => setTimeout(() => URL.revokeObjectURL(local), 1000));
        const [x, y, w, h] = ["x", "y", "width", "height"].map(a => Number(foto.getAttribute(a)));
        // Recorte "cover" como en el SVG (preserveAspectRatio slice).
        const proporcion = Math.max(w / imagen.width, h / imagen.height);
        const sw = w / proporcion, sh = h / proporcion;
        const capa = document.createElement("canvas");
        capa.width = lienzo.width;
        capa.height = lienzo.height;
        const c2 = capa.getContext("2d");
        c2.scale(escala, escala);
        c2.drawImage(imagen, (imagen.width - sw) / 2, (imagen.height - sh) / 2, sw, sh, x, y, w, h);
        // Bordes difuminados: misma máscara que el SVG (rectángulo 62,266 408×408 con desenfoque 9).
        const mascara = document.createElement("canvas");
        mascara.width = lienzo.width;
        mascara.height = lienzo.height;
        const c3 = mascara.getContext("2d");
        c3.scale(escala, escala);
        c3.shadowColor = "#fff";
        c3.shadowBlur = 18 * escala; // el desenfoque de la sombra no se escala con ctx.scale
        c3.shadowOffsetX = 4000 * escala;
        c3.fillRect(62 - 4000, 266, 408, 408); // el rectángulo queda fuera; solo se ve su sombra borrosa
        c2.setTransform(1, 0, 0, 1, 0, 0);
        c2.globalCompositeOperation = "destination-in";
        c2.drawImage(mascara, 0, 0);
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(capa, 0, 0);
        ctx.restore();
      }

      // Textos con el mismo estilo que en pantalla (letra, tamaño, color y borde blanco).
      svg.querySelectorAll("text").forEach(texto => {
        if (!texto.textContent) return;
        const estilo = getComputedStyle(texto);
        ctx.font = `italic 700 ${estilo.fontSize} ${estilo.fontFamily}`;
        ctx.lineJoin = "round";
        ctx.lineWidth = parseFloat(estilo.strokeWidth);
        ctx.strokeStyle = estilo.stroke;
        ctx.fillStyle = estilo.fill;
        const x = Number(texto.getAttribute("x")), y = Number(texto.getAttribute("y"));
        ctx.strokeText(texto.textContent, x, y);
        ctx.fillText(texto.textContent, x, y);
      });

      const png = await new Promise(listo => lienzo.toBlob(listo, "image/png"));
      const enlace = document.createElement("a");
      enlace.href = URL.createObjectURL(png);
      enlace.download = nombreArchivo;
      document.body.append(enlace);
      enlace.click();
      enlace.remove();
      setTimeout(() => URL.revokeObjectURL(enlace.href), 2000);
    } catch (error) {
      console.error("No se pudo descargar el carnet:", error);
      window.alert("No se pudo descargar el carnet. Probá con «Imprimir / guardar PDF».");
    } finally {
      boton.disabled = false;
      boton.textContent = textoBoton;
    }
  };

  const pintarCarnet = async () => {
    await crearCarnets($("[data-carnets-propios]"), socio);
    $("[data-carnet-mes]").textContent = nombreMes(periodoActual());
    const estado = estadoCuotaDelMes();
    const cuota = $("[data-carnet-cuota]");
    cuota.textContent = estado.texto;
    cuota.className = `carnet-estado carnet-estado-${estado.clase}`;
  };

  // ----- Cambiar contraseña (útil si un directivo le cargó la cuenta) -----
  const formClave = $('[data-form="clave"]');
  formClave.addEventListener("submit", async event => {
    event.preventDefault();
    const password = formClave.password.value;
    if (problemaClave(password, socio?.dni)) return mostrarError(formClave, problemaClave(password, socio?.dni));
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

  // ----- Primer ingreso: la contraseña que dio el club se cambia antes de ver el panel -----
  const formClaveInicial = $('[data-form="clave-inicial"]');
  formClaveInicial.addEventListener("submit", async event => {
    event.preventDefault();
    const password = formClaveInicial.password.value;
    const { data } = await sb.auth.getSession();
    const problema = problemaClave(password, data.session?.user?.email?.split("@")[0]);
    if (problema) return mostrarError(formClaveInicial, problema);
    if (password !== formClaveInicial.password2.value) return mostrarError(formClaveInicial, "Las contraseñas no coinciden.");
    mostrarError(formClaveInicial, "");
    ocupado(formClaveInicial, true, "Guardando…");
    const { error } = await sb.auth.updateUser({ password, data: { clave_temporal: false } });
    ocupado(formClaveInicial, false);
    if (error) return mostrarError(formClaveInicial, /different from the old/i.test(error.message) ? "La contraseña nueva tiene que ser distinta de la provisoria." : traducirError(error));
    claveProvisoria = false;
    formClaveInicial.reset();
    entrar();
  });

  // ----- Directivos: segundo paso (código de una app del celular) -----
  // La base exige el código para todo lo de directivos (función es_directivo en supabase/setup.sql).
  const formCodigo = $('[data-form="paso-codigo"]');
  const formActivar = $('[data-form="paso-activar"]');
  let factorId = null;

  const mostrarActivar = async factores => {
    // Si quedó una activación a medias, se descarta y se empieza de nuevo.
    for (const factor of factores.filter(f => f.status !== "verified")) await sb.auth.mfa.unenroll({ factorId: factor.id });
    const { data, error } = await sb.auth.mfa.enroll({ factorType: "totp", issuer: "Club Roca", friendlyName: "Celular" });
    factorId = data?.id || null;
    const conQr = Boolean(data?.totp);
    $(".socios-pasos", formActivar).hidden = !conQr;
    $(".socios-submit", formActivar).disabled = !conQr;
    if (conQr) {
      $("[data-qr]").src = data.totp.qr_code;
      $("[data-qr-clave]").textContent = data.totp.secret;
      $("[data-qr-enlace]").href = data.totp.uri;
    }
    mostrarError(formActivar, error ? traducirError(error) : "");
    mostrarVista("paso-activar");
  };

  // Decide qué se ve al entrar: código, cambio de contraseña, activar el código o el panel.
  // El código se pide en directivos.html; en socios.html, solo si hace falta para cambiar la contraseña provisoria.
  const entrar = async () => {
    const usuario = usuarioActual;
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return;
    const provisoria = claveProvisoria || session.user.user_metadata?.clave_temporal === true;
    if (EN_DIRECTIVOS) {
      const { data: directivo, error } = await sb.from("directivos").select("id").eq("id", usuario).maybeSingle();
      if (usuario !== usuarioActual) return; // cerró sesión mientras tanto
      if (error || !directivo) return mostrarNoDirectivo(error);
    }
    let faltaPaso = false;
    let factores = [];
    if (EN_DIRECTIVOS || provisoria) {
      faltaPaso = (await sb.auth.mfa.getAuthenticatorAssuranceLevel()).data?.currentLevel !== "aal2";
      if (faltaPaso) factores = ((await sb.auth.mfa.listFactors()).data?.all || []).filter(f => f.factor_type === "totp");
    }
    if (usuario !== usuarioActual) return; // cerró sesión mientras tanto
    const activo = factores.find(f => f.status === "verified");
    if (faltaPaso && activo) {
      factorId = activo.id;
      mostrarVista("paso-codigo");
      formCodigo.codigo.focus();
    } else if (provisoria) {
      mostrarVista("clave-inicial");
    } else if (EN_DIRECTIVOS && faltaPaso) {
      await mostrarActivar(factores);
    } else {
      await (EN_DIRECTIVOS ? cargarDirectivos() : cargarPanel());
    }
  };

  const formsPaso = [formCodigo, formActivar].filter(Boolean);
  formsPaso.forEach(form => form.addEventListener("submit", async event => {
    event.preventDefault();
    const code = form.codigo.value.replace(/\D/g, "");
    if (code.length !== 6) return mostrarError(form, "Escribí los 6 números que muestra la app.");
    mostrarError(form, "");
    ocupado(form, true, "Comprobando…");
    const { error } = await sb.auth.mfa.challengeAndVerify({ factorId, code });
    ocupado(form, false);
    form.reset();
    if (error) return mostrarError(form, traducirError(error));
    limpiarPaso();
    entrar();
  }));
  const limpiarPaso = () => {
    factorId = null;
    formsPaso.forEach(form => { form.reset(); mostrarError(form, ""); });
    if (!formActivar) return;
    // La clave del código no queda escrita en la página.
    $("[data-qr]").removeAttribute("src");
    $("[data-qr-clave]").textContent = "";
    $("[data-qr-enlace]").removeAttribute("href");
  };

  // Lo que usa el panel de directivos (socios-directivos.js).
  // Botón con un ojo en cada campo de contraseña: abierto si se ve, cerrado si está oculta.
  const OJO_ABIERTO = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const OJO_CERRADO = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 10s3.6 6 10 6 10-6 10-6"/><path d="M4.5 13.5 3 16M9 15.6 8.4 18.4M15 15.6l.6 2.8M19.5 13.5 21 16"/></svg>';
  document.querySelectorAll('.socios-app input[type="password"]').forEach(campo => {
    const caja = document.createElement("span");
    caja.className = "socios-clave-campo";
    campo.replaceWith(caja);
    const boton = document.createElement("button");
    boton.type = "button";
    boton.className = "socios-ver-clave";
    const mostrar = visible => {
      campo.type = visible ? "text" : "password";
      boton.innerHTML = visible ? OJO_ABIERTO : OJO_CERRADO;
      boton.setAttribute("aria-label", visible ? "Ocultar contraseña" : "Mostrar contraseña");
      boton.setAttribute("aria-pressed", String(visible));
    };
    boton.addEventListener("click", () => { mostrar(campo.type === "password"); campo.focus(); });
    caja.append(campo, boton);
    campo.form?.addEventListener("reset", () => mostrar(false)); // al cerrar sesión vuelve a ocultarse
    mostrar(false);
  });

  window.ClubRocaSocios = {
    sb, config, DISCIPLINAS, CUOTA_JUGADOR, disciplinasDe, listaDisciplinas, pesos, edadDe, categoriaDe, cuotaDe, periodoActual, fechaHoy, nombreMes,
    limpiarDni, emailDeDni, problemaClave, mostrarError, ocupado, traducirError, prepararFoto, urlFirmada, tipoTitulo, crearCarnets
  };

  $$("[data-salir]").forEach(boton => boton.addEventListener("click", async () => {
    await sb.auth.signOut();
  }));

  // ---------- Sesión ----------
  let usuarioActual;
  sb.auth.onAuthStateChange((evento, session) => {
    const usuario = session?.user?.id || null;
    if (usuario === usuarioActual) return;
    usuarioActual = usuario;
    // Fuera del callback: Supabase recomienda no llamar a la base dentro de onAuthStateChange.
    setTimeout(() => {
      if (usuario) {
        formIngresar.reset();
        entrar();
      } else {
        claveProvisoria = false;
        limpiarPaso();
        formClaveInicial.reset();
        mostrarError(formClaveInicial, "");
        socio = null;
        pagos = [];
        window.dispatchEvent(new CustomEvent("socios:directivo", { detail: { esDirectivo: false } }));
        if (formPago) {
          formPago.reset();
          $("[data-comprobante-nombre]").textContent = "";
          mostrarError(formPago, "");
        }
        formClave.reset();
        mostrarError(formClave, "");
        $("[data-clave-ok]").hidden = true;
        formClave.closest("details").open = false;
        formIngresar.reset();
        if (formRegistro) {
          formRegistro.reset();
          categoriaPrevia.textContent = "";
        }
        elegirTab("ingresar");
        mostrarVista("acceso");
      }
    }, 0);
  });
})();
