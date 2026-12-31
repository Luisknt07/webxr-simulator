import * as T from 'three';
import {V,color} from './RoomKit.js';
import {loadOrgan} from './OrganModel.js';
import {organs} from './functions/anatomia/catalog.js';

const notes=[
  'Recibe la sangre de las venas cavas y la dirige hacia la válvula tricúspide.',
  'Impulsa la sangre hacia los pulmones a través de la válvula pulmonar.',
  'Recibe sangre oxigenada por las venas pulmonares.',
  'Su pared muscular impulsa la sangre hacia la aorta.',
  'Separa los ventrículos derecho e izquierdo.',
  'Entre aurícula y ventrículo izquierdos. Sus dos valvas se cierran al contraerse el ventrículo.',
  'Comunica las cavidades derechas. Sus tres valvas impiden el retorno hacia la aurícula.',
  'Se abre hacia la aorta durante la expulsión ventricular.',
  'Se abre hacia el tronco pulmonar durante la expulsión ventricular.',
  'Tensan las cuerdas tendinosas durante la contracción ventricular.'
];
const flesh=['#c34c51','#b73539','#b65356','#b33637','#99333c','#fed3b0','#ffd1b5','#fddac7','#f8d5ac','#e78270'];
// Procedural fine tissue grain, specular film and rim light in local model space.
// The cut is anatomical (anterior to posterior) and stays fixed when turning the organ.
function tissue(hex,frequency=1){
  return new T.ShaderMaterial({side:T.DoubleSide,uniforms:{tint:{value:color(hex)},alpha:{value:1},cut:{value:0},rate:{value:frequency}},
    vertexShader:`
    varying vec3 coord,eye,n;
    void main(){
      coord=position;
      n=normalMatrix*normal;
      vec4 p=modelViewMatrix*vec4(position,1.);
      eye=-p.xyz;
      gl_Position=projectionMatrix*p;
    }`,
    fragmentShader:`
    uniform float cut,rate,alpha;
    uniform vec3 tint;
    varying vec3 coord,eye,n;
    float hash(vec3 p){
      p=fract(p*.1031);p+=dot(p,p.yzx+33.33);
      return fract((p.x+p.y)*p.z);
    }
    float noise(vec3 p){
      vec3 ip=floor(p),u=fract(p);u=u*u*(3.-2.*u);
      vec2 a=vec2(1.,0.);
      return mix(mix(mix(hash(ip),hash(ip+a.xyy),u.x),mix(hash(ip+a.yxy),hash(ip+a.xxy),u.x),u.y),
        mix(mix(hash(ip+a.yyx),hash(ip+a.xyx),u.x),mix(hash(ip+a.yxx),hash(ip+a.xxx),u.x),u.y),u.z);
    }
    void main(){
      if(cut<0. && coord.z>cut)discard;
      vec3 p=coord*rate;
      vec3 N=normalize(n)*(gl_FrontFacing?1.:-1.);
      vec3 L=normalize(vec3(-.5,.7,.6)),V=normalize(eye);
      float grit=noise(p*1.4),marble=noise(p*.095+noise(p*.2));
      float fibre=sin((p.y+p.x*.45)*4.+10.*marble);
      float light=.27+.77*max(0.,dot(N,L)*.75+.25);
      float wet=pow(max(0.,dot(N,normalize(L+V))),36.)*(.12+.28*grit);
      float rim=pow(1.-max(0.,dot(N,V)),3.);
      vec3 c=tint*light*(.56+marble*.72+.13*grit+.045*fibre);
      c+=vec3(1.,.8,.69)*wet+vec3(.17,.19,.23)*rim;
      gl_FragColor=vec4(c,alpha);
      #include <tonemapping_fragment>
      #include <encodings_fragment>
    }`});
}

function vessels(k,g){
  const red='#c24742',blue='#526b9b',rose='#cc6661';
  const paths=[
    [red,12,[[13,462,-51],[7,485,-58],[12,510,-63],[37,518,-80],[53,505,-90],[53,457,-104],[56,408,-117]]],
    [blue,10,[[20,480,-31],[33,500,-44],[45,498,-59],[72,490,-72],[96,492,-78]]],
    [blue,8,[[40,496,-54],[30,493,-87],[1,491,-93],[-32,484,-90]]],
    [blue,9,[[-19,455,-45],[-21,482,-54],[-22,521,-65]]],
    [blue,9,[[-18,433,-60],[-14,407,-72],[-13,386,-86]]],
    [red,5,[[16,510,-66],[11,526,-64],[4,539,-66]]],
    [red,4,[[29,516,-74],[29,538,-76]]],
    [red,4,[[39,514,-82],[52,534,-85]]]
  ];
  for(const s of [-1,1])for(const y of [451,469]){
    paths.push([rose,5,[[15,y,-81],[15+s*26,y+1,-89],[15+s*59,y-5,-95]]]);
  }
  for(const [hex,r,p] of paths){
    const m=k.tube(g,tissue(hex),p,r);m.material.side=T.DoubleSide;
    const end=V(...p[p.length-1]),dir=end.clone().sub(V(...p[p.length-2])).normalize();
    const ring=k.mesh(g,new T.TorusBufferGeometry(r,.72,8,28),'#ec9b82',...end.toArray());
    ring.quaternion.setFromUnitVectors(V(0,0,1),dir);
    const dark=k.mesh(g,new T.CircleBufferGeometry(r,32),'#521826',...end.addScaledVector(dir,-2).toArray());
    dark.quaternion.copy(ring.quaternion);
  }
}

