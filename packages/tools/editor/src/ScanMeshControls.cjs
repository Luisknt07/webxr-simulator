'use strict';
const THREE=require('three');
const {borderSegments}=require('./RoomSurface.mjs');
const {node,action}=require('../../../navigation-ui/TourMapDialog.cjs');
const {surfaceGlb}=require('../../../scene-capture/PhotoSurface.mjs');
const {download}=require('../../../scene-capture/CaptureSurface.cjs');

// Clip only the derived copy. Compact the exported buffers so deleted
// geometry cannot be recovered as stray vertices in another editor.
function trim(mesh,erase){
  if(!erase.length)return mesh;
  const {positions:p,triangles:t,colors,center,scale}=mesh;
  const remap=new Int32Array(p.length/3).fill(-1),faces=new t.constructor(t.length);
  for(const [x,y,z,r] of erase){
    const a=(x-center[0])/scale,b=(y-center[1])/scale,c=(z-center[2])/scale,rr=(r/scale)**2;
    for(let i=0;i<p.length;i+=3)
      if((p[i]-a)**2+(p[i+1]-b)**2+(p[i+2]-c)**2<=rr)remap[i/3]=-2;
  }
  let count=0,n=0;
  for(let i=0;i<t.length;i+=3){
    if(remap[t[i]]===-2||remap[t[i+1]]===-2||remap[t[i+2]]===-2)continue;
    for(let j=i;j<i+3;j++){
      const k=t[j];
      if(remap[k]===-1)remap[k]=count++;
      faces[n++]=remap[k];
    }
  }
  const xyz=new Float32Array(count*3),rgb=new Uint8Array(count*3);
  const origin=mesh.origin&&new Uint8Array(count);
  for(let i=0;i<remap.length;i++)if(remap[i]>=0){
    if(origin)origin[remap[i]]=mesh.origin[i];
    for(let k=0;k<3;k++){
      xyz[remap[i]*3+k]=p[i*3+k];rgb[remap[i]*3+k]=colors[i*3+k];
    }
  }
  return {...mesh,origin,positions:xyz,colors:rgb,triangles:faces.slice(0,n)};
}

function objectGlb(mesh,label,up,frame){
  if(!mesh.triangles.length)throw Error('La malla está vacía. Deshaz el último borrado.');
  // A companion surface shares the original PLY frame, including any
  // asymmetric trim. Standalone objects keep their centred local pivot.
  const positions=frame?Float32Array.from(mesh.positions,(x,k)=>{
    const i=k%3;
    return frame.center[i]+(mesh.center[i]+x*mesh.scale)*frame.span;
  }):up==='z'?mesh.positions.slice():mesh.positions;
  if(!frame&&up==='z')for(let i=0;i<positions.length;i+=3){
    const y=positions[i+1];positions[i+1]=positions[i+2];positions[i+2]=-y;
  }
  return surfaceGlb([{positions,count:positions.length/3,triangles:mesh.triangles,
    vertexRGB:mesh.colors,objectLabel:label,measured:0,provenance:mesh.origin,neural:mesh.origin?.some(v=>v>0)}]);
}

