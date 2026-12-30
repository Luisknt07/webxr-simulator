'use strict';
// Run against the packaged viewer. Network visits are opt-in. The default
// checks navigation and URLs without contacting any external service.
const assert=require('node:assert/strict');
const {staticServer}=require('../../apps/public-viewer/tests/browser.cjs');
const {withBrowser,isolateDemoVideo}=require('./workspace-production.cjs');
const {verifyPublic}=require('../deploy/verify-public.cjs');
const {visits}=require('../../modules/turismo/projects/egipto/catalog.mjs');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function run(live){
  const fixture=await staticServer(verifyPublic().directory);
  const report={exceptions:[],consoleErrors:[],responses:[],failedRequests:[],screenshots:[]};
  fixture.certificate=require('./test-tls.cjs')();
  fixture.chromeArgs=['--mute-audio','--window-size=1600,900','--screen-info={1920x1080}'];
  fixture.renderBackend='d3d11';
  try{
    await withBrowser(fixture,report,async b=>{
      await b.send('Emulation.setFocusEmulationEnabled',{enabled:true});
      await b.send('Network.setBlockedURLs',{urls:['*chopin*','*googlevideo.com/*','*/videoplayback*','*.mp3*','*.m4a*','*.m3u8*',
        ...(live?[]:['*matterport.com/*','*mpembed.com/*','*mused.*/*'])]});
      await isolateDemoVideo(b);
      const wait=(s,timeout=45000)=>b.until(()=>b.evaluate(s),s,timeout);
      let mobile=false;
      async function size(touch){
        mobile=touch;
        await b.send('Emulation.setDeviceMetricsOverride',{width:touch?390:1600,height:touch?844:825,mobile,deviceScaleFactor:1});
        await b.send('Emulation.setTouchEmulationEnabled',{enabled:mobile,maxTouchPoints:touch?5:1});
        await delay(450);
      }
      async function click([x,y]){
        if(mobile){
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
      const ui=async s=>click(await b.call(q=>{
        const button=document.querySelector(q);
        if(!button)throw Error('Sin control '+q);
        button.scrollIntoView({block:'center'});
        const r=button.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
        if(!r.width||!button.contains(document.elementFromPoint(x,y)))throw Error('Control oculto '+q+' '+document.elementFromPoint(x,y)?.outerHTML.slice(0,90));
        return [x,y];
      },s));
      const ready='window.smartTwinViewer?.context.hallModules?.project?.id==="egipto" && document.body.classList.contains("ready")';
      const inside='document.querySelector(".egypt-tour")?.open';
      const control=action=>ui('.egypt-tour [data-action='+action+']');
      const panel='.egypt-tour aside';
      const step=async next=>{
        await control('guide');
        await ui(panel+' footer button:'+(next?'last':'first')+'-child');
      };
      const checkPanels=async (item,suffix='')=>{
        await b.evaluate('window.lastVisitFrame=document.querySelector(".egypt-tour iframe");true');
        await control('scenes');
        assert.deepEqual(await b.call(()=>{
          const d=document.querySelector('.egypt-tour'),p=d.querySelector('aside');
          const box=p.getBoundingClientRect(),active=p.querySelector('[aria-current=true]');
          const list=p.querySelector('.visit-list');
          if(list.scrollWidth>list.clientWidth || [...list.children].some(row=>row.scrollWidth>row.clientWidth))return [];
          return [p.querySelectorAll('[data-visit]').length,active.dataset.visit,document.activeElement===active,
            box.left>=0 && box.right<d.querySelector('nav').getBoundingClientRect().left && box.width<=361,
            box.y>=0 && box.bottom<=innerHeight && p.scrollWidth===p.clientWidth,d.querySelector('section').inert];
        }),[visits.length,item.id,true,true,true,true]);
        if(live)await delay(700);
        await b.screenshot('egipto-lista'+suffix);
        if(!mobile){
          for(const key of ['End','Escape']){
            for(const type of ['keyDown','keyUp'])await b.send('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode:key==='End'?35:27});
            await delay(150);
            if(key==='End')assert.equal(await b.evaluate('document.activeElement.dataset.visit'),visits.at(-1).id);
          }
          assert(await b.evaluate('document.querySelector(".egypt-tour aside").hidden && document.activeElement.dataset.action==="scenes"'));
          await control('scenes');
        }
        await control('guide');
        assert.equal(await b.evaluate('document.querySelector(".egypt-tour article h3").innerText'),item.title);
        await b.screenshot('egipto-guia'+suffix);
        await click(await b.call(()=>{
          const box=document.querySelector('.egypt-tour aside').getBoundingClientRect();
          const point=box.left>box.top?[box.left/2,innerHeight/2]:[innerWidth/2,box.top/2];
          if(!document.elementFromPoint(...point).matches('.visit-outside'))throw Error('Sin área exterior para cerrar');
          return point;
        }));
        assert(await b.evaluate('document.querySelector(".egypt-tour aside").hidden && window.lastVisitFrame===document.querySelector(".egypt-tour iframe") && !document.querySelector(".egypt-tour section").inert'));
        await control('scenes');
        await ui(panel+' [data-visit="'+item.id+'"]');
        assert(await b.evaluate('window.lastVisitFrame===document.querySelector(".egypt-tour iframe") && document.querySelector(".egypt-tour aside").hidden'));
      };
      const frame=async item=>{
        await wait(inside);
        assert.equal(await b.evaluate('smartTwinViewer.context.publicDialogOpen'),true);
        assert.deepEqual(await b.call(()=>{
          const d=document.querySelector('.egypt-tour');
          const box=d.querySelector('iframe').getBoundingClientRect();
          const iframe=d.querySelector('iframe');
          const nav=d.querySelector('nav').getBoundingClientRect();
          if(!d.querySelector('aside').hidden||d.querySelector('select')||nav.width>60||nav.right>innerWidth||nav.bottom>innerHeight)return [];
          return [iframe.src,d.querySelector('nav [data-action=guide]').title,d.querySelectorAll('iframe').length,
            d.querySelectorAll('a').length,[...iframe.sandbox].filter(s=>/^allow-(popups|top-navigation)/.test(s)),
            box.width>=innerWidth-1 && box.height>=innerHeight-1,d.scrollWidth<=innerWidth,location.hash];
        }),[item.embed,'Guía de '+item.title,1,0,[],true,true,'#demostracion/turismo/egipto']);
        if(live){
          await wait('!document.querySelector(".egypt-tour [role=status]")',27000);
          // The cross-origin load event precedes the first rendered panorama.
          const museum=['egipto-copto','egipto-gayer-anderson'].includes(item.id);
          await delay(museum?15500:item.id==='egipto-piramide'?9000:item.provider.startsWith('MPEmbed')?5200:2500);
          await b.screenshot(item.id);
          if(item.id==='egipto-abu-simbel' || (mobile && item.id==='egipto-menna')){
            // Click the provider's play control and keep a second image for visual review.
            await ui('.egypt-tour iframe');
            await delay(mobile?7500:20000);
            await b.screenshot(item.id+'-interior');
          }
        }
        console.log(item.id,item.provider);
      };
      await size(false);
      if(process.argv.includes('--gallery')){
        await b.send('Page.navigate',{url:fixture.origin+'/webxr-simulator/#demostracion/turismo/egipto'});
        await wait(ready,65000);
        await checkGallery({b,wait,inside,control,click,size});
        return;
      }
      await b.send('Page.navigate',{url:fixture.origin+'/webxr-simulator/#proyectos/turismo'});
      await wait('!!document.querySelector("[data-project=egipto] .project-card")');
      await b.screenshot('egipto-biblioteca');
      await ui('[data-project=egipto] .project-card');
      assert.equal(await b.evaluate('document.querySelectorAll("#level-picker [data-level]").length'),14);
      if(live)await delay(3500);
      await b.screenshot('egipto-niveles');
      await ui('#level-picker [data-level=egipto-piramide]');
      await wait(ready,65000);
      assert.equal(await b.evaluate('location.hash'),'#demostracion/turismo/egipto');
      for(const [i,item] of visits.entries()){
        if(i===3){
          await control('scenes');
          await ui(panel+' [data-visit="'+item.id+'"]');
        }else if(i)await step(true);
        await frame(item);
        if(i===3)await checkPanels(item);
      }
      assert(await b.evaluate('document.querySelector(".egypt-tour footer button:last-child").disabled'));
      await step(false);
      assert.equal(await b.evaluate('document.querySelector(".egypt-tour iframe").src'),visits.at(-2).embed);
      await control('back');
      await wait('!document.querySelector(".egypt-tour") && !smartTwinViewer.context.publicDialogOpen');
      await delay(600);
      await b.screenshot('egipto-recepcion');
      assert(await b.call(()=>{
        const c=smartTwinViewer.context;
        return c.workshop.items.filter(i=>i.kind==='browser').length===2 &&
          !c.raycontrol.states['module-portals'].colliderMesh.some(o=>o.name.startsWith('door')) &&
          ['doorA','doorB','doorC'].every(name=>!c.editorRoots.hall.getObjectByName(name).visible);
      }));
      await b.call(()=>{
        const c=smartTwinViewer.context;
        c.cameraRig.position.set(5.21,0,3.5);c.camera.rotation.set(0,Math.PI,0);c.resetCollisionPose();
      });
      await delay(600);
      await click(await b.call(()=>{
        const c=smartTwinViewer.context,door=c.raycontrol.states['module-portals'].colliderMesh.find(o=>o.userData.portalId==='egipto-piramide');
        const q=door.getWorldPosition(c.camera.position.clone()).project(c.camera);
        return [(q.x+1)*innerWidth/2,(1-q.y)*innerHeight/2];
      }));
      await wait(inside,4500);
      assert.equal(await b.evaluate('document.querySelector(".egypt-tour iframe").src'),visits[0].embed);
      await control('back');
      await size(true);
      await b.send('Page.reload',{ignoreCache:true});
      await delay(500);
      await wait(ready,65000);
      await delay(700);
      await b.screenshot('egipto-movil');
      await ui('.egypt-levels');
      await ui('[data-level=egipto-menna]');
      await frame(visits[3]);
      await checkPanels(visits[3],'-movil');
      for(const [width,height] of [[320,658],[844,390]]){
        await b.send('Emulation.setDeviceMetricsOverride',{width,height,mobile:true,deviceScaleFactor:1});
        await delay(400);
        await checkPanels(visits[3],'-'+width);
      }
      await size(true);
      // Retry a failed switch inside the same dialog after connectivity returns.
      const connection=offline=>b.send('Network.emulateNetworkConditions',{
        offline,latency:0,downloadThroughput:-1,uploadThroughput:-1
      });
      await connection(true);
      await wait('!navigator.onLine',4000);
      await step(false);
      assert(await b.evaluate('!document.querySelector(".egypt-tour :is(iframe,a)") && !!document.querySelector(".egypt-tour [role=status] button")'));
      await connection(false);
      await wait('navigator.onLine',4000);
      await ui('.egypt-tour [role=status] button');
      await frame(visits[2]);
      await control('back');
      await wait('!document.querySelector(".egypt-tour") && !smartTwinViewer.context.publicDialogOpen');
      assert.equal(await b.evaluate('smartTwinViewer.getStats().frameErrors'),0);
    });
    assert.deepEqual(report.exceptions,[]);
    if(process.argv.includes('--gallery'))return console.log('OK · Dos filas por pared, trece visitas, tres maquetas, vídeo, pizarra, metro y cambio a Artes');
    console.log('OK · Biblioteca, 13 recorridos, paneles plegables, teclado, portal, regreso, recarga, control táctil y reconexión interna');
  }catch(error){
    console.error(report.exceptions.slice(-2),report.consoleErrors.slice(-2),report.screenshots.slice(-2));
    throw error;
  }finally{await fixture.close();}
}
async function checkGallery({b,wait,inside,control,click,size}){
  const state="smartTwinViewer.context.raycontrol.states['module-portals'].colliderMesh";
  await wait(state+'.filter(o=>o.userData.preview).length===13',12000);
  assert.deepEqual(await b.evaluate(state+'.filter(o=>o.userData.preview).map(o=>o.userData.portalId).sort()'),
    visits.map(v=>v.id).sort());
  await b.screenshot('egipto-recibidor');
  const pose=async(x,z,yaw,name,pitch=0)=>{
    await b.call(([x,z,yaw,pitch])=>{
      const c=smartTwinViewer.context;
      c.cameraRig.position.set(x,0,z);
      c.camera.rotation.set(pitch,yaw,0,'YXZ');c.resetCollisionPose();
    },[x,z,yaw,pitch]);
    await delay(490);
    if(name)await b.screenshot('egipto-'+name);
  };
  const enter=async(id,model=false)=>{
    const item=visits.find(v=>v.id==='egipto-'+id);
    const point=await b.call(([id,model])=>{
      const c=smartTwinViewer.context;
      const node=c.raycontrol.states['module-portals'].colliderMesh.find(o=>
        o.userData[model?'exhibitId':'portalId']===id);
      const q=node.getWorldPosition(c.camera.position.clone()).project(c.camera);
      if(Math.abs(q.x)>1||Math.abs(q.y)>1||q.z>1)throw Error('Fuera de encuadre '+id);
      return [(q.x+1)*innerWidth/2,(1-q.y)*innerHeight/2];
    },[item.id,model]);
    console.log(model?'Maqueta':'Portal',id,point.map(Math.round));
    await click(point);
    await wait(inside,4500);
    assert.equal(await b.evaluate('document.querySelector(".egypt-tour iframe").src'),item.embed);
    await control('back');
    await wait('!document.querySelector(".egypt-tour") && !smartTwinViewer.context.publicDialogOpen');
  };
  assert.deepEqual(await b.call(()=>{
    const meshes=smartTwinViewer.context.raycontrol.states['module-portals'].colliderMesh;
    const photos=meshes.filter(m=>m.userData.portalId);
    const back=photos.filter(m=>m.position.z>6 && m.rotation.y===Math.PI);
    const side=photos.filter(m=>m.position.x>7.9 && m.rotation.y===-Math.PI/2);
    const counts=list=>[list.filter(m=>m.position.y>1.65).length,list.filter(m=>m.position.y<1.65).length];
    return [counts(back),counts(side),meshes.some(m=>m.name.startsWith('door'))];
  }),[[4,3],[3,3],false]);
  const panelAction=async(title,action=false)=>{
    await click(await b.call((title,action)=>{
      const c=smartTwinViewer.context,face=c.editorRoots.hall.getObjectByName('Información · '+title);
      if(!face?.visible)throw Error('Guía fuera de vista '+title);
      const v=c.camera.position.clone().set(action ? .23 : 0,action ? -.29 : 0,0);
      const q=face.localToWorld(v).project(c.camera);
      return [(q.x+1)*innerWidth/2,(1-q.y)*innerHeight/2];
    },title,action));
  };
  assert.deepEqual(await b.call(()=>{
    const c=smartTwinViewer.context,root=c.editorRoots.hall;
    const panels=c.workshop.view.nodes;
    const web=panels.get('surface:browser:custom-museum-web').node;
    const board=panels.get('surface:board:custom-museum-board');
    const width=n=>Math.round(240*n.getWorldScale(c.camera.position.clone()).x);
    const mat=root.getObjectByName('Pavimento · monumentos');
    const {width:w,height:h}=mat.geometry.parameters;
    return [width(web),width(board.node),!!board.bench,
      mat.position.x-w/2<-5.36 && mat.position.x+w/2>2.93 && mat.position.z-h/2<4.36];
  }),[418,264,true,true]);
  await pose(-1.37,-3.27,0,'acceso',.055);
  await panelAction('Monitor de vídeo');
  await wait('smartTwinViewer.context.editorRoots.hall.getObjectByName("Información · Monitor de vídeo").userData.guideActions.includes("Usar monitor")',3000);
  await pose(-.58,-4.9,Math.PI/2,'taller',.01);
  await pose(-1.65,-3.62,Math.PI/2,'mesa',-.18);
  await panelAction('Usar el metro');
  await panelAction('Usar el metro',true);
  await wait('smartTwinViewer.context.workshop.mode==="distance"',3000);
  await b.evaluate('smartTwinViewer.context.workshop.setMode("select")');
  await pose(.52,2.72,Math.PI,'piso',-.44);
  await pose(.52,1.65,Math.PI,'pared');
  for(const id of ['piramide','meresanj','menna','wahty','mehu','hermanos','abu-simbel'])await enter(id);
  await pose(3.45,-1.71,-Math.PI/2,'galeria');
  for(const id of ['tutankamon','abu-serga','copto','muhammad-ali','alfath','gayer-anderson'])await enter(id);
  await pose(-1.67,-5.62,Math.PI/2,'pizarra',-.1);
  await pose(-1.42,-5.62,Math.PI/2,null,.17);
  await panelAction('Pizarra');
  await panelAction('Pizarra',true);
  await wait('smartTwinViewer.context.workshop.mode==="draw"',3000);
  await b.evaluate('smartTwinViewer.context.workshop.setMode("select")');
  await pose(-2.8,2.92,Math.PI/2,'acceso-oeste');
  await pose(3.65,4.15,-2.6,'acceso-sur');
  await enter('piramide');
  for(const [id,x,z] of [['piramide',-.513,-.97],['abu-simbel',1.697,-2.58],['menna',2.107,.291]]){
    await pose(x,z+1.8,0,'modelo-'+id);
    await enter(id,true);
  }
  await size(true);
  await pose(-3.725,2.35,Math.PI,'portal-tactil');
  await enter('wahty');
  await b.evaluate('smartTwinViewer.context.hallModules.select("artes")');
  await wait('smartTwinViewer.context.hallModules.profile.id==="artes"');
  await delay(500);
  assert.deepEqual(await b.call(()=>{
    const c=smartTwinViewer.context,nodes=c.workshop.view.nodes;
    const width=id=>Math.round(240*nodes.get('surface:'+id).node.getWorldScale(c.camera.position.clone()).x);
    return [width('browser:custom-museum-web'),width('board:custom-museum-board'),
      !!c.editorRoots.hall.getObjectByName('Pavimento · monumentos')];
  }),[212,240,false]);
  assert.equal(await b.evaluate('smartTwinViewer.getStats().frameErrors'),0);
}
if(require.main===module)run(process.argv.includes('--live')).catch(error=>{console.error(error.stack);process.exitCode=1;});
