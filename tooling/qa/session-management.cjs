'use strict';
// Production artifacts, actual API/SQLite and disposable Chrome/Edge profiles.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{randomBytes}=require('node:crypto');
const {startFixture,withBrowser,request,completeAvatarOnboarding}=require('./workspace-production.cjs');
const ROOT=path.resolve(__dirname,'../..'),OUT=path.join(ROOT,'data/qa-studio/session-management');
async function run(){
 fs.mkdirSync(OUT,{recursive:true});const password='Disposable-session-management-'+randomBytes(12).toString('hex'),fixture=await startFixture(password,{httpLoopback:true,voice:{enabled:false,key:''}});
 fixture.renderBackend='d3d11';const report={exceptions:[],consoleErrors:[],responses:[],failedRequests:[],screenshots:[]};
 const ready=async b=>{await b.until(()=>b.evaluate('!!window.context?.studio&&!context.editor.initializing&&!context.editor.loadingProject'),'Workspace did not initialize.',90000);await b.evaluate('context.studio.ready');};
 const shot=async(b,name)=>{const data=await b.send('Page.captureScreenshot',{format:'png'}),filename=path.join(OUT,name+'.png');fs.writeFileSync(filename,Buffer.from(data.data,'base64'));report.screenshots.push(filename);};
 const click=async(b,label)=>{await b.call(label=>{const button=[...context.studio.content.querySelectorAll('button')].find(node=>node.textContent===label&&!node.closest('[hidden]'));if(!button)throw Error('Missing visible button '+label);button.click();},label);};
 const joinReady=async b=>b.until(()=>b.evaluate('!!context.studio.room&&!context.studio.busy&&context.studio.page==="rooms"'),'Room entry did not complete.',90000);
 async function login(b,username){await b.send('Page.navigate',{url:fixture.origin+'/play?scene=vr-robot-dispatch&panel=rooms'});await b.until(()=>b.evaluate('!!document.querySelector("#login")'),'Login unavailable.');await b.call((username,password)=>{const form=document.querySelector('#login');form.elements.username.value=username;form.elements.password.value=password;form.requestSubmit();},username,password);await ready(b);await completeAvatarOnboarding(b);}
 try{
  const studio=fixture.application.api.studio,registered=await request(fixture.origin,'/api/studio/register','POST',{username:'qa_session_creator',password,displayName:'Creador de sesión'});assert.equal(registered.status,201);
  const user=registered.json.user,scene=studio.access.publicCatalog().scenes[0],source=studio.access.publicProject(scene.id),row=studio.db.prepare('SELECT * FROM studio_users WHERE id=?').get(user.id);
  for(let i=0;i<2;i++)studio.access.save(row,null,{name:'Proyecto personal '+i,document:source.document});assert.equal(studio.access.usage(user.id).projects,2);
  studio.db.prepare("UPDATE studio_users SET role='viewer' WHERE id=?").run(user.id);
  await withBrowser(fixture,report,async host=>{
   await login(host,'qa_session_creator');await host.until(()=>host.call(()=>document.querySelector('[aria-label="Mis sesiones recientes"]')?.textContent.includes('Aquí aparecerán')),'Recent sessions unavailable.');
   report.account=await host.call(()=>({admin:context.studio.client.user.superadmin,editor:context.studio.client.user.permissions.editor,source:context.editor.currentProject.id}));assert(!report.account.admin&&!report.account.editor);assert.match(report.account.source,/^(public-|library-)/);
   await shot(host,'ordinary-account-create-join');
   await click(host,'Crear sala con este escenario');await completeAvatarOnboarding(host);await joinReady(host);
   report.first=await host.call(()=>({id:context.studio.room.id,code:context.studio.room.code,role:context.studio.room.role,projectId:context.studio.room.projectId,source:context.editor.currentProject.access.sourceProjectId}));assert.equal(report.first.role,'host');assert.equal(report.first.source,report.account.source);assert.equal(studio.access.usage(user.id).projects,2);
   await click(host,'Pausar simulación');await host.until(()=>host.evaluate('context.editor.simulationPaused&&document.querySelector("[data-room-pause]").textContent==="Reanudar simulación"'),'Pause action unavailable.');await click(host,'Guardar estado');await host.until(()=>host.evaluate('!context.studio.busy'),'Save did not finish.');await shot(host,'creator-session-controls');
   await host.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
   report.mobile=await host.call(()=>{const drawer=context.studio.drawer,r=drawer.getBoundingClientRect();return{left:r.left,right:r.right,width:innerWidth,horizontalOverflow:drawer.scrollWidth>drawer.clientWidth+1,dockHidden:!document.querySelector('.studio-session-dock').getClientRects().length,smallButtons:[...drawer.querySelectorAll('button')].filter(node=>node.getClientRects().length&&node.getBoundingClientRect().height<44).map(node=>node.textContent)};});assert(report.mobile.left>=0&&report.mobile.right<=390&&!report.mobile.horizontalOverflow&&report.mobile.dockHidden);assert.deepEqual(report.mobile.smallButtons,[]);await shot(host,'mobile-creator-session');
   report.mobileFooter=await host.call(()=>{const drawer=context.studio.drawer;const content=context.studio.content,scroll=content.scrollHeight>content.clientHeight+1?content:drawer;scroll.scrollTop=scroll.scrollHeight;const button=[...drawer.querySelectorAll('button')].find(node=>node.textContent==='Finalizar para todos'&&node.getClientRects().length),r=button.getBoundingClientRect();return{top:r.top,bottom:r.bottom,height:innerHeight};});assert(report.mobileFooter.bottom<=report.mobileFooter.height-80&&report.mobileFooter.top>=0);await shot(host,'mobile-session-exit');await host.send('Emulation.clearDeviceMetricsOverride');
   await click(host,'Salir de la sala');await host.until(()=>host.evaluate('!context.studio.room&&context.studio.content.textContent.includes("Reanudar mi sesión")'),'Leaving did not preserve recent session.');
   await click(host,'Reanudar mi sesión');await completeAvatarOnboarding(host);await joinReady(host);assert.equal(await host.evaluate('context.studio.room.id'),report.first.id);
   await click(host,'Salir de la sala');await host.until(()=>host.evaluate('!context.studio.room&&!context.studio.busy'),'Leave did not complete.');
   // After leaving, the editor still holds a read-only session snapshot. A new
   // session must resolve its catalog source, rather than saving another project.
   await click(host,'Crear sala con este escenario');await completeAvatarOnboarding(host);await joinReady(host);
   report.second=await host.call(()=>({id:context.studio.room.id,code:context.studio.room.code,projectId:context.studio.room.projectId}));assert.notEqual(report.second.id,report.first.id);assert.equal(report.second.projectId,report.first.projectId);assert.equal(studio.access.usage(user.id).projects,2);
   await withBrowser({...fixture,browserBinary:'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'},report,async guest=>{
    await login(guest,'qa_production_owner');await guest.call(code=>{const field=document.querySelector('[data-room-code]');field.value=location.origin+'/play?room='+code;field.form.requestSubmit();},report.second.code);await completeAvatarOnboarding(guest);await joinReady(guest);
    report.adminParticipant=await guest.call(()=>({admin:context.studio.client.user.superadmin,role:context.studio.room.role,hasSimulationControls:!!context.studio.content.querySelector('[data-room-pause]'),canFinish:context.studio.content.textContent.includes('Finalizar para todos')}));assert(report.adminParticipant.admin);assert.equal(report.adminParticipant.role,'participant');assert(!report.adminParticipant.hasSimulationControls&&!report.adminParticipant.canFinish);await shot(guest,'site-admin-as-participant');
    await guest.call(()=>context.studio.open('participants'));assert.equal(await guest.evaluate('!!document.querySelector("[data-room-mute-all]")'),false);await click(guest,'← Volver a la sesión');
    await host.until(()=>host.evaluate('context.studio.room.participants.filter(p=>p.online).length===2'),'Membership did not replicate.');
    await click(host,'Finalizar para todos');assert.equal(studio.db.prepare('SELECT closed FROM studio_rooms WHERE id=?').get(report.second.id).closed,0);await shot(host,'finish-confirmation');
    await click(host,'Finalizar para todos');await host.until(()=>host.evaluate('!context.studio.room'),'Creator did not leave closed room.');await guest.until(()=>guest.evaluate('!context.studio.room&&!context.studio.connection.active&&!context.studio.roomMedia.connection'),'Participant did not retire closed session.',15000);
    report.closed={creatorLeft:true,participantLeft:true,roomClosed:!!studio.db.prepare('SELECT closed FROM studio_rooms WHERE id=?').get(report.second.id).closed};
   });
   assert.equal(studio.access.usage(user.id).projects,2);report.projectsAfter=studio.access.usage(user.id).projects;
  });
  assert.deepEqual(report.exceptions,[]);assert.deepEqual(report.consoleErrors,[]);assert.deepEqual(report.failedRequests,[]);assert.deepEqual(fixture.errors,[]);report.passed=true;
 }catch(error){report.failure=error.stack;throw error;}finally{fs.writeFileSync(path.join(OUT,'report.json'),JSON.stringify(report,null,2));await fixture.close();console.log(JSON.stringify({passed:!!report.passed,path:OUT}));}
}
module.exports={run};if(require.main===module)run().catch(error=>{console.error(error);process.exitCode=1;});
