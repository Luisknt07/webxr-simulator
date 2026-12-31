import {egyptProject} from '../../modules/turismo/projects/egipto/catalog.mjs';
import {museumProject} from '../../packages/museography/catalog.mjs';
import {industrialProjects} from '../../modules/logistica-industrial/projects/library.mjs';

// A lobby belongs to its project. A visitor can only select destinations
// from the installed runtime, never arbitrary URLs in a saved catalogue.
export function moduleLibrary(profile, {scenes=[],user,sceneFeatures}, studies=[]) {
  const result=[];
  const group=(id,title,detail,levels)=>{
    if(levels.length)result.push({id,title,detail,levels,image:levels[0].image,src:levels[0].src});
  };
  const lobby={id:'lobby',title:'Lobby',detail:'Nivel inicial',src:'covers/lobby-'+profile.id+'.webp'};
  const levels=[lobby];
  if(profile.id==='artes'||profile.id==='turismo'){
    const root='modules/turismo/assets/clouds/';
    const images={angel:'covers/artes.png',paisaje:'covers/artes-paisaje.png',
      galeria:root+'parque.webp',plaza:root+'visita-exterior.webp',interior:root+'visita-interior.webp'};
    for(const item of profile.activities){
      if(item.feature && sceneFeatures?.[item.feature]===false)continue;
      const src=images[item.id] || (item.tool==='cloud'?root+'tours/'+item.sample+'-1.webp':null);
      levels.push({id:item.id,title:item.title,detail:item.detail,src,activity:item});
    }
  }
  if(profile.id==='salud'){
    for(const activity of profile.activities)levels.push({id:activity.id,title:activity.title,detail:activity.detail,
      src:'modules/salud/assets/'+activity.id+'.webp',activity});
  }
  const projects={
    salud:['clinical','Laboratorio de salud'],
    artes:['atelier','Taller de artes'],turismo:['tour360','Turismo y patrimonio'],
    industria:['operations','Centro de operaciones'],agropecuaria:['farm','Taller agropecuario'],
    alimentos:['food','Control de alimentos'],educacion:['classroom','Aula interactiva']
  };
  const [id,title]=projects[profile.id] || ['main',profile.heading];
  group(id,title,profile.subtitle,levels);
  result[0].template=true;
  if(profile.id==='turismo')result.push(museumProject(sceneFeatures?.tour360!==false),egyptProject());
  if(profile.id==='industria'){
    levels.push({id:'vr-robot-dispatch',title:'Bodega Industrial',detail:'Logística y robótica',tool:'warehouse',image:'vr-robot-dispatch'});
    group('game','Modo juego','CEDI y Smart Factory',[{id:'game',title:'Modo juego',tool:'scenes',src:'covers/industria.webp'}]);
    const rows=user?scenes.filter(s=>s.moduleId===profile.sector && !s.public):studies;
    const available=new Map(rows.map(row=>[row.id,{id:row.id,title:row.title||row.name,
      detail:row.collection||row.category,image:studies.some(s=>s.id===row.id)?row.id:null,
      src:row.thumbnailURL,studio:!!user}]));
    for(const [key,name,detail,ids] of industrialProjects){
      group(key,name,detail,ids.map(key=>available.get(key)).filter(Boolean));
    }
  }
  return result;
}
