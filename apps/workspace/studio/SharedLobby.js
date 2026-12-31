import gallery from '../../../packages/project-model/shared/original-gallery.cjs';
import {groupRooms} from '../../../packages/museography/catalog.mjs';
import {museumVisit} from '../../../packages/museography/MuseumVisit.js';
import {hallId,lobbyFor,destinations,stationSlots,projectSlots} from '../../../modules/lobbies.js';
import {originalGuide} from '../../../packages/navigation-ui/StationCards.js';
import {arrivalGuide} from '../../../packages/navigation-ui/FloatingGuide.js';
import {mountLobbyPortals} from '../../../packages/navigation-ui/LobbyPortals.js';
import {openArtActivity} from '../../../packages/tools/collaboration/src/WorkshopActivity.js';

// A room has a single simulation and permissions boundary. The group portals
// use tools and panoramic overlays that can run without leaving that room.
export function meetingStations(profile,features){
  if(profile.id==='salud')return stationSlots(profile,features);
  if(profile.id==='turismo')return [
    {id:'museum',title:'Museo',panorama:4},
    {id:'tower',title:'Tiger & Turtle',panorama:5},
    {id:'lake',title:'Lago Byllesby',panorama:6}
  ];
  const entries=destinations(profile,features);
  return (profile.id==='artes'?['retrato','board','paisaje']:['board','medicion','web'])
    .map(key=>entries.find(a=>a.id===key));
}

export function requestedLobby(params){
  if(params.get('room')||params.get('scene')!==hallId||params.get('practice'))return;
  return lobbyFor(params.get('lobby'));
}

