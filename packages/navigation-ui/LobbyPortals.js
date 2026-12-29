import * as THREE from 'three';
import bindDesktopPanelPointer from '../render-three/src/DesktopPanelPointer.cjs';

// Artwork is generated once per destination. No extra GL context, downloads or live cameras.
function illustration(g,id) {
  const path = (d,fill,stroke,width=4)=>{
    const p=new Path2D(d);
    if(fill){g.fillStyle=fill;g.fill(p);}
    if(stroke){g.strokeStyle=stroke;g.lineWidth=width;g.stroke(p);}
  };
  const oval=(x,y,r,color)=>{
    g.fillStyle=color;g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fill();
  };
  const art=id==='retrato'||id==='angel', industrial=['bodega','medicion','monitor'].includes(id);
  const fill=g.createLinearGradient(0,0,460,300);
  fill.addColorStop(0,art?'#b25d43':industrial?'#13495b':'#446b92');
  fill.addColorStop(1,art?'#ffca86':industrial?'#46a99e':'#ffc690');
  g.fillStyle=fill;g.fillRect(0,0,480,300);
  g.lineCap='round';g.lineJoin='round';
  if(id==='retrato'){
    oval(269,151,126,'#ffd594');
    path('M80 300Q94 238 190 220L209 162Q134 164 164 81C200 -5 339 19 338 114L328 132L349 166L329 174Q325 226 295 215L266 207L274 245L374 300Z','#733d38');
    path('M266 62Q325 58 333 113L321 136L343 164L322 168L320 180L304 180L318 187Q322 216 294 208L244 188L263 244L222 220L231 161Q206 123 246 142Z','#ffdfa5');
    path('M261 115Q278 100 310 116M280 127L304 132L310 127M255 166Q261 189 290 196M152 275Q186 241 205 243',null,'#532f30',5);
    path('M202 240L262 300H86Q146 239 202 240Z','#304a4a');
  }else if(id==='angel'){
    oval(240,152,119,'#ffdb92');
    for(const sign of [1,-1]){
      g.save();g.translate(240,0);g.scale(sign,1);
      path('M24 279C34 149 94 98 198 66Q186 121 120 156Q139 155 164 144Q150 185 97 207L125 204Q114 239 24 279Z','#faf3df','#b9764d');
      path('M40 245Q78 140 181 87M65 222L136 175',null,'#d9b887',6);
      g.restore();
    }
    path('M172 292L184 216Q186 191 222 171L220 145Q174 114 212 77Q246 50 272 85L273 116L287 133L271 138L264 160L248 159L252 176Q302 198 312 292Z','#fff6de','#b97848');
    path('M230 79Q206 119 231 154L219 177L244 199L213 191L189 257L188 208L214 172Q170 137 192 89Q218 48 261 68Z','#d2ac82');
    path('M192 220L261 264L290 223M218 207L260 239L270 228M250 110L267 108',null,'#bb946f',5);
  }else if(industrial){
    for(let i=0;i<500;i+=40)path('M'+i+' 0v300M0 '+i+'h480',null,'#91faf533',2);
    if(id==='monitor'){
      path('M99 52H381V225H99ZM194 258H286M240 226V256','#133448','#c0ffef',11);
      path('M208 95V184L291 139Z','#ffcf72');
    }else if(id==='medicion'){
      g.save();g.translate(235,149);g.rotate(-.48);g.fillStyle='#ffce72';g.fillRect(-169,-45,338,90);
      for(let i=-8;i<=8;i++)path('M'+(i*18)+' -45v'+(i%2?21:39),null,'#704b25',5);
      g.restore();
    }else{
      path('M60 276V122L240 39L420 122V276Z','#13394a','#a3f3db',9);
      path('M113 276V142H367V276M113 177H367M113 208H367',null,'#84c6bd',8);
      for(const [x,y] of [[175,180],[223,180],[199,129],[292,209]]){g.fillStyle='#ffd079';g.fillRect(x,y,44,47);g.fillStyle='#c48037';g.fillRect(x+18,y,8,16);}
    }
  }else{
    oval(290,107,56,'#ffdfaa');
    path('M0 152L89 100L150 167L312 130L449 74L480 124V300H0Z','#727792');
    path('M0 184L91 137L179 189L321 185L480 128V300H0Z','#345968');
    path('M0 209Q240 192 480 201V300H0Z','#86b8b3');
    path('M218 221H362M247 239H335M202 254H314M240 271H348',null,'#ffe6ac',5);
    if(id==='plaza'){
      path('M24 280V131L91 80L161 131V280ZM328 280V115L398 65L461 115V280Z','#df915e');
      path('M177 280V100H211V64L241 21L271 64V100H306V280Z','#ffdfac');
      oval(241,87,16,'#955947');
      for(const x of [70,113,241,376,417])path('M'+x+' 183v-20',null,'#764139',16);
      path('M0 222H480V284H0Z','#699684');
      path('M213 222H268L374 284H105Z','#ffcc96');
    }else if(id==='interior'){
      path('M66 280V95L242 33L414 95V280H370V147H110V280Z','#f6d8ac');
      path('M115 96L242 52L363 96Z','#b36946');
      for(let i=0;i<4;i++)path('M'+(132+i*72)+' 136v136',null,'#ffe5bc',19);
    }else{
      for(const [x,y] of [[51,37],[112,88],[154,125],[421,66],[376,133]])path('M'+x+' '+y+'l-40 110h19l-30 80h102l-30 -80h19Z','#133e43');
    }
  }
}
function card(item,index,compact){
  const canvas=document.createElement('canvas');
  canvas.width=compact?832:480;canvas.height=compact?202:420;
  const g=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
  g.beginPath();g.roundRect(4,4,w-8,h-8,32);g.clip();
  g.fillStyle='#082b34';g.fillRect(0,0,w,h);
  g.save();
  if(compact)g.scale(.52,.72);
  g.beginPath();g.rect(0,0,480,284);g.clip();illustration(g,item.id);g.restore();
  const x=compact?286:30,y=compact?89:344;
  g.font='bold '+(compact?53:46)+'px Arial';g.fillStyle='white';g.fillText(item.title,x,y,w-x-90);
  g.font=(compact?39:32)+'px Arial';g.fillStyle='#a5e8dc';g.fillText(item.detail,x,y+49,w-x-66);
  g.fillStyle='#072734e0';g.beginPath();g.roundRect(22,22,74,49,23);g.fill();
  g.font='bold 30px Arial';g.fillStyle='#fff';g.fillText('0'+(index+1),41,57);
  g.lineWidth=7;g.strokeStyle='#89f0da';g.beginPath();g.moveTo(w-58,y-28);g.lineTo(w-38,y-8);g.lineTo(w-58,y+12);g.stroke();
  g.lineWidth=9;g.strokeStyle='#e0fff1c9';g.beginPath();g.roundRect(4,4,w-8,h-8,32);g.stroke();
  const map=new THREE.CanvasTexture(canvas);map.encoding=THREE.sRGBEncoding;
  const width=compact?1.64:1.02;
  const mesh=new THREE.Mesh(new THREE.PlaneBufferGeometry(width,width*h/w),
    new THREE.MeshBasicMaterial({map,transparent:true,alphaTest:.15,toneMapped:false}));
  mesh.name='Portal · '+item.title;mesh.userData.destination=item.id;
  return mesh;
}

