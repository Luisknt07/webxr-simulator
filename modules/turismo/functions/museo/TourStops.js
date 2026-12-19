import tour from '../../../../packages/project-model/shared/panorama-tour.cjs';

// Point yaw and pitch are relative to the original panorama, not geographic north.
// A branch is a destination, not a step relative to the order in the list.
const link=(i,yaw,pitch,turn=0)=>({kind:'link',to:tour.gallery[i].id,yaw,pitch,turn});
const card=(kind,yaw,pitch,title,body,extra)=>({kind,yaw,pitch,title,body,...extra});
const map=(place,yaw,pitch)=>card('web',yaw,pitch,'Ver en el mapa','Busca '+place+' en OpenStreetMap.',{
  url:'https://www.openstreetmap.org/search?query='+encodeURIComponent(place)
});
const exhibits=[
  ['Museo · Galería',17,-4,[
    link(1,25,-10,25),link(5,-24,-11,-50),link(3,39,-16,60),
    card('info',3,-6,'Vitrinas iluminadas','Acércate con el zoom a los detalles de las vitrinas. Las flechas llevan a otras fotografías de la colección.'),
    card('label',29,21,'Galería superior'),
    card('audio',15,8,'Bienvenida al museo','Estás en una galería de dos plantas. Frente a ti hay una fila de vitrinas iluminadas. Mira hacia arriba para seguir la pasarela. Elige una flecha para descubrir otro paisaje.'),
    card('image',-38,7,'Sala de experiencias','En la Sala principal puedes recorrer la exposición a pie o iniciar una visita guiada por sus espacios.',{poster:'projects/smarttwin/previews/original-hall.png'})
  ]],
  ['Arquitectura',2,-6,[
    link(2,11,-22),link(0,-29,-18,-95),
    card('audio',-9,-7,'Un camino en el aire','Sigue con la vista la curva de la pasarela. Los peldaños dibujan una línea sobre el paisaje. Gira para ver cómo la estructura cambia de dirección.'),
    card('label',34,-4,'Pasarela de acero'),map('Tiger & Turtle Duisburg',8,8)
  ]],
  ['Paisaje',-5,-5,[
    link(3,-15,-21,-22),link(1,28,-17,82),link(4,-43,-10,-50),
    card('audio',5,3,'Luz entre los árboles','En este claro la hierba se ilumina entre las sombras. Gira lentamente para encontrar el camino entre los árboles.'),
    card('label',-13,10,'Borde del bosque')
  ]],
  ['Senderismo',22,-5,[
    link(4,32,-10,8),link(2,1,-27,-77),
    card('label',35,8,'Escalinata'),
    card('audio',11,1,'Por el sendero','Busca los peldaños de madera a tu derecha. Observa cómo se van perdiendo entre las ramas a medida que el sendero asciende.'),
    map('Dellwiger Bach Dortmund',-24,6)
  ]],
  ['Alta montaña',2,-6,[
    link(5,9,-18),link(3,-30,-21,-55),
    card('audio',-8,-5,'En la cumbre','La cresta cubierta de nieve conduce la mirada hacia las cumbres del horizonte. Gira a ambos lados para distinguir las distintas capas de montañas.'),
    card('label',26,1,'Cordillera'),map('Zapporthorn',-22,9)
  ]],
  ['Patrimonio',3,-5,[
    link(0,7,-18),link(4,-32,-18,-65),link(3,40,-17,68),
    card('audio',-10,1,'Entre columnas','Mira la luz que entra entre las columnas de piedra. Al girar, sigue la línea de sus bases para imaginar la planta del edificio.'),
    card('label',28,6,'Columnata'),map('Paulinzella',11,9)
  ]]
];
// Published geographic references, not surveyed camera poses. See the tour guide.
const references=[null,[51.375728,6.738069],[44.516036,-92.946520],[51.5136,7.3306],
  [46.479630,9.112780],[50.703115,11.104853]];
export const museumTour=tour.gallery.map((s,i)=>{
  const [zone,heading,tilt,points]=exhibits[i];
  const ref=references[i];
  return {...s,zone,heading,tilt,points,geo:ref?{lat:ref[0],lng:ref[1]}:null,reference:!!ref};
});

// The same pins work in a live building. Project the actual eye-to-floor
// direction to each adjacent stop so the ring lands at the arrival position.
const hall=[
  ['Entrada',-.2,4.65,3,[1,2,3],[
    card('audio',6,9,'Desde la entrada','En el centro verás las esferas de los panoramas. A la izquierda está el taller y a la derecha, el espacio dedicado a las obras de arte. Elige por dónde empezar.'),
    card('image',-17,-8,'La exposición','Una segunda vista de la Sala principal.',{poster:'projects/smarttwin/previews/original-hall.png'})
  ]],
  ['Galería central',-.2,1.05,0,[2,3,4,0],[
    card('info',-11,-2,'Esferas panorámicas','Cada esfera abre una fotografía de 360°. Sal de la visita interior y selecciona una para explorar la colección turística.'),
    card('audio',8,14,'El centro de la sala','Desde aquí puedes entrar al taller, acercarte al xilófono o recorrer la galería de arte. Las flechas están situadas en el suelo de cada destino.')
  ]],
  ['Taller',-1.84,-4.95,-73,[1,0,4],[
    card('label',-82,-6,'Pizarra y mesa'),
    card('audio',-67,6,'Taller de diseño','Sobre la mesa encontrarás el metro y los materiales de dibujo. Vuelve al modo libre para usarlos en la pizarra y sobre los objetos de la mesa.')
  ]],
  ['Galería de arte',3.8,1.5,51,[1,4,0],[
    card('audio',51,2,'Frente a las obras','Observa la obra dividida en paneles. Amplía para ver la relación entre las figuras y el paisaje del fondo.'),
    card('label',40,8,'Colección de pintura'),
    card('web',66,-6,'Explorar arte','Consulta otras obras y colecciones en Wikimedia Commons.',{url:'https://commons.wikimedia.org/wiki/Category:Paintings'})
  ]],
  ['Instrumentos',.35,-2.38,90,[1,3,2],[
    card('audio',89,-16,'Xilófono','Sigue con la vista la longitud de las láminas de colores. En el modo libre puedes tomar una baqueta y tocar el instrumento.'),
    card('label',103,-27,'Láminas de colores')
  ]]
];
const indoorSound=[
  {source:'inherit'},
  {source:'ventilation',volume:.08},
  {source:'ventilation',volume:.13,origin:{yaw:-72,pitch:8}},
  {source:'chopin',volume:.16,origin:{yaw:51,pitch:2}},
  {source:'birds',volume:.14,origin:{yaw:90,pitch:16}}
];
export const indoorTour=hall.map(([title,x,z,heading,neighbors,items],i)=>({
  id:'s'+i,title,x,z,heading,tilt:-10,zone:'Planta baja',ambience:indoorSound[i],
  points:[...neighbors.map(j=>{
    const dx=hall[j][1]-x,dz=hall[j][2]-z;
    const yaw=Math.atan2(dx,-dz)*180/Math.PI;
    return {kind:'link',to:'s'+j,yaw,pitch:-Math.atan2(1.65,Math.hypot(dx,dz))*180/Math.PI};
  }),...items]
}));
