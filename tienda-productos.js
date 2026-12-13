// Productos de la tienda. Para cambiar algo, editá este archivo y guardá.
//
// whatsapp: el número que recibe los pedidos, con 549 + característica sin 0 + número sin 15.
//           Ejemplo para un celular de Buenos Aires 11 1234-5678:  "5491112345678"
//           Mientras esté vacío (""), no aparece el botón "Pedir".
//
// De cada producto:
//   nombre   lo que se lee en la tarjeta
//   detalle  una frase corta
//   precio   solo el número, sin puntos ni $.  Ejemplo: 25000.  Con 0 dice "Próximamente".
//   talles   entre corchetes, cada uno entre comillas.  Ejemplo: ["S", "M", "L", "XL"].  Vacío [] si no tiene.
//   foto     el nombre del archivo en la carpeta fotos.  Ejemplo: "buzo.jpg".  Vacío "" muestra el escudo.
//
// Ejemplo completo:
//   { nombre: "Buzo del club", detalle: "Con escudo bordado.", precio: 45000, talles: ["S", "M", "L"], foto: "buzo.jpg" },
window.CLUB_ROCA_TIENDA = {
  whatsapp: "",
  categorias: [
    {
      nombre: "Indumentaria",
      productos: [
        { nombre: "Camiseta entrenamiento", detalle: "Talles de niños y adultos.", precio: 0, talles: [], foto: "" },
        { nombre: "Camiseta de juego", detalle: "Talles de niños y adultos.", precio: 0, talles: [], foto: "" },
        { nombre: "Buzo del club", detalle: "Con escudo bordado.", precio: 0, talles: [], foto: "" },
        { nombre: "Medias", detalle: "Talles de niños y adultos.", precio: 0, talles: [], foto: "" },
        { nombre: "Gorra", detalle: "Talle único, regulable.", precio: 0, talles: [], foto: "gorra.jpeg" }
      ]
    },
    {
      nombre: "Para entrenar",
      productos: [
        { nombre: "Canilleras", detalle: "Talles de niños y adultos.", precio: 0, talles: [], foto: "" },
        { nombre: "Bolso deportivo", detalle: "Para ir a entrenar o a la pileta.", precio: 0, talles: [], foto: "" },
        { nombre: "Botinero", detalle: "Para llevar los botines aparte.", precio: 0, talles: [], foto: "" },
        { nombre: "Botella térmica", detalle: "Mantiene la temperatura, ideal para entrenar.", precio: 0, talles: [], foto: "" },
        { nombre: "Toallón", detalle: "Para la pileta o el vestuario.", precio: 0, talles: [], foto: "" }
      ]
    },
    {
      nombre: "Matero",
      productos: [
        { nombre: "Mate", detalle: "Con el escudo del club.", precio: 0, talles: [], foto: "" },
        { nombre: "Termo", detalle: "Con el escudo del club.", precio: 0, talles: [], foto: "" },
        { nombre: "Bolso matero", detalle: "Para llevar el mate, el termo y la yerba.", precio: 0, talles: [], foto: "" }
      ]
    },
    {
      nombre: "Vasos y tazas",
      productos: [
        { nombre: "Taza", detalle: "Con el escudo del club.", precio: 0, talles: [], foto: "" },
        { nombre: "Vaso de café", detalle: "Con el escudo del club.", precio: 0, talles: [], foto: "" },
        { nombre: "Vaso fernetero", detalle: "Con el escudo del club.", precio: 0, talles: [], foto: "" }
      ]
    }
  ]
};