export function mountLobbyPortals(ctx,activate){
  const root=new THREE.Group(),planes=[],name='module-portals';
  root.name='Actividades del módulo';root.userData.editorRuntimeHelper=true;root.userData.editorNonCollidable=true;
  root.rotation.y=-.36;root.position.set(-1.65,1.25,3.4);root.translateZ(-2.75);
  ctx.editorRoots.hall.add(root);
  let compact,items=[],enabled=false;
  const active=()=>!!(enabled && root.visible && !ctx.room && !ctx.workshopToolActive && !ctx.publicDialogOpen && !ctx.studioMenuOpen);
  const launch=hit=>{if(active() && planes.includes(hit.object))activate(hit.object.userData.destination);};
  const unbind=bindDesktopPanelPointer(ctx,[{planes,get active(){return active();}}],active,{
    whenLocked:true,at:(_,uv,hit)=>hit.object,activate:(_,hit)=>launch(hit)
  });
  ctx.raycontrol.addState(name,{colliderMesh:planes,controller:'both',handTouchable:true,isSelectable:active,
    onHover:hit=>hit.object.scale.setScalar(1.045),
    onHoverLeave:hit=>hit.object.scale.setScalar(1),
    onSelectEnd:launch
  });
  function clear(){
    ctx.raycontrol.deactivateState(name);
    for(const mesh of planes){
      root.remove(mesh);mesh.geometry.dispose();mesh.material.map.dispose();mesh.material.dispose();
    }
    planes.length=0;
  }
  function layout(){
    clear();compact=!ctx.vrMode && ctx.camera.aspect<.92;
    const mid=(items.length-1)/2;
    items.forEach((item,index)=>{
      const mesh=card(item,index,compact),offset=index-mid;
      mesh.position.set(compact?0:offset*1.12,compact ? .1-offset*.465 : 0,compact?0:Math.abs(offset)*.12);
      if(!compact)mesh.rotation.y=-offset*.21;
      planes.push(mesh);root.add(mesh);
    });
  }
  return {
    set(rows){items=rows;layout();},
    show(visible){
      enabled=visible && items.length>0;
      root.visible=enabled;
      if(enabled){
        if(compact!==(!ctx.vrMode && ctx.camera.aspect<.92))layout();
        if(!ctx.raycontrol.currentStates.includes(ctx.raycontrol.states[name]))ctx.raycontrol.activateState(name);
      }else if(ctx.raycontrol.currentStates.includes(ctx.raycontrol.states[name]))ctx.raycontrol.deactivateState(name);
    },
    dispose(){enabled=false;unbind?.();clear();root.parent?.remove(root);delete ctx.raycontrol.states[name];}
  };
}
