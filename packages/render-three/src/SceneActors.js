import * as T from 'three';
import {BufferGeometryUtils} from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const pi=Math.PI,clamp=(x,b)=>Math.max(-b,Math.min(b,x));
const V=T.Vector3;
function group(parent){
  const g=new T.Group();parent.add(g);return g;
}
function add(parent,geometry,material,x=0,y=0,z=0){
  const mesh=new T.Mesh(geometry,material);
  mesh.position.set(x,y,z);parent.add(mesh);return mesh;
}
function paint(width,draw){
  const canvas=document.createElement('canvas');canvas.width=canvas.height=width;
  const g=canvas.getContext('2d');g.scale(width/256,width/256);draw(g);
  return new T.CanvasTexture(canvas);
}
function glow(parent,size,color,x,y,z){
  const g=paint(64,c=>{
    const gradient=c.createRadialGradient(128,128,0,128,128,128);
    gradient.addColorStop(0,'white');gradient.addColorStop(.17,color);
    gradient.addColorStop(1,'transparent');
    c.fillStyle=gradient;c.fillRect(0,0,256,256);
  });
  const mesh=new T.Sprite(new T.SpriteMaterial({map:g,blending:T.AdditiveBlending,depthWrite:false,transparent:true}));
  mesh.scale.set(size,size,1);mesh.position.set(x,y,z);parent.add(mesh);return mesh;
}

// Batch fixed parts into a single draw. The camera, wings, rotors, brush
// and lidar keep independent pivots. Geometry and offsets are in metres.
function parts(parent,build){
  const pieces=[];
  function piece(geo,color,x,y,z,rot){
    if(geo.index){const src=geo;geo=src.toNonIndexed();src.dispose();}
    geo.deleteAttribute('uv');
    if(rot)geo.applyMatrix(new T.Matrix4().makeRotationFromQuaternion(rot));
    geo.translate(x,y,z);
    const c=new T.Color(color),n=geo.attributes.position.count,colors=new Float32Array(n*3);
    for(let i=0;i<n;i++)c.toArray(colors,i*3);
    geo.setAttribute('color',new T.BufferAttribute(colors,3));
    pieces.push(geo);
  }
  const box=(color,x,y,z,a,b,c)=>piece(new T.BoxBufferGeometry(a,b,c),color,x,y,z);
  const oval=(color,x,y,z,a,b,c)=>piece(new T.SphereBufferGeometry(1,16,10).scale(a,b,c),color,x,y,z);
  const disc=(color,x,y,z,r,h,r2=r)=>piece(new T.CylinderBufferGeometry(r,r2,h,40),color,x,y,z);
  const bar=(color,r,a,b,end=r)=>{
    const p=new V(...a),v=new V(...b).sub(p),mid=p.addScaledVector(v,.5);
    const geo=new T.CylinderBufferGeometry(end,r,v.length(),9);
    piece(geo,color,mid.x,mid.y,mid.z,new T.Quaternion().setFromUnitVectors(new V(0,1,0),v.normalize()));
  };
  build({box,oval,disc,bar});
  const geometry=BufferGeometryUtils.mergeBufferGeometries(pieces);
  for(const p of pieces)p.dispose();
  return add(parent,geometry,new T.MeshPhongMaterial({vertexColors:T.VertexColors,shininess:34,specular:0x43474a}));
}

