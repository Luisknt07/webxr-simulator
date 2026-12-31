import {floatingGuide} from './FloatingGuide.js';
import surfaces from '../tools/collaboration/shared/workshop-surfaces.cjs';

// Keep the centre of each screen, the board and the travel targets free.
// The cards use the same workshop and travel callbacks as the 3D controls.
function workshop(ctx){return ctx.workshop || ctx.studio?.workshop;}
function panel(ctx,kind,id){
  return workshop(ctx)?.view?.nodes.get(surfaces.itemId(kind,'custom-museum-'+id));
}
function use(ctx,id){
  const w=workshop(ctx);
  const entry=panel(ctx,id==='board'?'board':'browser',id);
  if(!entry || !w)return;
  entry.bar?.setMode('open');
  if(id==='board'&&!w.editable)return w.studio.message('Para dibujar, entra como participante.');
  Promise.resolve(w.stationAction(id==='board'?'draw':'browser',entry.item.id))
    .catch(error=>w.studio.message(error.message));
}

// Preserve the original gallery's authored positions and captions. During
// playback replace its passive labels, then put them back for editing.
export function originalGuide(ctx,hall,meet){
  const cards=monitorCards(ctx,meet),hidden=[];
  hall.traverse(node=>{
    if(!/^infopanel\d+$/.test(node.name)||!node.visible)return;
    const data=node.userData;
    const info=(data.editorBehaviors||data.editorDefaultBehaviors)?.find(b=>b.type==='info'&&b.enabled);
    if(!info?.text)return;
    const welcome=info.messageType==='welcome';
    const point=hall.worldToLocal(node.getWorldPosition(node.position.clone()));
    cards.push({title:info.title,text:info.text,messageType:info.messageType,
      position:point.toArray(),range:info.revealDistance||4,
      ...(welcome?{label:'Sala grupal',run:meet}:{})});
    hidden.push(node);
    node.visible=false;
  });
  const guide=floatingGuide(ctx,hall,cards);
  return {update:guide.update,dispose(){
    guide.dispose();
    for(const node of hidden)node.visible=true;
  }};
}

function monitorCards(ctx,meet,profile,slots=[]){
  const video=slots.find(item=>item?.tool==='web');
  const studio=profile?.studioWall;
  return [
    {title:video?.title||'Monitor de vídeo',position:studio?[studio.web.position[0]-studio.web.width*.26,studio.web.position[1]-studio.web.width*9/32-.38,-6.82]:[.06,2.71,-6.98],range:studio?4.3:3.35,
      ...(studio?{folded:true,width:.78,foldedWidth:1.05}:{}),
      text:profile?.guide?.web||'Selecciona el monitor para reproducir el vídeo. Usa los controles del reproductor para pausar o avanzar.',
      enabled:()=>!!panel(ctx,'browser','web'),label:'Usar monitor',run:()=>use(ctx,'web')},
    {title:'Pantalla compartida',position:[-4.77,1.76,-2.91],range:3.95,
      text:'Para mostrar una ventana a tu equipo, entra primero a la sala. Si ya están conectados, selecciona la pantalla para iniciar la presentación.',
      enabled:()=>!!panel(ctx,'browser','presentation'),label:'Sala grupal',run:meet}
  ];
}

export function stationCards(ctx,profile,slots,mounts,activate,meet,welcome,targets){
  const cards=monitorCards(ctx,meet,profile,slots);
  // Photographic galleries put their welcome on the lectern, off the sightline.
  if(!profile.models)cards.push({enabled:()=>!ctx.lobbyMeeting?.expanded,title:profile.heading,text:profile.museum?profile.welcome:welcome,messageType:'welcome',
    position:[2.19,1.43,2.25],portrait:[.66,1.03,3.31],range:4.12,
    label:profile.museum?'Ver ficha':'Sala grupal',run:profile.inspect||meet});
  const board=slots.find(item=>item?.tool==='board');
  cards.push({title:board?.title||'Pizarra',text:'Dibuja o elige Diapositivas, Web o Compartir en la parte superior. Con Editar puedes crear una presentación. Vuelve a Pizarra para recuperar tus trazos.',
    position:profile.studioWall?.board.bench?[-3.76,3.32,profile.studioWall.board.position[2]]:profile.studioWall?[-3.89,3.02,-5.62]:[-3.84,2.87,-5.59],
    ...(profile.studioWall?{folded:true,width:.84,foldedWidth:.94}:{}),range:3.55,label:'Dibujar',run:()=>use(ctx,'board'),
    enabled:()=>workshop(ctx)?.sketchEnabled&&!!panel(ctx,'board','board')});
  const measure=slots.find(item=>item?.tool==='measure');
  if(measure&&!profile.studioWall)cards.push({title:measure.title,text:profile.guide[measure.id],position:[-3.78,1.7,-3.24],
    range:2.45,label:'Medir',run:()=>activate(measure.id),enabled:()=>!!workshop(ctx)?.meterEnabled});
  const bench=profile.studioWall?.board.bench;
  if(profile.studioWall)cards.push({title:'Usar el metro',position:bench?[bench.position[0],1.30,bench.position[2]]:[-3.86,1.64,-3.62],
    text:profile.guide?.[measure?.id]||'Toma el metro de la mesa. Marca dos esquinas de una pieza y compara la distancia con la regla de 100 cm.',
    range:2.85,width:.88,label:'Medir',folded:true,foldedWidth:.92,
    run:()=>measure?activate(measure.id):workshop(ctx).setMode('distance'),enabled:()=>!!workshop(ctx)?.meterEnabled && !!panel(ctx,'board','board')?.bench});
  if(profile.museum)return cards;
  mounts.forEach(({x,z,bubble},i)=>{
    if(bubble)return;
    const slot=targets[i];
    const exhibit=profile.exhibits?.[i] || (slot && [slot.title,slot.guide||profile.guide?.[slot.id]]);
    if(!exhibit)return;
    const [title,text]=exhibit;
    const label=slot?({board:'Dibujar',measure:'Medir',web:'Usar monitor'}[slot.tool]||'Entrar'):'';
    const run=slot?()=>activate(slot.id):undefined;
    cards.push({sample:'sample-'+i,title,text,enabled:()=>!ctx.lobbyMeeting?.expanded,position:[x,2.14,z],range:2.75,width:1,label:slot?.tool==='warehouse'?'Ir a la bodega':label,run,folded:true,foldedWidth:.88});
  });
  return cards;
}