// Project illustrative epicardial branches onto the actual front surface.
function surfaceDetail(k,g,parts){
  const ray=new T.Raycaster(V(),V(0,0,-1));
  const paths=[[[26,475],[37,460],[54,444],[66,430],[77,406]],
    [[26,475],[49,471],[72,467],[90,452]],[[5,467],[0,452],[-3,430],[1,412],[18,398]],
    [[39,459],[34,445],[30,427],[31,418]],[[53,445],[48,426],[52,413]],
    [[59,438],[73,437],[88,426]],[[42,455],[62,452],[77,448]],[[1,437],[15,422],[20,410]],
    [[1,449],[9,441],[20,435]],[[66,431],[64,422],[67,414]]];
  for(const [i,path] of paths.entries()){
    const curve=new T.CatmullRomCurve3(path.map(([x,y])=>V(x,y,130)));
    const points=[];
    for(const p of curve.getPoints(36)){
      ray.ray.origin.copy(p);
      const hit=ray.intersectObjects(parts.slice(0,5))[0];
      if(hit){
        if(points.length&&Math.abs(points[points.length-1][2]-hit.point.z)>6)break;
        points.push(hit.point.toArray());
      }
    }
    if(points.length>3){
      const r=i<3?.97:.56;
      k.tube(g,'#de8762',points,r*1.44);
      k.tube(g,i===2?'#673948':'#a4222a',points.map(([x,y,z])=>[x,y,z+r*1.1]),r);
    }
  }
  k.batch(g);
}

function stream(k,par,points,oxygenated,r,count=16){
  const path=new T.CatmullRomCurve3(points.map(p=>V(...p)));
  const geo=new T.SphereBufferGeometry(1,12,9).scale(r,r*.71,r);
  const cells=Array.from({length:count},()=>k.mesh(par,geo,oxygenated?'#ff8353/lit':'#53d6ff/lit'));
  return t=>cells.forEach((cell,i)=>path.getPointAt((t+i/count)%1,cell.position));
}
// A flexible leaflet spans a sector of the valve ring. The attachment stays
// fixed while the free edge coapts or opens toward the apex.
function leaflet(k,parent,index){
  const cols=24,rows=10;
  const geo=new T.PlaneBufferGeometry(1,1,cols,rows);
  const m=k.mesh(parent,geo,tissue('#efaf95',26));
  m.frustumCulled=false;
  const position=geo.attributes.position;
  const strands=[];
  for(let j=0;j<5;j++){
    const line=k.cyl(parent,'#e6bca1',0,0,0,.009,1,.007,7);
    strands.push(line);
  }
  let previous=-1,last;
  return (open,n)=>{
    if(open===previous&&last===n)return;
    previous=open;last=n;
    m.visible=index<n;
    strands.forEach(o=>o.visible=m.visible);
    if(!m.visible)return;
    for(let i=0;i<=cols;i++){
      const u=i/cols,a=(index+u-.5)*2*Math.PI/n;
      const slope=Math.sin(Math.PI*u);
      for(let j=0;j<=rows;j++){
        const v=j/rows;
        const r=.848*(1-v)+(.008+open*(.595+.1*slope))*v;
        const height=.07+v*(.09+open*.25)+slope*(.16*v+.096*Math.sin(Math.PI*v))+.017*Math.cos(28*a)*v;
        position.setXYZ(j*(cols+1)+i,r*Math.cos(a),r*Math.sin(a),height);
      }
    }
    position.needsUpdate=true;geo.computeVertexNormals();
    strands.forEach((strand,j)=>{
      const end=V().fromBufferAttribute(position,rows*(cols+1)+4+j*4);
      const side=end.x>0?1:-1;
      const start=V(side*1.025,-.68+(j-2)*.037,1.19);
      strand.position.lerpVectors(start,end,.5);
      const dir=end.sub(start);
      strand.scale.y=dir.length();
      strand.quaternion.setFromUnitVectors(V(0,1,0),dir.normalize());
    });
  };
}

