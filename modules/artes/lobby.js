import {atelierPanel} from './functions/atelier/ui.js';
export default {
  id:'artes', sector:'sector.arts', title:'Artes', name:atelierPanel.title,
  accent:'#ffab85', heading:'Artes', subtitle:'Dibujo, escultura y pintura por capas',
  stations:['retrato','angel','paisaje'],
  guide:[
    ['Retrato','Observa las proporciones','Activa las guías del lienzo y dibuja con grafito.'],
    ['El Ángel','Pinta la escultura','Aplica óleo sobre el relieve y revisa los detalles.'],
    ['Paisaje','Trabaja por capas','Elige una capa y modifica la luz del paisaje.']
  ],
  feature:'sketch', activities:atelierPanel.activities
};
