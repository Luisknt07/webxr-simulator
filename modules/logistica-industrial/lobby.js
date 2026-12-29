export default {
  id:'industria', sector:'sector.logistics-industrial', title:'Industria', name:'Industria y logística',
  accent:'#ffbf48', heading:'Industria y logística', subtitle:'Recepción, control de carga y despacho',
  stations:['bodega','medicion','web'],
  guide:[
    ['Recepción','Identifica la carga','Confirma las unidades y el estado de cada bulto.'],
    ['Control','Mide y clasifica','Mide el embalaje y asigna una ubicación en la bodega.'],
    ['Despacho','Prepara el pedido','Contrasta las referencias y organiza la salida.']
  ],
  activities:[
    {id:'bodega', title:'Bodega', detail:'Logística y robótica', scene:'vr-robot-dispatch', tool:'warehouse'},
    {id:'medicion', title:'Medición', detail:'Metro y cotas', room:'hall', tool:'measure', feature:'meter'},
    {id:'web', title:'Monitor web', detail:'Presentaciones', room:'hall', tool:'web'}
  ]
};