function lumen(k){
  const tunnel=k.group(k.root,0,1.77,-.9);
  tunnel.name='Interior ventricular · recreación';
  const wall=new T.CylinderBufferGeometry(2.19,2.19,8.1,96,64,true);
  wall.rotateX(Math.PI/2);wall.translate(0,0,3.1);
  const p=wall.attributes.position;
  for(let i=0;i<p.count;i++){
    const a=Math.atan2(p.getY(i),p.getX(i)),z=p.getZ(i);
    const r=1.54+.44*Math.sin(z*.62)+.085*Math.cos(13*a+1.33*z)+.048*Math.cos(19*a-3*z);
    p.setXYZ(i,r*Math.cos(a),r*Math.sin(a),z);
  }
  wall.computeVertexNormals();
  const muscle=tissue('#a7333b',29);
  const lining=k.group(tunnel);
  lining.position.y=.1;
  k.mesh(lining,wall,muscle);
  for(let j=0;j<23;j++){
    const line=[];
    for(let i=0;i<=10;i++){
      const z=-.8+i*.56,a=j*2*Math.PI/23+.22*Math.sin(z+j);
      const r=1.48+.44*Math.sin(z*.62);
      line.push([Math.cos(a)*r,Math.sin(a)*r,z]);
    }
    k.tube(lining,muscle,line,.065+.026*Math.sin(j),42);
  }
  k.orb(lining,muscle,0,0,-1.39,2.4,2.4,.58);
  k.orb(lining,muscle,0,0,6.54,1.84,1.84,.85);
  const valve=k.group(tunnel);
  k.mesh(valve,new T.TorusBufferGeometry(.86,.16,18,64),tissue('#df8270',28),0,0,.03);
  k.mesh(valve,new T.CircleBufferGeometry(.83,60),'#360f20/lit');
  const leaflets=[0,1,2].map(i=>leaflet(k,valve,i));
  for(const s of [-1,1]){
    const pap=k.orb(lining,muscle,1.13*s,-.75,1.72,.29,.33,1.04);pap.rotation.y=-s*.24;

  }
  k.batch(lining);
  const streams=[false,true].map(ox=>{
    const group=k.group(tunnel);
    return {group,update:stream(k,group,[[0,0,.07],[.04,.12,.91],[.18,.29,2.08],[.8,.42,2.8],[1.34,.7,1.7]],ox,.047,21)};
  });
  return {tunnel,tick(open,left,t){
    const n=left?2:3;
    leaflets.forEach(deform=>deform(open,n));
    lining.scale.x=lining.scale.y=.94+open*.06;
    streams.forEach(({group,update},i)=>{
      group.visible=!!i===left&&open>.25;
      if(group.visible)update(t);
    });
  }};
}

