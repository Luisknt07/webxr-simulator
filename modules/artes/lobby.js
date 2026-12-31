import {atelierPanel} from './functions/atelier/ui.js';
export default {
  id:'artes', sector:'sector.arts', title:'Artes', name:atelierPanel.title,
  accent:'#ffab85', heading:'Artes', subtitle:'Dibujo, escultura y pintura por capas',
  exhibits: [
    ["Forma y espacio","Rodea la pieza. Dibuja primero los espacios vacíos y después el contorno."],
    ["Escultura abstracta","Observa la curva de la escultura desde varios ángulos. Busca la zona de luz y la sombra más profunda."],
    ["Color y contraste","Compara el primer plano y el fondo. Prueba a reducir el contraste de las formas lejanas."]
  ],
  stations:['retrato','angel','paisaje'],
  welcome:'Las esferas abren los estudios de Retrato y Paisaje. Elige la maqueta o el portal de El Ángel para pintar la escultura.',
  guide:{
    retrato:'Activa las guías del lienzo. Con el lápiz, encaja primero el óvalo y los ejes del rostro. Afina la punta para los ojos.',
    angel:'Pinta con óleo en modo Superficie. Prueba una pincelada sobre un pliegue y rodea la escultura para estudiar el relieve.',
    paisaje:'Abre las capas del paisaje. Trabaja el cielo con tonos suaves y reserva el contraste para el primer plano.',
    board:'Dibuja en grupo un boceto a mano alzada. Reparte las tareas de encaje, sombreado y detalle en la pizarra.'
  },
  feature:'sketch', activities:atelierPanel.activities
};
