import samples from '../../packages/project-model/shared/tour-samples.cjs';

export default {
  id:'turismo', sector:'sector.tourism', title:'Turismo', name:'Turismo y patrimonio', feature:'tour360',
  accent:'#61ecd1', heading:'Turismo y patrimonio', subtitle:'Rutas panorámicas, patrimonio y visitas guiadas',
  exhibits: [
    ["Patrimonio","Observa la pieza desde distintos ángulos y comparte dos detalles de su forma."],
    ["Punto de interés","Identifica un detalle que ayude a reconocer esta parada durante una visita."],
    ["Visita guiada","Elige el punto de vista desde el que presentarías esta pieza al grupo."]
  ],
  stations:['galeria','plaza','interior'],
  welcome:'Elige una esfera para viajar. Gira la vista en cada parada y busca los puntos de paso para seguir la visita.',
  guide:{
    galeria:'Mira alrededor en la galería panorámica. Usa el nombre de la parada para elegir otro destino y las flechas para avanzar.',
    plaza:'Busca en la plaza la entrada al edificio. Sigue los puntos del recorrido y compara el exterior con las salas interiores.',
    interior:'Recorre el museo con las flechas. Detente frente a una vitrina y selecciona un punto de interés para saber más.',
    museum:'Explora la galería con tu grupo. Elige una pieza y describe dónde está para que tus compañeros la encuentren.',
    tower:'Sigue las curvas de la pasarela de Tiger & Turtle con la mirada. Localiza el horizonte y comparte un punto de referencia.',
    lake:'Explora la ribera del lago Byllesby. Identifica un detalle del paisaje y orienta a tus compañeros para encontrarlo.'
  },
  activities:[
    {id:'galeria', title:'Panoramas', detail:'Galería 360°', room:'panoramastereo', tool:'gallery'},
    {id:'plaza', title:'La plaza', detail:'Exterior e interior', room:'hall', tool:'photos'},
    {id:'interior', title:'El museo', detail:'Visita guiada', room:'hall', tool:'interior'},
    ...samples.tours.map(t=>({id:t.slug,title:t.title,detail:t.subtitle,room:'hall',tool:'cloud',sample:t.slug,screenOnly:true}))
  ]
};
