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
      const faceExhibit=async (index,name)=>{
        await ui('.lobby-nav>button:nth-child(2)');
        await ui('.lobby-choices [data-guide="exhibit-'+index+'"]');
        await delay(350);
        assert(await b.call(i=>{
          const c=smartTwinViewer.context;
          const row=c.editorRoots.hall.getObjectByName('Estaciones del módulo').children.filter(m=>m.name==='Colisión · Expositor');
          const p=row[i].position.clone();p.y=1.32;p.project(c.camera);
          return Math.abs(p.x)<.05&&Math.abs(p.y)<.05&&p.z<1;
        },index),'El menú debe encuadrar la muestra '+index);
        if(name)await b.screenshot(name);
      };
      const portal=async id=>{
        await faceExhibit(id==='paisaje'?2:0,'muestras-'+id);
        await click(await b.call(key=>{
          const c=smartTwinViewer.context;
          const panel=c.raycontrol.states['module-portals'].colliderMesh.find(o=>o.userData.destination===key);
          if(!panel?.visible||!panel.isMesh||!panel.material.uniforms?.tex||panel.userData.panoId==null)throw Error('Falta esfera nativa '+key);
          const p=panel.getWorldPosition(c.camera.position.clone()).project(c.camera);
          return [(p.x+1)*innerWidth/2,(1-p.y)*innerHeight/2];
        },id));
      };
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
      for(const id of ['industria','artes','turismo','agropecuaria','alimentos','educacion','salud']){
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
      await ui('#level-picker [data-level=lobby]');
      await wait('window.smartTwinViewer?.getStats().primaryRenders>=8');
      // Optional preview renders go to QA output. Source covers are never changed by a test.
      const renders=new Set();
      async function cover(id){
        if(!process.argv.includes('--covers') || renders.has(id) || touch)return;
        await delay(650);
        const data=await b.call(()=>new Promise(resolve=>requestAnimationFrame(()=>{
          const {scene,camera,renderer}=smartTwinViewer.context;
          const picture=document.createElement('canvas');picture.width=896;picture.height=512;
          const ctx=picture.getContext('2d');
          const source=renderer.domElement;
          const width=source.height*picture.width/picture.height;
          renderer.render(scene,camera);
          ctx.drawImage(source,(source.width-width)/2,0,width,source.height,0,0,896,512);
          resolve(picture.toDataURL('image/webp',.91).split(',')[1]);
        })));
        const bytes=Buffer.from(data,'base64');
        assert(bytes.length>10000,id+' / render vacío');
        require('node:fs').writeFileSync('data/build/lobby-'+id+'.webp',bytes);
        renders.add(id);
      }
      const checkHall=async(id,art)=>{
        await wait('window.smartTwinViewer?.getStats().moduleId==="'+id+'"');
        assert(await b.call(showArt=>{
          const c=smartTwinViewer.context,root=c.editorRoots.hall,show=name=>root.getObjectByName(name)?.visible;
          const states=c.raycontrol.currentStates.map(s=>s.name);
          const module=c.hallModules.profile.id,doors=showArt||module==='industria'?1:0;
          return show('paintings')===showArt && show('graffiti')===showArt && !show('xylophone') &&
            !show('xylostick-left')&&!show('xylostick-right')&&!show('foxr')&&
            !!show('Revestimiento posterior')===!showArt &&
            c.raycontrol.states['module-portals'].colliderMesh.some(m=>m.name==='Acceso a sala grupal')===(!showArt && module!=='turismo' && module!=='salud') &&
            c.raycontrol.states['module-portals'].colliderMesh.filter(m=>m.userData.portalId).length===(module==='turismo'?3:doors) &&
            !!show('Punto de encuentro')&&!states.some(k=>['doors','panoballs'].includes(k))&&
            !!show('Guía · '+c.hallModules.profile.heading)&&
            !!show('Ventana · '+c.hallModules.profile.heading)===!showArt&&
            !root.getObjectByName('Estaciones del módulo').children.some(o=>o.name.startsWith('Estación · '))&&
            c.raycontrol.states['module-portals'].colliderMesh.filter(m=>m.name.startsWith('Acceso · ')).length===doors&&
            c.raycontrol.states['module-portals'].colliderMesh.filter(m=>/^door/.test(m.name)).length===doors &&
            c.raycontrol.states['module-portals'].colliderMesh.filter(m=>m.userData.destination).length===(showArt?2:module==='turismo'?3:0) &&
            !!root.getObjectByName('Información · '+c.hallModules.profile.heading);
        },art),id);
        assert.deepEqual(await b.call(()=>[...smartTwinViewer.context.workshop.view.nodes.values()]
          .filter(e=>e.item.kind==='browser'&&e.active&&e.node.userData.browserPanel)
          .map(e=>[e.item.id,e.item.type,e.bar.mode])),
          [['surface:browser:custom-museum-web','youtube','open'],['surface:browser:custom-museum-presentation','presentation','open']]);
        await b.until(()=>b.call(()=>{
          const c=smartTwinViewer.context,profile=c.hallModules.profile;
          const cover=c.editorRoots.hall.getObjectByName((['artes','turismo'].includes(profile.id)?'Mural · ':'Ventana · ')+profile.heading);
          const board=c.workshop.view.nodes.get('surface:board:custom-museum-board');
          const chairs=c.raycontrol.states['module-portals'].colliderMesh.filter(o=>o.userData.meetingSeat!=null);
          const root=c.editorRoots.hall;
          const width=entry=>Math.round(240*entry.node.getWorldScale(c.camera.position.clone()).x);
          const video=c.workshop.view.nodes.get('surface:browser:custom-museum-web');
          const row=root.getObjectByName('Estaciones del módulo').children.filter(m=>m.name==='Colisión · Expositor');
          const free=(x,z)=>c.collisionWorld.canOccupyCapsule(c.camera.position.clone().set(x,1.67,z),{radius:.25,height:1.65,eyeHeight:1.65});
          return row.length===3&&row.every(m=>(Math.abs(m.position.x)>4.7||m.position.z>5)&&!free(m.position.x,m.position.z))&&
            free(-.513,-.97)&&free(1.697,-2.58)&&free(2.107,.291)&&!root.getObjectByName('Pavimento · estaciones')&&
            !!root.getObjectByName('Taller · pizarra')&&!!root.getObjectByName('Taller · medición')&&!!root.getObjectByName('Marco · sala de vídeo')&&
            width(board)===306&&width(video)===418&&!root.getObjectByName('doorC').visible&&
            !!c.lobbyMeeting&&chairs.length===4&&!!cover?.material.map.image?.naturalWidth&&board?.deck?.mode==='board';
        }),'Mural y pizarra de '+id,10000);
        console.log('Mural, pizarra y monitores · '+id);
        await cover(id);
      };
      await checkHall('artes',true);
      assert(await b.call(()=>{
        const c=smartTwinViewer.context,paintings=c.editorRoots.hall.getObjectByName('paintings');
        const p=paintings.getObjectByName('bosch').getWorldPosition(c.camera.position.clone());
        const ray=new c.raycontrol.raycaster.constructor(p.clone().add(c.camera.position.clone().set(-1.8,0,0)),p.clone().set(1,0,0));
        return p.x>11.5&&p.x<11.91&&ray.intersectObject(paintings,true).some(h=>h.object.name==='bosch');
      }),'Los cuadros siguen en la pared ampliada y admiten la lupa');
      const guideClick=(title,x,y)=>b.call((title,x,y)=>{
        const c=smartTwinViewer.context,face=c.editorRoots.hall.getObjectByName('Información · '+title);
        if(!face?.visible)throw Error('Sin panel visible para '+title);
        const p=face.localToWorld(c.camera.position.clone().set(x/960-.5,(.5-y/704)*704/960,0)).project(c.camera);
        if(Math.max(Math.abs(p.x),Math.abs(p.y))>=1)throw Error('Panel fuera de la vista');
        return [(p.x+1)*innerWidth/2,(1-p.y)*innerHeight/2];
      },title,x,y).then(click);
      await b.screenshot('lobby-panel-inicio');
      await guideClick('Artes',218,628);
      assert(await b.evaluate('smartTwinViewer.context.editorRoots.hall.getObjectByName("Información · Artes").userData.guideActions.includes("Reducir")'));
      await guideClick('Artes',218,628);
      await guideClick('Artes',698,628);
      await wait('document.querySelector("#workspace-access")?.open');
      await ui('#workspace-access button');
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
      await delay(420);
      await b.screenshot('lobby-monitor-lateral');
      // Use a synthetic source. Never ask for, record or publish the tester's desktop.
      await b.call(()=>{
        const source=document.createElement('canvas');
        const g=source.getContext('2d');source.width=640;source.height=360;
        Object.defineProperty(navigator.mediaDevices,'getDisplayMedia',{configurable:true,value:async options=>{
          if(options.audio!==false)throw Error('La prueba no permite micrófono');
          const stream=source.captureStream(15);
          window.testTrack=stream.getVideoTracks()[0];
          const draw=()=>{g.fillStyle='#098775';g.fillRect(0,0,640,360);if(window.testTrack.readyState==='live')requestAnimationFrame(draw);};
          draw();return stream;
        }});
      });
      const project=()=>b.call(()=>{
        const c=smartTwinViewer.context,entry=c.workshop.view.nodes.get('surface:browser:custom-museum-presentation');
        const p=entry.node.userData.browserPanel.getWorldPosition(c.camera.position.clone()).project(c.camera);
        return [(p.x+1)*innerWidth/2,(1-p.y)*innerHeight/2];
      }).then(click);
      await project();
      await wait('!!smartTwinViewer.context.workshop.view.nodes.get("surface:browser:custom-museum-presentation")?.node.userData.browserPresentationActive');
      await project();
      await wait('window.testTrack.readyState==="ended"');
      await target('Sala grupal');
      await wait('document.querySelector("#workspace-access")?.open');
      await ui('#workspace-access button');
      await b.evaluate('smartTwinViewer.context.hallModules.select("artes")');await delay(600);
      await portal('retrato');await check('retrato','draw');
      assert.equal(await b.evaluate('smartTwinViewer.context.raycontrol.states["module-portals"].colliderMesh.filter(m=>m.userData.destination && m.visible).length'),2);
      await click([795,410]);
      const count=await b.evaluate('smartTwinViewer.context.workshop.items.length');
      assert(count>3);
      await back();await portal('retrato');await check('retrato','draw');
      assert.equal(await b.evaluate('smartTwinViewer.context.workshop.items.length'),count);
      await back();await portal('paisaje');await check('paisaje','draw');
      assert(await b.evaluate('smartTwinViewer.context.workshop.items.length>100'));
      await back();await size(390,844,true);
      await b.call(()=>{const c=smartTwinViewer.context;c.cameraRig.position.set(-.75,0,3.7);c.camera.rotation.set(0,Math.PI/2,0,'YXZ');c.resetCollisionPose();});await delay(450);
      await b.screenshot('lobby-artes-puerta');
      await target('doorB');await check('angel','pen3d');
      assert(await b.evaluate('smartTwinViewer.context.workshop.surfaceMode && smartTwinViewer.context.room===2'));
      await back();
      await guideClick('Artes',218,628);
      assert(await b.evaluate('smartTwinViewer.context.editorRoots.hall.getObjectByName("Información · Artes").userData.guideActions.includes("Reducir")'));
      await b.screenshot('lobby-panel-movil');
      for(const key of ['web','presentation']){
        await ui('[data-tour-tool=workshop]');
        await ui('[data-station='+key+']');
        await wait('document.body.classList.contains("watching-monitor")');
        const visible=await b.call(id=>{
          const c=smartTwinViewer.context;
          const panel=c.workshop.view.nodes.get('surface:browser:custom-museum-'+id).node.userData.browserPanel;
          const p=panel.getWorldPosition(c.camera.position.clone()).project(c.camera);
          return Math.hypot(p.x,p.y)<.05 && !c.editorRoots.hall.getObjectByName('Información · Artes').visible;
        },key);
        assert(visible,'Encuadre móvil · '+key);
      }
      await b.screenshot('lobby-proyeccion-movil');
      assert.equal(await b.evaluate('smartTwinViewer.context.raycontrol.states["module-portals"].colliderMesh.filter(m=>m.userData.destination && m.visible).length'),2);
      await choose('turismo');await checkHall('turismo',false);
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
      await b.evaluate('smartTwinViewer.context.hallModules.select("turismo")');await delay(500);
      await checkHall('turismo',false);
      await b.call(()=>{
        const c=smartTwinViewer.context;
        c.cameraRig.position.set(-1.207,0,2.7);c.camera.rotation.set(0,Math.PI,0);c.resetCollisionPose();
      });
      await wait("smartTwinViewer.context.raycontrol.states['module-portals'].colliderMesh.filter(o=>o.userData.preview).length===3");
      await delay(450);
      await b.screenshot('turismo-visitas');
      await target('Visita · Kirkland');
      await wait('!!document.querySelector(".st-scan .scan-close")');
      await ui('.st-scan .scan-close');
      await wait('!document.querySelector(".st-scan") && !smartTwinViewer.context.publicDialogOpen');
      await b.evaluate('smartTwinViewer.context.hallModules.select("turismo")');await delay(500);
      for(const name of ['agropecuaria','alimentos','educacion','salud']){
        await choose(name);await checkHall(name,false);
        assert(await b.evaluate('smartTwinViewer.context.editorRoots.hall.getObjectByName("Información · "+smartTwinViewer.context.hallModules.profile.heading).visible'));
      }
      await choose('industria');await checkHall('industria',false);
      await b.screenshot('industrial-lobby');
      for(const [index,title] of ['Carga paletizada','Estantería de carga','Transportador de rodillos'].entries()){
        await faceExhibit(index,'industrial-muestras-'+index);
        await target('Destino · '+title);
        await wait('smartTwinViewer.context.editorRoots.hall.getObjectByName("Información · '+title+'")?.userData.guideActions?.includes("Ampliar")');
        assert.equal(await b.evaluate('smartTwinViewer.context.workshop.mode'),'select');
      }
      for(const [x,z,yaw,shot] of [[-1.37,-3.5,0,'industrial-video'],[8.88,.23,Math.PI,'industrial-medicion'],[5.3,1.55,.99,'industrial-equipo'],[3,2.9,-.84,'industrial-ampliacion'],[-1.12,-4.88,Math.PI/2,'industrial-taller']]){
        await b.call(([x,z,yaw])=>{
          const c=smartTwinViewer.context;
          c.cameraRig.position.set(x,.002,z);c.camera.rotation.set(.08,yaw,0,'YXZ');c.resetCollisionPose();
        },[x,z,yaw]);
        await delay(430);await b.screenshot(shot);
      }
      await b.call(()=>{
        const c=smartTwinViewer.context;
        c.cameraRig.position.set(-1.207,0,2.7);c.camera.rotation.set(0,Math.PI,0);c.resetCollisionPose();
      });
      await delay(450);
      await b.screenshot('industrial-encuentro');
      await target('Acceso a sala grupal');
      await wait('document.querySelector("#workspace-access")?.open');
      await ui('#workspace-access button');
      await approachGuide();await guideButton(605,580);await guidePage('medicion');
      const before=await b.evaluate('smartTwinViewer.context.cameraRig.position.toArray()');
      await guideButton(700,74);
      assert.deepEqual(await b.evaluate('smartTwinViewer.context.cameraRig.position.toArray()'),before);
      assert.equal(await b.evaluate('smartTwinViewer.context.workshop.mode'),'distance');
      await b.evaluate('smartTwinViewer.context.workshop.setMode("select")');
      await b.call(()=>{const c=smartTwinViewer.context;c.cameraRig.position.set(4.78,0,3.32);c.camera.rotation.set(0,Math.PI,0);c.resetCollisionPose();});
      await delay(450);
      assert(await b.call(()=>{
        const c=smartTwinViewer.context;
        const door=c.editorRoots.hall.getObjectByName('doorA');
        const info=c.editorRoots.hall.getObjectByName('Visita · Bodega Industrial');
        return door.visible && !!info.userData.description && !!info.userData.preview &&
          info.position.x-.56>door.position.x+.67;
      }));
      await b.screenshot('industrial-door');
      // The blue doorway is exercised in Arts and the museum. Its companion
      // should launch the same space when the user chooses the photo.
      await target('Visita · Bodega Industrial');
      await wait('window.smartTwinViewer?.context.publicSceneId==="vr-robot-dispatch" && document.body.classList.contains("ready")');
      await delay(650);
      assert(await b.evaluate('smartTwinViewer.context.scene.getObjectByName("Información · Bodega Industrial").visible'));
      await b.screenshot('industrial-warehouse');
      await ui('.lobby-return');
      await wait('window.smartTwinViewer?.getStats().moduleId==="industria" && document.body.classList.contains("ready")');
      await choose('hall');
      await wait('!smartTwinViewer.getStats().moduleId');
      assert(await b.evaluate('!!smartTwinViewer.context.editorRoots.hall.getObjectByName("Información · Sala principal")'));
      assert.equal(await b.evaluate('smartTwinViewer.context.workshop.items.filter(item=>item.kind==="browser").length'),2);
      await require('./hall-guides.cjs').checkHallGuides(b);
      assert(await b.evaluate('!smartTwinViewer.getStats().moduleId && smartTwinViewer.context.editorRoots.hall.getObjectByName("paintings").visible && smartTwinViewer.context.editorRoots.hall.getObjectByName("xylophone").visible && smartTwinViewer.context.editorRoots.hall.getObjectByName("Portal panorámico 1").visible'));
    }).catch(err=>{console.error(report.exceptions.slice(-2),report.consoleErrors.slice(-2),report.pageText?.slice(-400));throw err;});
    assert.deepEqual(report.exceptions,[]);
    console.log('OK · Siete módulos y vuelta a Hello');
  }finally{await fixture.close();}
}
if(require.main===module)run().catch(error=>{console.error(error.stack);process.exitCode=1;});
module.exports={run};
