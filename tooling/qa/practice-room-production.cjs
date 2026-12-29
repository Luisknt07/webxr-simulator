'use strict';
const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const {startFixture,withBrowser,request,completeAvatarOnboarding}=require('./workspace-production.cjs');

async function click(browser,selector){
 const point=await browser.call(selector=>{
  const node=document.querySelector(selector);
  if(!node||node.disabled)throw Error('Control no disponible '+selector);
  node.scrollIntoView({block:'center'});
  const rect=node.getBoundingClientRect(),x=rect.x+rect.width/2,y=rect.y+rect.height/2;
  if(!rect.width||!rect.height||!node.contains(document.elementFromPoint(x,y)))throw Error('Control cubierto '+selector);
  return{x,y};
 },selector);
 for(const type of ['mousePressed','mouseReleased'])await browser.send('Input.dispatchMouseEvent',{type,button:'left',clickCount:1,...point});
}
async function login(browser,origin,username,password){
 await browser.send('Page.navigate',{url:origin+'/play'});
 await browser.until(()=>browser.evaluate('!!document.getElementById("login")'),'Falta el acceso de prueba.');
 await browser.call((username,password)=>{
  const form=document.getElementById('login');form.elements.username.value=username;form.elements.password.value=password;form.requestSubmit();
 },username,password);
 await browser.until(()=>browser.evaluate('!!document.querySelector("[data-practice-id=CEDI-01] summary")'),'No se cargó el catálogo.');
}
async function roomReady(browser){
 await browser.until(()=>browser.evaluate('!!window.context?.studio&&!context.editor.initializing&&!context.editor.loadingProject'),'No se abrió la escena.');
 await browser.evaluate('context.studio.ready');
 await completeAvatarOnboarding(browser);
 await browser.until(()=>browser.evaluate('!!context.studio.room&&!!context.studio.practiceCampaign.activeManifest()'),'No se conectó la práctica en grupo.');
 return browser.call(()=>({
  id:context.studio.room.id,role:context.studio.room.role,code:context.studio.room.code,
  practice:context.studio.practiceCampaign.activeManifest().practiceId,
  actorIds:[...context.editor.simulation.records.keys()].sort(),
  product:context.studio.practiceCampaign.activeManifest().settings.cediData.products[0].name
 }));
}
async function run(){
 const password='Practice-room-'+randomBytes(18).toString('hex');
 const fixture=await startFixture(password,{httpLoopback:true,voice:{enabled:false,key:''}});
 const report={exceptions:[],consoleErrors:[],responses:[],failedRequests:[],screenshots:[]};
 fixture.renderBackend=process.env.STUDIO_QA_ANGLE||'d3d11';
 try{
  const guest=await request(fixture.origin,'/api/studio/register','POST',{username:'qa_practice_guest',displayName:'Participante',password});
  assert.equal(guest.status,201);
  await withBrowser(fixture,report,async host=>{
   console.log('Abriendo el catálogo con la cuenta anfitriona.');await login(host,fixture.origin,'qa_production_owner',password);
   await click(host,'[data-practice-id="CEDI-01"] summary');
   await host.until(()=>host.evaluate('!!document.querySelector(".st-practice-current-step")'),'Falta la ruta obligatoria.');
   assert(await host.evaluate('document.querySelector("[data-practice-setup-pane=guide]").disabled'));
   await host.call(()=>{const field=document.querySelector('.st-practice-session-choice select');field.value='group';field.dispatchEvent(new Event('change',{bubbles:true}));});
   const steps=[];
   for(const step of ['participation','case','difficulty','mode','evaluation','products','purchases','inventory','demand','capacity']){
    const selector='[data-practice-next="'+step+'"]';
    assert(await host.call(q=>!!document.querySelector(q),selector));
    if(step==='products')await host.call(()=>{const input=document.querySelector('[data-cedi-field="products.0.name"]');input.value='Mercancía para la sala';input.dispatchEvent(new Event('change',{bubbles:true}));});
    await click(host,selector);steps.push(step);
   }
   assert.match(await host.evaluate('document.querySelector(".st-practice-current-step").textContent'),/11 de 11/);
   console.log('Iniciando CEDI-01 como sala grupal.');await click(host,'.st-practice-create');
   const created=await roomReady(host);assert.equal(created.role,'host');assert.equal(created.practice,'CEDI-01');assert.equal(created.product,'Mercancía para la sala');assert(created.actorIds.length>0);
   console.log('Configuración completada en '+(steps.length+1)+' pasos. Sala creada con '+created.actorIds.length+' actores.');
   await withBrowser(fixture,report,async participant=>{
    await login(participant,fixture.origin,'qa_practice_guest',password);
    await click(participant,'[data-practice-id="CEDI-01"] summary');
    await participant.until(()=>participant.evaluate('!!document.querySelector(".st-practice-session-choice input")'),'Falta la entrada con invitación.');
    await participant.call(code=>{document.querySelector('.st-practice-session-choice input').value=location.origin+'/play?room='+code;},created.code);
    // The first two buttons select solo/group mode, not the invitation.
    await click(participant,'.st-practice-session-choice > button.st-cedi-data-action');
    const joined=await roomReady(participant);assert.equal(joined.role,'participant');assert.equal(joined.id,created.id);
    assert.equal(joined.product,created.product);assert.deepEqual(joined.actorIds,created.actorIds);
    console.log('La segunda cuenta abrió el mismo lote y los mismos actores por invitación.');
    await participant.call(()=>{const c=context.editor.practiceController;return c.perform('workflow-command',{command:'arrival-check',values:{orderId:c.manifest.receiving.orderId,boxes:48,dockId:'E02'}});});
    await host.until(()=>host.evaluate('context.editor.practiceController.workflow.state.arrival?.boxes===48'),'La orden del invitado no llegó al anfitrión.',30000);
    await participant.until(()=>participant.evaluate('context.editor.practiceController.workflow.state.arrival?.boxes===48'),'La bitácora de recepción no llegó al invitado.',30000);
    console.log('La orden de 48 cajas se contrastó en el anfitrión y se replicó al participante.');
   });
  });
  assert.deepEqual(report.exceptions,[]);assert.deepEqual(fixture.errors,[]);
 }catch(error){console.error(JSON.stringify({page:report.pageText,exceptions:report.exceptions,console:report.consoleErrors,failed:report.failedRequests.slice(-4)}));throw error;}
 finally{await fixture.close();}
}
if(require.main===module)run().catch(error=>{console.error(error);process.exitCode=1;});