export default class SharedLobby {
  constructor(studio){
    this.studio=studio;
    const params=new URL(window.location).searchParams;
    this.requested=requestedLobby(params);
    this.requestMuseum=this.requested?.id==='turismo' && params.get('museum')==='1';
  }
  current(){
    const {editor,ctx,room}=this.studio;
    const installed=this.studio.client?.capabilities?.modules;
    const template=editor.document?.studio?.lobby;
    const copy=template && lobbyFor(template,ctx.sceneFeatures);
    const own=copy && copy.sector===editor.currentProject?.moduleId ? copy : null;
    if(installed && !installed.some(row=>row.lobby===(room?this.joined:own?.id||this.requested?.id)))return;
    if(editor.active || editor.roomId!=='hall' || editor.transientPractice)return;
    // An invitation always wins over a previous selection on this device.
    if(room)return lobbyFor(this.joined,ctx.sceneFeatures);
    if(own)return own;
    if(!this.requested)return;
    const p=editor.currentProject;
    return p && (p.catalogOriginal?.sceneId===hallId||p.id==='public-'+hallId||
      p.access?.sourceProjectId==='public-'+hallId) ? lobbyFor(this.requested.id,ctx.sceneFeatures):undefined;
  }
  connect(room){
    this.joined=room.roomId==='hall' && !room.state?.practice?lobbyFor(room.state?.lobby)?.id:null;
    this.requested=null;
    this.requestMuseum=false;
    this.guided=room.state?.museum;
    if(!this.joined)return;
    const {ctx,client}=this.studio;
    if(ctx.vrMode)return;
    // Fan out arrivals in the open space in front of the stations.
    const slot=Math.max(0,room.participants?.findIndex(p=>p.id===client.user?.id)??0);
    const x=.24+([0,-1,1,-2,2][slot%5]);
    ctx.cameraRig.position.x=x;ctx.cameraRig.position.z=4.38+Math.floor(slot/5)%3*.75;
    ctx.cameraRig.quaternion.set(0,0,0,1);
    ctx.camera.rotation.set(-.054,Math.atan2(x-.9,ctx.cameraRig.position.z+1),0,'YXZ');
    ctx.resetCollisionPose?.();
  }
  follow(tour){
    if(!tour||this.studio.room?.role==='host')return;
    this.guided=tour;
    if(!this.museum)return;
    if(this.museum.id!==tour.id && this.studio.ctx.panoramaTour?.active)this.studio.ctx.projectPanoramas?.close();
    this.museum.set(tour.id,tour.era);
  }
  dispose(){
    this.restoreSubtitle?.();this.restoreSubtitle=null;
    this.museum?.dispose();this.museum=null;
    this.arrival?.dispose();this.arrival=null;
    this.portals?.dispose();this.portals=null;
    this.profile=null;
    this.linkRequest=null;
    delete this.studio.ctx.meetingModule;
  }
  tick(){
    const {ctx,editor,workshop:w}=this.studio;
    const profile=this.current();
    if(!profile || editor.loadingProject){
      if(this.portals)this.dispose();
      const project=editor.currentProject;
      const key=project && !editor.active && !editor.initializing && !editor.loadingProject &&
        !editor.transientPractice && !editor.practiceController && !ctx.panoramaTour?.active &&
        [project.id,editor.projectGeneration,editor.roomId].join('/');
      if(this.arrival && this.arrivalKey!==key)this.dispose();
      if(!key)return;
      const original=editor.roomId==='hall' && (project.catalogOriginal?.sceneId===hallId || project.id==='public-'+hallId);
      if(!this.arrival && original && ctx.editorRoots?.hall){
        this.arrival=originalGuide(ctx,ctx.editorRoots.hall,()=>this.studio.open('rooms'));
        this.arrivalKey=key;
      }
      if(!this.arrival){
        const level=editor.getSceneEntries().find(item=>item.id===editor.roomId);
        const text=editor.demoWarehouse?.missionTablet?.guideInstruction || project.description ||
          (editor.roomId==='photogrammetry' && editor.document.studio?.lobby==='artes' ?
            lobbyFor('artes').guide.angel : 'Explora este nivel y selecciona los objetos para interactuar. Consulta Controles para moverte o Taller para añadir anotaciones.');
        this.arrival=arrivalGuide(ctx,ctx.scene,level?.name||project.name,text);
        this.arrivalKey=key;
      }
      this.arrival.update(!ctx.studioMenuOpen&&!ctx.drivingVehicle&&!w.gesture);
      return;
    }
    if(this.arrival)this.dispose();
    const individual=!this.studio.room && !!editor.document.studio?.lobby;
    const room=this.studio.room;
    const guided=profile.id==='turismo' && (room?!!this.guided:this.requestMuseum);
    const key=[profile.id,editor.projectGeneration,w.sketchEnabled,w.meterEnabled,individual,guided,room?.id,room?.role].join('/');
    if(!this.portals || key!==this.key){
      if(this.portals)this.dispose();
      this.key=key;this.profile=profile;
      const subtitle=this.studio.header?.querySelector('.studio-brand small');
      if(subtitle){
        const original=subtitle.textContent;
        subtitle.textContent=profile.title;
        this.restoreSubtitle=()=>{subtitle.textContent=original;};
      }
      const features={...ctx.sceneFeatures,sketch:w.sketchEnabled,meter:w.meterEnabled};
      this.slots=individual && profile.id!=='turismo'?stationSlots(profile,features):meetingStations(profile,features);
      // Only align the stock fixtures. Author edits to a screen's transform
      // or size survive entering, previewing and leaving a shared lobby.
      const defaults=gallery.workshopStations();
      this.portals=mountLobbyPortals(ctx,id=>this.visit(id),()=>this.studio.open('rooms'),false,wall=>{
        w.lobbyMounts=wall?new Map(defaults.filter(s=>wall[s.id]).map(s=>[
          s.objectId,{...wall[s.id],original:s}
        ])):null;
      });
      ctx.meetingModule=profile.id;
      const capabilities=this.studio.client?.capabilities;
      const rooms=guided ? groupRooms(capabilities?.projectLibraries?.turismo,ctx.sceneFeatures?.tour360!==false) : [];
      if(rooms.some(stop=>stop.id==='lobby')){
        const start=room?this.guided?.id:'lobby';
        this.museum=museumVisit(ctx,{rooms,portals:this.portals,user:this.studio.client?.user?.id,
          start,era:room?this.guided?.era:1,host:!room||room.role==='host',
          move:id=>this.visit(id),meet:()=>this.studio.open('rooms'),notify:text=>this.studio.message(text),
          openPanorama:()=>{
            if(!ctx.projectPanoramas?.openPortal(4))this.studio.message('La panorámica aún no está disponible.');
          }});
      }else this.portals.set(profile,this.slots);
      const links=individual && editor.document.studio.lobbyLinks;
      if(links&&!this.museum){
        const original=this.slots;
        const apply=projects=>{
          this.slots=projectSlots(original,links,projects,profile.sector,editor.currentProject.id);
          this.portals.set(profile,this.slots);
        };
        // A private target may not be shared with the viewer of the lobby.
        // Do not expose its title or launch an unrelated default station.
        apply([]);
        const check=this.linkRequest=editor.projectClient.listProjects();
        check.then(projects=>{
          if(this.linkRequest===check && this.current()===profile && !this.studio.room)apply(projects);
        }).catch(()=>{if(this.linkRequest===check)this.studio.message('No se pudieron consultar los proyectos enlazados.');});
      }
    }
    this.portals.show(!ctx.panoramaTour?.active,true);
    this.museum?.show(!ctx.panoramaTour?.active);
  }
  async visit(id){
    if(this.museum){
      if(this.studio.room && this.studio.room.role!=='host')return this.studio.message('El anfitrión dirige la visita.');
      this.museum.set(id);return;
    }
    const s=this.studio,w=s.workshop,task=this.slots.find(row=>row?.id===id) || (this.profile?.id==='salud'&&this.profile.activities.find(row=>row.id===id));
    if(!task||this.busy||s.editor.active)return;
    const room=s.room,profile=this.profile;
    this.busy=true;
    try{
      this.portals?.wing?.close();
      if(task.tool==='clinical'&&this.portals?.wing){
        this.portals.wing.open(id);this.portals.wing.place();return;
      }
      if(task.tool==='health'&&this.portals?.lab){
        const c=s.ctx,lab=this.portals.lab;
        lab.open(id);
        const {position:[x,y,z],distance}=lab.viewpoint();
        if(!c.vrMode){
          c.cameraRig.position.set(x,0,z-distance);
          c.camera.rotation.set(Math.atan2(y-1.65,distance),Math.PI,0,'YXZ');
          c.resetCollisionPose?.();
        }else s.message('Actividad lista en el laboratorio de la pared posterior.');
        return;
      }
      if(!room && !s.editor.document.studio?.lobby && !['board','measure','web'].includes(task.tool)){s.open('rooms');return;}
      if(!room && task.tool==='project'){
        if(!task.projectId)return s.message('Este proyecto no está disponible para tu cuenta.');
        if(s.editor.dirty)return s.message('Guarda los cambios antes de abrir otro proyecto.');
        const projects=await s.editor.projectClient.listProjects();
        if(s.room || s.editor.active || this.profile!==profile || !this.slots.includes(task))return;
        if(!projects.some(p=>p.id===task.projectId && p.moduleId===profile.sector && !p.hidden && !p.catalogOriginal))
          return s.message('El proyecto ya no está disponible.');
        window.location.assign('/play?project='+encodeURIComponent(task.projectId));
        return;
      }
      if(!room && task.tool==='warehouse'){
        if(s.editor.dirty)return s.message('Guarda el proyecto antes de entrar en la bodega.');
        window.location.assign('/play?scene='+encodeURIComponent(task.scene));
        return;
      }
      if(!room && task.tool==='surface'){
        if(!await s.editor.hooks.gotoRoom({room:2,destination:'original'}))return;
        await openArtActivity(w,task,()=>!s.room && s.editor.roomId==='photogrammetry');
        return;
      }
      if(task.panorama){
        if(!s.ctx.projectPanoramas?.openPortal(task.panorama))s.message('La visita panorámica aún no está disponible.');
        return;
      }
      if(task.tool==='web'){
        const web=w.items.find(row=>row.kind==='browser'&&row.type!=='presentation');
        if(web)await w.stationAction('browser',web.id);else s.open('workshop');
        return;
      }
      if(!w.editable){s.message('Puedes observar la actividad del grupo. Para editar, entra como participante.');return;}
      if(task.tool==='measure')w.setMode('distance');
      else if(task.tool==='board'){
        const board=w.items.find(row=>row.kind==='board'&&!row.canvasFormat);
        if(board)w.stationAction('draw',board.id);else s.open('workshop');
      }else await openArtActivity(w,task,()=>s.room?.id===room?.id&&this.profile===profile);
    }catch(error){s.message(error.message);}
    finally{this.busy=false;}
  }
}
