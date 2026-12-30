export default {
  id:'industria', sector:'sector.logistics-industrial', title:'Industria', name:'Industria y logística',
  accent:'#ffbf48', heading:'Industria y logística', subtitle:'Recepción, control de carga y despacho',
  exhibits: [
        ['Carga paletizada','Agrupa las cajas sobre el pallet sin que sobresalgan. Coloca las más pesadas en la base.'],
        ['Estantería','Los largueros naranjas soportan los pallets. Identifica el pasillo y la altura de cada ubicación.'],
        ['Transportador','Los rodillos mueven las cajas hacia la clasificación. Compara la anchura de la banda con la base del embalaje.']
      ],
  stations:['bodega','medicion','web'],
  welcome:'Explora la mesa y el monitor. Para seguir la carga desde la recepción hasta el despacho, elige la maqueta o el portal de Bodega Industrial.',
  guide:{
    bodega:'En Recepción, elige un embalaje y autoriza la entrada. Sigue la carga por la banda y revisa el despacho en el monitor.',
    medicion:'Marca dos extremos del embalaje con el metro. Compara el ancho y el largo antes de elegir dónde guardarlo.',
    web:'Presenta el plano de la bodega en el monitor web. Identifica con tu equipo las zonas de entrada, control y salida.',
    board:'Traza el recorrido de una caja en la pizarra. Señala dónde revisar el embalaje antes de enviarla.'
  },
  activities:[
    {id:'bodega', title:'Bodega Industrial', detail:'Logística y robótica', scene:'vr-robot-dispatch', tool:'warehouse'},
    {id:'medicion', title:'Medición', detail:'Metro y cotas', room:'hall', tool:'measure', feature:'meter'},
    {id:'web', title:'Monitor web', detail:'Presentaciones', room:'hall', tool:'web'}
  ]
};