export async function cardiacStudy(k,opts,pivot){
  const source=await loadOrgan(organs[0],opts.signal);
  if(opts.signal.aborted){source.dispose();return;}
  const {group}=source,parts=group.children;
  const model=k.group(pivot);
  model.name='Ciclo cardíaco';
  model.position.set(-30,-459,54);
  let mode='outer',selected=-1,clock=0,paused=false,slow=false,left=true,phase='';
  // Undo the atlas normalization once. All supplementary paths are in the
  // reference organ's original millimetre frame.
  parts.forEach((m,i)=>{
    m.geometry.scale(source.diameter*1000,source.diameter*1000,source.diameter*1000);
    const c=source.center.clone().multiplyScalar(1000);
    m.geometry.translate(c.x,c.y,c.z);m.geometry.computeBoundingBox();
    m.userData.center=m.geometry.boundingBox.getCenter(V());
    m.material.dispose();m.material=tissue(flesh[i]);
    // A shader cut has to remove those same intersections from the picking ray.
    const cast=m.raycast;
    m.raycast=function(ray,hits){
      if(!m.visible)return;
      if(mode!=='cut'||i>=5)return cast.call(m,ray,hits);
      const all=[];cast.call(m,ray,all);
      for(const hit of all)if(m.worldToLocal(hit.point.clone()).z<=m.material.uniforms.cut.value)hits.push(hit);
    };
    k.pick(m,'part:'+i);
  });
  const surface=k.group(model);
  surfaceDetail(k,surface,parts);
  model.add(group);
  const arteries=k.group(model);vessels(k,arteries);
  const flow=k.group(model);
  const currents=[
    stream(k,flow,[[-22,521,-65],[-20,475,-52],[-14,447,-45],[11,426,-43],[39,432,-29],[20,481,-31],[41,497,-55],[96,492,-78]],false,2),
    stream(k,flow,[[-13,386,-86],[-17,420,-58],[-14,447,-45]],false,1.7,7),
    stream(k,flow,[[74,464,-95],[12,461,-81],[27,445,-68],[54,420,-61],[13,463,-51],[7,485,-58],[37,518,-80],[53,457,-104],[56,408,-117]],true,2)
  ];
  const inside=lumen(k);
  function display(){
    const solo=mode==='solo';
    inside.tunnel.visible=mode==='inside';
    surface.visible=mode==='outer';arteries.visible=mode==='outer'||mode==='flow';
    flow.visible=mode==='flow';
    model.position.set(-30,-459,54);model.scale.setScalar(1);
    if(solo){
      const part=parts[selected];
      const scale=110/part.geometry.boundingBox.getSize(V()).length();
      model.position.copy(part.userData.center).multiplyScalar(-scale);
      model.scale.setScalar(scale);
    }
    parts.forEach((m,i)=>{
      m.visible=mode!=='inside'&&(!solo||i===selected);
      const mat=m.material;
      mat.uniforms.tint.value.copy(color(i===selected&&!solo?'#55e1c3':flesh[i]));
      mat.uniforms.cut.value=mode==='cut'&&i<5?-49:0;
      // coords are millimetres, leave the posterior wall and internal valves.
      mat.transparent=mode==='flow';mat.opacity=mat.transparent?.19:1;
      mat.uniforms.alpha.value=mat.opacity;
      mat.depthWrite=!mat.transparent;
      mat.needsUpdate=true;
    });
    arteries.traverse(m=>{
      if(!m.material)return;
      m.material.transparent=mode==='flow';m.material.depthWrite=!m.material.transparent;
      if(m.material.uniforms)m.material.uniforms.alpha.value=m.material.transparent?.23:1;
    });
  }
  display();
  function tick(dt){
    if(!paused)clock+=dt*(slow?.29:1.15);
    const t=clock%1;
    const squeeze=(a,b)=>t<a||t>b?0:Math.pow(Math.sin(Math.PI*(t-a)/(b-a)),1.35);
    const vent=squeeze(.08,.51),atr=squeeze(.69,1);
    const open=1-T.Math.smoothstep(vent,.001,.10);
    const current=vent>.05?'Sístole ventricular':'Diástole ventricular';
    if(current!==phase){phase=current;opts.refresh();}
    group.children.forEach((m,i)=>{
      const v=i===0||i===2?atr:vent;
      const leaflet=i>=5&&i<=8;
      m.scale.set(1-.073*v,1-.085*v,1-.058*v);
      if(leaflet)m.scale.x=1-.45*(i<7?open:1-open);
      const c=m.userData.center;
      if(leaflet)m.position.copy(c).multiply(m.scale).sub(c).negate();
      else m.position.set(34*(1-m.scale.x),459*(1-m.scale.y),-52*(1-m.scale.z));
    });
    surface.scale.copy(parts[1].scale);surface.position.copy(parts[1].position);
    if(flow.visible)currents.forEach(run=>run(clock*.53));
    if(inside.tunnel.visible)inside.tick(open,left,clock*.61);
  }
  return {height:159,get inside(){return mode==='inside';},tick,
    panel(){
      const playback=[['pause',paused?'Reanudar':'Pausa',paused],['slow','Cámara lenta',slow]];
      if(mode==='inside')return {title:(left?'Ventrículo izquierdo · mitral':'Ventrículo derecho · tricúspide')+'   /   '+phase,
        description:'Recreación didáctica. Observa las valvas, las cuerdas tendinosas y los músculos papilares.',
        rows:[[['side',left?'Al ventrículo derecho':'Al ventrículo izquierdo'],['outer','Salir del interior']],playback]};
      const title=selected<0?'Ciclo cardíaco':parts[selected].name;
      return {title:title+'    /    '+phase,description:mode==='flow'?
        'Flujo esquemático. Azul hacia los pulmones y naranja hacia la aorta.':
        notes[selected]||'Selecciona una estructura, abre un corte frontal o entra en un ventrículo.',
        rows:[[['outer','Exterior',mode==='outer'],['cut','Corte',mode==='cut'],['flow','Flujo',mode==='flow'],['inside','Entrar']],
          [['prev','‹ Parte'],['next','Parte ›'],['solo',mode==='solo'?'Volver':'Aislar',mode==='solo'],...playback]]};
    },perform(id){
      if(id.startsWith('part:'))selected=+id.slice(5);
      if(id==='prev'||id==='next'){
        selected=(selected+(id==='prev'?(selected<0?0:-1):1)+parts.length)%parts.length;
        if(mode!=='solo')mode=selected>=4?'cut':'outer';
      }
      if(['outer','cut','flow','inside'].includes(id)){mode=id;selected=-1;}
      if(id==='solo'){
        if(selected===-1)selected=0;
        mode=mode==='solo'?'outer':'solo';
      }
      if(id==='side')left=!left;
      if(id==='pause')paused=!paused;
      if(id==='slow')slow=!slow;
      display();
      if(id==='inside'||id==='outer')opts.place();
    }};
}
