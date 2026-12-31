import * as T from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {V,color,canvasMap} from './RoomKit.js';
import {cardiacStudy} from './CardiacStudy.js';

const systems=['Esqueleto','Músculos','Órganos','Vasos','Nervios'];
const terms={
  spine_cervical:'Vértebras cervicales',sternum:'Esternón',foot:'Huesos del pie',hand:'Huesos de la mano',
  spine_thoracic:'Vértebras torácicas',skull:'Cráneo',spine_lumbar:'Vértebras lumbares',teeth:'Dientes',
  mandible:'Mandíbula',clavicle:'Clavícula',ribs:'Costillas',femur:'Fémur',lower_leg:'Tibia y peroné',
  pelvis:'Pelvis',humerus:'Húmero',patella:'Rótula',forearm:'Radio y cúbito',scapula:'Escápula',
  chest_muscles:'Músculos del tórax',foot_muscles:'Músculos del pie',hand_muscles:'Músculos de la mano',
  deltoid:'Deltoides',trapezius:'Trapecio',diaphragm:'Diafragma',pelvic_floor:'Suelo pélvico',
  intercostals:'Intercostales',forearm_muscles:'Músculos del antebrazo',neck_muscles:'Músculos del cuello',
  calf:'Pantorrilla',upper_arm_muscles:'Músculos del brazo',back_muscles:'Músculos del dorso',
  adductors:'Aductores',shin_muscles:'Músculos anteriores de la pierna',abdominal_muscles:'Abdominales',
  gluteal:'Glúteos',iliopsoas:'Iliopsoas',rotator_cuff:'Manguito rotador',shoulder_muscles:'Músculos del hombro',
  quadriceps:'Cuádriceps',hamstrings:'Isquiotibiales',lung:'Pulmón',brain:'Cerebro',heart:'Corazón',liver:'Hígado',
  appendix:'Apéndice',colon:'Colon',cerebellum:'Cerebelo',eye:'Ojo',gallbladder:'Vesícula biliar',larynx:'Laringe',
  small_intestine:'Intestino delgado',esophagus:'Esófago',adrenal:'Glándula suprarrenal',tongue:'Lengua',
  brainstem:'Tronco encefálico',pharynx:'Faringe',kidney:'Riñón',thymus:'Timo',bronchi:'Bronquios',
  salivary_glands:'Glándulas salivales',ureter:'Uréter',pancreas:'Páncreas',pituitary:'Hipófisis',
  spleen:'Bazo',stomach:'Estómago',trachea:'Tráquea',bladder:'Vejiga',breast:'Glándula mamaria',uterus:'Útero',
  ovary:'Ovario',fallopian_tubes:'Trompas uterinas',vagina:'Vagina',aorta:'Aorta',veins_thorax:'Venas torácicas',
  arteries_thorax:'Arterias torácicas',coronary_arteries:'Arterias coronarias',arteries_pelvis:'Arterias pélvicas',
  arteries_head:'Arterias de la cabeza',arteries_abdomen:'Arterias abdominales',veins_abdomen:'Venas abdominales',
  veins_arm:'Venas del brazo',veins_leg:'Venas de la pierna',arteries_leg:'Arterias de la pierna',
  arteries_arm:'Arterias del brazo',veins_pelvis:'Venas pélvicas',pulmonary_vessels:'Vasos pulmonares',
  vena_cava_inferior:'Vena cava inferior',carotid:'Carótida',vena_cava_superior:'Vena cava superior',
  spinal_cord:'Médula espinal',cranial_nerves:'Nervios craneales'
};
const hues={brain:'#f3c2b1',eye:'#f3ede0',trachea:'#9ecaca',bronchi:'#afd3ce',cerebellum:'#e5ad9c',
  lung:'#d89091',heart:'#ca393b',liver:'#8c3740',spleen:'#863358',kidney:'#a44440',small_intestine:'#d69677',
  colon:'#ecac8b',stomach:'#d47971',gallbladder:'#8ca263',pancreas:'#ebbb76',bladder:'#e7af81'};
