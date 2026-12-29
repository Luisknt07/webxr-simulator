export default {
  id:'industria', sector:'sector.logistics-industrial', title:'Industria', name:'Industria y logística',
  accent:'#ffbf48', heading:'Industria y logística', subtitle:'Recepción, control de carga y despacho',
  stations:['bodega','medicion','web'],
  welcome:'Sigue el viaje de una carga desde la recepción hasta el despacho. Elige una esfera o consulta las estaciones aquí.',
  guide:{
    bodega:'En Recepción, elige un embalaje y autoriza la entrada. Sigue la carga por la banda y revisa el despacho en el monitor.',
    medicion:'Marca dos extremos del embalaje con el metro. Compara el ancho y el largo antes de elegir dónde guardarlo.',
    web:'Presenta el plano de la bodega en el monitor web. Identifica con tu equipo las zonas de entrada, control y salida.',
    board:'Traza el recorrido de una caja en la pizarra. Señala dónde revisar el embalaje antes de enviarla.'
  },
  activities:[
    {id:'bodega', title:'Bodega', detail:'Logística y robótica', scene:'vr-robot-dispatch', tool:'warehouse'},
    {id:'medicion', title:'Medición', detail:'Metro y cotas', room:'hall', tool:'measure', feature:'meter'},
    {id:'web', title:'Monitor web', detail:'Presentaciones', room:'hall', tool:'web'}
  ]
};
