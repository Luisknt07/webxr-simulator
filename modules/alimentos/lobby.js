export default {
  "id": "alimentos",
  "sector": "sector.food",
  "title": "Alimentos",
  "name": "Alimentos",
  "accent": "#ffad7b",
  "heading": "Alimentos",
  "subtitle": "Control de lotes y trazabilidad",
  "stations": [
    "board",
    "medicion",
    "web"
  ],
  "welcome": "Sigue un lote desde la recepción de los ingredientes hasta el envasado. Revisa cada paso con tu equipo.",
  "guide": {
    "board": "Traza el flujo de elaboración en la pizarra. Señala dónde cambian el lote y el responsable.",
    "medicion": "Compara las medidas de dos envases. Anota el ancho y la altura de cada uno.",
    "web": "Comparte una ficha de producto en el monitor e identifica los lotes de ingredientes de cada entrega."
  },
  "activities": [
    {
      "id": "board",
      "title": "Proceso",
      "detail": "Pizarra",
      "room": "hall",
      "tool": "board",
      "feature": "sketch"
    },
    {
      "id": "medicion",
      "title": "Envases",
      "detail": "Medición",
      "room": "hall",
      "tool": "measure",
      "feature": "meter"
    },
    {
      "id": "web",
      "title": "Lotes",
      "detail": "Monitor web",
      "room": "hall",
      "tool": "web"
    }
  ]
};