function gallery(k,heart){
  const {root,box,cyl,shadow,mesh,panel,sign,group,batch}=k;
  const stage=group(root);stage.name='Anfiteatro';
  const neon='#6adccc/lit',dark='#0c1926';
  for(let i=0;i<32;i++){
    const a=i*Math.PI/16;
    const bay=group(stage);bay.rotation.y=a;
    box(bay,i%4===0?'#193b4c':'#142c3e',0,2,-4.54,.887,4,.08);
    box(bay,dark,.439,2,-4.475,.022,4,.036);
    if(i%4===2)box(bay,neon,.43,2,-4.43,.021,3.48,.04);
    for(const y of [.2,3.77])box(bay,'#4b7480/lit',0,y,-4.47,.89,.014,.03);
    for(const m of [...bay.children]){
      m.position.applyQuaternion(bay.quaternion);m.quaternion.copy(bay.quaternion);stage.add(m);
    }
    stage.remove(bay);
  }
  for(const h of [.023,3.92]){
    cyl(stage,dark,0,h,0,1.53,.038);
    for(const r of [1.16,1.43]){
      mesh(stage,new T.TorusBufferGeometry(r,.011,8,100),neon,0,h>.5?h-.03:h+.03,0).rotation.x=Math.PI/2;
    }
  }
  const ticks=canvasMap(1024,1024,g=>{
    g.translate(512,512);
    for(let i=0;i<144;i++){
      g.fillStyle=i%6?'#5a859699':'#aae9ff';g.fillRect(-1,414,2,i%6?13:32);g.rotate(Math.PI/72);
    }
  });
  panel(stage,ticks,0,.06,0,3.14,3.14,true).rotation.x=-Math.PI/2;
  shadow(stage,0,0,1.7,.95,.065);
  for(const s of [-1,1]){
    sign(stage,s<0?'SALUD   /   0'+(heart?2:1):heart?'CARDIOLOGÍA':'ANATOMÍA',s*2.37,2.32,-3.62,1.75,.27).rotation.y=-s*.59;
    const datum=canvasMap(256,1024,g=>{
      g.fillStyle='#87c8cc';g.font='24px monospace';
      for(let i=0;i<81;i++){g.fillRect(90,12+i*12, i%10?14:47,2);if(i%10===0)g.fillText(String(80-i).padStart(2,'0'),150,21+i*12);}
    });
    panel(stage,datum,s*1.48,1.78,-2.2,.56,2.72,true);
  }
  batch(stage);
  return stage;
}
async function human(k,opts,pivot){
  const r=await fetch(new URL('modules/salud/assets/body.glb',document.baseURI),{signal:opts.signal});
  if(!r.ok)throw Error('Anatomía no disponible');
  const data=await r.arrayBuffer();
  const body=await new Promise((res,rej)=>new GLTFLoader().parse(data,'',g=>res(g.scene),rej));
  if(opts.signal.aborted){
    body.traverse(m=>{if(m.isMesh){m.geometry.dispose();m.material.dispose();}});return;
  }
  body.name='Anatomía integrada';
  const parts=[],bounds=new T.Box3().setFromObject(body);
  pivot.add(body);
  const center=bounds.getCenter(V()),height=bounds.getSize(V()).y;
  const keys=['skeleton','muscles','organs','vessels','nerves'];
  let directory=-1,page=0;
  let selected=-1,isolated=false,ghost=true;
  const visible=systems.map(()=>true);
  for(const layer of body.children){
    const i=keys.indexOf(layer.name);
    for(const m of layer.children){
      const name=m.name.replace(/_[lr]$/,''),side=m.name.endsWith('_l')?' · izq.':m.name.endsWith('_r')?' · der.':'';
      const hex=['#f2e3c9','#b74842',hues[name]||'#cd806e',/^ve(in|na)/.test(name)?'#337ddb':'#e93537','#ffcb44'][i];
      m.userData.layer=i;m.userData.label=terms[name]+side;
      m.geometry.computeVertexNormals();m.geometry.computeBoundingBox();
      m.material.dispose();
      m.material=new T.MeshPhongMaterial({color:color(hex),side:T.DoubleSide,shininess:i?28:9,specular:color('#676369')});
      k.pick(m,'part:'+parts.length);parts.push(m);
    }
  }
  function update(){
    body.position.copy(center).multiplyScalar(-1);
    body.scale.setScalar(1);
    if(isolated){
      const b=parts[selected].geometry.boundingBox;
      const s=.62*height/b.getSize(V()).length();
      body.scale.setScalar(s);body.position.copy(b.getCenter(V())).multiplyScalar(-s);
    }
    parts.forEach((m,j)=>{
      const layer=m.userData.layer;
      m.visible=isolated?j===selected:visible[layer];
      const faded=!isolated&&j!==selected&&ghost&&layer<2;
      const mat=m.material;
      mat.transparent=faded;mat.depthWrite=!faded;mat.opacity=faded?(layer===0?.44:.14):1;
      mat.side=faded?T.FrontSide:T.DoubleSide;
      mat.emissive.copy(color(j===selected?'#239281':'#000000'));
      mat.needsUpdate=true;
    });
  }
  update();
  return {height,update,parts,panel(){
    if(directory>=0){
      const indices=parts.map((p,i)=>p.userData.layer===directory?i:-1).filter(i=>i>=0);
      indices.sort((i,j)=>parts[i].userData.label.localeCompare(parts[j].userData.label,'es'));
      const pages=Math.ceil(indices.length/6);
      const choices=indices.slice(page*6,page*6+6).map(i=>['find:'+i,parts[i].userData.label,i===selected]);
      const rows=[systems.map((name,i)=>['section:'+i,name,i===directory]),choices.slice(0,3)];
      if(choices.length>3)rows.push(choices.slice(3));
      rows.push([['prevPage','‹ Página'],['index','Volver al cuerpo'],['nextPage','Página ›']]);
      return {title:'Índice   /   '+systems[directory]+'   ·   '+(page+1)+' de '+pages,
        description:'Elige una pieza para ampliarla. Pulsa Conjunto para ver dónde se sitúa.',rows};
    }
    const m=parts[selected];
    return {title:m?m.userData.label+'   /   '+systems[m.userData.layer]:'Cuerpo humano   /   '+parts.filter(m=>m.visible).length+' estructuras',
      description:m?'La izquierda y la derecha corresponden al cuerpo. Aísla la pieza para ampliarla.':'Toca una estructura o combina capas. Arrastra para girar el cuerpo.',
      rows:[systems.map((label,i)=>['layer:'+i,label,visible[i]]),
        [['ghost','Trasluz',ghost],['prev','‹ Anterior'],['next','Siguiente ›'],['isolate',isolated?'Conjunto':'Aislar',isolated],['reset','Todo']]]};
  },perform(id){
    if(id==='index'){directory=directory>=0?-1:parts[selected]?.userData.layer??2;page=0;}
    if(id.startsWith('section:')){directory=+id.slice(8);page=0;}
    if(id==='nextPage'||id==='prevPage'){
      const pages=Math.ceil(parts.filter(m=>m.userData.layer===directory).length/6);
      page=(pages+page+(id==='nextPage'?1:-1))%pages;
    }
    if(id.startsWith('find:')){
      directory=-1;selected=+id.slice(5);isolated=true;
      visible[parts[selected].userData.layer]=true;
    }
    if(id==='reset'){selected=-1;isolated=false;ghost=true;visible.fill(true);}
    if(id==='ghost'){ghost=!ghost;isolated=false;}
    if(id.startsWith('layer:')){
      const i=+id.slice(6);
      if(visible.filter(Boolean).length===1&&visible[i])visible.fill(true);
      else visible[i]=!visible[i];
      isolated=false;selected=-1;
      if(!visible[2]&&!visible[3]&&!visible[4])ghost=false;
    }
    if(id.startsWith('part:'))selected=+id.slice(5);
    if(id==='isolate'){
      if(selected<0)selected=parts.findIndex(m=>m.visible);
      isolated=!isolated;
    }
    if(id==='prev'||id==='next'){
      const indices=parts.map((m,j)=>visible[m.userData.layer]?j:-1).filter(j=>j>=0);
      const now=indices.indexOf(selected);
      selected=indices[((now<0&&id==='prev'?0:now)+(id==='prev'?-1:1)+indices.length)%indices.length];
    }
    update();
  }};
}

