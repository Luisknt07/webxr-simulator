'use strict';
const root='modules/turismo/assets/clouds/';
const photos=['visita-exterior.webp','visita-interior.webp'];
const park=root+'parque.webp',terrain=root+'terreno.webp';
const atelier=root+'atelier.sog';
const apartment=root+'apartamento.laz',interior=root+'apartamento.glb';
const files=['edificio.copc.laz','edificio.glb',...photos,'NOTICE.txt'].map(f=>root+f).concat(park,terrain,apartment,interior,atelier);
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
module.exports={atelier,apartment,interior,url,files,park,terrain,photos:photos.map(f=>root+f),route,building:root+'edificio.glb'};
