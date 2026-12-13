(() => {
  // Arma la tienda con la lista de tienda-productos.js. El pedido se manda por WhatsApp.
  const contenedor = document.querySelector("[data-tienda]");
  const filtros = document.querySelector("[data-tienda-filtros]");
  if (!contenedor || !filtros) return;
  const tienda = window.CLUB_ROCA_TIENDA;
  if (!tienda) {
    // Pasa si al editar la lista quedó una coma o una comilla de más o de menos.
    contenedor.textContent = "No pudimos mostrar los productos. Escribinos por Instagram a @club_roca.";
    return;
  }
  const pesos = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 });
  const whatsapp = String(tienda.whatsapp || "").replace(/\D/g, "");

  const el = (tag, clase, texto) => {
    const nodo = document.createElement(tag);
    if (clase) nodo.className = clase;
    if (texto) nodo.textContent = texto;
    return nodo;
  };

  const tarjeta = producto => {
    const precio = Number(producto.precio) || 0;
    const talles = producto.talles || [];
    const card = el("article", "merch-card");

    const marco = el("div", "merch-photo");
    const foto = el("img");
    const escudo = "fotos/escudo.svg";
    foto.loading = "lazy";
    foto.alt = producto.foto ? `${producto.nombre} del Club Roca` : "";
    foto.src = producto.foto ? `fotos/${encodeURIComponent(producto.foto)}` : escudo;
    foto.addEventListener("error", () => { foto.alt = ""; foto.src = escudo; }, { once: true });
    marco.append(foto);
    if (!precio) marco.append(el("span", "merch-pronto", "Próximamente"));

    const info = el("div", "merch-info");
    info.append(el("h3", "", producto.nombre), el("p", "", producto.detalle));
    card.append(marco, info);
    if (!precio) return card;

    info.append(el("strong", "merch-precio", pesos.format(precio)));
    let talle = null;
    if (talles.length) {
      talle = el("select", "merch-talle");
      talle.setAttribute("aria-label", `Talle de ${producto.nombre}`);
      talle.append(new Option("Elegí el talle", ""), ...talles.map(t => new Option(`Talle ${t}`, t)));
      info.append(talle);
    }
    if (!whatsapp) return card;

    const pedir = el("a", "merch-pedir", "Pedir por WhatsApp");
    pedir.target = "_blank";
    pedir.rel = "noreferrer";
    const actualizar = () => {
      const texto = `¡Hola! Quiero pedir: ${producto.nombre}${talle?.value ? `, talle ${talle.value}` : ""} (${pesos.format(precio)}).`;
      pedir.href = `https://wa.me/${whatsapp}?text=${encodeURIComponent(texto)}`;
    };
    actualizar();
    if (talle) {
      const aviso = el("span", "merch-aviso");
      aviso.setAttribute("role", "alert");
      talle.addEventListener("change", () => { aviso.textContent = ""; actualizar(); });
      pedir.addEventListener("click", event => {
        if (talle.value) return;
        event.preventDefault();
        aviso.textContent = "Elegí el talle primero.";
        talle.focus();
      });
      info.append(aviso);
    }
    info.append(pedir);
    return card;
  };

  const grupos = tienda.categorias.filter(categoria => categoria.productos.length).map(categoria => {
    const grupo = el("div", "merch-group");
    const grilla = el("div", "merch-grid");
    grilla.append(...categoria.productos.map(tarjeta));
    grupo.append(el("h3", "merch-category", categoria.nombre), grilla);
    return { nombre: categoria.nombre, grupo };
  });
  contenedor.replaceChildren(...grupos.map(g => g.grupo));

  const botones = ["Todos", ...grupos.map(g => g.nombre)].map((nombre, i) => {
    const boton = el("button", "", nombre);
    boton.type = "button";
    boton.setAttribute("aria-pressed", String(i === 0));
    boton.addEventListener("click", () => {
      botones.forEach(b => b.setAttribute("aria-pressed", String(b === boton)));
      grupos.forEach(g => { g.grupo.hidden = i > 0 && g.nombre !== nombre; });
      contenedor.classList.toggle("merch-filtered", i > 0);
    });
    return boton;
  });
  filtros.replaceChildren(...botones);
})();
