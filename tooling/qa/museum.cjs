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
      // Optional preview renders go to QA output. Source covers are never changed by a test.
      const renders=new Set();
      async function cover(id){
        if(!process.argv.includes('--covers') || renders.has(id) || touch)return;
        await delay(650);
        const data=await b.call(()=>{
          const {scene,camera,renderer}=smartTwinViewer.context;
          const picture=document.createElement('canvas');picture.width=896;picture.height=512;
          const ctx=picture.getContext('2d');
          const source=renderer.domElement;
          const width=source.height*picture.width/picture.height;
          const panel=scene.getObjectByName('Guía del museo');
          const stand=panel.parent.getObjectByName('Soporte · Guía del museo');
          const old=panel.visible;
          stand.visible=panel.visible=false;
          const zoom=camera.zoom;
          camera.zoom=['lobby','museo-pinturas'].includes(smartTwinViewer.context.museum.id)?1:1.56;
          camera.updateProjectionMatrix();
          try{renderer.render(scene,camera);}finally{
            stand.visible=panel.visible=old;camera.zoom=zoom;camera.updateProjectionMatrix();
          }
          ctx.drawImage(source,(source.width-width)/2,0,width,source.height,0,0,896,512);
          return picture.toDataURL('image/webp',.91).split(',')[1];
        });
        const bytes=Buffer.from(data,'base64');
        assert(bytes.length>10000,id+' / render vacío');
        require('node:fs').writeFileSync('data/build/museo-'+id+'.webp',bytes);
        renders.add(id);
      }
      await size(1600,825);
      await b.send('Page.navigate',{url:fixture.origin+'/webxr-simulator/#proyectos/turismo'});
      await wait('!!document.querySelector("[data-project=museo] .project-card")');
      await ui('[data-project=museo] .project-card');
      assert.equal(await b.evaluate('document.querySelectorAll("#level-picker [data-level]").length'),8);
      await b.evaluate('Promise.all([...document.querySelectorAll("#level-picker img")].map(img=>img.decode()))');
      await b.screenshot('museo-niveles');
      await ui('#level-picker [data-level=lobby]');
      await wait('window.smartTwinViewer?.context.museum?.id==="lobby" && document.body.classList.contains("ready")');
      const control=id=>ui('.museum-visit [data-museum="'+id+'"]');
      const {stops}=require('../../packages/museography/catalog.mjs');
      for(const stop of stops){
        await wait('smartTwinViewer.context.museum?.id==='+JSON.stringify(stop.id));
        await delay(650);
        await cover(stop.slug);
        const portals="smartTwinViewer.context.raycontrol.states['module-portals'].colliderMesh";
        await wait(portals+'.filter(o=>o.userData.preview).length===7');
        assert.deepEqual(await b.evaluate(portals+'.filter(o=>o.userData.preview).map(o=>o.userData.portalId).sort()'),
          stops.filter(s=>s!==stop).map(s=>s.id).sort());
        assert(await b.call(()=>{
          const meshes=smartTwinViewer.context.raycontrol.states['module-portals'].colliderMesh;
          const guides=meshes.filter(o=>o.userData.description);
          // The three information panels must sit beside the blue frames.
          return guides.length===3 && guides.some(o=>o.position.x+.56< -2.53 && o.position.z< -7)
            && guides.some(o=>o.position.z-.56>3.59 && o.position.x< -5.5)
            && guides.some(o=>o.position.x-.56>5.22 && o.position.z>6.5);
        }));
        if(stop.slug==='recepcion'){
          assert(await b.evaluate('!!smartTwinViewer.context.editorRoots.hall.getObjectByName("Marco · sala de vídeo") && !!smartTwinViewer.context.editorRoots.hall.getObjectByName("Taller · pizarra y medición")'));
          const point=await b.call(title=>{
            const c=smartTwinViewer.context,root=c.editorRoots.hall;
            const card=root.getObjectByName('Información · '+title);
            if(!card?.visible || !card.userData.guideActions.includes('Ver ficha'))throw Error('Sin ficha de bienvenida');
            const panels=[...c.workshop.view.nodes.values()].filter(e=>e.active && e.node.userData.browserPanel);
            if(!['youtube','presentation'].every(type=>panels.some(e=>e.item.type===type)))throw Error('Faltan monitores del museo');
            const pos=card.localToWorld(c.camera.position.clone().set(684/960-.5,(352-630)/960,0)).project(c.camera);
            return [(pos.x+1)*innerWidth/2,(1-pos.y)*innerHeight/2];
          },stop.title);
          await click(point);
          await wait('!document.querySelector(".museum-visit section").hidden');
        }else if(stop.slug==='arqueologia'){
          await click([800,412]);
          await wait('!document.querySelector(".museum-visit section").hidden');
        }else await control('guide');
        if(stop.slug==='historia'){
          await control('era-2');
          assert.equal(await b.evaluate('smartTwinViewer.context.museum.state.era'),2);
          await control('era-0');await control('era-1');
        }
        if(stop.slug==='arqueologia'){
          await control('turn-left');await control('larger');await control('light');
          await control('language');await control('language');await control('language');
        }
        if(stop.slug==='panorama'){
          await control('panorama');
          await wait('smartTwinViewer.context.panoramaTour.active');
          await delay(1200);
          await b.evaluate('smartTwinViewer.context.panoramaTour.exit()');
          await wait('!smartTwinViewer.context.panoramaTour.active');
          await delay(600);await control('guide');
        }
        await b.screenshot('museo-'+stop.slug);
        await control('quiz');
        if(stop.slug==='recepcion'){
          await control('answer-0');
          assert.match(await b.evaluate('document.querySelector(".museum-visit p").textContent'),/otra vez/);
        }
        await control('answer-'+stop.correct);
        assert.match(await b.evaluate('document.querySelector(".museum-visit p").textContent'),/Correcto/);
        await control('close');
        console.log(stop.title);
        if(stop.slug==='recepcion'){
          await b.call(()=>{
            const c=smartTwinViewer.context;
            c.cameraRig.position.set(-1.86,0,-4.5);c.camera.rotation.set(0,0,0);c.resetCollisionPose();
          });
          await delay(450);
          await b.screenshot('museo-puerta');
          await click(await b.call(()=>{
            const c=smartTwinViewer.context,door=c.editorRoots.hall.getObjectByName('doorC');
            const q=door.getWorldPosition(c.camera.position.clone()).project(c.camera);
            return [(q.x+1)*innerWidth/2,(1-q.y)*innerHeight/2];
          }));
        }else await control('next');
      }
      await wait('smartTwinViewer.context.museum.id==="lobby"');
      await size(390,844,true);
      await b.screenshot('museo-mobile-bar');
      await control('guide');await control('next');await control('era-0');
      await b.screenshot('museo-mobile');
      await control('compact');
      await control('turn-right');
      await b.screenshot('museo-mobile-compact');
      await control('compact');
      await control('close');
      await size(1600,825);
      await b.evaluate('smartTwinViewer.context.hallModules.select("artes")');
      await wait('!document.querySelector(".museum-visit") && !smartTwinViewer.context.museum');
      assert(await b.evaluate('!smartTwinViewer.context.raycontrol.states["museum-guide"]'));
    }).catch(err=>{console.error(report.exceptions.slice(-2),report.consoleErrors.slice(-2),report.pageText?.slice(-400));throw err;});
    assert.deepEqual(report.exceptions,[]);
    console.log('OK · Visita completa, guía y controles táctiles');
  }finally{await fixture.close();}
}
if(require.main===module)run().catch(error=>{console.error(error.stack);process.exitCode=1;});
module.exports={run};
