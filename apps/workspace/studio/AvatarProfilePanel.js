import * as THREE from 'three';
import {createAvatar} from '../../../packages/tools/collaboration/src/Avatar.js';
import {HUMAN_AVATARS} from '../../../packages/tools/collaboration/src/HumanAvatarAssets.js';
import {normalizeAppearance,defaultHumanBase,CLOTHING,EQUIPMENT,PRESETS,applyPreset} from '../../../packages/tools/collaboration/shared/avatar-appearance.cjs';

const node=(tag,text,parent,className)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(className)n.className=className;if(parent)parent.appendChild(n);return n;};
const field=(parent,label,type,value='')=>{const row=node('label',label,parent),n=node('input',undefined,row);n.type=type;n.value=value;return n;};
const action=(parent,text,fn)=>{const n=node('button',text,parent);n.type='button';n.addEventListener('click',fn);return n;};

export default function mountAvatarProfile(studio,content){
 const user=studio.client.user,initial=user.avatar||{},configured=initial.configured===true,config={...initial,base:configured?initial.base:defaultHumanBase(initial.presentation)||'',configured:true,appearance:normalizeAppearance(initial.appearance)};
 let disposed=false,avatar=null,angle=0,ready=false,walking=false,walkFrame=null,photoPending=false,photoBlob=null,photoURL=null,profileImage=user.profileImage||null,fitPending=false;
 const current=()=>!disposed&&studio.client.user&&studio.client.user.id===user.id;
 content.dataset.avatarSetup=String(!configured);
 if(!configured)node('p',config.base?'Tu avatar inicial ya está asignado. Personalízalo aquí o elige otra base.':'Elige una base para empezar.',content,'studio-muted');
 const label=node('label','Modelo base',content,'studio-avatar-base-select'),choice=node('select',undefined,label);choice.dataset.avatarAppearance='';
 const empty=node('option','Selecciona una apariencia…',choice);empty.value='';
 for(const row of HUMAN_AVATARS){const option=node('option',row.presentation+' · '+row.label,choice);option.value=row.id;}choice.value=config.base;
 const cards=node('div',undefined,content,'studio-avatar-choices');cards.setAttribute('role','group');cards.setAttribute('aria-label','Modelo base');
 for(const row of HUMAN_AVATARS){const b=action(cards,row.presentation+' · '+row.label,()=>{choice.value=row.id;choice.dispatchEvent(new Event('change'));});b.dataset.avatarChoice=row.id;b.setAttribute('aria-pressed',String(config.base===row.id));}
 const device=node('section',undefined,content,'studio-avatar-device');node('strong','Cómo quieres aparecer en la sala',device);const canCamera=!!(navigator.mediaDevices&&navigator.mediaDevices.getUserMedia)&&!studio.ctx.vrMode;node('p',studio.ctx.vrMode?'Para el visor se recomienda el avatar 3D con cabeza y manos.':canCamera?'Puedes usar tu avatar 3D o solicitar la cámara de este dispositivo. La cámara se abre solo al confirmar Entrar con cámara o al pulsar su botón.':'Se recomienda avatar 3D. La cámara requiere un dispositivo compatible y una conexión HTTPS.',device,'studio-muted');const representation=node('select',undefined,device);representation.dataset.avatarRepresentation='';for(const [value,text]of [['avatar','Avatar 3D personalizado'],['camera','Cámara en directo al entrar']]){const option=node('option',text,representation);option.value=value;option.disabled=value==='camera'&&!canCamera;}representation.value=canCamera&&initial.representation==='camera'?'camera':'avatar';
 const editor=node('div',undefined,content,'studio-avatar-editor'),visual=node('div',undefined,editor,'studio-avatar-visual'),fields=node('div',undefined,editor,'studio-avatar-fields');
 const preview=node('div',undefined,visual,'studio-avatar-preview'),status=node('p','Selecciona una apariencia para ver el rostro y el cuerpo en 3D.',visual,'studio-muted');status.setAttribute('role','status');status.dataset.avatarStatus='';preview.dataset.avatarReady='false';
 const renderer=new THREE.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true});renderer.setPixelRatio(Math.min(2,window.devicePixelRatio||1));renderer.setSize(340,300);renderer.outputEncoding=THREE.sRGBEncoding;preview.appendChild(renderer.domElement);
 const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(35,340/300,.1,20);camera.position.set(.25,.01,-1.05);camera.lookAt(0,-.06,0);scene.add(new THREE.HemisphereLight(0xffffff,0x334455,1.5));const light=new THREE.DirectionalLight(0xffffff,.8);light.position.set(-2,3,-4);scene.add(light);
 const frames={face:[[.25,.01,-1.04],[0,-.071,0]],body:[[.42,-.08,-3.25],[0,-.755,.06]],hands:[[.20,-.47,-1.66],[0,-.655,.04]]};
 const frameView=(view,draw=true)=>{camera.position.fromArray(frames[view][0]);camera.lookAt(new THREE.Vector3().fromArray(frames[view][1]));if(draw)renderer.render(scene,camera);};
 const views=node('div',undefined,visual,'studio-actions');action(views,'Rostro',()=>frameView('face'));action(views,'Cuerpo',()=>frameView('body'));action(views,'Manos',()=>frameView('hands'));
 const rotation=field(visual,'Girar vista previa','range','0');rotation.min='-180';rotation.max='180';rotation.addEventListener('input',()=>{angle=Number(rotation.value)*Math.PI/180;if(avatar)avatar.rotation.y=angle;renderer.render(scene,camera);});
 const walk=action(visual,'Ver caminar',()=>{walking=!walking;walk.textContent=walking?'Detener caminata':'Ver caminar';walk.setAttribute('aria-pressed',String(walking));if(walking){const start=performance.now();const animate=now=>{if(disposed||!walking)return;if(avatar&&ready){avatar.userData.rig.update({quaternion:new THREE.Quaternion(),hands:{},mode:'desktop',movement:{speed:1.2,phase:(now-start)/1000*4,time:now/1000}});renderer.render(scene,camera);}walkFrame=requestAnimationFrame(animate);};walkFrame=requestAnimationFrame(animate);}else{cancelAnimationFrame(walkFrame);if(avatar)avatar.userData.rig.update({quaternion:new THREE.Quaternion(),hands:{},mode:'desktop'});renderer.render(scene,camera);}});walk.dataset.avatarWalk='';
 const tabs=node('nav',undefined,fields,'studio-avatar-tabs'),sections=new Map(),tabButtons=new Map();tabs.setAttribute('aria-label','Personalización del avatar');
 function selectTab(key){
  for(const [name,section]of sections){section.hidden=name!==key;tabButtons.get(name).setAttribute('aria-pressed',String(name===key));}
  if(key==='clothing')frameView('body');else if(key==='appearance'||key==='equipment')frameView('face');
 }
 for(const [key,title]of [['appearance','Aspecto'],['equipment','Equipo'],['clothing','Ropa'],['profile','Perfil']]){
  const button=action(tabs,title,()=>selectTab(key));button.dataset.avatarTab=key;tabButtons.set(key,button);
  sections.set(key,node('section',undefined,fields,'studio-avatar-customize'));
 }
 const customize=sections.get('appearance'),equipment=sections.get('equipment'),garments=sections.get('clothing'),profile=sections.get('profile');
 const appearanceControls=[];
 const live=()=>{if(!current()||!avatar)return;avatar.userData.rig.customize(config);renderer.render(scene,camera);preview.dataset.appearance=JSON.stringify(config.appearance);};
 function syncControls(){
  for(const {input,key}of appearanceControls){
   if(key.includes('.')){const [group,field]=key.split('.');input.value=String(Math.round(config.appearance[group][field]*100));}
   else{
    const value=config.appearance[key];
    if(/^#[a-f0-9]{6}$/.test(value)&&![...input.options].some(option=>option.value===value))node('option','Color personalizado',input).value=value;
    input.value=value;
   }
  }
 }
 function options(labelText,key,rows,parent=customize,view){
  const label=node('label',labelText,parent),input=node('select',undefined,label);input.dataset.avatarCustomize=key;
  for(const [value,text]of rows){const o=node('option',text,input);o.value=value;}
  input.addEventListener('change',()=>{config.appearance={...config.appearance,[key]:input.value};if(view)frameView(view,false);live();});
  appearanceControls.push({input,key});return input;
 }
 function sliders(parent,group,rows){
  for(const [key,title]of rows){
   const input=field(parent,title,'range',String(Math.round(config.appearance[group][key]*100)));
   input.min='-100';input.max='100';input.step='1';input.dataset.avatarCustomize=group+'.'+key;
   input.addEventListener('input',()=>{config.appearance={...config.appearance,[group]:{...config.appearance[group],[key]:Number(input.value)/100}};live();});
   appearanceControls.push({input,key:group+'.'+key});
  }
 }
 options('Tono de piel','skinTone',[['original','Original'],['#f0cdb5','Claro rosado'],['#dfb190','Claro cálido'],['#c4916c','Medio'],['#aa7755','Moreno'],['#805439','Oscuro cálido'],['#543b2d','Oscuro profundo']]);
 options('Forma del cabello','hairStyle',[['original','Peinado original'],['compact','Más corto y compacto'],['volume','Más volumen']]);
 options('Color del cabello','hairColor',[['original','Original'],['#181514','Negro'],['#503522','Castaño oscuro'],['#88603b','Castaño claro'],['#c6a15d','Rubio'],['#9b492e','Cobrizo'],['#aaa8a0','Canoso']]);
 options('Color de ojos','eyeColor',[['original','Original'],['#66452c','Marrón'],['#98a268','Avellana'],['#54775c','Verde'],['#507fa6','Azul'],['#929a9e','Gris']]);
 const faceGroup=node('details',undefined,customize);node('summary','Proporciones del rostro',faceGroup);
 sliders(faceGroup,'face',[['width','Ancho del rostro'],['jaw','Mandíbula'],['nose','Relieve de la nariz'],['height','Altura del rostro'],['cheeks','Pómulos'],['chin','Mentón'],['ears','Tamaño de las orejas']]);
 const buildGroup=node('details',undefined,customize);node('summary','Proporciones del cuerpo',buildGroup);
 buildGroup.addEventListener('toggle',()=>{if(buildGroup.open)frameView('body');});
 sliders(buildGroup,'body',[['build','Complexión'],['shoulders','Ancho de hombros']]);
 const wardrobe=node('label','Conjuntos por profesión',garments),uniform=node('select',undefined,wardrobe);
 uniform.dataset.avatarUniform='';node('option','Elige un conjunto…',uniform).value='';
 PRESETS.forEach(([label],index)=>{node('option',label,uniform).value=String(index);});
 uniform.addEventListener('change',()=>{if(uniform.value==='')return;config.appearance=applyPreset(config.appearance,Number(uniform.value));uniform.value='';syncControls();frameView('body',false);live();});
 options('Prenda','outfitStyle',CLOTHING,garments,'body');
 for(const [label,key,view]of [['Cabeza','headwear','face'],['Gafas','eyewear','face'],['Mascarilla','facewear','face'],['Guantes','gloves','hands'],['Chaleco','vest','body']])options(label,key,EQUIPMENT[key],equipment,view);
 const clothing=[['original','Original'],['#263c56','Azul marino'],['#457f96','Azul'],['#2f6556','Verde'],['#c7b54f','Amarillo'],['#b84c34','Terracota'],['#623f6b','Violeta'],['#3c3c40','Gris oscuro'],['#c5bfb2','Beige claro']];
 options('Color de la prenda superior','topColor',clothing,garments);options('Color de la prenda inferior','bottomColor',clothing,garments);
 action(customize,'Restablecer personalización',()=>{config.appearance=normalizeAppearance();syncControls();live();});syncControls();
 const bodyLabel=node('label','Representación en la sala',profile),body=node('select',undefined,bodyLabel);for(const [value,text]of [['upper','Torso y brazos · recomendado'],['tracked','Cabeza y manos'],['complete','Cuerpo completo cuando haya datos']]){const option=node('option',text,body);option.value=value;}body.value=config.bodyMode||'upper';
 node('p','En RV, las piernas requieren datos de seguimiento corporal.',profile,'studio-muted');
 const color=field(profile,'Color de identificación','color',config.bodyColor||'#5cead5'),name=field(profile,'Nombre visible','text',user.displayName);name.maxLength=80;
 const section=node('section',undefined,profile,'studio-avatar-photo');node('strong','Foto de perfil · opcional',section);const picture=node('img',undefined,section);picture.alt='Vista previa de tu foto de perfil';picture.hidden=!profileImage;if(profileImage)picture.src=profileImage;
 const upload=field(section,'Cargar foto JPG, PNG o WebP','file');upload.accept='image/jpeg,image/png,image/webp';upload.dataset.profilePhoto='';
 const photoStatus=node('p','Usa tu foto para sugerir proporciones del rostro y colores. El análisis se hace en este dispositivo.',section,'studio-muted');photoStatus.setAttribute('role','status');
 const fitButton=action(section,'Ajustar rostro desde esta foto',async()=>{
  if(!current()||fitPending||photoPending||picture.hidden)return;
  if(!config.base){photoStatus.textContent='Selecciona una apariencia base y vuelve a aplicar la foto.';choice.focus();return;}
  const source=picture.src,base=config.base,draft=config.appearance;
  fitPending=true;fitButton.disabled=true;save.disabled=true;photoStatus.textContent='Preparando el análisis local de la foto…';
  try{
   await picture.decode();
   const module=await import(/* webpackChunkName: "avatar-photo-fit" */ '../../../packages/tools/collaboration/src/AvatarPhotoFit.js');
   if(!current()||picture.src!==source)return;
   const fit=await module.fitPhoto(picture,document.baseURI);
   if(!current()||picture.src!==source)return;
   if(base!==config.base||draft!==config.appearance){photoStatus.textContent='Cambió el avatar durante el análisis. Puedes volver a aplicar la foto.';return;}
   config.appearance=normalizeAppearance({...draft,...fit,face:{...draft.face,...fit.face}});
   syncControls();live();photoStatus.textContent='Ajustes aplicados a la vista previa. Revisa el rostro y guarda cuando esté listo.';
  }catch(failure){if(current()&&picture.src===source)photoStatus.textContent=failure.message||'No se pudo ajustar el rostro. Prueba con otra foto.';}
  finally{fitPending=false;if(current()){fitButton.disabled=picture.hidden||photoPending;save.disabled=!ready||photoPending;}}
 });fitButton.dataset.avatarPhotoFit='';fitButton.disabled=picture.hidden;
 const remove=action(section,'Quitar foto',()=>{photoBlob=null;profileImage=null;if(photoURL)URL.revokeObjectURL(photoURL);photoURL=null;picture.removeAttribute('src');picture.hidden=true;upload.value='';fitButton.disabled=true;photoStatus.textContent='Foto retirada de la vista previa.';});
 const error=node('p','',fields,'studio-error');error.setAttribute('role','alert');
 const save=action(fields,studio.avatarSession?(representation.value==='camera'?'Guardar y entrar con cámara':'Guardar y entrar con avatar'):configured?'Guardar avatar':'Guardar y continuar',()=>studio.guard(async()=>{
  if(!current()||!ready||photoPending||fitPending||!HUMAN_AVATARS.some(row=>row.id===config.base))return;
  error.textContent='';save.disabled=true;
  try{
   if(photoBlob){const asset=await studio.client.uploadProfilePhoto(photoBlob);if(!current())return;profileImage=asset.url;}
   await studio.client.updateProfile({avatar:{...config,configured:true,representation:representation.value,bodyMode:body.value,bodyColor:color.value,skinColor:config.appearance.skinTone==='original'?config.skinColor:config.appearance.skinTone},displayName:name.value,profileImage});if(!current())return;
   await studio.avatarSaved();
  }catch(failure){if(current()){error.textContent=failure.message;save.disabled=!ready;}}
 }));representation.addEventListener('change',()=>{if(studio.avatarSession)save.textContent=representation.value==='camera'?'Guardar y entrar con cámara':'Guardar y entrar con avatar';});save.dataset.avatarSave='';save.className='studio-primary';save.disabled=true;
 function render(){
  ready=false;save.disabled=true;if(avatar){scene.remove(avatar);avatar.userData.dispose();avatar=null;}preview.dataset.avatarReady='false';
  for(const b of cards.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.avatarChoice===config.base));
  renderer.render(scene,camera);if(!config.base){status.textContent='Selecciona una apariencia para ver el rostro y el cuerpo en 3D.';return;}
  const model=avatar=createAvatar({...config,bodyMode:'complete'});scene.add(model);status.textContent='Cargando vista previa 3D…';
  model.userData.ready.then(()=>{if(!current()||avatar!==model)return;ready=model.userData.rig.status==='ready';model.rotation.y=angle;model.userData.rig.update({quaternion:new THREE.Quaternion(),hands:{},mode:'desktop'});renderer.render(scene,camera);preview.dataset.avatarReady=String(ready);preview.dataset.appearance=JSON.stringify(config.appearance);status.textContent=ready?'Vista previa de tu apariencia. Puedes cambiarla antes de guardar.':model.userData.rig.error;save.disabled=!ready||photoPending||fitPending;});
 }
 choice.addEventListener('change',()=>{config.base=choice.value;render();});selectTab('appearance');render();
 upload.addEventListener('change',async()=>{
  const file=upload.files&&upload.files[0];if(!file)return;photoPending=true;upload.disabled=true;save.disabled=true;remove.disabled=true;fitButton.disabled=true;
  let sourceURL;
  try{
   if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>8*1024*1024)throw Error('Selecciona una foto JPG, PNG o WebP de hasta 8 MiB.');
   sourceURL=URL.createObjectURL(file);const image=new Image();image.src=sourceURL;await image.decode();if(!current())return;
   const size=Math.min(image.naturalWidth,image.naturalHeight);if(!size)throw Error('No se pudo leer la foto.');const canvas=document.createElement('canvas');canvas.width=512;canvas.height=512;const c=canvas.getContext('2d');c.fillStyle='#ffffff';c.fillRect(0,0,512,512);c.drawImage(image,(image.naturalWidth-size)/2,(image.naturalHeight-size)/2,size,size,0,0,512,512);
   const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.85));if(!current())return;if(!blob||blob.size>256*1024)throw Error('No se pudo preparar la foto. Prueba con otra imagen.');
   if(photoURL)URL.revokeObjectURL(photoURL);photoBlob=blob;photoURL=URL.createObjectURL(blob);picture.src=photoURL;picture.hidden=false;photoStatus.textContent='Foto preparada. Puedes usarla para ajustar el rostro antes de guardar.';
  }catch(failure){if(current()){photoStatus.textContent=failure.message;upload.value='';}}
  finally{if(sourceURL)URL.revokeObjectURL(sourceURL);photoPending=false;if(current()){upload.disabled=false;remove.disabled=false;fitButton.disabled=picture.hidden||fitPending;save.disabled=!ready||fitPending;}}
 });
 return()=>{disposed=true;cancelAnimationFrame(walkFrame);if(photoURL)URL.revokeObjectURL(photoURL);if(avatar)avatar.userData.dispose();renderer.dispose();};
}
