'use strict';
const assert=require('node:assert/strict');

// Real Studio clients using their own subscriptions and paint textures.
// Server-side state alone cannot show whether the second canvas rendered.
exports.run=async function({host,guest:participant,report}){
  const id=await host.call(async()=>{
   const w=context.studio.workshop;
   await w.art.create('portrait','Pintura en grupo');await w.editLayer('add');
   return w.selectedId;
  });
  await participant.until(()=>participant.call(id=>context.studio.workshop.items.find(s=>s.id===id)?.layers?.length===2,id),'El lienzo no se replicó.',24000);
  await participant.call(id=>context.studio.workshop.art.focus(id),id);
  const write=(b,x,color)=>b.call(async(id,x,color)=>{
    const w=context.studio.workshop,layer=w.canvasLayers().at(-1).id;
    w.chooseLayer(layer);
    await w.send('create',{item:{kind:'stroke',boardId:id,layerId:layer,color,width:.009,points:[[x,.1,0],[x,-.1,0]]}});
  },id,x,color);
  const sync=async n=>{
   const state=async b=>{
    await b.until(()=>b.call((id,n)=>context.studio.workshop.view.nodes.get(id)?.painted?.length===n,id,n),'No se pintó el lienzo en la otra sesión.',24000);
    return b.call(id=>context.studio.workshop.view.nodes.get(id).painted.map(s=>[s.id,s.layerId,s.color,s.ownerId]),id);
   };
   const [a,b]=await Promise.all([state(host),state(participant)]);assert.deepEqual(a,b);
   return a;
  };
  const start=Date.now();
  await Promise.all([write(host,-.12,'#ff0000'),write(participant,.12,'#2222cc')]);
  const both=await sync(2);
  report.inkSyncMs=Date.now()-start;
  const pixels=b=>b.call(id=>{
    const c=context.studio.workshop.view.nodes.get(id).node.userData.boardCanvas;
    const p=c.getContext('2d').getImageData(0,Math.floor(c.height/2),c.width,1).data;
    let red=0,blue=0;
    for(let i=0;i<p.length;i+=4){
      if(p[i]>180&&p[i+1]<95&&p[i+2]<95)red++;
      if(p[i+2]>120&&p[i]<95&&p[i+1]<95)blue++;
    }
    return {red,blue};
  },id);
  const [h,p]=await Promise.all([pixels(host),pixels(participant)]);
  report.paintPixels=[h,p];assert(h.red&&h.blue&&p.red&&p.blue,JSON.stringify([h,p]));
  assert.equal(new Set(both.map(s=>s[3])).size,2);console.log('Pintura concurrente visible en ambos navegadores en '+report.inkSyncMs+' ms, incluye la espera de la prueba.');
  await participant.call(()=>context.studio.workshop.undoInk());
  const left=await sync(1);assert.equal(left[0][2].toLowerCase(),'#ff0000');assert.equal((await pixels(host)).blue,0);
  await participant.call(()=>context.studio.workshop.redoInk());assert.deepEqual(await sync(2),both);
  console.log('Dos clientes verificaron los mismos trazos, capas, autores, deshacer y rehacer.');
  const group=await host.call(async id=>{
    const w=context.studio.workshop,e=w.view.nodes.get(id);
    const object=e.planes.find(p=>p.userData.workshopBoard);
    const hit=x=>({object,point:e.frame.localToWorld(e.frame.position.clone().set(x,.035,.037))});
    w.art.focus(id);w.setMedium('oil');
    const tool=w.pointerStroke(null,hit(-.08),{pointerType:'mouse',timeStamp:0,pressure:.5},false);
    if(!w.gesture)throw Error('No se pudo comenzar a pintar.');
    const key=w.gesture.strokeGroup;
    for(let j=1;j<=5;j++)tool.move(hit(-.08+j*.006),{timeStamp:j*35});
    await new Promise(resolve=>setTimeout(resolve,170));
    for(let j=6;j<=9;j++)tool.move(hit(-.08+j*.006),{timeStamp:j*35});
    await w.queue;window.finishTestStroke=async()=>{tool.move(hit(.08),{timeStamp:400});await tool.end(false);await w.queue;};
    return key;
  },id);
  await participant.until(()=>participant.call((id,group)=>context.studio.workshop.view.nodes.get(id)?.painted?.some(s=>s.strokeGroup===group),id,group),'Falta la pincelada en curso.',18000);
  assert(await host.evaluate('!!context.studio.workshop.gesture'));
  await host.evaluate('window.finishTestStroke()');
  await participant.until(()=>participant.call((id,group)=>context.studio.workshop.view.nodes.get(id)?.painted?.some(s=>s.strokeGroup===group&&s.paintOffset>0),id,group),'Falta el final de la pincelada.',18000);
  await host.call(()=>context.studio.workshop.undoInk());
  assert.deepEqual(await sync(2),both);
  report.liveStroke=true;
  console.log('El invitado recibió óleo antes de levantar el pincel. Se deshizo todo el gesto.');
  const copyId=await host.call(async id=>{
    const art=context.studio.workshop.art;
    const key=await art.save(id,'Copia compartida');await art.reopen(key);
    return context.studio.workshop.selectedId;
  },id);
  assert.notEqual(copyId,id);
  await participant.until(()=>participant.call(id=>context.studio.workshop.view.nodes.get(id)?.painted?.length===2,copyId), 'No se recibió la copia.',24000);
  report.sharedCopy=true;

};