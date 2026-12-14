(() => {
  // Libro contable (panel de directivos): un renglón por cada pago aprobado (cuotas y alquiler de canchas), con totales y descarga
  // a Excel para la contadora. Los renglones los escribe la base sola (supabase/setup.sql).
  const C = window.ClubRocaSocios;
  const panel = document.querySelector('[data-dpanel="libro"]');
  if (!C || !panel) return;
  const { sb, pesos, nombreMes, traducirError } = C;

  const $ = selector => panel.querySelector(selector);
  const form = $('[data-form="libro"]');
  const estado = $("[data-libro-estado]");
  const resumen = $("[data-libro-resumen]");
  const resumenTipos = $("[data-libro-tipos]");
  const marco = $("[data-libro-marco]");
  const cuerpo = $("[data-libro-filas]");
  const botonExcel = $("[data-libro-excel]");
  const MEDIOS = { efectivo: "Efectivo", transferencia: "Transferencia" };
  const medioDe = fila => MEDIOS[fila.medio] || "Sin especificar";
  // Qué se cobró. La cuota de quien hace una actividad figura en la base como "Cuota de jugador".
  const TIPOS = ["Cuota social", "Cuota actividad", "Alquiler de cancha"];
  const tipoDe = fila => fila.reserva_id ? TIPOS[2] : fila.concepto === "Cuota de jugador" ? TIPOS[1] : TIPOS[0];
  const conceptoDe = fila => fila.reserva_id ? fila.concepto : tipoDe(fila);
  const fechaLinda = fecha => fecha ? fecha.split("-").reverse().join("/") : "—";
  const isoDe = fecha => `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, "0")}-${String(fecha.getDate()).padStart(2, "0")}`;
  let filas = [];
  let rango = null;
  let pedido = 0;

  const totalesDe = lista => {
    const suma = medio => lista.filter(fila => medioDe(fila) === medio).reduce((total, fila) => total + fila.monto, 0);
    const totales = [["Efectivo", suma("Efectivo")], ["Transferencia", suma("Transferencia")]];
    if (lista.some(fila => !MEDIOS[fila.medio])) totales.push(["Sin especificar", suma("Sin especificar")]);
    return [...totales, ["Total", sumar(lista)]];
  };

  const sumar = lista => lista.reduce((total, fila) => total + fila.monto, 0);
  // Separa los renglones por lo que se cobró: [["Cuota social", [...]], ["Alquiler de cancha", [...]]].
  const porTipo = lista => TIPOS.map(tipo => [tipo, lista.filter(fila => tipoDe(fila) === tipo)]).filter(([, suyas]) => suyas.length);

  // Separa los renglones por el mes de la cuota: [["2026-11", [...]], ["2026-12", [...]]].
  const porMes = lista => {
    const meses = new Map();
    lista.forEach(fila => meses.set(fila.periodo, [...(meses.get(fila.periodo) || []), fila]));
    return [...meses].sort(([a], [b]) => a.localeCompare(b));
  };
  // "Diciembre 2026"
  const tituloMes = periodo => {
    const texto = nombreMes(periodo).replace(" de ", " ");
    return texto.charAt(0).toUpperCase() + texto.slice(1);
  };

  // La base entrega hasta 1000 renglones por pedido: se piden de a tandas hasta tener todos.
  const pedirTodo = async (desde, hasta) => {
    const TANDA = 1000;
    const todas = [];
    for (;;) {
      const { data, error } = await sb.from("libro_contable").select("*").gte("fecha", desde).lte("fecha", hasta)
        .order("id").range(todas.length, todas.length + TANDA - 1);
      if (error) throw error;
      todas.push(...data);
      if (data.length < TANDA) return todas;
    }
  };

  const limpiar = () => {
    pedido++;
    filas = [];
    rango = null;
    cuerpo.replaceChildren();
    resumen.replaceChildren();
    resumenTipos.replaceChildren();
    marco.hidden = true;
    botonExcel.disabled = true;
    estado.textContent = "";
  };

  const pintar = () => {
    const cajas = totales => totales.map(([nombre, monto]) => {
      const caja = document.createElement("div");
      const titulo = document.createElement("small");
      const valor = document.createElement("strong");
      titulo.textContent = nombre;
      valor.textContent = pesos.format(monto);
      caja.append(titulo, valor);
      return caja;
    });
    resumenTipos.replaceChildren(...cajas(TIPOS.map(tipo => [tipo, sumar(filas.filter(fila => tipoDe(fila) === tipo))])));
    resumen.replaceChildren(...cajas(totalesDe(filas)));
    const encabezado = (clase, texto, detalle) => {
      const tr = document.createElement("tr");
      const th = document.createElement("th");
      const caja = document.createElement("div");
      const nombre = document.createElement("strong");
      const totales = document.createElement("span");
      tr.className = clase;
      th.colSpan = 11;
      nombre.textContent = texto;
      totales.textContent = detalle;
      caja.append(nombre, totales);
      th.append(caja);
      tr.append(th);
      return tr;
    };
    const renglon = fila => {
      const tr = document.createElement("tr");
      if (fila.tipo === "anulacion") tr.className = "libro-anulacion";
      const celdas = [
        fila.id,
        fechaLinda(fila.fecha),
        `${fila.apellido}, ${fila.nombre}`,
        fila.dni || "—",
        `${fila.tipo === "anulacion" ? "ANULACIÓN · " : ""}${conceptoDe(fila)}${fila.reserva_id ? "" : ` · ${nombreMes(fila.periodo)}`}`,
        pesos.format(fila.monto),
        fila.pagador || "—",
        medioDe(fila),
        fila.numero_comprobante || "—",
        fechaLinda(fila.fecha_pago),
        fila.registro
      ];
      tr.append(...celdas.map(texto => {
        const td = document.createElement("td");
        td.textContent = texto;
        return td;
      }));
      return tr;
    };
    cuerpo.replaceChildren(...porMes(filas).flatMap(([periodo, lista]) => [
      encabezado("libro-mes", tituloMes(periodo), totalesDe(lista).map(([titulo, monto]) => `${titulo}: ${pesos.format(monto)}`).join(" · ")),
      ...porTipo(lista).flatMap(([tipo, suyas]) => [encabezado("libro-mes libro-tipo", tipo, pesos.format(sumar(suyas))), ...suyas.map(renglon)])
    ]));
    marco.hidden = !filas.length;
    botonExcel.disabled = !filas.length;
    estado.textContent = filas.length ? `${filas.length} ${filas.length === 1 ? "renglón" : "renglones"}.` : "No hay pagos anotados entre esas fechas.";
  };

  const cargar = async () => {
    const desde = form.desde.value;
    const hasta = form.hasta.value;
    limpiar();
    if (!desde || !hasta || desde > hasta) {
      estado.textContent = "Revisá las fechas: «desde» tiene que ser anterior a «hasta».";
      return;
    }
    const este = pedido;
    estado.textContent = "Cargando…";
    try {
      const todas = await pedirTodo(desde, hasta);
      if (este !== pedido) return; // se pidió otra cosa o se cerró la sesión mientras tanto
      filas = todas;
      rango = { desde, hasta };
      pintar();
    } catch (error) {
      if (este === pedido) estado.textContent = traducirError(error);
    }
  };

  // ---------- Archivo de Excel (.xlsx) ----------
  // Un .xlsx es un zip con archivos XML. Se arma acá, sin librerías. A diferencia de un CSV, los
  // números de comprobante largos quedan completos y nada de lo escrito se toma como fórmula.
  const xml = texto => String(texto).replace(/[^\t\n\r -퟿-�]/g, "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const TABLA_CRC = Uint32Array.from({ length: 256 }, (_, n) => {
    for (let i = 0; i < 8; i++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1;
    return n;
  });
  const crc32 = bytes => {
    let crc = 0xFFFFFFFF;
    for (const byte of bytes) crc = TABLA_CRC[(crc ^ byte) & 255] ^ (crc >>> 8);
    return (crc ^ 0xFFFFFFFF) >>> 0;
  };
  const zip = archivos => {
    const codificar = new TextEncoder();
    const partes = [];
    const indice = [];
    let lugar = 0;
    const cabecera = (largo, campos) => {
      const vista = new DataView(new ArrayBuffer(largo));
      campos.forEach(([posicion, valor, bytes]) => bytes === 4 ? vista.setUint32(posicion, valor, true) : vista.setUint16(posicion, valor, true));
      return new Uint8Array(vista.buffer);
    };
    Object.entries(archivos).forEach(([ruta, texto]) => {
      const nombre = codificar.encode(ruta);
      const datos = codificar.encode(texto);
      const crc = crc32(datos);
      const FECHA = 0x21; // 1/1/1980: la fecha interna del zip no se usa
      partes.push(cabecera(30, [[0, 0x04034B50, 4], [4, 20], [12, FECHA], [14, crc, 4], [18, datos.length, 4], [22, datos.length, 4], [26, nombre.length]]), nombre, datos);
      indice.push(cabecera(46, [[0, 0x02014B50, 4], [4, 20], [6, 20], [14, FECHA], [16, crc, 4], [20, datos.length, 4], [24, datos.length, 4], [28, nombre.length], [42, lugar, 4]]), nombre);
      lugar += 30 + nombre.length + datos.length;
    });
    const largoIndice = indice.reduce((total, parte) => total + parte.length, 0);
    const cantidad = Object.keys(archivos).length;
    const fin = cabecera(22, [[0, 0x06054B50, 4], [8, cantidad], [10, cantidad], [12, largoIndice, 4], [16, lugar, 4]]);
    return new Blob([...partes, ...indice, fin], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  };

  const COLUMNAS = [ // [título, ancho]
    ["N.º", 7], ["Fecha", 12], ["Movimiento", 13], ["Apellido", 20], ["Nombre", 20], ["DNI", 12], ["N.º de carnet", 14], ["Tipo", 20], ["Concepto", 52],
    ["Mes", 18], ["Quién pagó", 26], ["Medio de pago", 16], ["N.º de comprobante", 26], ["Fecha del pago", 15], ["Importe", 14], ["Registró", 24]
  ];
  const NEGRITA = 1, FECHA = 2, PESOS = 3, PESOS_NEGRITA = 4;
  const celdaTexto = (valor, estilo = 0) => `<c t="inlineStr" s="${estilo}"><is><t xml:space="preserve">${xml(valor ?? "")}</t></is></c>`;
  const celdaNumero = (valor, estilo = 0) => `<c s="${estilo}"><v>${valor}</v></c>`;
  // Excel cuenta los días desde el 30/12/1899.
  const celdaFecha = iso => iso ? celdaNumero(Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / 86400000), FECHA) : "<c/>";

  const INICIO = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const BASE = "http://schemas.openxmlformats.org";
  const fila = celdas => `<row>${celdas.join("")}</row>`;
  const vacias = cantidad => Array(cantidad).fill("<c/>");
  const hoja = (columnas, renglones) => `${INICIO}<worksheet xmlns="${BASE}/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="3" topLeftCell="A4" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${columnas.map(([, ancho], i) => `<col min="${i + 1}" max="${i + 1}" width="${ancho}" customWidth="1"/>`).join("")}</cols><sheetData>${renglones.join("")}</sheetData></worksheet>`;

  const renglonExcel = f => fila([
    celdaNumero(f.id), celdaFecha(f.fecha), celdaTexto(f.tipo === "anulacion" ? "Anulación" : "Ingreso"), celdaTexto(f.apellido), celdaTexto(f.nombre),
    celdaTexto(f.dni), celdaTexto(f.numero_carnet), celdaTexto(tipoDe(f)), celdaTexto(conceptoDe(f)), celdaTexto(nombreMes(f.periodo)), celdaTexto(f.pagador),
    celdaTexto(medioDe(f)), celdaTexto(f.numero_comprobante), celdaFecha(f.fecha_pago), celdaNumero(f.monto, PESOS), celdaTexto(f.registro)
  ]);
  const renglonTotal = ([nombre, monto]) => fila([...vacias(13), celdaTexto(nombre, NEGRITA), celdaNumero(monto, PESOS_NEGRITA)]);

  // Hoja con los renglones uno por uno y los totales al final. Separada: cada tipo de cobro en su bloque, con su subtotal.
  const hojaDetalle = (titulo, lista, separada) => hoja(COLUMNAS, [
      fila([celdaTexto(titulo, NEGRITA)]),
      fila([]),
      fila(COLUMNAS.map(([titulo]) => celdaTexto(titulo, NEGRITA))),
      ...(separada
        ? porTipo(lista).flatMap(([tipo, suyas]) => [fila([celdaTexto(tipo, NEGRITA)]), ...suyas.map(renglonExcel), renglonTotal(["Subtotal", sumar(suyas)]), fila([])])
        : [...lista.map(renglonExcel), fila([])]),
      ...totalesDe(lista).map(renglonTotal)
  ]);

  // Primera hoja: un renglón por mes, con lo cobrado por tipo y por medio de pago.
  const hojaResumen = (titulo, lista) => {
    const medios = totalesDe(lista).map(([nombre]) => nombre);
    const montos = (renglones, estilo) => {
      const totales = new Map(totalesDe(renglones));
      return [
        ...TIPOS.map(tipo => celdaNumero(sumar(renglones.filter(f => tipoDe(f) === tipo)), estilo)),
        ...medios.map(nombre => celdaNumero(totales.get(nombre) || 0, estilo))
      ];
    };
    return hoja([["Mes", 22], ...[...TIPOS, ...medios].map(nombre => [nombre, 18])], [
      fila([celdaTexto(titulo, NEGRITA)]),
      fila([]),
      fila(["Mes", ...TIPOS, ...medios].map(texto => celdaTexto(texto, NEGRITA))),
      ...porMes(lista).map(([periodo, renglones]) => fila([celdaTexto(tituloMes(periodo)), ...montos(renglones, PESOS)])),
      fila([celdaTexto("Total", NEGRITA), ...montos(lista, PESOS_NEGRITA)])
    ]);
  };

  // Un archivo con el resumen, una hoja por mes y una con todo junto.
  const armarExcel = (lista, { desde, hasta }) => {
    const titulo = `Club Roca · Libro contable · del ${fechaLinda(desde)} al ${fechaLinda(hasta)}`;
    const hojas = [
      ["Resumen", hojaResumen(titulo, lista)],
      ...porMes(lista).map(([periodo, renglones]) => [tituloMes(periodo), hojaDetalle(`${titulo} · ${tituloMes(periodo)}`, renglones, true)]),
      ["Todos", hojaDetalle(titulo, lista)]
    ];
    return zip({
      "[Content_Types].xml": `${INICIO}<Types xmlns="${BASE}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${hojas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
      "_rels/.rels": `${INICIO}<Relationships xmlns="${BASE}/package/2006/relationships"><Relationship Id="rId1" Type="${BASE}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
      "xl/workbook.xml": `${INICIO}<workbook xmlns="${BASE}/spreadsheetml/2006/main" xmlns:r="${BASE}/officeDocument/2006/relationships"><sheets>${hojas.map(([nombre], i) => `<sheet name="${xml(nombre)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
      "xl/_rels/workbook.xml.rels": `${INICIO}<Relationships xmlns="${BASE}/package/2006/relationships">${hojas.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${BASE}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${hojas.length + 1}" Type="${BASE}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
      "xl/styles.xml": `${INICIO}<styleSheet xmlns="${BASE}/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="&quot;$&quot;\\ #,##0;[Red]\\-&quot;$&quot;\\ #,##0"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/></cellXfs></styleSheet>`,
      ...Object.fromEntries(hojas.map(([, contenido], i) => [`xl/worksheets/sheet${i + 1}.xml`, contenido]))
    });
  };

  botonExcel.addEventListener("click", () => {
    if (!filas.length) return;
    const enlace = document.createElement("a");
    enlace.href = URL.createObjectURL(armarExcel(filas, rango));
    enlace.download = `libro-contable-club-roca-${rango.desde}-a-${rango.hasta}.xlsx`;
    document.body.append(enlace);
    enlace.click();
    enlace.remove();
    setTimeout(() => URL.revokeObjectURL(enlace.href), 2000);
  });

  form.addEventListener("submit", event => {
    event.preventDefault();
    cargar();
  });
  document.querySelector('[data-dtab="libro"]').addEventListener("click", () => {
    if (!form.desde.value) {
      const hoy = new Date();
      form.desde.value = isoDe(new Date(hoy.getFullYear(), hoy.getMonth(), 1));
      form.hasta.value = isoDe(hoy);
    }
    cargar();
  });
  // Al cerrar sesión no queda nada del libro en la página.
  window.addEventListener("socios:directivo", event => { if (!event.detail.esDirectivo) limpiar(); });
})();
