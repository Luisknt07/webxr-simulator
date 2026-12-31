import * as T from 'three';
import {organs,practice} from './functions/anatomia/catalog.js';
import {displayParts,loadOrgan} from './OrganModel.js';
import {paintStudy} from './StudyPanel.js';
import credits from './assets/credits.json';
import spatial from '../../packages/render-three/src/SpatialPanel.cjs';

// One room-scale instrument for desktop, touch and both XR controllers.
// The back wall stays in world space. Nothing is parented to the headset.
export function createLab(ctx,root,slots,bind,detach){
  const state={credits,track:slots[0].id,index:0};
  const wall=new T.Group(),canvas=document.createElement('canvas');
  wall.name='Laboratorio de salud';wall.position.set(-1.2,1.61,6.54);wall.rotation.y=Math.PI;
  const face=new T.Mesh(new T.PlaneBufferGeometry(1,1),new T.MeshBasicMaterial());
  face.name='Mesa de anatomía';wall.add(face);root.add(wall);bind(face,'health-panel');
  const loaded=[null,null],requests=[null,null];
  let buttons=[],compact,disposed=false,scale;
  const w=()=>compact?720:1600,h=()=>compact?1140:900;
  function draw(){
    if(disposed)return;
    const g=canvas.getContext('2d');
    buttons=paintStudy(g,state,slots,compact);
    face.material.map.needsUpdate=true;
    face.userData.controls=buttons;
    const pair=state.compare!=null;
    loaded.forEach((record,i)=>{
      if(!record)return;
      const m=record.group;
      const visible=!state.showMenu&&!state.status&&(!i||pair);
      const x=compact?360:681,y=compact?337:418;
      const side=pair?(compact?164:173)*(i?-1:1):0;
      const size=(compact?(pair?238:314):(pair?265:443))*state.zoom*(state.mode==='explode'?.81:1);
      // Align the 3D pivot with the printed ring at the study viewpoint.
      const depth=size*scale*(state.mode==='explode'?.70:.51);
      const shift=1-depth/viewDistance();
      m.position.set((x+side-w()/2)*scale*shift,(h()/2-y)*scale*shift,depth);
      m.scale.setScalar(size*scale);m.rotation.set(state.pitch,state.yaw,0,'YXZ');
      displayParts(m,i?-1:state.selected,i?'full':state.mode);
      for(const part of m.children)part.visible=part.visible&&visible;
    });
    wall.updateMatrixWorld(true);
  }
  function resize(){
    const next=!ctx.vrMode&&ctx.camera.aspect<1.05;
    if(next===compact)return false;
    compact=next;
    canvas.width=w();canvas.height=h();
    face.material.map?.dispose();face.material.dispose();
    const map=new T.CanvasTexture(canvas);
    map.encoding=T.sRGBEncoding;map.anisotropy=4;
    face.material=spatial.material(map,{transparent:false,depthWrite:true});
    scale=compact?.00245:.00285;
    face.scale.set(w()*scale,h()*scale,1);
    draw();
    return true;
  }
  function free(i){
    requests[i]?.abort();requests[i]=null;
    const record=loaded[i];loaded[i]=null;
    if(!record)return;
    if(!i)for(const part of record.group.children)detach(part);
    wall.remove(record.group);record.dispose();
  }
  function resetPose(){
    Object.assign(state,{zoom:1,yaw:0,pitch:0,selected:-1,mode:'full',quiz:null,showMenu:null});
  }
  function solo(){free(1);state.compare=null;}
  async function select(index){
    resetPose();state.index=index;
    if(state.compare===index)solo();
    free(0);const req=requests[0]=new AbortController();
    state.status='Cargando '+organs[index].title.toLowerCase()+'…';state.error=false;draw();
    try{
      const record=await loadOrgan(organs[index],req.signal);
      if(req.signal.aborted){record.dispose();return;}
      loaded[0]=record;
      wall.add(record.group);
      for(const part of record.group.children)bind(part,'health-part');
      state.status='';
    }catch(error){
      if(req.signal.aborted)return;
      state.error=true;state.status='No se pudo cargar el modelo';
    }
    draw();
  }
  function open(id){
    if(!slots.some(s=>s.id===id))return;
    const prev=state.track;
    Object.assign(state,{track:id,prep:!!practice[id],step:0,score:0,answer:null});
    solo();resetPose();
    const index=practice[id]?organs.findIndex(o=>o.id===practice[id].organ):prev==='atlas'?state.index:0;
    if(index===state.index&&loaded[0])draw();
    else select(index);
  }
  function action(hit){
    if(hit.object!==face)return hit.object.visible?'mesh-'+hit.object.userData.anatomyPart:null;
    const x=hit.uv.x*w(),y=(1-hit.uv.y)*h();
    return buttons.find(b=>x>=b.x&&x<=b.x+b.w&&y>=b.y&&y<=b.y+b.h)?.id;
  }
  function perform(id){
    if(!id||disposed)return;
    const [key,arg]=id.split('-'),n=Number(arg),parts=organs[state.index].parts;
    const exercise=practice[state.track];
    if(key==='tab'){if(state.track!==arg)open(arg);return;}
    if(key==='retry')return select(state.index);
    if(key==='organ'){
      if(exercise&&!slots.some(slot=>slot.id==='atlas'))return;
      state.track='atlas';state.prep=false;
      return select(n);
    }
    if(key==='begin'&&exercise){state.prep=false;resetPose();}
    if(key==='reveal'&&exercise&&loaded[0]){
      state.selected=parts.findIndex(([name])=>name===exercise.target);state.mode='isolate';
    }
    if(key==='close')state.showMenu=null;
    if(key==='credits'||key==='menu')state.showMenu=key;
    if(key==='part')state.showMenu='parts';
    if(key==='answer'&&exercise&&state.answer==null){
      state.answer=n;if(n===exercise.steps[state.step][3])state.score++;
    }
    if(key==='next'&&exercise){
      state.answer=null;state.step++;
      if(state.step===exercise.steps.length)return open(state.track);
    }
    if(!loaded[0]){draw();return;}
    if(key==='home'){solo();resetPose();}
    if(key==='left'||key==='right')state.yaw+=key==='left'?-.42:.42;
    if(key==='up'||key==='down')state.pitch+=key==='up'?-.35:.35;
    if(key==='in'||key==='out')state.zoom=Math.max(.62,Math.min(1.17,state.zoom+(key==='in'?.1:-.1)));
    if(key==='compare'){
      if(state.compare!=null){solo();resetPose();}
      else{
        state.compare=state.index;
        loaded[1]=loaded[0];loaded[0]=null;
        for(const m of loaded[1].group.children)detach(m);
        return select((state.index+1)%organs.length);
      }
    }
    if(key==='test'){
      solo();resetPose();
      const choices=parts.map((_,i)=>i);
      for(let i=choices.length-1;i>0;i--){
        const j=Math.floor(Math.random()*(i+1));[choices[j],choices[i]]=[choices[i],choices[j]];
      }
      const target=choices[Math.floor(Math.random()*3)];
      state.quiz={choices:choices.slice(0,3),target,reply:null};
      state.mode='isolate';state.selected=target;
    }
    if(key==='cancel')resetPose();
    if(state.quiz){
      if(key==='pick'&&state.quiz.reply==null)state.quiz.reply=n;
    }else{
      if(key==='mesh'||key==='select'){
        state.selected=key==='mesh'&&state.selected===n?-1:n;state.showMenu=null;
        if(state.selected<0)state.mode='full';
      }
      if(key==='nextPart'||key==='prev'){
        state.selected=(parts.length+Math.max(-1,state.selected)+(key==='nextPart'?1:state.selected<0?0:-1))%parts.length;
      }
      if(key==='isolate'||key==='explode'){
        if(key==='isolate'&&state.selected<0)state.selected=0;
        state.mode=state.mode===key?'full':key;
      }
    }
    draw();
  }
  function drag(hit,event){
    const part=action(hit);
    if(!part?.startsWith('mesh-'))return;
    let x=event.clientX,y=event.clientY,motion=0;
    return {move(_,p){
      if(disposed)return;
      const locked=!!document.pointerLockElement;
      const dx=locked?p.movementX:p.clientX-x,dy=locked?p.movementY:p.clientY-y;
      x=p.clientX;y=p.clientY;
      motion+=Math.abs(dx)+Math.abs(dy);
      if(motion<4)return;
      state.yaw+=dx*.012;state.pitch+=dy*.012;
      for(const m of loaded)if(m)m.group.rotation.set(state.pitch,state.yaw,0,'YXZ');
    },end(cancelled){if(!cancelled&&motion<4)perform(part);}};
  }
  function viewDistance(){
    const a=ctx.camera.aspect,tan=Math.tan(ctx.camera.fov*Math.PI/360);
    return ctx.vrMode?3.1:Math.max(2.25,Math.min(5.1,scale*Math.max(w()/(a*.84),h()/(compact?.62:.73))/(2*tan)));
    }
  function viewpoint(){
    resize();
    const position=wall.position.toArray();
    if(compact)position[1]-=.2;
    return {id:'health',position,yaw:Math.PI,distance:viewDistance()};
  }
  resetPose();resize();open(state.track);
  return {get track(){return state.track;},open,action,perform,drag,viewpoint,resize,
    dispose(){
      disposed=true;free(0);free(1);detach(face);
      face.geometry.dispose();face.material.map.dispose();face.material.dispose();root.remove(wall);
    }};
}
