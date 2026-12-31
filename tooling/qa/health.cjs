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
      await size(1600,825);
      await b.send('Page.navigate',{url:fixture.origin+'/webxr-simulator/#inicio'});
      await wait('!!window.smartTwinGallery');
      await ui('#explore-salud');
      await wait('!document.getElementById("module-home").hidden');
      await ui('[data-project=clinical] .project-card');
      assert.equal(await b.evaluate('document.querySelectorAll("#level-picker [data-level]").length'),7);
      await ui('#level-picker [data-level=lobby]');
      await wait('window.smartTwinViewer?.getStats().primaryRenders>=8');
      const root='window.smartTwinViewer.context.editorRoots.hall';
      const lab=root+'.getObjectByName("Laboratorio de salud")';
      const face=root+'.getObjectByName("Mesa de anatomía")';
      await wait(lab+'?.children.length===2');
      await b.screenshot('salud-lobby');
      if(process.argv.includes('--covers')){
        const data=await b.call(()=>new Promise(resolve=>requestAnimationFrame(()=>{
          const {renderer,camera,scene}=smartTwinViewer.context;
          renderer.render(scene,camera);
          const canvas=document.createElement('canvas');canvas.width=896;canvas.height=512;
          canvas.getContext('2d').drawImage(renderer.domElement,0,0,896,512);
          resolve(canvas.toDataURL('image/webp',.91).split(',')[1]);
        })));
        require('fs').writeFileSync('data/build/lobby-salud.webp',Buffer.from(data,'base64'));
      }
      const activity=async id=>{
        await ui('.lobby-nav>button:nth-child(2)');
        await ui('.lobby-choices [data-activity="'+id+'"]');
        await wait('smartTwinViewer.getStats().activityId==="'+id+'"');
        await delay(600);
      };
      const point=async key=>b.call(id=>{
        const c=smartTwinViewer.context,m=c.editorRoots.hall.getObjectByName('Consola clínica')||c.editorRoots.hall.getObjectByName('Mesa de anatomía');
        const rect=m.userData.controls.find(r=>r.id===id),canvas=m.material.map.image;
        if(!rect)throw Error('No existe '+id+' en '+m.userData.controls.map(r=>r.id));
        const p=m.localToWorld(m.position.clone().set((rect.x+rect.w/2)/canvas.width-.5,.5-(rect.y+rect.h/2)/canvas.height,0)).project(c.camera);
        const x=(p.x+1)*innerWidth/2,y=(1-p.y)*innerHeight/2;
        const el=document.elementFromPoint(x,y);
        if(el!==c.renderer.domElement)throw Error('Bloqueado '+id+' '+[x,y]+' '+el?.outerHTML.slice(0,160));
        return [x,y];
      },key);
      const press=async key=>click(await point(key));
      const wing=root+'.getObjectByName("Ala clínica")';
      const console3d=root+'.getObjectByName("Consola clínica")';
      const enterWing=async id=>{
        console.log('Entrando',id);
        await activity(id);
        await wait(wing+'?.userData.ready');
        await delay(520);
        await b.screenshot('salud-'+id+(touch?'-movil':''));
        if(!touch&&process.argv.includes('--covers')){
          const data=await b.call(()=>new Promise(resolve=>requestAnimationFrame(()=>{
            const {renderer,camera,scene,editorRoots}=smartTwinViewer.context;
            const panel=editorRoots.hall.getObjectByName('Consola clínica');
            panel.visible=false;renderer.render(scene,camera);panel.visible=true;
            const canvas=document.createElement('canvas');canvas.width=896;canvas.height=512;
            const dom=renderer.domElement,w=dom.height*896/512;
            canvas.getContext('2d').drawImage(dom,(dom.width-w)/2,0,w,dom.height,0,0,896,512);
            resolve(canvas.toDataURL('image/webp',.93).split(',')[1]);
          })));
          require('fs').writeFileSync('data/build/'+id+'.webp',Buffer.from(data,'base64'));
        }
      };
      const exitWing=async()=>{
        await press('exit');
        await wait('!'+wing);
        await delay(630);
      };
      await enterWing('cuerpo');
      const parts=wing+'.getObjectByName("Anatomía integrada").children.flatMap(m=>m.children)';
      assert.equal(await b.evaluate(parts+'.length'),132);
      // Catch a loaded but off-stage model. Test the actual projected thorax.
      assert(await b.call(()=>{
        const c=smartTwinViewer.context,body=c.editorRoots.hall.getObjectByName('Anatomía integrada');
        const m=body.getObjectByName('heart');
        const v=m.localToWorld(m.geometry.boundingBox.getCenter(m.position.clone())).project(c.camera);
        console.log('Tórax',v.x,v.y,v.z);
        return Math.abs(v.x)<.25 && Math.abs(v.y)<.78 && Math.abs(v.z)<1;
      }));
      await press('index');
      await press('section:2');await press('nextPage');
      await press(await b.evaluate(console3d+'.userData.controls.find(r=>r.id.startsWith("find:")).id'));
      assert.equal(await b.evaluate(parts+'.filter(m=>m.visible).length'),1);
      await press('reset');
      await press('layer:1');
      assert.equal(await b.evaluate(parts+'.filter(m=>m.visible).length'),91);
      await press('next');await press('isolate');
      assert.equal(await b.evaluate(parts+'.filter(m=>m.visible).length'),1);
      await press('reset');await press('in');
      await exitWing();
      await enterWing('corazon');
      assert(await b.call(()=>{
        const c=smartTwinViewer.context,s=c.raycontrol.states['module-portals'];
        const m=c.editorRoots.hall.getObjectByName('Consola clínica'),canvas=m.material.map.image;
        const rect=m.userData.controls.find(r=>r.id==='right');
        const origin=c.camera.getWorldPosition(m.position.clone());
        const p=m.localToWorld(m.position.clone().set((rect.x+rect.w/2)/canvas.width-.5,.5-(rect.y+rect.h/2)/canvas.height,0));
        const ray=new c.raycontrol.raycaster.constructor(origin,p.sub(origin).normalize());
        const pivot=c.editorRoots.hall.getObjectByName('Ciclo cardíaco').parent;
        const yaw=pivot.rotation.y;
        s.onSelectEnd(ray.intersectObject(m)[0]);
        return pivot.rotation.y!==yaw;
      }));
      await press('left');
      await press('cut');await b.screenshot('salud-corte');
      await press('next');await press('solo');await press('flow');await b.screenshot('salud-flujo');
      await press('inside');
      await wait(console3d+'.userData.controls.some(m=>m.id==="side")');
      await press('slow');await press('side');await b.screenshot('salud-interior');
      await press('outer');await press('pause');
      await exitWing();
      await enterWing('hospital');
      assert(await b.call(()=>{
        const c=smartTwinViewer.context,world=c.collisionWorld;
        const eye=c.camera.position.clone().set(36,1.652,2.5);
        const floor=c.editorRoots.hall.getObjectByName('Suelo clínico');
        const safe=world.moveWalkingCapsule(eye,eye.clone().setZ(-.7),{eyeHeight:1.65});
        return world.physicalMesh(floor)&&safe.z>1&&safe.z<2&&(!c.teleport?.surfaces||c.teleport.surfaces.includes(floor));
      }),'La cama debe detener el avance y el suelo debe admitir teletransporte');
      await press('bed');await press('curtain');await press('monitor');await press('iv');
      await delay(900);
      assert(await b.evaluate(wing+'.getObjectByName("Respaldo").rotation.x<.1'));
      await b.screenshot('salud-cama');
      await press('vitals');
      assert(await b.evaluate('smartTwinViewer.context.cameraRig.position.z<.5'));
      await b.screenshot('salud-monitor');await press('home');
      await exitWing();
      await size(390,844,true);
      await enterWing('corazon');
      await press('inside');await wait(console3d+'.userData.controls.some(m=>m.id==="side")');
      await press('outer');await exitWing();
      await size(1600,825);
      if(process.argv.includes('--wing'))return;
      const count=async n=>wait(lab+'?.children[1]?.children.length==='+n);
      await activity('atlas');await count(10);
      await b.screenshot('salud-corazon');
      // Exercise the shared XR handler with a spatial ray. This does not emulate a headset.
      assert(await b.call(()=>{
        const c=smartTwinViewer.context,s=c.raycontrol.states['module-portals'];
        const m=c.editorRoots.hall.getObjectByName('Mesa de anatomía');
        const rect=m.userData.controls.find(r=>r.id==='right'),canvas=m.material.map.image;
        const origin=c.camera.getWorldPosition(m.position.clone());
        const p=m.localToWorld(m.position.clone().set((rect.x+rect.w/2)/canvas.width-.5,.5-(rect.y+rect.h/2)/canvas.height,0));
        const ray=new c.raycontrol.raycaster.constructor(origin,p.sub(origin).normalize());
        const hit=ray.intersectObject(m)[0],group=m.parent.children[1],y=group.rotation.y;
        s.onSelectEnd(hit);
        return group.rotation.y!==y;
      }));
      await press('home');
      const aim=await b.call(()=>{
        const c=smartTwinViewer.context,g=c.editorRoots.hall.getObjectByName('Laboratorio de salud').children[1];
        const v=g.getWorldPosition(g.position.clone()).project(c.camera);
        return [(v.x+1)*innerWidth/2,(1-v.y)*innerHeight/2];
      });
      await click(aim);
      assert(await b.evaluate(lab+'.children[1].children.some(m=>m.material.uniforms.tint.value.g>0.7)'));
      await press('isolate');
      assert.equal(await b.evaluate(lab+'.children[1].children.filter(m=>m.visible).length'),1);
      await press('home');await press('compare');await wait(lab+'.children.length===3');
      await b.screenshot('salud-comparar');
      await press('compare');
      const {organs}=require('../../modules/salud/functions/anatomia/catalog.js');
      for(const [i,o] of organs.entries()){
        await press('organ-'+i);await count(o.parts.length);
        assert.equal(await b.evaluate(lab+'.children[1].children[0].name'),o.parts[0][0]);
        console.log('Órgano',o.title,o.parts.length);
      }
      await press('test');
      await press(await b.evaluate(face+'.userData.controls.find(r=>r.id.startsWith("pick-")).id'));
      await press('home');await press('tab-cirugia');await count(10);await wait('smartTwinViewer.getStats().activityId==="cirugia"');
      await press('part');await press('select-1');await press('isolate');await b.screenshot('salud-cirugia');await press('begin');
      for(const n of [0,1,2]){await press('answer-'+n);await press('next');}
      await press('tab-enfermeria');await count(5);
      await press('reveal');await press('begin');
      for(const n of [1,0,2,0]){await press('answer-'+n);await press('next');}
      await back();await size(390,844,true);await activity('atlas');await count(10);
      await b.screenshot('salud-movil');
      await press('credits');await press('close');await press('menu');await press('organ-2');await count(organs[2].parts.length);
      await press('explode');await press('part');await press('select-0');await press('isolate');
      assert.equal(await b.evaluate(lab+'.children[1].children.filter(m=>m.visible).length'),1);
      await b.screenshot('salud-aislado');await press('tab-enfermeria');await count(5);
      await press('reveal');await press('begin');await press('answer-1');await b.screenshot('salud-sbar');await press('next');
      await back();await size(1440,850);
      await choose('artes');await wait('smartTwinViewer.getStats().moduleId==="artes"');
      assert.equal(await b.evaluate('!!'+lab),false);
      console.log('Salud · modelos, actividades, táctil y salida OK');
    }).catch(err=>{console.error(report.exceptions.slice(-2),report.consoleErrors.slice(-2),report.pageText?.slice(-400));throw err;});
    assert.deepEqual(report.exceptions,[]);
    if(report.consoleErrors.length)throw Error(JSON.stringify(report.consoleErrors.slice(-2)));
  }finally{await fixture.close();}
}
if(require.main===module)run().catch(error=>{console.error(error.stack);process.exitCode=1;});
module.exports={run};
