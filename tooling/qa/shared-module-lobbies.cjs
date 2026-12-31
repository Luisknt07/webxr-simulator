'use strict';
const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const {startFixture,withBrowser,request,completeAvatarOnboarding,isolateDemoVideo}=require('./workspace-production.cjs');

async function run(){
 const password='Meet-'+randomBytes(18).toString('hex');
 const fixture=await startFixture(password,{httpLoopback:true,voice:{enabled:false,key:''}});
 const report={exceptions:[],consoleErrors:[],responses:[],failedRequests:[],screenshots:[]};
 fixture.renderBackend=process.env.STUDIO_QA_ANGLE||'d3d11';
 const museum=process.argv.includes('--museum');
 const moduleId=museum?'turismo':process.argv[2]||'industria';
 async function visit(b,invitation){
   await isolateDemoVideo(b);
   const url=fixture.origin+'/play?'+(invitation?'room='+invitation:'scene=original-hall&panel=rooms&lobby='+moduleId+(museum?'&museum=1':''));
   await b.send('Page.navigate',{url});
   await b.until(()=>b.evaluate('!!document.getElementById("login")'),'Inicio de sesión',20000);
   await b.call((username,password)=>{
    const f=document.getElementById('login');f.elements.username.value=username;f.elements.password.value=password;f.requestSubmit();
   },invitation?'qa_meeting_guest':'qa_production_owner',password);
   await b.until(()=>b.evaluate('!!window.context?.studio&&!context.editor.initializing&&!context.editor.loadingProject'),'No se abrió Hello',40000);
   await b.evaluate('context.studio.ready');
   if(!invitation){
     await completeAvatarOnboarding(b);
     await b.until(()=>b.evaluate('!!document.querySelector("[data-room-create]")'),'Panel grupal',15000);
     const before=await b.call(()=>[context.meetingModule,context.editor.currentProject?.catalogOriginal?.sceneId,context.editor.roomId,context.editor.currentProject?.id]);
     console.log('Vestíbulo',before);assert.equal(before[0],moduleId);
     await b.evaluate('document.querySelector("[data-room-create]").click()');
   }
   await completeAvatarOnboarding(b);
   await b.until(()=>b.evaluate('!!context.studio.room&&!!context.studio.meeting.joined&&!!context.meetingModule'),'Sin sala compartida',30000);
   await b.until(()=>b.evaluate('context.studio.workshop.items.filter(i=>i.kind==="browser").length===2'),'Faltan los monitores del lobby',10000);
   const info=await b.call(()=>{
      const c=context,s=c.studio,h=c.editorRoots.hall;
      return {role:s.room.role,module:c.meetingModule,saved:s.meeting.joined,name:s.room.name,id:s.room.id,code:s.room.code,
       screens:[...s.workshop.view.nodes.values()].filter(e=>e.item.kind==='browser'&&e.node.userData.browserPanel&&e.active)
         .map(e=>[e.item.id,e.item.type]),
       widths:['browser:custom-museum-web','board:custom-museum-board'].map(id=>{
         const entry=s.workshop.view.nodes.get('surface:'+id);
         return Math.round(240*entry.node.getWorldScale(c.camera.position.clone()).x);
       }),
       paintings:h.getObjectByName('paintings').visible,xylo:h.getObjectByName('xylophone').visible,
       portals:s.meeting.slots.map(a=>a?.id),position:c.cameraRig.position.toArray(),
       reception:h.getObjectByName('Guía · '+s.meeting.profile.heading)?.userData.lobbyPage};
   });
   assert.deepEqual(info.screens,[['surface:browser:custom-museum-web','youtube'],['surface:browser:custom-museum-presentation','presentation']]);
   assert.deepEqual(info.widths,museum?[203,264]:[418,264]);
   assert.equal(info.module,moduleId);assert.equal(info.saved,moduleId);
   if(museum){
     assert.equal(info.name,'Museo Virtual');
     assert(info.xylo && info.paintings);
     assert.equal(await b.evaluate('context.museum.id'),'lobby');
     return info;
   }
   assert.equal(info.xylo,false);assert.equal(info.paintings,moduleId==='artes');
   assert.equal(info.portals.length,3);
   assert.equal(info.reception,'welcome');
   return info;
 }
 try{
  const guest=await request(fixture.origin,'/api/studio/register','POST',{username:'qa_meeting_guest',displayName:'Invitada',password});
  assert.equal(guest.status,201);
  await withBrowser(fixture,report,async host=>{
    const created=await visit(host);assert.equal(created.role,'host');
    await host.evaluate('context.studio.publishRoom()');
    await withBrowser(fixture,report,async other=>{
      const joined=await visit(other,created.code);
      assert.equal(joined.role,'participant');assert.equal(joined.id,created.id);
      assert.deepEqual(joined.portals,created.portals);
      assert.notDeepEqual(joined.position,created.position);
      await host.until(()=>host.evaluate('context.studio.room.participants.length===2'),'No se unió el participante',15000);
      if(!museum){
        const peerSeated='context.studio.room.participants.some(p=>p.id!==context.studio.client.user.id&&p.pose?.seated)';
        for(const browser of [host,other])await browser.evaluate('context.studio.close()');
        await host.evaluate('context.lobbyMeeting.sit(0)');
        assert(await host.evaluate('!!context.lobbyMeeting.seat'));
        await other.until(()=>other.evaluate(peerSeated),'La postura del anfitrión no se replicó',10000);
        await other.evaluate('context.lobbyMeeting.sit(0)');
        assert(!await other.evaluate('!!context.lobbyMeeting.seat'),'El puesto ya está ocupado');
        await other.evaluate('context.lobbyMeeting.sit(2)');
        await host.until(()=>host.evaluate(peerSeated),'La postura de la invitada no se replicó',10000);
        const boardId='surface:board:custom-museum-board';
        const sketch=async(b,guest)=>b.call(async(id,guest)=>{
          const w=context.studio.workshop;
          await w.send('create',{item:{kind:'stroke',boardId:id,
            points:guest?[[.15,.2,0],[.18,.24,0],[.48,.24,0]]:[[-.64,.1,0],[-.5,.3,0],[-.25,.1,0]],
            color:guest?'#128774':'#3765af',width:.018,brush:'marker',line:'solid',shape:'free',opacity:1}});
        },boardId,guest);
        const count=()=>context.studio.workshop.items.filter(i=>i.boardId==='surface:board:custom-museum-board').length;
        await sketch(host,false);
        await other.until(async()=>await other.call(count)===1,'Falta el trazo del anfitrión',12000);
        await sketch(other,true);
        await host.until(async()=>await host.call(count)===2,'Falta el trazo de la invitada',12000);
        await host.screenshot('mesa-anfitrion');
        await other.screenshot('mesa-invitada');
        for(const b of [host,other])await b.evaluate('context.lobbyMeeting.turn(true)');
        await new Promise(resolve=>setTimeout(resolve,1200));
        await host.screenshot('mesa-equipo');
        await other.screenshot('mesa-equipo-2');
        if(process.argv.includes('--conference')){
          const peers=[],base='/api/studio/rooms/';
          for(let i=0;i<8;i++){
            const signup=await request(fixture.origin,'/api/studio/register','POST',{username:'qa_desk_'+i,password});
            assert.equal(signup.status,201,signup.text.slice(0,96));
            const auth=[signup.headers['set-cookie'][0].split(';')[0],signup.json.user.id];
            const enter=await request(fixture.origin,base+'join','POST',{code:created.code},...auth);
            assert.equal(enter.status,200,enter.text.slice(0,96));peers.push(auth);
          }
          for(const b of [host,other]){
            await b.until(()=>b.evaluate('context.studio.room.meeting?.count===10 && context.lobbyMeeting.layout.seats.length===10 && !!context.lobbyMeeting.seat'),'Sin mesa de diez',15000);
            const status=await b.call(()=>{
              const c=context,h=c.editorRoots.hall,ids=Object.values(c.studio.room.meeting.indices);
              const base=h.getObjectByName('Bases de exposición'),eye=c.camera.position.clone();
              const free=(x,z)=>c.collisionWorld.canOccupyCapsule(eye.set(x,1.67,z),{radius:.25,height:1.65,eyeHeight:1.65});
              return {unique:new Set(ids).size,post:base?.visible,seat:c.studio.room.meeting.indices[c.studio.client.user.id],
                free:free(1.697,-2.58)&&free(-4.86,3.84),through:free(.1,-.85),format:c.lobbyMeeting.layout.format};
            });
            console.log('Conferencia',status);
            assert.deepEqual(status,{unique:10,post:false,seat:b===host?0:2,free:true,through:false,format:'table'});
          }
          await host.screenshot('mesa-diez-pizarra');
          await host.evaluate('context.lobbyMeeting.turn(true)');
          await host.screenshot('mesa-diez');
          await host.evaluate("context.studio.open('rooms')");
          await host.until(()=>host.evaluate('!!document.querySelector("[data-meeting-status]")'),'Faltan controles de mesa');
          await host.screenshot('mesa-controles');
          await host.call(()=>{
            const panel=document.querySelector('[data-meeting-controls]');
            const [mode,limit]=panel.querySelectorAll('select');
            mode.value='workshop';limit.value='20';
            Array.from(panel.querySelectorAll('button')).find(b=>b.textContent==='Aplicar').click();
          });
          await host.until(()=>host.evaluate('context.studio.room.meeting.limit===20'),'No se aplicó el aforo');
          await host.evaluate('context.studio.close()');
          await other.until(()=>other.evaluate("context.lobbyMeeting.layout.format==='u'"),'Falta la mesa en U');
          await other.evaluate('context.lobbyMeeting.change()');
          assert.notEqual(await other.evaluate('context.studio.room.meeting.indices[context.studio.client.user.id]'),2);
          await host.evaluate('context.lobbyMeeting.present()');
          await host.until(()=>host.evaluate('context.lobbyMeeting.presenting&&!context.lobbyMeeting.seat'),'Sin atril');
          await new Promise(resolve=>setTimeout(resolve,1200));
          await host.screenshot('mesa-taller');
          await host.evaluate("context.lobbyMeeting.configure('auditorium',50)");
          await other.until(()=>other.evaluate("context.lobbyMeeting.layout.format==='rows'"),'Faltan las filas');
          await new Promise(resolve=>setTimeout(resolve,1200));
          await host.screenshot('mesa-filas');
          await host.evaluate('context.lobbyMeeting.sit(0)');
          await host.until(()=>host.evaluate('!!context.lobbyMeeting.seat'),'No se pudo volver del atril');
          await host.evaluate("context.lobbyMeeting.configure('auto',10)");
          for(const auth of peers)assert.equal((await request(fixture.origin,base+created.id+'/leave','POST',{},...auth)).status,200);
          await host.until(()=>host.evaluate('context.lobbyMeeting.layout.seats.length===4'),'La mesa no se contrajo');
          await other.until(()=>other.evaluate('context.lobbyMeeting.layout.seats.length===4'),'La invitada no recuperó la mesa');
        }
        await host.evaluate('context.lobbyMeeting.leave()');
        await other.until(()=>other.evaluate('!'+peerSeated),'El puesto sigue ocupado',10000);
        await other.evaluate('context.lobbyMeeting.leave()');
      }
      if(moduleId==='industria'){
        await other.evaluate('context.studio.meeting.visit("medicion")');
        assert.equal(await other.evaluate('context.studio.workshop.mode'),'distance');
      }
      if(museum){
        await host.evaluate('context.studio.meeting.visit("museo-historia")');
        await other.until(()=>other.evaluate('context.museum.id==="museo-historia"'),'Sin sincronizar el museo',18000);
        await host.evaluate('context.museum.set("museo-historia",2)');
        await other.until(()=>other.evaluate('context.museum.state.era===2'),'No se sincronizó la maqueta',18000);
        await other.evaluate('context.studio.meeting.visit("museo-temporal")');
        assert.equal(await other.evaluate('context.museum.id'),'museo-historia');
        await host.evaluate('context.studio.meeting.visit("museo-panorama")');
        await other.until(()=>other.evaluate('context.museum.id==="museo-panorama"'),'Sin sala panorámica',18000);
        await other.evaluate('context.projectPanoramas.openPortal(4)');
        await other.until(()=>other.evaluate('context.panoramaTour.active'),'Panorama no disponible',15000);
        await host.evaluate('context.studio.meeting.visit("museo-auditorio")');
        await other.until(()=>other.evaluate('!context.panoramaTour.active && context.museum?.id==="museo-auditorio"'),'No volvió del panorama a la sesión',18000);
      }else if(moduleId==='turismo'){
        await other.evaluate('context.studio.meeting.visit("museum")');
        await other.until(()=>other.evaluate('context.panoramaTour.active'),'Sin panorama',15000);
      }
      if(moduleId==='artes'){
        await host.evaluate('context.studio.meeting.visit("retrato")');
        await other.until(()=>other.evaluate('context.studio.workshop.items.some(i=>i.canvasFormat==="portrait")'),'El lienzo no llegó al grupo',15000);
      }
      if(!museum&&process.argv.includes('--conference')){
        await other.evaluate('context.studio.leaveRoom()');
        await host.until(()=>host.evaluate('context.studio.room.meeting?.count===1 && !context.lobbyMeeting.expanded'),'El centro no volvió a su estado individual',15000);
        const restored=await host.call(()=>{
          const h=context.editorRoots.hall;
          return h.getObjectByName('Bases de exposición').visible&&
            context.collisionWorld.canOccupyCapsule(context.camera.position.clone().set(1.697,1.67,-2.58),{radius:.25,height:1.65,eyeHeight:1.65})&&
            !context.collisionWorld.canOccupyCapsule(context.camera.position.clone().set(-4.86,1.67,3.84),{radius:.25,height:1.65,eyeHeight:1.65});
        });
        assert(restored,'La exposición debe recuperar su geometría y sus colisiones');
      }
      console.log('Anfitrión e invitada · '+created.name+' · '+joined.portals.join(', '));
    });
  });
  assert.deepEqual(report.exceptions,[]);
 }catch(error){console.error(JSON.stringify({exceptions:report.exceptions.slice(-2),console:report.consoleErrors.slice(-3),failed:report.failedRequests.slice(-2)}));throw error;}
 finally{await fixture.close();}
}
if(require.main===module)run().catch(error=>{console.error(error);process.exitCode=1;});