function editMesh({fields,item,engine,url,data,prepare,update,importFile,restore,expand,attach}){
  if(engine.meta?.format!=='PLY')return;
  const room=item.kind==='room';
  let worker,source,preview,object,busy=false,closed=false,brush=false,press;
  let base,enhanced,markers,borders=false,mark=false,adding=false,reason='';
  const {canvas,world}=engine,events=new AbortController();
  const viewport=canvas.closest('.scan-viewport');
  const calibrated=()=>data.up==='y'?data.views.filter(v=>v.lens&&v.photo&&!v.photo.sphere):[];
  const settings=()=>item.mesh||{detail:room&&engine.mobile?'normal':'fine',smooth:1,cleanup:true,erase:[]};
  const configure=patch=>!item.locked&&update({mesh:{...settings(),...patch}});
  const title=()=>room?'Reconstruir entorno':item.mesh?'Reconstruir malla 3D':'Crear malla 3D';
  const start=action(fields,title(),()=>{
    if(!busy)return build();
    if(!adding)return reset('Cálculo cancelado.');
    worker?.terminate();worker=null;adding=busy=false;tools.hidden=false;
    if(room)configure({neural:false});
    start.textContent='Cerrar malla';reason='Cálculo cancelado. Se conserva la malla base.';info();
  },'volume-build');
  const feedback=node(fields,'small','Superficie estimada a escala relativa. La nube original se conserva.','mesh-status');
  feedback.setAttribute('role','status');
  const tools=node(fields,'div',undefined,'scan-fields mesh-tools');tools.hidden=true;
  const hint=node(tools,'small');
  const grow=action(tools,'',()=>{if(!item.locked&&source.hint)expand(source.hint.patch);},'mesh-grow');
  const modes=node(tools,'div',undefined,'scan-row');
  const compare=action(modes,'Ver puntos',()=>show(!object.visible),'mesh-compare');
  const wire=action(modes,'Triángulos',()=>{
    if(mark||borders){mark=borders=false;draw();}
    object.material.wireframe=!object.material.wireframe;
    object.material.vertexColors=object.material.wireframe?THREE.NoColors:THREE.VertexColors;
    object.material.color.setHex(object.material.wireframe?0x70dfc5:0xffffff);
    object.material.needsUpdate=true;engine.dirty=true;
    wire.setAttribute('aria-pressed',String(object.material.wireframe));
  },'mesh-wire');
  function select(parent,label,name,options,value,fn){
    const control=node(node(parent,'label',label),'select');
    control.name=name;control.disabled=item.locked;
    for(const [key,title] of options)node(control,'option',title).value=key;
    control.value=String(value);
    if(fn)control.onchange=()=>{if(configure(fn(control.value)))build(true);};
    return control;
  }
  const repair=action(tools,'Recuperar con IA',()=>{
    if(item.locked)return;
    if(!enhanced&&settings().neural){
      if(configure({neural:false})){reason='';info();}
      return;
    }
    if(!enhanced){adding=true;build(true,true);return;}
    const active=source!==enhanced;
    if(!configure({neural:active}))return;
    source=active?enhanced:base;mark=borders=false;paint(false);draw();
  },'mesh-neural');
  const audit=node(tools,'small',undefined,'mesh-review');
  audit.setAttribute('role','status');
  const highlight=action(tools,'Resaltar aportes de IA',()=>{
    if(object.material.wireframe)wire.click();
    borders=false;mark=!mark;
    draw();
  },'mesh-highlight');
  const inspect=room&&action(tools,'Resaltar bordes abiertos',()=>{
    if(object.material.wireframe)wire.click();
    mark=false;borders=!borders;draw();
  },'mesh-borders');
  const grid=node(tools,'div',undefined,'mesh-grid');
  select(grid,'Detalle','mesh-detail',[['normal','Normal'],['fine','Fino']],settings().detail,detail=>({detail}));
  select(grid,'Suavizado','mesh-smooth',[[0,'Sin suavizar'],[1,'Suave'],[3,'Intenso']],settings().smooth,v=>({smooth:Number(v)}));
  const clean=action(tools,'Filtrar fragmentos pequeños',()=>{
    if(configure({cleanup:!settings().cleanup})){
      clean.setAttribute('aria-pressed',String(settings().cleanup));build(true);
    }
  },'mesh-clean');
  clean.setAttribute('aria-pressed',String(settings().cleanup));clean.disabled=item.locked;
  if(calibrated().length){
    const photos=action(tools,'Afinar color con fotos',()=>{
      if(configure({photos:settings().photos===false})){
        photos.setAttribute('aria-pressed',String(settings().photos!==false));build(true);
      }
    },'mesh-photos');
    photos.setAttribute('aria-pressed',String(settings().photos!==false));photos.disabled=item.locked;
  }
  const edit=node(tools,'div',undefined,'mesh-grid');
  const erase=action(edit,'Borrador',()=>paint(!brush),'mesh-erase');
  const size=select(edit,'Radio del borrador','mesh-radius',[[.02,'2 %'],[.05,'5 %'],[.1,'10 %']],.05);
  const back=action(tools,'Deshacer borrado',()=>{
    if(configure({erase:settings().erase.slice(0,-1)}))draw();
  },'mesh-back');
  const help=node(tools,'small','');
  const save=action(tools,'Descargar GLB',()=>saveCopy(false),'mesh-download');
  const library=importFile&&action(tools,room?'Usar en el recorrido':'Añadir a Recursos',()=>saveCopy(true),'mesh-library');
  if(room&&library)node(tools,'small','Guarda una copia en Recursos y vincúlala a la visita. Si editas la copia, vuelve a vincularla. Revisa las medidas tras cambiar la superficie.');
  node(tools,'small','El GLB guarda la malla y sus colores. Guarda el recorrido para conservar los ajustes y borrados editables.');
  function paint(active){
    brush=active;press=null;
    erase.setAttribute('aria-pressed',String(brush));
    canvas.style.cursor=brush?'crosshair':'';
    help.textContent=brush?'Toca una zona para retirarla. Arrastra para girar. El borrado afecta a todas las caras dentro del radio.':
      'El borrador solo modifica la copia 3D. Las partes sin apoyo suficiente quedan abiertas.';
  }
  function show(model){
    if(!object)return;
    object.visible=model;world.visible=!model;
    viewport.classList.add('mesh-open');
    engine.inspectVolume(room?null:item,!room);
    if(engine.selectionBox)engine.selectionBox.visible=false;
    compare.textContent=model?'Ver puntos':'Ver malla';
    wire.disabled=!model;erase.disabled=!model||item.locked;
    if(!model)paint(false);
    engine.dirty=true;
  }
  function clearMarkers(){
    if(!markers)return;
    object.remove(markers);markers.geometry.dispose();markers.material.dispose();markers=null;
    object.material.polygonOffset=false;
  }
  function disposeObject(){
    clearMarkers();
    if(object){
      engine.content.remove(object);object.geometry.dispose();object.material.dispose();
      object=null;world.visible=true;viewport.classList.remove('mesh-open');engine.dirty=true;
    }
    paint(false);source=preview=base=enhanced=null;mark=borders=adding=false;reason='';
  }
  function reset(text){
    worker?.terminate();worker=null;busy=false;
    disposeObject();start.textContent=title();tools.hidden=true;
    if(text){feedback.textContent=text;restore();}
  }
  function info(){
    const number=n=>n.toLocaleString('es-EC');
    feedback.textContent=number(preview.positions.length/3)+' vértices · '+number(preview.triangles.length/3)+' triángulos · '+
      number(source.used)+' de '+number(source.samples)+' muestras utilizadas. Escala relativa.';
    grow.hidden=hint.hidden=!source.hint;
    if(source.hint){
      const {percent,edge}=source.hint;
      hint.textContent=percent+' % de los puntos junto al borde '+edge+'. Revisa si la caja corta el objeto. Ampliarla puede incluir fondo.';
      grow.textContent='Ampliar borde '+edge;grow.disabled=item.locked;
    }
    if(source.painted!==undefined)feedback.textContent+=source.painted?
      ' Color afinado en '+Math.round(100*source.painted/(base.positions.length/3))+' % de los vértices iniciales.':' Se conserva el color de la nube.';
    const active=source===enhanced;
    repair.textContent=active?'Usar malla base':enhanced?'Aplicar mejora de IA':settings().neural?'Desactivar IA':'Recuperar con IA';
    repair.setAttribute('aria-pressed',String(!!settings().neural));
    repair.disabled=item.locked||(!settings().neural&&calibrated().length<2);
    highlight.hidden=!active;highlight.setAttribute('aria-pressed',String(mark));
    if(active){
      const {views,holes,details,relief,room:zones}=source.report;
      audit.textContent='IA · '+views+' vistas · '+holes+' huecos reparados · '+number(details)+' vértices de detalle ('+number(relief)+' con relieve) antes del borrado. '+
        (mark?'Dorado indica relleno y turquesa indica detalle. El GLB conserva los colores reales de la malla.':'Revisa las zonas estimadas antes de exportar.');
      if(zones){
        audit.textContent+=' Orientación estimada antes del borrado · Pared '+zones.wall+' · Suelo '+zones.floor+
          ' · Techo '+zones.ceiling+' · Inclinada '+zones.inclined+'.';
        if(zones.limited)audit.textContent+=' Límite de cálculo. Revisa por zonas.';
      }
    }else audit.textContent=reason||(calibrated().length<2?'Para recuperar zonas se necesitan al menos dos vistas calibradas y el eje Y vertical.':
      enhanced?'Malla base. La mejora está disponible para comparar.':'Analiza hasta '+(room?'ocho':'cuatro')+' fotos en este equipo. Solo propone cambios con apoyo de varias vistas.');
    if(room)inspect.setAttribute('aria-pressed',String(borders));
    if(borders)audit.textContent='En coral aparecen los límites de la malla, incluidos los recortes, los pasos y las zonas sin cobertura. Revisa desde otro ángulo antes de repetir la captura.';
    back.disabled=item.locked||!settings().erase.length;
    back.textContent='Deshacer borrado · '+settings().erase.length;
    save.disabled=!preview.triangles.length;
    if(library)library.disabled=save.disabled;
  }
  function draw(){
    preview=trim(source,settings().erase);
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.BufferAttribute(preview.positions,3));
    const patches=[],colors=mark?preview.colors.slice():preview.colors;
    if(mark)for(let i=0;i<preview.origin.length;i++){
      const k=i*3;
      if(preview.origin[i]===2){
        colors.set([255,176,55],k);
        patches.push(...preview.positions.subarray(k,k+3));
      }else if(preview.origin[i]===1)colors.set([68,246,215],k);
      else colors.fill(35+Math.round(.18*colors[k+1]),k,k+3);
    }
    geometry.setAttribute('color',new THREE.BufferAttribute(colors,3,true));
    geometry.setIndex(new THREE.BufferAttribute(preview.triangles,1));
    if(!object){
      object=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({vertexColors:THREE.VertexColors,side:THREE.DoubleSide}));
      object.quaternion.copy(world.quaternion);
      object.position.fromArray(source.center).applyQuaternion(world.quaternion);object.scale.setScalar(source.scale);
      engine.content.add(object);
      wire.setAttribute('aria-pressed','false');
    }else{object.geometry.dispose();object.geometry=geometry;}
    clearMarkers();
    if(borders){
      const lines=new THREE.BufferGeometry();
      lines.setAttribute('position',new THREE.BufferAttribute(preview.positions,3));
      lines.setIndex(new THREE.BufferAttribute(borderSegments(preview),1));
      markers=new THREE.LineSegments(lines,new THREE.LineBasicMaterial({color:0xff623f,depthWrite:false}));
      object.material.polygonOffset=true;object.material.polygonOffsetFactor=1;object.material.polygonOffsetUnits=1;
      markers.renderOrder=object.renderOrder+1;
      object.add(markers);
    }else if(mark&&patches.length){
      const dots=new THREE.BufferGeometry();
      dots.setAttribute('position',new THREE.Float32BufferAttribute(patches,3));
      markers=new THREE.Points(dots,new THREE.PointsMaterial({size:room?5:8,sizeAttenuation:false,
        color:0xffae36,depthWrite:false}));
      markers.renderOrder=object.renderOrder+1;
      object.add(markers);
    }
    info();show(true);
  }
  function build(reuse=false,neural=item.mesh?!!item.mesh.neural:room&&calibrated().length>=2){
    if(object&&!reuse){reset('Vista cerrada. Se conservan los ajustes.');return;}
    prepare();busy=true;paint(false);tools.hidden=true;start.textContent='Cancelar cálculo';
    feedback.textContent='Reconstruyendo superficie…';
    const fail=text=>{
      if(adding&&object&&base){
        start.click();reason='No se pudo terminar el cálculo local. Se conserva la malla base.';info();
      }else reset(text||'No se pudo preparar la malla.');
    };
    try{
      worker||=new Worker(new URL('scan-mesh-worker.js?v=3',document.baseURI));
      const job=worker;
      worker.onerror=e=>{if(job===worker)fail(e.message);};
      worker.onmessage=({data:reply})=>{
        if(job!==worker||closed)return;
        if(reply.error)return fail(reply.error);
        if(reply.depth){feedback.textContent='Estimando profundidad local · '+reply.depth.done+' de '+reply.depth.total+' fotos';return;}
        if(reply.checking){feedback.textContent='Comprobando huecos y relieve…';return;}
        if(reply.painting){feedback.textContent='Contrastando color con las fotos…';return;}
        if(!reply.mesh&&!reply.preview){
          feedback.textContent=reply.progress===1?'Reconstruyendo superficie…':'Leyendo selección · '+Math.round(reply.progress*100)+' %';
          return;
        }
        try{
          if(!item.mesh&&!item.locked)configure({});
          if(reply.preview)adding=true;
          base=reply.mesh||reply.preview;enhanced=reply.enhanced;reason=reply.reason||'';mark=borders=false;
          if(adding&&enhanced&&!configure({neural:true}))enhanced=null;
          const positionCamera=!reuse&&!object;
          source=enhanced||base;draw();
          if(!reply.preview){adding=busy=false;tools.hidden=false;start.textContent='Cerrar malla';}
          else feedback.textContent='Malla base lista. Comprobando el entorno con IA…';
          if(positionCamera){
            const target=object.position.clone(),direction=new THREE.Vector3();
            if(preview.triangles.length){
              object.geometry.computeBoundingBox();
              object.geometry.boundingBox.getCenter(target).multiplyScalar(source.scale).applyQuaternion(world.quaternion).add(object.position);
            }
            for(const v of data.views)if(v.photo&&!v.photo.sphere)
              direction.add(new THREE.Vector3().fromArray(v.pos).sub(target).normalize());
            if(direction.length()<.1)direction.set(.46,.32,1);
            const pos=direction.setLength(1.68*source.scale/Math.min(1,engine.camera.aspect)).add(target);
            engine.fly({pos:pos.toArray(),target:target.toArray()});
          }
        }catch(e){fail(e.message);}
      };
      const {clip,cuts}=data;
      const views=calibrated().map(({pos,lens,photo})=>{
        const row={pos,lens,right:photo.right,up:photo.up};
        if(neural||settings().photos!==false){
          const url=engine.events.photoURL(photo.asset);
          if(url)row.url=new URL(url,document.baseURI).href;
        }
        return row;
      });
      worker.postMessage({url:new URL(url,document.baseURI).href,meta:engine.meta,state:{clip,cuts,volume:{...item,mesh:settings()}},views,repair:neural,compact:room&&engine.mobile});
    }catch(e){fail(e.message);}
  }
  async function saveCopy(add){
    try{
      if(add&&room&&data.surface&&!window.confirm('¿Usar esta copia en lugar de la superficie actual? La anterior se conserva en Recursos.'))return;
      const saved=preview;
      const blob=objectGlb(saved,item.label,data.up,room?engine.meta:undefined);
      const name=item.label.replace(/[^\p{L}\p{N}-]/gu,'-')+'.glb';
      if(!add){download(blob,name,blob.type);return;}
      library.disabled=true;
      const entry=await importFile(new File([blob],name,{type:blob.type}));
      if(!closed&&room&&saved===preview&&entry?.id){
        attach(entry.id);
        feedback.textContent='Superficie vinculada. Guarda el recorrido, aplica el entorno y vuelve a abrirlo para recorrer la malla.';
      }else if(!closed)feedback.textContent='En Recursos · '+(entry.name||name)+'. Inserta la copia en la escena para moverla, girarla o cambiar su tamaño.';
    }catch(e){feedback.textContent=e.message;}
    finally{if(add&&!closed)library.disabled=!preview?.triangles.length;}
  }
  const listen=(name,fn)=>canvas.addEventListener(name,fn,{signal:events.signal,capture:true});
  listen('pointerdown',e=>{
    press=brush&&e.button===0&&e.isPrimary?[e.pointerId,e.clientX,e.clientY]:null;
  });
  listen('pointercancel',()=>{press=null;});
  listen('pointermove',e=>{
    if(press&&Math.hypot(e.clientX-press[1],e.clientY-press[2])>5)press=null;
  });
  listen('pointerup',e=>{
    const down=press;press=null;
    if(!down||down[0]!==e.pointerId||!object?.visible||busy||Math.hypot(e.clientX-down[1],e.clientY-down[2])>5)return;
    const {erase}=settings();
    if(erase.length>=64){feedback.textContent='Límite de 64 borrados. Deshaz un trazo o ajusta la caja.';return;}
    const r=canvas.getBoundingClientRect(),ray=new THREE.Raycaster();
    ray.setFromCamera({x:(e.clientX-r.left)*2/r.width-1,y:1-(e.clientY-r.top)*2/r.height},engine.camera);
    const hit=ray.intersectObject(object,false)[0];
    if(!hit){feedback.textContent='Toca una zona visible de la malla.';return;}
    const point=world.worldToLocal(hit.point).toArray();
    const radius=Math.min(1,Math.max(source.step*1.3,Number(size.value))*source.scale);
    const strokes=[...erase,[...point,radius]];
    const result=trim(source,strokes);
    if(!result.triangles.length){feedback.textContent='El borrado dejaría la malla vacía. Reduce el radio.';return;}
    if(result.triangles.length!==preview.triangles.length&&configure({erase:strokes}))draw();
  });
  return {
    build,
    invalidate(){reset('Cambió la selección. Crea la malla de nuevo.');},
    dispose(){closed=true;events.abort();reset();}
  };
}

module.exports={editMesh,objectGlb,trim};
