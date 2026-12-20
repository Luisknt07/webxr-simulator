'use strict';
const root='modules/turismo/assets/clouds/';
const photos=['visita-exterior.webp','visita-interior.webp'];
const park=root+'parque.webp',terrain=root+'terreno.webp';
const atelier=root+'atelier.sog';
const apartment=root+'apartamento.laz',interior=root+'apartamento.glb';
const files=['edificio.copc.laz','edificio.glb',...photos,'NOTICE.txt'].map(f=>root+f).concat(park,terrain,apartment,interior,atelier);

// One catalogue for Studio, the welcome screen and the public viewer.
// Keys are stable project references. Paths always come from this closed list.
// Contact points sampled on the three source models, in the same normalized
// Y-up coordinates as the cameras. Order: photo, panorama, video, guide.
const tours=[
  {id:'demo-drone-building',slug:'edificio',name:'Edificio · Dron',title:'Edificio',subtitle:'Exterior con dron',
    path:files[0],surface:root+'edificio.glb',credit:'Vuelo de Matthew Guertin',source:'https://github.com/Matt1Up/drone-building-scans-dataset',
    panorama:'Acceso',cover:1,
    pins:[
      [[-0.0104183,-0.0523434,0.4068118],[-0.0247394,0.0379418,-0.1367899],[0.2867126,-0.0440513,-0.1721622],[-0.1305151,0.0386675,0.1177075]],
      [[-0.0666925,-0.0339475,0.4165753],[0.0084256,0.0338508,0.2689781],[0.0702789,-0.0115476,0.4213124],[-0.0705309,0.025003,0.2699537]],
      [[0.2933417,-0.0396781,0.1477363],[-0.1866184,0.0371119,-0.0738807],[0.2904053,-0.000176,-0.1462476],[-0.0003474,0.0369723,0.1023786]],
      [[0.3191011,-0.0579371,0.0206892],[-0.2059322,0.0365922,0.1922634],[-0.2524856,0.0372164,-0.170201],[0.0959984,0.0363345,0.1747735]],
      [[-0.0226851,-0.0337677,0.4062742],[0.0078306,-0.0092741,0.4062742],[0.0234724,-0.0272902,0.4062742],[-0.0109749,-0.0161625,0.4072618]]
    ],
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
    pins:[
      [[0.3303597,-0.0211429,-0.1263376],[0.4948209,0.0418259,-0.0904744],[0.4603358,-0.0212107,-0.0309646],[0.4677128,0.0157007,-0.1578902]],
      [[0.2001178,-0.0186702,-0.0069645],[0.1405515,0.0288555,-0.0700653],[0.1398399,-0.0171017,-0.1111852],[0.032068,0.0087559,-0.0117985]],
      [[0.0196534,-0.010497,0.15981],[-0.0438525,0.0269259,0.1684744],[-0.0296933,0.0001413,0.1177083],[-0.0120497,0.0140458,0.1854084]],
      [[-0.1529718,-0.002882,-0.110223],[-0.1477165,0.0265339,-0.1987226],[-0.1171739,-0.0072357,-0.1993624],[-0.1588072,0.0145669,-0.144556]],
      [[-0.2057563,0.0036368,-0.0621045],[-0.0501394,0.0400296,-0.0209327],[-0.1587367,0.0038072,-0.008337],[-0.0624903,0.0214299,-0.0707425]],
      [[-0.3897321,-0.0029922,-0.0870666],[-0.4997073,0.0296774,-0.0927531],[-0.3895726,0.0066947,-0.1354994],[-0.3919745,0.0163061,-0.1002842]]
    ],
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
    pins:[
      [[0.0603856,-0.1021881,0.0734816],[0.0141654,-0.0776993,0.0626831],[0.0225322,-0.0913867,0.0863899],[0.0568623,-0.0832591,0.0880143]],
      [[0.0221554,-0.0994725,-0.0225294],[0.0527797,-0.0870611,-0.018369],[0.0667779,-0.0988333,-0.003371],[0.0399809,-0.086826,-0.0271409]],
      [[0.067618,-0.0987421,0.0428552],[0.1033267,-0.0716899,0.0849761],[0.0570951,-0.0925837,0.085453],[0.0954785,-0.0816709,0.0562745]],
      [[0.0905042,-0.0960671,0.0074414],[0.1058485,-0.0714606,0.035199],[0.1014353,-0.0908882,0.0523093],[0.1044006,-0.0801371,0.0185275]],
      [[0.0737087,-0.0967439,0.0737851],[0.060267,-0.0819605,0.0893544],[0.0486408,-0.0925634,0.0805961],[0.0766755,-0.0881797,0.0876325]],
      [[-0.0290056,-0.1009861,0.0295988],[-0.0248421,-0.0741731,-0.0085035],[-0.0137708,-0.0966345,-0.0255612],[-0.0949192,-0.0828245,-0.0192888]],
      [[-0.0929255,-0.1055178,0.0619153],[-0.1044865,-0.0661841,0.0104565],[-0.0967756,-0.0976816,-0.0153222],[-0.1035373,-0.0784457,0.0434676]]
    ],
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
      ].map((card,n)=>({...card,pin:t.pins[i][n].slice()}))};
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
