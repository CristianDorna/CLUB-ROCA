(() => {
  // Bandera con los colores del club: flamea, con pliegues y brillo de tela.
  // Está sujeta del lado izquierdo, como a un mástil. Es la del encabezado del sitio completo (app.js),
  // con una leyenda que va pasando por la franja blanca y los dos escudos entre las palabras.
  const encabezado = document.querySelector(".encabezado");
  const tela = document.createElement("canvas");
  const ctx = encabezado && tela.getContext("2d");
  if (!ctx) return; // quedan las franjas lisas de la página
  tela.className = "bandera";
  tela.setAttribute("aria-hidden", "true");
  encabezado.prepend(tela);
  encabezado.classList.add("con-bandera");

  const estilo = getComputedStyle(document.documentElement);
  const color = nombre => estilo.getPropertyValue(nombre).trim();
  const FRANJAS = [[0, color("--navy")], [.33, color("--white")], [.67, color("--red")]]; // donde empieza cada una
  const CAIDA = 20;      // lo que la tela puede bajar del encabezado (igual que en la página)
  const INCLINACION = .5; // los pliegues van en diagonal
  const PASO = 5;
  const imagen = ruta => Object.assign(new Image(), { src: ruta });
  const LEYENDA = [ // después de cada texto va un escudo, y vuelve a empezar
    { texto: "PRÓXIMAMENTE", tinta: "--red" },
    { escudo: imagen("/fotos/escudo-club.png") },
    { texto: "www.club-roca.com.ar", tinta: "--navy" },
    { escudo: imagen("/fotos/escudo-futbol.png") }
  ];
  const VELOCIDAD = 50;  // píxeles por segundo que avanza la leyenda (negativo: hacia la derecha)
  const quieta = window.matchMedia("(prefers-reduced-motion: reduce)");
  let ancho = 0, alto = 0, largoOnda = 0, pedido = 0, anterior = 0;

  // Altura de la ola (-1 a 1) en un punto de la tela; avanza desde el mástil hacia la punta.
  const ola = (u, t) => (Math.sin(u / largoOnda * 6.283 - t * 2.6) + .45 * Math.sin(u / largoOnda * 10.7 - t * 3.7 + 1.3)) / 1.45;
  const fuerza = x => .12 + .88 * Math.min(1, x / (ancho * .7)); // casi nada junto al mástil, toda en la punta

  // La leyenda se escribe una sola vez en una tira aparte, que después se va copiando sobre la tela.
  const tira = document.createElement("canvas");
  let escala = 1;
  const escribirLeyenda = () => {
    const pincel = tira.getContext("2d");
    const letra = alto * .235;
    const altoEscudo = alto * .62; // más grande que la franja blanca, para que se distinga
    const separacion = letra * 1.1;
    const fuente = `800 ${letra}px Outfit, sans-serif`;
    pincel.font = fuente;
    const piezas = LEYENDA.filter(({ escudo }) => !escudo || escudo.naturalWidth) // sin los escudos que no cargaron
      .map(pieza => ({ ...pieza, largo: pieza.escudo ? altoEscudo * pieza.escudo.naturalWidth / pieza.escudo.naturalHeight : pincel.measureText(pieza.texto).width }));
    tira.width = Math.ceil(piezas.reduce((suma, { largo }) => suma + largo + separacion, 0) * escala);
    tira.height = Math.ceil(alto * .72 * escala);
    pincel.scale(escala, escala);
    pincel.font = fuente;
    pincel.textBaseline = "alphabetic";
    pincel.imageSmoothingQuality = "high";
    const medio = tira.height / escala / 2;
    let x = separacion / 2;
    piezas.forEach(({ texto, tinta, escudo, largo }) => {
      if (escudo) {
        pincel.save();
        pincel.shadowColor = "#fff"; // bordecito blanco que lo separa de los colores
        pincel.shadowBlur = 2.5 * escala;
        for (let i = 0; i < 3; i++) pincel.drawImage(escudo, x, medio - altoEscudo / 2, largo, altoEscudo);
        pincel.restore();
      } else {
        pincel.fillStyle = color(tinta);
        pincel.fillText(texto, x, medio + letra * .35); // las mayúsculas quedan centradas en la franja
      }
      x += largo + separacion;
    });
  };
  // Se copia en tiritas angostas, cada una a la altura de la ola en ese punto: así ondula con la tela.
  const pasarLeyenda = (t, borde) => {
    const corrido = quieta.matches ? 0 : Math.round(t * VELOCIDAD * escala);
    const paso = Math.max(2, Math.round(2 * escala));
    const total = Math.round(ancho * escala);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (let x = 0; x < total; x += paso) {
      const desde = (((x + corrido) % tira.width) + tira.width) % tira.width;
      const tramo = Math.min(paso, tira.width - desde);
      const y = (borde(FRANJAS[1][0], x / escala) + borde(FRANJAS[2][0], x / escala)) / 2 * escala - tira.height / 2;
      ctx.drawImage(tira, desde, 0, tramo, tira.height, x, y, tramo, tira.height);
      if (tramo < paso) ctx.drawImage(tira, 0, 0, paso - tramo, tira.height, x + tramo, y, paso - tramo, tira.height);
    }
    ctx.restore();
  };

  const dibujar = t => {
    const amplitud = CAIDA / 2 - 1;
    // Borde de una franja: y en reposo + ola. El de abajo nunca sube más que el encabezado.
    const borde = (parte, x) => {
      const y = parte * alto;
      return y + fuerza(x) * amplitud * (ola(x + y * INCLINACION, t) + parte);
    };
    const trazar = (parte, mas = 0) => {
      ctx.beginPath();
      ctx.moveTo(0, parte ? borde(parte, 0) : 0);
      if (parte) for (let x = PASO; x <= ancho + PASO; x += PASO) ctx.lineTo(x, borde(parte, x));
      else ctx.lineTo(ancho, 0);
      for (let x = ancho + PASO; x >= -PASO; x -= PASO) ctx.lineTo(x, borde(1, x) + mas);
      ctx.closePath();
    };
    ctx.clearRect(0, 0, ancho, alto + CAIDA);
    ctx.fillStyle = "rgba(10, 18, 46, .16)"; // sombra fina debajo de la tela
    trazar(0, 2);
    ctx.fill();
    FRANJAS.forEach(([parte, relleno]) => {
      ctx.fillStyle = relleno;
      trazar(parte);
      ctx.fill();
    });

    if (tira.width && tira.height) pasarLeyenda(t, borde); // antes de la luz, para que también tome los pliegues

    // Luz y sombra de los pliegues, según hacia dónde mira la tela en cada punto.
    const largo = ancho + (alto + CAIDA) * INCLINACION;
    const c = largo / (1 + INCLINACION ** 2);
    const sombra = ctx.createLinearGradient(0, 0, c, c * INCLINACION);
    const brillo = ctx.createLinearGradient(0, 0, c, c * INCLINACION);
    const cortes = Math.min(240, Math.ceil(largo / 8));
    for (let i = 0; i <= cortes; i++) {
      const u = largo * i / cortes;
      const pendiente = (ola(u + 4, t) - ola(u - 4, t)) / 8 * largoOnda / 6.283;
      const f = .2 + .8 * fuerza(u);
      sombra.addColorStop(i / cortes, `rgba(8, 14, 40, ${(Math.max(0, -pendiente) * .42 * f).toFixed(3)})`);
      brillo.addColorStop(i / cortes, `rgba(255, 255, 255, ${((Math.max(0, pendiente) * .13 + Math.max(0, pendiente) ** 5 * .24) * f).toFixed(3)})`);
    }
    trazar(0);
    ctx.fillStyle = sombra;
    ctx.fill();
    ctx.fillStyle = brillo;
    ctx.fill();
  };

  const cuadro = ahora => {
    pedido = requestAnimationFrame(cuadro);
    if (ahora - anterior < 30) return; // unas 30 veces por segundo: alcanza y gasta menos batería
    anterior = ahora;
    dibujar(ahora / 1000);
  };
  const arrancar = () => {
    cancelAnimationFrame(pedido);
    if (!ancho) return;
    if (quieta.matches) dibujar(1.2); // quien pidió menos movimiento ve la bandera quieta
    else pedido = requestAnimationFrame(cuadro);
  };
  new ResizeObserver(() => {
    ancho = encabezado.offsetWidth;
    alto = encabezado.offsetHeight;
    largoOnda = Math.min(185, Math.max(115, ancho * .2));
    escala = Math.min(2, window.devicePixelRatio || 1);
    tela.width = Math.round(ancho * escala);
    tela.height = Math.round((alto + CAIDA) * escala);
    ctx.setTransform(escala, 0, 0, escala, 0, 0);
    if (ancho) escribirLeyenda();
    if (ancho) dibujar(quieta.matches ? 1.2 : performance.now() / 1000); // al cambiar el tamaño se borra
    arrancar();
  }).observe(encabezado);
  quieta.addEventListener("change", arrancar);
  // La letra y los escudos pueden llegar después: se vuelve a escribir la leyenda con ellos.
  const escribirDeNuevo = () => {
    if (!ancho) return;
    escribirLeyenda();
    arrancar();
  };
  document.fonts?.load("800 24px Outfit").then(escribirDeNuevo).catch(() => {});
  LEYENDA.forEach(({ escudo }) => escudo?.addEventListener("load", escribirDeNuevo));
})();