export async function anatomyStudio(k,opts,id){
  const heart=id==='corazon';
  const stage=gallery(k,heart);
  const pivot=k.group(k.root,0,1.82,0);
  const floor=k.root.getObjectByName('Suelo clínico');
  const study=await (heart?cardiacStudy:human)(k,opts,pivot);
  if(!study)return;
  let yaw=0,pitch=0,zoom=1,spin=false;
  function rotate(dx,dy){
    yaw+=dx;pitch=T.Math.clamp(pitch+dy,-1.38,1.38);
    pivot.rotation.set(pitch,yaw,0,'YXZ');
  }
  return {rotate,panel(){
    const p=study.panel();
    if(!study.inside&&p.rows[0][0][0]!=='section:0'){
      const row=[['left','↶'],['spin',spin?'Detener':'Girar',spin],['right','↷'],['out','−'],['in','+']];
      if(!heart)row.splice(1,1,['index','Índice']);
      if(opts.can(heart?'cuerpo':'corazon'))row.push(heart?['visit:cuerpo','Cuerpo']:['visit:corazon','Corazón']);
      p.rows.push(row);
    }
    return p;
  },perform(key){
    if(key==='left'||key==='right')rotate(key==='left'?-.4:.4,0);
    else if(key==='spin')spin=!spin;
    else if(key==='in'||key==='out')zoom=T.Math.clamp(zoom*(key==='in'?1.24:1/1.24),.52,2.6);
    else{
      if(key==='reset'||key==='inside'){yaw=pitch=0;rotate(0,0);zoom=1;spin=false;}
      study.perform(key);
    }
  },tick(dt,compact,vr){
    if(spin)rotate(dt*.43,0);
    const size=(heart?2.26:2.72)*(compact?(heart?.61:.62):1)*zoom;
    pivot.position.y=compact?2.12:heart?1.89:2.01;
    pivot.scale.setScalar(size/study.height);
    pivot.visible=stage.visible=!study.inside;
    // Keep the physical floor for walking while allowing the ventricular wall
    // to surround the viewer below eye level.
    floor.material.colorWrite=floor.material.depthWrite=!study.inside;
    study.tick?.(dt,compact,vr);
  }};
}