const dark=0x13212c,metal=0x455465,shell=0xc0cece,signal=0xff8236;
function drone(root,rig){
  const body=group(root),motors=[],lamps=[];
  parts(body,({box,oval,disc,bar})=>{
    oval(dark,0,.002,0,.146,.081,.218);
    oval(shell,0,.042,-.008,.149,.067,.217);
    box(signal,0,.108,-.044,.066,.005,.069);
    for(const a of [-1,1]){
      oval(dark,a*.065,.039,.182,.027,.021,.016);
      oval(0x68bcc5,a*.065,.039,.194,.016,.012,.009);
      bar(metal,.011,[a*.089,-.035,.113],[a*.145,-.168,.126]);
      bar(metal,.011,[a*.089,-.035,-.095],[a*.145,-.168,-.106]);
      bar(dark,.014,[a*.145,-.167,-.16],[a*.145,-.167,.18]);
      for(const b of [-1,1]){
        const x=.301*a,z=.265*b;
        bar(metal,.041,[.085*a,.007,.083*b],[x,.055,z],.023);
        bar(b>0?signal:0x32d2b5,.026,[.246*a,.041,.218*b],[.264*a,.048,.234*b]);
        disc(dark,x,.061,z,.048,.067,.042);
        disc(metal,x,.099,z,.032,.016);
        disc(signal,x,.118,z,.016,.019,.023);
        lamps.push(glow(body,.093,b===1?'#ff7331':'#36ffb7',x,.019,z));
        const pivot=group(body);pivot.position.set(x,.112,z);
        motors.push({pivot,sign:a*b});
      }
    }
  });
  const gimbal=group(body);rig.lens=gimbal;gimbal.position.set(0,-.086,.13);
  parts(gimbal,({box,bar})=>{
    box(metal,0,0,0,.115,.084,.086);
    bar(dark,.042,[0,0,.038],[0,0,.076]);
    bar(0x247d90,.031,[0,0,.076],[0,0,.08]);
    bar(0x081929,.022,[0,0,.08],[0,0,.083]);
  });
  const blur=paint(128,g=>{
    g.translate(128,128);
    for(let j=0;j<36;j++){
      g.rotate(pi/18);g.fillStyle='rgba(8,18,20,'+(.08+.24*(j%18)/18)+')';
      g.beginPath();g.moveTo(0,0);g.arc(0,0,125,0,pi/18);g.fill();
    }
    g.strokeStyle='#f6d28099';g.lineWidth=3;g.beginPath();g.arc(0,0,124,0,pi*2);g.stroke();
  });
  const rotors=new T.MeshBasicMaterial({map:blur,transparent:true,side:T.DoubleSide,depthWrite:false});
  const disk=new T.PlaneBufferGeometry(.45,.45).rotateX(-pi/2);
  for(const {pivot} of motors)add(pivot,disk,rotors);
  return (pose,t)=>{
    const a=pose.acceleration;
    root.position.copy(pose.p);root.rotation.y=Math.atan2(-pose.p.x,-pose.p.z);
    const local=a.clone().applyAxisAngle(new V(0,1,0),-root.rotation.y);
    body.rotation.set(clamp(local.z/9.81,.19),0,clamp(-local.x/9.81,.23));
    const pitch=Math.atan2(pose.p.y,Math.hypot(pose.p.x,pose.p.z));
    gimbal.rotation.x=clamp(pitch,.72)+.132*Math.sin(.76*t)-body.rotation.x;
    gimbal.rotation.y=.21*Math.sin(.84*t);
    for(const {pivot,sign} of motors)pivot.rotation.y=t*sign*10;
    for(const light of lamps)light.material.opacity=.74+.24*Math.cos(t*4);
  };
}

function robot(root){
  const sensor=group(root),brush=group(root);
  parts(root,({disc,box,bar})=>{
    disc(dark,0,.031,0,.17,.046,.161);
    disc(0x1d404b,0,.056,0,.176,.036);
    disc(0x9fe4d9,0,.077,0,.176,.006);
    disc(0xe6e7e2,0,.088,0,.158,.019,.176);
    disc(metal,0,.098,-.048,.055,.005);
    disc(0x233646,0,.11,-.048,.05,.023);
    disc(shell,0,.125,-.048,.047,.009,.051);
    disc(0xc0f8f0,0,.131,-.048,.016,.005);
    box(0x142632,0,.056,.174,.068,.025,.012);
    box(dark,0,.098,.088,.068,.006,.024);
    for(const side of [-1,1]){
      box(0x51eddb,side*.021,.102,.088,.009,.003,.009);
      bar(dark,.027,[side*.087,.027,0],[side*.124,.027,0]);
    }
  });
  sensor.position.set(0,.11,-.048);
  add(sensor,new T.BoxBufferGeometry(.012,.012,.104),new T.MeshBasicMaterial({color:0x5cfff3}));
  const led=glow(root,.045,'#4cffe3',0,.054,.182);
  brush.position.set(.118,.008,.079);
  parts(brush,({bar})=>{
    for(let i=0;i<3;i++){
      const a=2*pi*i/3;
      bar(0x206c72,.004,[0,0,0],[.079*Math.cos(a),-.004,.079*Math.sin(a)],.013);
    }
  });
  const map=paint(128,g=>{
    const grad=g.createRadialGradient(128,128,60,128,128,126);
    grad.addColorStop(0,'#080912e0');grad.addColorStop(1,'#08091200');
    g.fillStyle=grad;g.fillRect(0,0,256,256);
  });
  const shade=add(root,new T.PlaneBufferGeometry(.49,.49),
    new T.MeshBasicMaterial({map,transparent:true,depthWrite:false}),0,.008,0);
  shade.rotation.x=-pi/2;
  return (pose,t)=>{
    root.position.copy(pose.p);root.rotation.y=pose.yaw;
    sensor.rotation.y=t*9;brush.rotation.y=-t*7;
    led.material.opacity=.64+.29*Math.sin(t*3.4);
  };
}

