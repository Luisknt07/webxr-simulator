'use strict';
const root='modules/turismo/assets/clouds/';
const photos=['visita-exterior.webp','visita-interior.webp'];
const park=root+'parque.webp',terrain=root+'terreno.webp';
const atelier=root+'atelier.sog';
const apartment=root+'apartamento.laz',interior=root+'apartamento.glb';
const files=['edificio.copc.laz','edificio.glb',...photos,'NOTICE.txt'].map(f=>root+f).concat(park,terrain,apartment,interior,atelier);

// One catalogue for Studio, the welcome screen and the public viewer.
// Keys are stable project references. Paths always come from this closed list.
const tours=[
  {id:'demo-drone-building',slug:'edificio',name:'Edificio · Dron',title:'Edificio',subtitle:'Exterior con dron',
    path:files[0],surface:root+'edificio.glb',credit:'Vuelo de Matthew Guertin',source:'https://github.com/Matt1Up/drone-building-scans-dataset',
    panorama:'Acceso',cover:1,
    guide:'Comienza sobre la cubierta. A un lado del edificio verás la franja del estacionamiento. Desciende hasta el acceso y busca las columnas de ladrillo. Si te acercas a la puerta, fíjate en cómo cambia el reflejo de los árboles.',
    film:'De la cubierta a la entrada, pasando por la fachada lateral. El edificio se reconstruyó a partir de fotografías de dron. El parque es un entorno añadido.',
    stops:[
      ['El edificio desde el aire','La franja de asfalto permite distinguir la fachada lateral del acceso acristalado. Abre la cubierta para ver dónde se concentran las instalaciones.'],
      ['El acceso acristalado','La marquesina enmarca la entrada entre pilares de ladrillo. Acércate a pie y compara los reflejos con los de esta imagen.'],
      ['La fachada lateral','Las líneas de las plazas de estacionamiento llegan hasta el zócalo. Sigue el ritmo de las ventanas hasta la puerta del lateral.'],
      ['Instalaciones en cubierta','Desde arriba se distinguen equipos, conductos y salidas de ventilación. La vista ayuda a planificar qué zonas conviene fotografiar también en ángulo.'],
      ['Bajo la marquesina','A la altura de los ojos, el vidrio refleja el parque. La puerta y los acabados de esta zona incluyen ajustes digitales sobre el escaneo.']
    ],ambient:['wind','birds','wind','wind','birds']},
  {id:'demo-apartment-kirkland',slug:'apartamento',name:'Apartamento Kirkland',title:'Kirkland',subtitle:'Apartamento escaneado',
    path:apartment,surface:interior,credit:'Escaneo de Tosolini Productions',source:'https://sketchfab.com/3d-models/matterport-obj-model-of-luxurious-condo-b7d59f5c84324f3f8e8e6d55e4bc2524',
    panorama:'Comedor',cover:3,
    guide:'Bienvenido al apartamento de Kirkland. Desde el comedor, mira hacia la ventana de la sala. A tu espalda está el paso a la cocina. Sigue el pasillo para descubrir el estudio y llegar a la zona privada de la vivienda.',
    film:'Del comedor a la cocina, el estudio y la sala. La visita combina una nube de 780.000 puntos con una superficie texturizada del apartamento.',
    stops:[
      ['La luz del comedor','La mesa se orienta hacia la sala. El recorrido de la luz desde la ventana muestra cómo se conectan las dos estancias.'],
      ['De la sala al recibidor','Al mirar hacia el comedor verás una puerta doble al fondo y, a la izquierda, el paso abierto que lleva a la cocina.'],
      ['La isla de cocina','La campana está suspendida sobre la placa central. El borde de la encimera marca el espacio disponible para circular alrededor de la isla.'],
      ['El estudio','Las estanterías de madera recorren el muro sobre la encimera. La pequeña ventana del fondo ayuda a distinguir este estudio de la cocina.'],
      ['El eje de la vivienda','Las puertas laterales comunican la zona privada con el comedor. Al fondo se alcanza a ver la luz que entra por la ventana de la sala.'],
      ['La zona privada','Desde la habitación se ve el acceso al lavabo. Gira para reconocer el paso hacia el pasillo y utiliza el plano para volver al comedor.']
    ],ambient:['ventilation','wind','ventilation','ventilation','ventilation','wind']},
  {id:'demo-atelier-3dgs',slug:'atelier',name:'Casa Atelier',title:'Atelier',subtitle:'Casa con patio · 3DGS',
    path:atelier,credit:'Stephane Agullo · sa3d.fr',source:'https://superspl.at/view?id=cdcec084',
    panorama:'Comedor',cover:7,
    guide:'Bienvenido a la casa con patio. En el comedor, sigue la línea de las lámparas sobre la mesa. Al girar hacia el sofá encontrarás el salón. Detrás de la cristalera se abre un patio con vegetación y una butaca de mimbre.',
    film:'Comedor, salón, cocina y patio. En Atelier, las gaussianas 3D representan la luz, los materiales y la profundidad de cada estancia.',
    stops:[
      ['Explorar Atelier','La mesa ocupa el centro del comedor. Mira las lámparas suspendidas y el arco que conduce a la entrada. Gira hacia la cristalera para descubrir el patio.'],
      ['Un salón abierto','La pared de textura natural enmarca el televisor. Frente al sofá, la mesa baja deja libre el paso hacia la entrada.'],
      ['La cocina al fondo','Al otro lado de la mesa se ve la zona de preparación. La barra baja y los taburetes separan la cocina del comedor.'],
      ['El arco de entrada','Una alfombra larga conduce a la puerta oscura del vestíbulo. El arco delimita el paso sin cerrar la vista desde el salón.'],
      ['La barra para dos','Dos lámparas de fibras cuelgan sobre los taburetes. La encimera se prolonga hacia la cocina junto a la ventana.'],
      ['Entre el sofá y el jardín','Desde el sofá se puede seguir la línea de los ventanales hasta el rincón de lectura que da al patio.'],
      ['La cristalera del patio','Los marcos oscuros separan el salón del pequeño jardín. Busca la butaca de mimbre y las plantas que cubren la pared exterior.']
    ],ambient:['ventilation','birds','ventilation','ventilation','ventilation','birds','birds']}
];
const media=new Map();
for(const t of tours){
  function register(key,ext){
    const id='tour-'+t.slug+'-'+key, path=root+'tours/'+t.slug+ext;
    media.set(id,{id,path,name:path.split('/').pop(),tour:t.id});
    files.push(path);
    return id;
  }
  t.images=t.stops.map((_,i)=>register('foto'+(i+1),'-'+(i+1)+'.webp'));
  t.poster=media.get(t.images[t.cover-1]).path;
  t.sphere=register('panorama','-360.jpg');
  t.video=register('video','.mp4');
  t.audio=register('guia','.wav');
}
function describe(id,views){
  const t=tours.find(item=>item.id===id);
  return views.map((view,i)=>{
    const [title,body]=t.stops[i],source=t.ambient[i];
    return {...view,ambience:{source,volume:source==='ventilation'?.065:source==='wind'?.11:.16},
      cards:[
        {kind:'image',title,body,image:t.images[i],url:t.source},
        {kind:'image',title:t.panorama+' en 360°',image:t.sphere,panorama:true},
        {kind:'video',title:'Recorrido por '+t.title,body:t.film,video:t.video},
        {kind:'audio',title:'Audioguía de '+t.title,body:t.guide,audio:t.audio}
      ]};
  });
}
function route(entries=photos.map((_,i)=>({id:'photo-'+i}))){
  const exterior={yaw:142,pitch:15},interior={yaw:-54,pitch:3};
  return [
    {id:'plaza',asset:entries[0].id,title:'Plaza y fachada',zone:'Exterior',heading:exterior.yaw,tilt:exterior.pitch,
      points:[{kind:'link',title:'Entrar',yaw:142,pitch:-3,to:'nave',arrival:interior},
        {kind:'info',title:'El campanario',yaw:154,pitch:44,body:'Prueba el zoom para observar el reloj sobre el pórtico. Fotografías de Dimitrios Savva, procesadas por Jarod Guest para Poly Haven.'}]},
    {id:'nave',asset:entries[1].id,title:'Nave y galería',zone:'Interior',heading:interior.yaw,tilt:interior.pitch,
      points:[{kind:'link',title:'Salir a la plaza',yaw:-54,pitch:-6,to:'plaza',arrival:exterior},
        {kind:'info',title:'Bóveda de madera',yaw:-25,pitch:32,body:'Gira la vista hacia arriba para seguir la curvatura del techo. Detrás de ti está el púlpito.'}]}
  ];
}
const url=path=>path+(path===interior?'?v=interior-3':'?v=film-2');
module.exports={tours,media,describe,atelier,apartment,interior,url,files,park,terrain,photos:photos.map(f=>root+f),route,building:root+'edificio.glb'};
