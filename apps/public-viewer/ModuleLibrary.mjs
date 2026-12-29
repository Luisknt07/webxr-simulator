import {industrialProjects} from '../../modules/logistica-industrial/projects/library.mjs';

const validId = /^[a-z][a-z0-9-]{0,79}$/;

// Projects own navigation. A level always belongs to a project and can
// only run via an activity, an authorised Studio scene or a bundled study.
export function moduleLibrary(profile, {scenes=[],user,sceneFeatures}, studies=[]) {
  const result=[{id:'lobby',title:'Lobby de '+profile.heading,detail:'Proyecto de referencia',src:'covers/lobby-'+profile.id+'.webp'}];
  const group=(id,title,detail,levels)=>{
    if(levels.length)result.push({id,title,detail,levels,image:levels[0].image,src:levels[0].src});
  };
  const available=new Map();
  const rows=user?scenes.filter(s=>s.moduleId===profile.sector && !s.public):profile.id==='industria'?studies:[];
  for(const row of rows){
    if(!validId.test(row.id) || ['original-hall','vr-robot-dispatch'].includes(row.id))continue;
    const bundled=studies.some(s=>s.id===row.id);
    available.set(row.id,{id:row.id,title:row.title||row.name,detail:row.collection||row.category,
      image:bundled?row.id:null,src:bundled?null:row.thumbnailURL,studio:!!user});
  }
  if(profile.id==='industria'){
    result.push({id:'vr-robot-dispatch',title:'Bodega',detail:'Logística y robótica',image:'vr-robot-dispatch'},
      {id:'game',title:'Modo juego',detail:'CEDI y Smart Factory',src:'covers/industria.webp'});
    for(const [id,title,detail,ids] of industrialProjects){
      group(id,title,detail,ids.map(key=>available.get(key)).filter(Boolean));
      ids.forEach(key=>available.delete(key));
    }
  }
  if(profile.id==='artes'||profile.id==='turismo'){
    const root='modules/turismo/assets/clouds/';
    const images={angel:'covers/artes.png',paisaje:'covers/artes-paisaje.png',
      galeria:root+'parque.webp',plaza:root+'visita-exterior.webp',interior:root+'visita-interior.webp'};
    const levels=[];
    for(const item of profile.activities){
      if(item.feature && sceneFeatures?.[item.feature]===false)continue;
      const src=images[item.id] || (item.tool==='cloud'?root+'tours/'+item.sample+'-1.webp':null);
      levels.push({id:item.id,title:item.title,detail:item.detail,src,activity:item});
      if(item.id==='angel')available.delete('original-photogrammetry');
      if(item.id==='galeria')available.delete('original-panoramastereo');
    }
    if(profile.id==='artes'){
      group('atelier','Taller de artes','Dibujo, pintura y escultura',levels);
    }else{
      group('tour360','Recorridos 360°','Plaza, museo y panoramas',levels.filter(row=>row.activity.tool!=='cloud'));
      group('tour-cloud','Visitas virtuales','Rutas guiadas',levels.filter(row=>row.activity.tool==='cloud'));
    }
  }
  // Studio can add authorised levels which are absent from the public edition.
  group('studio-levels','Escenarios de '+profile.heading,'Studio',[...available.values()]);
  return result;
}
