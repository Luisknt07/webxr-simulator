export default {
  "id": "agropecuaria",
  "sector": "sector.agriculture",
  "title": "Agropecuaria",
  "name": "Agropecuaria",
  "accent": "#b5e489",
  "heading": "Agropecuaria",
  "subtitle": "De la parcela a la cosecha",
  exhibits: [
    ["Planta en maceta","Observa las hojas. En la pizarra, representa la parcela y marca dónde tomarías muestras."],
    ["Bandeja de plántulas","Compara la altura de dos plantas desde la base. Mide la misma parte en cada una."],
    ["Caja de cosecha","Registra en una ficha el cultivo, la cantidad y el destino. Compártela con el equipo."]
  ],
  "stations": [
    "board",
    "medicion",
    "web"
  ],
  "welcome": "Organiza una cosecha con tu equipo. Dibuja las parcelas, mide una muestra y acuerda cómo registrar cada lote.",
  "guide": {
    "board": "Dibuja el plano de la parcela en la pizarra. Marca los cultivos y la ruta de recolección.",
    "medicion": "Mide los lados de una caja y estima cuántas unidades caben por fila.",
    "web": "Comparte el registro de cosecha en el monitor. Revisa cultivo, fecha, cantidad y destino con tu equipo."
  },
  "activities": [
    {
      "id": "board",
      "title": "Parcelas",
      "detail": "Pizarra",
      "room": "hall",
      "tool": "board",
      "feature": "sketch"
    },
    {
      "id": "medicion",
      "title": "Muestras",
      "detail": "Medición",
      "room": "hall",
      "tool": "measure",
      "feature": "meter"
    },
    {
      "id": "web",
      "title": "Cosecha",
      "detail": "Monitor web",
      "room": "hall",
      "tool": "web"
    }
  ]
};
