import {hallId,lobbyFor,destinations,stationSlots} from '../../../modules/lobbies.js';
import {mountLobbyPortals} from '../../../packages/navigation-ui/LobbyPortals.js';
import {openArtActivity} from '../../../packages/tools/collaboration/src/WorkshopActivity.js';

// A room has a single simulation and permissions boundary. The group portals
// use tools and panoramic overlays that can run without leaving that room.
export function meetingStations(profile,features){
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
    this.requested=requestedLobby(new URL(window.location).searchParams);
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
  dispose(){
    this.portals?.dispose();this.portals=null;
    this.profile=null;
    delete this.studio.ctx.meetingModule;
  }
  tick(){
    const {ctx,editor,workshop:w}=this.studio;
    const profile=this.current();
    if(!profile || editor.loadingProject){
      if(this.portals)this.dispose();return;
    }
    const individual=!this.studio.room && !!editor.document.studio?.lobby;
    const key=[profile.id,editor.projectGeneration,w.sketchEnabled,w.meterEnabled,individual].join('/');
    if(!this.portals || key!==this.key){
      if(this.portals)this.dispose();
      this.key=key;this.profile=profile;
      const features={...ctx.sceneFeatures,sketch:w.sketchEnabled,meter:w.meterEnabled};
      this.slots=individual && profile.id!=='turismo'?stationSlots(profile,features):meetingStations(profile,features);
      this.portals=mountLobbyPortals(ctx,id=>this.visit(id),()=>this.studio.open('rooms'));
      this.portals.set(profile,this.slots);ctx.meetingModule=profile.id;
    }
    this.portals.show(!ctx.workshopToolActive&&!ctx.panoramaTour?.active&&!ctx.studioMenuOpen,true);
  }
  async visit(id){
    const s=this.studio,w=s.workshop,task=this.slots.find(row=>row?.id===id);
    if(!task||this.busy||s.editor.active)return;
    const room=s.room,profile=this.profile;
    this.busy=true;
    try{
      if(!room && !s.editor.document.studio?.lobby){s.open('rooms');return;}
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
        const web=w.items.find(row=>row.kind==='browser');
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
