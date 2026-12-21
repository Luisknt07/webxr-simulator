import {blendPose,overviewPose,stationPose,turnPair,screenPoint,surveyFrame,track} from '../../packages/scene-capture/SceneWalk.mjs';

const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const toTransform=p=>({offset:p.eye,scale:p.scale,basis:[p.view.slice(0,3),p.view.slice(3,6),p.view.slice(6)]});
function element(parent,tag,text){
  const e=document.createElement(tag);parent.append(e);
  if(text)e.textContent=text;
  return e;
}
function svg(parent,name,props={}){
  const el=document.createElementNS('http://www.w3.org/2000/svg',name);
  for(const [attr,v] of Object.entries(props))el.setAttribute(attr,v);
  parent.append(el);return el;
}
function button(parent,name,label,action){
  const e=element(parent,'button',label);
  e.type='button';e.name=name;e.onclick=action;return e;
}
const line=(points,breaks)=>points.map((p,i)=>p?
  (points[i-1]&&!breaks.has(i)?'L':'M')+p[0].toFixed(1)+' '+p[1].toFixed(1):'').join('');

// Both the textured scan and a saved point scene use the same camera path,
// input handling and projection. Only the current registered group is visible.
export function scanWalk({stage,canvas,stations,map,render,change,initial=0,overview=true,slider,restore}){
  const end=stations.length-1,route=track(stations);
  const frame=surveyFrame(stations,map.positions,map.size??map.count);
  const layer=element(stage,'div');layer.className='scan-walk';
  const drawing=svg(layer,'svg',{'aria-hidden':true,class:'walk-lines'});
  const path=svg(drawing,'path'),leaders=svg(drawing,'path',{class:'leaders'});
  const pins=route.stops.map(i=>{
    const pin=button(layer,'scan-stop',String(stations[i].index+1),()=>go(i));
    pin.className='walk-pin';pin.dataset.station=i;
    pin.setAttribute('aria-label','Ir a la parada '+(stations[i].index+1));return pin;
  });
  const switcher=button(layer,'scan-enter','',()=>overview?go(Math.round(t)):outside());
  const toggle=button(layer,'scan-path','Ruta',()=>{visible=!visible;request();});
  const note=element(layer,'span');note.className='walk-note';note.hidden=true;
  const mini=button(layer,'scan-map','',e=>{
    if(!e.detail){go(Math.round(t));return;}
    const r=mapSvg.getBoundingClientRect();
    const target=[(e.clientX-r.left)*120/r.width,(e.clientY-r.top)*120/r.height];
    const pin=route.stops.reduce((a,i)=>dist(plan[i],target)<dist(plan[a],target)?i:a);
    // With 160 cameras a hidden sample can be less than a pixel from a dot.
    // Honour the visible marker first, then allow selection along the line.
    go(dist(plan[pin],target)<9?pin:plan.reduce((a,p,i)=>dist(p,target)<dist(plan[a],target)?i:a,0));
  });
  mini.setAttribute('aria-label','Mapa del recorrido. Toca un punto para ir a esa posición.');
  const mapSvg=svg(mini,'svg',{viewBox:'0 0 120 120','aria-hidden':true});
  const locate=p=>frame.locate(p).map(v=>14+92*v);
  const plan=stations.map(c=>locate(c.transform.offset));
  svg(mapSvg,'path',{d:line(plan,route.breaks)});
  for(const i of route.stops)svg(mapSvg,'circle',{cx:plan[i][0],cy:plan[i][1],r:3});
  const user=svg(mapSvg,'g');
  svg(user,'path',{d:'M0 0L-12 -21Q0 -28 12 -21Z',class:'walk-cone'});
  svg(user,'circle',{r:5,class:'walk-here'});
  const range=slider||element(layer,'input');
  if(!slider)Object.assign(range,{name:'scan-progress',type:'range',min:'0',max:String(end),step:'.01'});
  range.setAttribute('aria-label','Avanzar por la ruta de cámaras');
  const life=new AbortController(),touches=new Map();
  const listen=(el,name,fn)=>el.addEventListener(name,fn,{signal:life.signal,passive:false});
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  let t=clamp(initial,0,end),yaw=0,pitch=0,zoom=1,playing=false,visible=true;
  let stable=false;
  if(restore)({yaw,pitch,zoom,visible,stable=false}=restore);
  let last,transition,pose,requestId,beforeGap=false;
  const prevTab=canvas.getAttribute('tabindex');
  canvas.tabIndex=0;
  function request(){if(!requestId&&!life.signal.aborted)requestId=requestAnimationFrame(draw);}
  function pause(){
    playing=false;last=undefined;transition=null;beforeGap=false;request();
  }
  function reset(){pause();yaw=pitch=0;zoom=1;stable=false;}
  function outside(){reset();overview=true;}
  function go(value,animate=true){
    let target=clamp(value,0,end);
    if(route.breaks.has(Math.ceil(target)))target=Math.round(target);
    const from=pose;
    const cut=!overview&&[...route.breaks].some(i=>Math.min(t,target)<i&&Math.max(t,target)>=i);
    reset();
    if(animate&&from&&!reduced&&!cut)transition={from:toTransform(from),focal:from.projection[1],start:performance.now(),duration:overview?680:440};
    overview=false;t=target;request();
  }
  function play(){
    if(playing){pause();return;}
    if(!end)return;
    if(overview||t>=end)go(0);
    else if(route.breaks.has(Math.floor(t)+1))go(Math.floor(t)+1,false);
    stable=true;playing=true;last=undefined;request();
  }
  function advance(now){
    let dt=last==null?0:clamp(now-last,0,100);
    last=now;
    while(dt>0&&t<end){
      const i=Math.floor(t),duration=route.times[i+1]-route.times[i];
      if(route.breaks.has(i+1)){pause();beforeGap=true;return;}
      const left=(1-(t-i))*duration;
      if(dt<left){t+=dt/duration;break;}
      dt-=left;t=i+1;
    }
    if(t>=end)pause();
  }
  function draw(now){
    requestId=0;
    const w=stage.clientWidth,h=stage.clientHeight;
    if(!w||!h||life.signal.aborted)return;
    if(playing&&!transition)advance(now);
    const aspect=w/h,index=Math.round(t),c=stations[index];
    const lens=Math.max(.64,Math.min(1.68,1.5*aspect));
    const focal=1.35*Math.min(1,aspect);
    let scale=overview?focal:lens;
    pose=overview?overviewPose(frame,aspect,yaw,pitch):stationPose(stable?route.stable:stations,t,yaw,pitch);
    let entering=0;
    if(transition){
      const x=clamp((now-transition.start)/transition.duration,0,1);
      entering=1-x*x*(3-2*x);
      pose=blendPose(transition.from,toTransform(pose),1-entering);
      scale+=(transition.focal-scale)*entering;
      if(x===1)transition=null;
    }
    pose.projection=[scale*zoom/aspect,scale*zoom];
    pose.overview=overview;pose.moving=!!(playing||transition||touches.size);
    const turn=!overview&&!transition&&(Math.abs(yaw)>.001||Math.abs(pitch)>.001)?turnPair(stations,pose,c):null;
    pose.station=turn?.pair[0]||c;
    pose.mix=overview?0:1-entering;
    pose.at=t;
    const alternate=turn&&(pose.station!==c||turn.weight>0);
    pose.pair=alternate?turn.pair:[stations[Math.floor(t)],stations[Math.ceil(t)]];
    pose.weight=alternate?turn.weight:t-Math.floor(t);
    render(pose);
    update(w,h,index);
    change(t,overview,playing);
    if(playing||transition)request();
  }
  function update(w,h,index){
    const action=overview?'Entrar':'Vista general';
    if(switcher.textContent!==action)switcher.textContent=action;
    switcher.setAttribute('aria-label',overview?'Entrar en la escena':'Volver a la vista general');
    toggle.setAttribute('aria-pressed',String(visible));
    layer.classList.toggle('is-inside',!overview);
    range.value=t;
    range.setAttribute('aria-valuetext','Parada '+(stations[index].index+1));
    if(!slider)range.hidden=!visible||end===0;
    mini.hidden=!visible||end===0||h<135;
    mini.style.maxWidth=Math.max(0,h-(slider?62:99))+'px';
    if(!mini.hidden){
      const pos=locate(stationPose(stations,t).eye);
      const view=overview?stations[index].transform.basis.flat():pose.view;
      const [dx,dy]=frame.mapPoint([-view[2],-view[5],-view[8]]);
      user.setAttribute('transform','translate('+pos.join(' ')+') rotate('+(Math.atan2(dx,-dy)*180/Math.PI)+')');
    }
    const empty=!overview&&!transition&&!stations.some(s=>{
      const back=s.transform.basis;
      if(Math.hypot(...s.transform.offset.map((x,i)=>x-pose.eye[i]))>.72*s.transform.scale)return false;
      const cos=back[0][2]*pose.view[2]+back[1][2]*pose.view[5]+back[2][2]*pose.view[8];
      return cos>Math.cos(Math.atan(.5*Math.hypot(s.width,s.height)/s.focal)+.16);
    });
    note.hidden=!beforeGap&&!empty;
    if(!note.hidden)note.textContent=beforeGap?'Tramo sin enlace. Pulsa Recorrer para continuar.':'Dirección sin captura. Gira o pulsa Centrar.';
    const display=visible&&!transition;
    drawing.style.display=display?'':'none';
    const coords=display&&(overview||!playing&&!touches.size)?stations.map(s=>{
      const p=screenPoint(pose,s.transform.offset);
      if(!p||p.some(v=>v<-.25||v>1.25))return null;
      return [p[0]*w,p[1]*h];
    }):[];
    path.setAttribute('d',overview?line(coords,route.breaks):'');
    const taken=[],tails=[];
    const valid=coords.filter(Boolean);
    const spread=valid.length?Math.max(...valid.map(p=>dist(p,valid[0]))):0;
    const clustered=overview&&spread<120;
    const markers=[...new Set([0,Math.floor(pins.length/2),pins.length-1])];
    for(const [j,pin] of pins.entries()){
      const i=route.stops[j],p=coords[i];
      pin.hidden=true;
      if(!p||p[0]<0||p[0]>w||p[1]<0||p[1]>h||!overview&&Math.abs(i-t)<1)continue;
      // Fan out tightly clustered stops using leaders to their exact projection.
      if(clustered&&!markers.includes(j))continue;
      const candidates=clustered?[[w*.61+(markers.indexOf(j)-(markers.length-1)/2)*54-p[0],h-73-p[1]]]:overview?[[0,0],[46,0],[-46,0],[0,-48],[0,48],[46,-48],[-46,-48],[92,0],[-92,0]]:[[0,0]];
      const xy=candidates.map(([x,y])=>[p[0]+x,p[1]+y]).find(([x,y])=>
        x>22&&x<w-22&&y>62&&y<h-50&&(mini.hidden||x>mini.offsetWidth+32||y<h-mini.offsetWidth-58)&&
        taken.every(q=>dist([x,y],q)>=45));
      if(!xy)continue;
      taken.push(xy);pin.hidden=false;
      if(dist(xy,p)>2)tails.push('M'+p.join(' ')+'L'+xy.join(' '));
      pin.style.transform='translate('+Math.round(xy[0])+'px,'+Math.round(xy[1])+'px)';
      pin.setAttribute('aria-current',String(i===index));
    }
    leaders.setAttribute('d',tails.join(''));
  }
  function magnify(f){zoom=clamp(zoom*f,.42,5);request();}
  const gap=()=>{const [a,b]=touches.values();return dist(a,b);};
  listen(range,'input',()=>go(+range.value,false));
  listen(canvas,'pointerdown',e=>{
    if(e.button!==0)return;
    pause();canvas.setPointerCapture(e.pointerId);touches.set(e.pointerId,[e.clientX,e.clientY]);
    canvas.focus({preventScroll:true});
  });
  listen(canvas,'pointermove',e=>{
    const old=touches.get(e.pointerId);
    if(!old)return;
    const d=touches.size===2?gap():0;
    touches.set(e.pointerId,[e.clientX,e.clientY]);
    if(d>3){magnify(gap()/d);return;}
    const k=(overview?3.4:2.15)/(Math.min(canvas.clientWidth,canvas.clientHeight)*Math.max(1,zoom));
    yaw+=(e.clientX-old[0])*k*(overview?1:-1);
    pitch=clamp(pitch-(e.clientY-old[1])*k,-1.53,overview?1.18:1.53);
    request();
  });
  for(const name of ['pointerup','pointercancel','lostpointercapture'])listen(canvas,name,e=>{touches.delete(e.pointerId);request();});
  listen(canvas,'wheel',e=>{e.preventDefault();magnify(Math.exp(-.0015*e.deltaY));});
  listen(canvas,'keydown',e=>{
    const key=e.key.toLowerCase();
    if(key===' ')play();
    else if(['w','s'].includes(key))go(key==='w'?Math.floor(t)+1:Math.ceil(t)-1);
    else if(key==='home')outside();
    else if(key.startsWith('arrow')){
      pause();yaw+=(key==='arrowright'? .12:key==='arrowleft'?-.12:0);
      pitch=clamp(pitch+(key==='arrowup'?-.12:key==='arrowdown'? .12:0),-1.53,1.53);
    }else return;
    e.preventDefault();
  });
  listen(document,'visibilitychange',()=>{if(document.hidden)pause();});
  const resize=new ResizeObserver(request);resize.observe(stage);
  request();
  return {go,play,pause,reset,outside,zoom:magnify,snapshot:()=>({yaw,pitch,zoom,visible,stable}),get t(){return t;},get overview(){return overview;},
    show(value){layer.hidden=!value;if(!value)pause();else request();},
    dispose(){
      life.abort();cancelAnimationFrame(requestId);resize.disconnect();layer.remove();
      if(prevTab==null)canvas.removeAttribute('tabindex');else canvas.setAttribute('tabindex',prevTab);
    }};
}
