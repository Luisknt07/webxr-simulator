import {createExperienceIcon} from './ExperienceHeader.js';
import dom from './TourMapDialog.cjs';

const {node,action}=dom;

// Draw a top-down section of the loaded points, in the camera's horizontal
// frame. A tap previews the route. Only a second, explicit action walks it.
export function indoorMap(scene,engine,locate,edit,go){
  const box=node(scene,'section',undefined,'scan-floor');
  box.setAttribute('aria-label','Plano interior');
  box.hidden=true;
  const top=node(box,'div',undefined,'scan-floor-top');
  node(top,'strong','Plano interior');
  const close=action(top,'×',()=>expand(false));
  close.setAttribute('aria-label','Cerrar plano');
  const area=action(box,'',()=>{if(!open)expand(true);},'scan-floor-area');
  area.setAttribute('aria-label','Ampliar plano interior');
  const canvas=node(area,'canvas'),g=canvas.getContext('2d');
  const base=document.createElement('canvas');
  const caption=node(area,'span','Plano');
  if(!edit)caption.prepend(createExperienceIcon(document,'scenes'));
  const row=node(box,'div',undefined,'scan-floor-row');
  const info=node(row,'span');info.setAttribute('role','status');
  const confirm=action(row,'Ir aquí',()=>{
    const e=engine();
    if(!target||plan!==e.plan||e.xr)return;
    const route=e.walking&&plan.route(e.camera.position,target);
    if(e.walking&&!route)return invalid();
    e.interrupt();
    if(route&&chosen)go(e.settings.views.indexOf(chosen));
    else if(route)e.walkRoute(route);
    else locate(target);
    expand(false);
  },'primary');
  let open=false,plan,target,preview,chosen,scale,last='';
  function invalid(text='Sin paso libre. Elige otra zona clara del plano.'){
    target=preview=chosen=null;confirm.hidden=true;info.textContent=text;last='';
  }
  function expand(value){
    const restore=open&&!value&&box.contains(document.activeElement);
    open=value;box.classList.toggle('expanded',open);
    area.setAttribute('aria-label',open?'Marcar destino en el plano':'Ampliar plano interior');
    area.setAttribute('aria-expanded',String(value));
    top.hidden=row.hidden=!open;caption.hidden=open;
    if(open){
      engine().clearMovement();engine().interrupt();
      scene.querySelector('.scan-hint').hidden=true;
    }
    invalid('Toca una zona clara o el número de una vista.');
    draw();
    if(restore)area.focus({preventScroll:true});
  }
  let windowX=0,windowZ=0;
  function set(p){
    plan=p;box.hidden=!p;
    if(!p)return;
    const frame=p.mapArea(engine().settings.views);
    windowX=p.x0+frame.x*p.cell;windowZ=p.z0+frame.z*p.cell;
    scale=Math.min(10,1200/Math.max(frame.width,frame.height));
    base.width=canvas.width=Math.round(scale*frame.width);
    base.height=canvas.height=Math.round(scale*frame.height);
    const c=base.getContext('2d'),colors=['#0c2531','#9ac9c9','#426570','#66949b'];
    for(let z=0;z<frame.height;z++)for(let x=0;x<frame.width;x++){
      c.fillStyle=colors[p.grid[(frame.z+z)*p.width+frame.x+x]];
      c.fillRect(Math.round(x*scale),Math.round(z*scale),Math.ceil(scale),Math.ceil(scale));
    }
    box.style.setProperty('--plan-ratio',frame.width/frame.height);
    expand(open);
  }
  const xx=x=>(x-windowX)*scale/plan.cell,zz=z=>(z-windowZ)*scale/plan.cell;
  const rad=()=>canvas.width/(open?(box.clientWidth<510?35:61):32);
  function marker(x,z,r,fill){
    g.beginPath();g.arc(x,z,r,0,Math.PI*2);g.fillStyle=fill;g.fill();
    g.lineWidth=r*.16;g.strokeStyle='#092831';g.stroke();
  }
  function draw(){
    const e=engine();
    if(!plan||!e||e.xr||box.hidden||!open&&!edit)return;
    const camera=e.camera,p=camera.position,yaw=Math.atan2(-camera.matrixWorld.elements[8],camera.matrixWorld.elements[10]);
    const state=[p.x,p.z,yaw,e.settings.views.length].join('/');
    if(state===last)return;
    if(preview&&Math.hypot(p.x-preview.points[0].x,p.z-preview.points[0].z)>1e-6)invalid('Tu posición cambió. Vuelve a marcar el destino.');
    last=state;
    g.drawImage(base,0,0);
    const r=rad(),x=xx(p.x),z=zz(p.z);
    if(preview){
      g.beginPath();
      for(const point of preview.points)g.lineTo(xx(point.x),zz(point.z));
      g.lineWidth=r*.64;g.strokeStyle='#115962';g.lineCap='round';g.lineJoin='round';g.stroke();
      g.lineWidth=r*.3;g.strokeStyle='#99ffdb';g.stroke();
    }
    if(open)e.settings.views.forEach(({pos},i)=>{
      const a=xx(pos[0]),b=zz(pos[2]);
      marker(a,b,r,'#184655');
      g.textAlign='center';g.textBaseline='middle';g.fillStyle='white';
      g.font='bold '+Math.round(r*1.22)+'px system-ui';g.fillText(i+1,a,b);
    });
    if(target)marker(xx(target.x),zz(target.z),r*.74,'#65ffbd');
    g.save();g.translate(x,z);g.rotate(yaw);
    g.beginPath();g.moveTo(0,-1.42*r);g.lineTo(r,r);g.lineTo(0,r*.62);g.lineTo(-r,r);g.closePath();
    g.fillStyle='#ffd272';g.strokeStyle='#132932';g.lineWidth=r*.23;g.fill();g.stroke();g.restore();
  }
  canvas.onclick=event=>{
    if(!open)return;
    const e=engine(),b=canvas.getBoundingClientRect();
    const x=(event.clientX-b.left)*canvas.width/b.width,z=(event.clientY-b.top)*canvas.height/b.height;
    const near=e.settings.views.find(v=>Math.hypot(xx(v.pos[0])-x,zz(v.pos[2])-z)<rad()*1.25);
    const dest=near?near.pos:[x/scale*plan.cell+windowX,0,z/scale*plan.cell+windowZ];
    select(plan.snap(dest[0],dest[2],.25),near);
  };
  function select(q,near){
    const e=engine(),p=e.camera.position;
    chosen=near;
    if(!q)return invalid();
    if(!e.walking&&!edit)return invalid('Activa Caminar para seguir una ruta.');
    preview=e.walking?plan.route(p,q):null;
    if(e.walking&&!preview)return invalid();
    target=q;
    info.textContent=preview?(near?near.name+' · ':'Ruta · ')+preview.length.toFixed(2)+' m aprox.':'Posición inicial en la planta';
    confirm.textContent=preview?'Ir aquí':'Colocar aquí';confirm.hidden=false;
    last='';draw();
  }
  return {set,draw,reset:()=>{last='';if(open)expand(false);},escape:()=>{if(!open)return false;expand(false);return true;}};
}