function wings(blue){
  return paint(512,g=>{
    const vein='#171525';
    const color=g.createLinearGradient(26,150,217,20);
    color.addColorStop(0,blue?'#20345b':'#9f350c');
    color.addColorStop(.48,blue?'#11aeee':'#ff9620');
    color.addColorStop(.88,blue?'#344e9d':'#f05913');
    color.addColorStop(1,vein);
    g.lineJoin='round';g.lineCap='round';
    function lobe(outline,centre,ends){
      const edge=new Path2D(outline);
      g.fillStyle=color;g.fill(edge);
      g.save();g.clip(edge);g.strokeStyle=vein;
      for(const [x,y] of ends){
        g.lineWidth=3;g.beginPath();g.moveTo(6,134);
        g.quadraticCurveTo(centre[0],centre[1],x,y);g.stroke();
      }
      g.lineWidth=23;g.stroke(edge);
      g.restore();
      g.lineWidth=6;g.stroke(edge);
    }
    lobe('M6 133 Q64 102 184 127 Q202 177 166 212 Q120 253 62 233 Q24 222 6 133Z',
      [66,148],[[184,149],[182,188],[155,221],[116,242],[76,237],[46,223]]);
    lobe('M5 134 Q75 22 221 11 Q261 8 222 88 Q200 136 152 149 Q76 161 5 134Z',
      [96,106],[[131,25],[183,13],[229,12],[236,52],[224,90],[203,124],[161,147]]);
    g.strokeStyle=vein;g.lineWidth=5;
    g.stroke(new Path2D('M7 134 Q159 96 179 19 M50 144 Q144 126 201 41'));
    for(const [x,y,r] of [[223,20,6],[207,25,5],[192,32,4],[176,41,3],[153,44,3],[217,72,4],[206,95,5],[194,115,4],[179,127,3],[156,138,4],[164,198,4],[147,215,4],[127,225,3],[106,229,3],[86,226,3],[61,213,3]]){
      g.fillStyle='#fff5df';g.beginPath();g.arc(x,y,r,0,2*pi);g.fill();
    }
  });
}
function butterflies(root){
  const pair=[0,1].map(i=>{
    const body=group(root),joints=[],width=i?.059:.074;
    const map=wings(!!i);
    const wing=new T.MeshBasicMaterial({map,side:T.DoubleSide,alphaTest:.42});
    const sheet=new T.PlaneBufferGeometry(width,width).rotateX(pi/2).translate(width*.5,0,0);
    for(const side of [-1,1]){
      const hinge=group(body);
      add(hinge,sheet,wing).scale.x=side;
      joints.push(hinge);
    }
    parts(body,({bar,oval})=>{
      oval(0x221e19,0,0,-.004,.0035,.0038,.023);
      oval(dark,0,0,.015,.004,.004,.004);
      for(const sign of [-1,1])bar(0x22201b,.00046,[0,0,.016],[sign*.009,.006,.031]);
    });
    return {body,wing,joints};
  });
  return (pose,t)=>{
    root.position.copy(pose.p);
    pair.forEach(({body,wing,joints},i)=>{
      const a=t*(i?1.6:1.24)+i*2;
      const rest=Math.max(0,Math.cos(a*.65))**8;
      const beat=Math.sin((i?31:27)*t+i+1.2*Math.sin(2*t));
      const angle=.26+.93*beat*(1-.89*rest)+rest*.61;
      joints[0].rotation.z=-angle;joints[1].rotation.z=angle;
      wing.color.setScalar(.78+.2*Math.cos(angle));
      body.position.set(i?.26*Math.cos(a):.033*Math.cos(a),.042*Math.sin(4*a)+.013*beat+i*.11,i?.26*Math.sin(a):0);
      body.rotation.set(-.15+.18*Math.sin(3*a),pose.yaw+.48*Math.sin(a)+i,.31*Math.sin(2*a),'YXZ');
    });
  };
}

export function actorRig(name){
  const group=new T.Group(),rig={group,dispose};
  rig.animate=({drone,robot,butterflies})[name](group,rig);
  function dispose(){
    const resources=new Set();
    group.traverse(m=>{
      if(!m.material)return;
      if(!m.isSprite)resources.add(m.geometry);
      resources.add(m.material);
      if(m.material.map)resources.add(m.material.map);
    });
    for(const r of resources)r.dispose();
    group.parent?.remove(group);
  }
  return rig;
}
