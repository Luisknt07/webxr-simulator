// Curated public viewers. Only the stable level IDs enter the editable catalogue.
// The host delivers each tour and its attribution. No model files are mirrored.
// src records the public thumbnail's provenance. Serve a local preview for
// WebGL, where a cross-origin image cannot always be uploaded as a texture.
export const source='https://generacionestudiantil.com/2026/11/25/egipto-ofrece-recorridos-gratuitos-para-conocer-sus-antiguas-tumbas-sin-salir-de-casa/';
export const cover='modules/turismo/projects/egipto/portada.jpg';
const guided='https://mused.com/es/guided/';
const thumbnail='https://my.matterport.com/api/v2/player/models/';

function tour(id,title,detail,guide,model,mpembed=false){
  const url=mpembed?'https://mpembed.com/show/?m='+model+'&mpu=497':'https://my.matterport.com/show/?m='+model;
  return {id:'egipto-'+id,title,detail,guide,url,src:thumbnail+model+'/thumb/',
    provider:mpembed?'MPEmbed · Egyverse':'Matterport',embed:mpembed?url:url+'&lang=es'};
}
function giza(id,title,guide,slug,src){
  const url=guided+slug+'/';
  return {id:'egipto-'+id,title,detail:'Guiza · Visita guiada en español',guide,src,url,embed:url,provider:'Digital Giza · Mused'};
}

export const visits=Object.freeze([
  giza('piramide','Gran Pirámide de Guiza','Sigue la visita en español. Observa cómo cambia la altura del techo al pasar del corredor a la Gran Galería.',
    '274/adentrese-en-la-gran-piramide-de-guiza-en-3d','https://iiif.mused.com/khufu_19.jpeg/full/500,/0/default.jpg'),
  giza('meresanj','Tumba de la reina Meresanj III','Busca las esculturas talladas en la roca. Compara el tamaño de las figuras y observa cómo están agrupadas.',
    '271/tumba-de-la-reina-meresankh-iii-g-7530-7540','https://iiif.mused.com/meresankh_tomb_photo.jpeg/full/500,/0/default.jpg'),
  tour('tutankamon','Máscara de Tutankamón','Sala de Tutankamón','Acércate a la vitrina y busca los detalles azules y dorados del tocado. Cambia el ángulo para ver el perfil.','85n8j312Ur4'),
  tour('menna','Tumba de Menna','Necrópolis tebana · TT69','Busca en las paredes las escenas de trabajo en el campo. Identifica una herramienta y trata de explicar su uso.','vLYoS66CWpk'),
  tour('wahty','Tumba de Wahty','Saqqara · Relieves','Recorre los muros y compara las figuras pintadas con las que sobresalen de la pared.','BsXpwTSYSyN'),
  tour('mehu','Tumba de Mehu','Saqqara · Pintura funeraria','Sigue una franja de relieves de una esquina a otra. Observa los colores que todavía conserva.','xmDbt2rfa82'),
  tour('hermanos','Tumba de Niankh-khnum y Khnumhotep','Saqqara · Tumba de los hermanos','Localiza a los dos protagonistas y compara sus posturas y gestos en distintas escenas.','PKxweZaPG3P'),
  tour('abu-simbel','Templo de Abu Simbel','Nubia · Arquitectura monumental','Recorre el eje del templo desde la entrada. Observa cómo cambian la luz y la escala de las figuras.','sgMWWDvdKsV',true),
  tour('abu-serga','Iglesia de Abu Serga','El Cairo · Patrimonio copto','Compara los arcos y columnas a ambos lados de la nave. Busca un detalle que se repita.','PfNu1RDRbZf'),
  tour('copto','Museo de Arte Copto','El Cairo · Colección copta','Elige una pieza tallada. Acércate a ella y busca un motivo parecido en otra sala.','yMMHWqMJZbY',true),
  tour('muhammad-ali','Mezquita de Muhammad Ali','El Cairo · Mezquita de Alabastro','Mira hacia las cúpulas y sigue visualmente los arcos hasta sus apoyos.','CqL3QB3dh7N',true),
  tour('alfath','Mezquita de Al Fath','Arquitectura religiosa','Gira la vista hacia el techo e identifica un patrón geométrico que se repita en la decoración.','qhjXLPRDvRw',true),
  tour('gayer-anderson','Museo Gayer-Anderson','El Cairo · Casa museo','Recorre las habitaciones y compara las celosías, la iluminación y los objetos de uso cotidiano.','LCyv1zFUxiq',true)
].map(item=>Object.freeze({...item,tool:'egypt',preview:'modules/turismo/projects/egipto/visitas/'+item.id.slice(7)+'.jpg'})));

export function egyptProject(){
  return {id:'egipto',title:'Egipto monumental',detail:'Pirámides, tumbas, templos y museos',src:cover,template:false,
    levels:[{id:'lobby',title:'Recepción de Egipto',detail:'Sala de encuentro y acceso a las visitas',src:cover},
      ...visits.map(activity=>({id:activity.id,title:activity.title,detail:activity.detail,src:activity.preview,activity}))]};
}

// Keep the order chosen by the administrator. Never use an URL from a saved level.
export function accessibleVisits(project,allowed){
  return (project?.levels||[]).filter(l=>allowed(l.id)).map(l=>visits.find(v=>v.id===l.id)).filter(Boolean);
}

export function egyptHall(items){
  // The lectern and models are shortcuts. Each authorised visit has one
  // photograph on either the monuments wall or the art wall.
  const featured=['egipto-piramide','egipto-menna','egipto-abu-simbel'];
  const ordered=[...new Set([...featured.map(id=>items.find(v=>v.id===id)).filter(Boolean),...items])];
  const slots=Array.from({length:3},(_,i)=>ordered[i]);
  const monuments=new Set([...featured,'egipto-meresanj','egipto-wahty','egipto-mehu','egipto-hermanos']);
  const rear=items.filter(v=>monuments.has(v.id));
  const side=items.filter(v=>!monuments.has(v.id));
  const profile={id:'egipto',heading:'Egipto monumental',subtitle:'Del valle del Nilo a las salas de El Cairo',
    accent:'#ffc36b',mural:cover,stations:slots.map(s=>s?.id),guide:{},
    // A larger 16:9 screen fits the former portal bay. Keep the board's
    // calibrated bench on its left, clear of the presentation screen.
    studioWall:{
      web:{position:[-1.37,1.99,-7.01],width:4.18},
      board:{position:[-3.995,1.65,-5.62],width:2.64}
    },
    gallery:{rear,side,order:items.map(v=>v.id),wideRear:true,
      rearTitle:'Monumentos y tumbas',sideTitle:'Arte y arquitectura'},
    models:[slots[0],slots[2],slots[1]],
    welcome:!items.length?'Abre Visitas para consultar las misiones y los accesos.':
      'Pulsa una foto o una maqueta para entrar.'+(rear.length?' Busca los monumentos detrás de ti.':'')+(side.length?' A la derecha encontrarás arte y arquitectura.':'')};
  return {profile,slots};
}
