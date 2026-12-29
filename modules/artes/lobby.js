import {atelierPanel} from './functions/atelier/ui.js';
export default {
  id:'artes', sector:'sector.arts', title:'Artes', name:atelierPanel.title,
  accent:'#ffab85', heading:'Artes', subtitle:'Dibujo, escultura y pintura por capas',
  stations:['retrato','angel','paisaje'],
  welcome:'Observa los cuadros de la galería y elige una esfera para crear tu obra. Consulta aquí las técnicas de cada estación.',
  guide:{
    retrato:'Activa las guías del lienzo. Con el lápiz, encaja primero el óvalo y los ejes del rostro. Afina la punta para los ojos.',
    angel:'Pinta con óleo en modo Superficie. Prueba una pincelada sobre un pliegue y rodea la escultura para estudiar el relieve.',
    paisaje:'Abre las capas del paisaje. Trabaja el cielo con tonos suaves y reserva el contraste para el primer plano.',
    board:'Dibuja en grupo un boceto a mano alzada. Reparte las tareas de encaje, sombreado y detalle en la pizarra.'
  },
  feature:'sketch', activities:atelierPanel.activities
};
