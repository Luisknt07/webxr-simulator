'use strict';
// Local public build, temporary browser profile, no account or private projects.
const assert=require('node:assert/strict');
const {staticServer}=require('../../apps/public-viewer/tests/browser.cjs');
const {withBrowser,isolateDemoVideo}=require('./workspace-production.cjs');
const {verifyPublic}=require('../deploy/verify-public.cjs');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));

async function run(){
  const fixture=await staticServer(verifyPublic().directory);
  const report={exceptions:[],consoleErrors:[],failedRequests:[],responses:[],screenshots:[]};
  fixture.certificate=require('./test-tls.cjs')();
  fixture.chromeArgs=['--mute-audio','--window-size=1600,900','--screen-info={1920x1080}'];
  fixture.renderBackend='d3d11';
  try{
    await withBrowser(fixture,report,async b=>{
      await b.send('Emulation.setFocusEmulationEnabled',{enabled:true});
      await b.send('Network.setBlockedURLs',{urls:['*chopin*','*googlevideo.com/*','*/videoplayback*','*.mp3*','*.m4a*','*.m3u8*']});
      await isolateDemoVideo(b);
      let touch=false;
      async function size(width,height,mobile=false){
        touch=mobile;
        await b.send('Emulation.setDeviceMetricsOverride',{width,height,mobile,deviceScaleFactor:1});
        await b.send('Emulation.setTouchEmulationEnabled',{enabled:mobile,maxTouchPoints:mobile?5:1});
        await delay(450);
      }
      const wait=expression=>b.until(()=>b.evaluate(expression),expression,70000);
      async function click([x,y]){
        if(touch){
          await b.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});
          await b.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        }else{
          for(const type of ['mousePressed','mouseReleased']){
            await b.send('Input.dispatchMouseEvent',{type,x,y,button:'left',buttons:type==='mousePressed'?1:0,clickCount:1});
            await delay(85);
          }
        }
        await delay(420);
      }
      const ui=async selector=>click(await b.call(s=>{
        const button=document.querySelector(s);
        button.scrollIntoView({block:'nearest'});
        const r=button.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
        if(!r.width||!button.contains(document.elementFromPoint(x,y)))throw Error('Control oculto '+s+' '+JSON.stringify({x,y,intercepting:document.elementFromPoint(x,y)?.outerHTML.slice(0,140)}));
        return [x,y];
      },selector));
      const portal=async id=>click(await b.call(key=>{
        const c=smartTwinViewer.context;
        const panel=c.raycontrol.states['module-portals'].colliderMesh.find(o=>o.userData.destination===key);
        if(!panel?.visible||!panel.isMesh||!panel.material.uniforms?.tex||panel.userData.panoId==null)throw Error('Falta esfera nativa '+key);
        const p=panel.getWorldPosition(c.camera.position.clone()).project(c.camera);
        return [(p.x+1)*innerWidth/2,(1-p.y)*innerHeight/2];
      },id));
      const back=async()=>{
        // Activity state changes before the camera transition reveals the return control.
        await wait('document.querySelector(".lobby-nav>button:first-child")?.getBoundingClientRect().width>0');
        await ui('.lobby-nav>button:first-child');
        await wait('window.smartTwinViewer?.context.room===0 && !document.querySelector(".lobby-nav>button:nth-child(2)").hidden');
        await delay(350);
      };
      const choose=async name=>{
        await ui('.lobby-nav>button:nth-child(2)');
        await ui('.lobby-choices [data-module="'+name+'"]');
      };
      const check=async (activity,mode)=>{
        await wait('window.smartTwinViewer?.getStats().activityId==="'+activity+'" && smartTwinViewer.context.workshop.mode==="'+mode+'"');
      };
      await size(1600,825);
      await b.send('Page.navigate',{url:fixture.origin+'/webxr-simulator/#inicio'});
      await wait('!!window.smartTwinGallery');
      // Activity shortcuts belong to one sector and need neither an account
      // nor a renderer to display the choices.
      for(const id of ['industria','artes','turismo','agropecuaria','alimentos','educacion']){
        await ui('[data-sector="'+id+'"] .sector-more');
        const menu=await b.call(()=>({
          actions:[...document.querySelectorAll('#sector-options [id^=explore-]')].filter(el=>el.getClientRects().length).map(el=>el.id),
          count:document.querySelectorAll('#sector-activities button').length
        }));
        assert.deepEqual(menu.actions,id==='industria'?['explore-warehouse','explore-scenes']:id==='turismo'?['explore-scanner','explore-demo']:[]);
        assert(menu.count>0);
        await ui('#sector-options form button');
      }
      await size(390,844,true);
      await ui('[data-sector="turismo"] .sector-more');
      await ui('#explore-scanner');
      await wait('!!document.querySelector(".st-scanner[open]")');
      await ui('[name=scan-close]');
      await wait('document.getElementById("sector-options").open && location.hash==="#inicio"');
      await ui('#sector-options form button');
      await size(1600,825);
      await ui('#explore-artes');
      await wait('!document.getElementById("module-home").hidden');
      await ui('[data-project=atelier] .project-card');
      await ui('#module-lobby');
      await wait('window.smartTwinViewer?.getStats().primaryRenders>=8');
      const checkHall=async(id,art)=>{
        await wait('window.smartTwinViewer?.getStats().moduleId==="'+id+'"');
        assert(await b.call(showArt=>{
          const c=smartTwinViewer.context,root=c.editorRoots.hall,show=name=>root.getObjectByName(name)?.visible;
          const states=c.raycontrol.currentStates.map(s=>s.name);
          return show('paintings')===showArt && show('graffiti')===showArt && !show('xylophone') &&
            !show('xylostick-left')&&!show('xylostick-right')&&!show('foxr')&&
            !!show('Punto de encuentro')&&!states.some(k=>['doors','panoballs'].includes(k))&&
            !!show('Guía · '+c.hallModules.profile.heading)&&
            !!show('Ventana · '+c.hallModules.profile.heading)===!showArt&&
            !root.getObjectByName('Estaciones del módulo').children.some(o=>o.name.startsWith('Estación · '))&&
            c.raycontrol.states['module-portals'].colliderMesh.filter(m=>m.name.startsWith('Acceso · ')).length===3&&
            c.raycontrol.states['module-portals'].colliderMesh.filter(m=>/^door/.test(m.name)).length===3;
        },art),id);
      };
      await checkHall('artes',true);
      async function target(name,approach=false){
        if(approach){
          await b.call(()=>{
            const c=smartTwinViewer.context;
            c.cameraRig.position.set(-1.86,0,-4.5);c.camera.rotation.set(0,0,0);
          });
          await delay(250);
        }
        await click(await b.call(name=>{
          const c=smartTwinViewer.context,m=c.editorRoots.hall.getObjectByName(name);
          const q=m.getWorldPosition(c.camera.position.clone()).project(c.camera);
          return [(q.x+1)*innerWidth/2,(1-q.y)*innerHeight/2];
        },name));
      }
      // Project a real point on the tilted console through the scene camera.
      const guideButton=async(x,y)=>click(await b.call((x,y)=>{
        const c=smartTwinViewer.context,face=c.editorRoots.hall.getObjectByName('Guía · '+c.hallModules.profile.heading);
        const point=face.localToWorld(c.camera.position.clone().set((x/960-.5)*1.22,(.5-y/672)*.854,0)).project(c.camera);
        if(Math.max(Math.abs(point.x),Math.abs(point.y))>=1)throw Error('Guía fuera de la pantalla');
        return [(point.x+1)*innerWidth/2,(1-point.y)*innerHeight/2];
      },x,y));
      const approachGuide=async()=>{
        await b.call(()=>{
          const c=smartTwinViewer.context;
          c.cameraRig.position.set(-.82,.002,2.31);c.camera.rotation.set(-.24,.615,0,'YXZ');
          c.resetCollisionPose();
        });
        await delay(330);
      };
      const guidePage=async id=>await wait('smartTwinViewer.context.raycontrol.states["module-portals"].colliderMesh.find(o=>o.userData.lobbyPage)?.userData.lobbyPage==="'+id+'"');
      await approachGuide();await guidePage('welcome');
      await guideButton(370,580);await guidePage('retrato');
      await guideButton(605,580);await guidePage('angel');
      await guideButton(810,580);await guidePage('paisaje');
      await guideButton(145,580);await guidePage('welcome');
      await guideButton(700,74);
      await wait('document.querySelector("#workspace-access")?.open');
      await ui('#workspace-access button');
      await b.call(()=>{
        const c=smartTwinViewer.context;
        c.cameraRig.position.set(-2,.002,-.85);c.camera.rotation.set(0,Math.PI/2,0,'YXZ');
        c.resetCollisionPose();
      });
      await delay(320);await target('Sala grupal');
      await wait('document.querySelector("#workspace-access")?.open');
      await ui('#workspace-access button');
      await target('doorC',true);await check('retrato','draw');await back();
      await portal('retrato');await check('retrato','draw');
      await click([795,410]);
      const count=await b.evaluate('smartTwinViewer.context.workshop.items.length');
      assert(count>3);
      await back();await portal('retrato');await check('retrato','draw');
      assert.equal(await b.evaluate('smartTwinViewer.context.workshop.items.length'),count);
      await back();await portal('paisaje');await check('paisaje','draw');
      assert(await b.evaluate('smartTwinViewer.context.workshop.items.length>100'));
      await back();await size(390,844,true);
      await portal('angel');await check('angel','pen3d');
      assert(await b.evaluate('smartTwinViewer.context.workshop.surfaceMode && smartTwinViewer.context.room===2'));
      await back();await choose('turismo');await checkHall('turismo',false);
      await ui('.lobby-nav>button:nth-child(2)');
      await ui('.lobby-choices [data-guide="reception"]');
      await guideButton(605,580);await guidePage('plaza');
      await guideButton(145,580);await guidePage('welcome');
      await choose('artes');await checkHall('artes',true);
      await choose('turismo');await checkHall('turismo',false);
      await ui('.lobby-nav>button:nth-child(2)');
      await ui('.lobby-choices [data-activity="scanner"]');
      await wait('!!document.querySelector(".st-scanner[open]")');
      await ui('[name=scan-close]');
      await wait('window.smartTwinViewer?.getStats().primaryRenders>=8');
      await checkHall('turismo',false);await portal('galeria');
      await wait('smartTwinViewer.context.panoramaTour.active');
      await b.call(()=>smartTwinViewer.context.panoramaTour.exit());
      await wait('smartTwinViewer.context.room===0 && !smartTwinViewer.context.panoramaTour.active');
      await size(1600,825);
      for(const name of ['agropecuaria','alimentos','educacion']){
        await choose(name);await checkHall(name,false);
        await portal('web');await check('web','select');await back();
      }
      await choose('industria');await checkHall('industria',false);
      await approachGuide();await guideButton(605,580);await guidePage('medicion');
      await guideButton(700,74);await check('medicion','distance');await back();
      await portal('medicion');await check('medicion','distance');
      await back();await portal('web');await check('web','select');await back();
      await portal('bodega');
      await wait('window.smartTwinViewer?.context.publicSceneId==="vr-robot-dispatch" && document.body.classList.contains("ready")');
      await ui('.lobby-return');
      await wait('window.smartTwinViewer?.getStats().moduleId==="industria" && document.body.classList.contains("ready")');
      await choose('hall');
      assert(await b.evaluate('!smartTwinViewer.getStats().moduleId && smartTwinViewer.context.editorRoots.hall.getObjectByName("paintings").visible && smartTwinViewer.context.editorRoots.hall.getObjectByName("xylophone").visible && smartTwinViewer.context.editorRoots.hall.getObjectByName("Portal panorámico 1").visible'));
    });
    assert.deepEqual(report.exceptions,[]);
    console.log('OK · Seis módulos y vuelta a Hello');
  }finally{await fixture.close();}
}
if(require.main===module)run().catch(error=>{console.error(error.stack);process.exitCode=1;});
module.exports={run};
