export default {
  "id": "educacion",
  "sector": "sector.education",
  "title": "Educación",
  "name": "Educación",
  "accent": "#a6c4ff",
  "heading": "Educación",
  "subtitle": "Aprendizaje y evaluación en equipo",
  exhibits: [
    ["Libro abierto","Formula una pregunta sobre lo que ves. Dibuja en la pizarra cómo comprobarías tu idea."],
    ["Pila de libros","Calcula la altura de la pila de libros y comprueba tu estimación con el metro."],
    ["Cuaderno y lápiz","Elige un resultado y explica a tu grupo qué observación lo respalda."]
  ],
  "stations": [
    "board",
    "medicion",
    "web"
  ],
  "welcome": "Plantea un reto en la pizarra, comprueba una hipótesis y comparte el resultado de la actividad.",
  "guide": {
    "board": "Anota una pregunta en la pizarra y recoge las ideas iniciales del grupo.",
    "medicion": "Estima la longitud de un objeto. Mídelo con el metro y compara el resultado con tu estimación.",
    "web": "Presenta la solución en el monitor. Pide al grupo que explique el procedimiento con sus propias palabras."
  },
  "activities": [
    {
      "id": "board",
      "title": "Aula",
      "detail": "Pizarra",
      "room": "hall",
      "tool": "board",
      "feature": "sketch"
    },
    {
      "id": "medicion",
      "title": "Laboratorio",
      "detail": "Medición",
      "room": "hall",
      "tool": "measure",
      "feature": "meter"
    },
    {
      "id": "web",
      "title": "Exposición",
      "detail": "Monitor web",
      "room": "hall",
      "tool": "web"
    }
  ]
};
