export default {
  id:'industria', sector:'sector.logistics-industrial', title:'Industria', name:'Industria y logística',
  accent:'#ffbf48', heading:'Industria y logística', subtitle:'Recepción, control de carga y despacho',
  exhibits: [
        ['Carga paletizada','Agrupa las cajas sobre el pallet sin que sobresalgan. Coloca las más pesadas en la base.'],
        ['Estantería de carga','Los largueros naranjas soportan los pallets. Identifica el pasillo y la altura de cada ubicación.'],
        ['Transportador de rodillos','Los rodillos mueven las cajas hacia la clasificación. Compara la longitud de los rodillos con la base del embalaje.']
      ],
  stations:['bodega','medicion','web'],
  welcome:'Explora las tres maquetas. Para ir a Bodega Industrial, gira hacia la pared trasera y busca el portal junto a la carga paletizada.',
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
