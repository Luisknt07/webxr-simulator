'use strict';
// Exercise the actual build in an isolated browser. The Studio run uses a disposable database.
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {startFixture,withBrowser,completeAvatarOnboarding,isolateDemoVideo}=require('./workspace-production.cjs');
const {staticServer}=require('../../apps/public-viewer/tests/browser.cjs');
const {verifyPublic}=require('../deploy/verify-public.cjs');

async function run(){
  const studio=process.argv.includes('--studio');
  const password=randomUUID();
  const fixture=studio?await startFixture(password):await staticServer(verifyPublic().directory);
  const url=fixture.origin+(studio?'/':'/webxr-simulator/');
  const report={exceptions:[],consoleErrors:[],failedRequests:[],responses:[],screenshots:[]};
  if(!studio)fixture.certificate=require('./test-tls.cjs')();
  fixture.chromeArgs=['--mute-audio','--window-size=1440,896'];
  fixture.renderBackend='d3d11';
  try{
    await withBrowser(fixture,report,async b=>{
      await isolateDemoVideo(b);
      const wait=expr=>b.until(()=>b.evaluate(expr).catch(()=>false),expr,65000);
      const click=async selector=>b.call(s=>{
        const node=document.querySelector(s);
        if(!node?.getClientRects().length||node.disabled)throw Error('Control no disponible '+s);
        node.click();
      },selector);
      const visit=async id=>{
        await b.send('Page.navigate',{url:url+'#proyectos/'+id});
        await wait('!document.querySelector("#module-home")?.hidden && document.getElementById("module-photo")?.naturalWidth>0 && location.hash==="#proyectos/'+id+'" && document.querySelector("#module-heading").textContent===document.querySelector("#explore-'+id+' strong").textContent');
      };
      const submit=async (name,base)=>{
        await click('#projects-create');
        await b.call((name,base)=>{
          const f=document.querySelector('#project-creation');
          f.elements.base.value=base;
          document.querySelector('#new-project-name').value=name;
          f.requestSubmit();
        },name,base);
      };
      if(studio){
        await b.send('Page.navigate',{url:url+'editor'});
        await wait('!!document.getElementById("login")');
        await b.call(password=>{
          const form=document.getElementById('login');
          form.elements.username.value='qa_production_owner';form.elements.password.value=password;form.requestSubmit();
        },password);
        await wait('window.context?.studio?.ready && !context.editor.initializing && !context.editor.loadingProject');
        await b.evaluate('context.studio.ready');
        await completeAvatarOnboarding(b);
        await wait('context.editor.active && !context.editor.busy');
        for(const [id,sector,base] of [['artes','sector.arts','lobby'],['industria','sector.logistics-industrial','empty']]){
          await visit(id);
          await wait('document.querySelector("#projects-status").textContent===""');
          if(id==='industria')assert(await b.evaluate('document.querySelectorAll("#library-cards a").length>=10'));
          await submit('Prueba '+id,base);
          await wait('window.context?.editor?.currentProject?.name==="Prueba '+id+'" && !context.editor.creatingProject');
          const saved=await b.call(()=>{const p=context.editor.currentProject;return {id:p.id,moduleId:p.moduleId,lobby:context.editor.document.studio.lobby||null};});
          assert.equal(saved.moduleId,sector);
          assert.equal(saved.lobby,base==='lobby'?id:null);
          await visit(id);
          await wait('!!document.querySelector("#saved-projects a")');
          assert(await b.call(project=>document.querySelector('#saved-projects a').href.endsWith('?project='+project),saved.id));
          if(base==='lobby'){
            await click('#saved-projects a');
            await wait('window.context?.studio?.meeting?.profile?.id==="artes"');
            assert(await b.evaluate('context.editorRoots.hall.getObjectByName("Estaciones del módulo").children.length>0'));
            assert(await b.evaluate('context.studio.meeting.slots.some(item=>item?.id==="angel")'));
            await b.evaluate('context.studio.meeting.visit("angel")');
            await wait('context.editor.roomId==="photogrammetry" && context.studio.workshop.mode==="pen3d"');
          }
          console.log('Studio',id,base,'OK');
        }
      }else{
        await b.send('Page.navigate',{url:url+'#inicio'});
        await wait('!!window.smartTwinGallery && !document.getElementById("welcome").hidden');
        for(const module of ['industria','artes','turismo','agropecuaria','alimentos','educacion']){
          await click('#explore-'+module);
          await wait('!document.getElementById("module-home").hidden && document.getElementById("module-photo").naturalWidth>0');
          assert(await b.call(id=>location.hash==='#proyectos/'+id && !window.smartTwinViewer && (document.querySelectorAll('#library-cards .project-card').length>=3 || !document.querySelector('#module-first').hidden) && !document.querySelector('#library-cards [data-scene="medicion"],#library-cards [data-scene="web"],#library-cards [data-scene="board"]'),module));
          await b.evaluate('Promise.all([...document.querySelectorAll("#library-cards img")].map(img=>{img.loading="eager";return img.decode()}))');
          if(module==='artes'||module==='agropecuaria')await b.screenshot('module-projects-'+module);
          await click('.module-back');
          await wait('location.hash==="#inicio" && document.getElementById("module-home").hidden');
        }
        await click('#standard-hall');
        await wait('window.smartTwinViewer?.getStats().primaryRenders>=5');
        assert(await b.evaluate('!smartTwinViewer.getStats().moduleId && smartTwinViewer.context.editorRoots.hall.getObjectByName("xylophone").visible'));
        await visit('industria');
        const expected=require('../../modules/logistica-industrial/projects/catalog.json').scenes;
        const ids=await b.call(()=>[...document.querySelectorAll('#library-cards .project-card')].map(el=>el.dataset.scene));
        assert.deepEqual(ids.sort(),[...expected,'game'].sort());
        await b.evaluate('Promise.all([...document.querySelectorAll("#library-cards img")].slice(0,6).map(img=>img.decode()))');
        await b.screenshot('module-projects-industry');
        await b.call(()=>{
          const search=document.querySelector('#filter-library');
          search.value='robotica';search.dispatchEvent(new Event('input'));
        });
        assert(await b.evaluate('document.querySelectorAll("#library-cards button:not([hidden])").length>=2'));
        await b.call(()=>{
          const search=document.querySelector('#filter-library'), category=document.querySelector('#library-category');
          search.value='';category.value='Fundamentos';category.dispatchEvent(new Event('change'));
        });
        assert.equal(await b.evaluate('document.querySelectorAll("#library-cards button:not([hidden])").length'),9);
        await b.call(()=>{const category=document.querySelector('#library-category');category.value='';category.dispatchEvent(new Event('change'));});
        for(const [width,height] of [[390,844],[320,568],[1024,768]]){
          await b.send('Emulation.setDeviceMetricsOverride',{width,height,mobile:width<500,deviceScaleFactor:1});
          assert(await b.evaluate('document.documentElement.scrollWidth<=innerWidth+1'));
          if(width===390)await b.screenshot('module-projects-mobile');
          await click('#projects-create');
          assert(await b.evaluate('document.documentElement.scrollWidth<=innerWidth+1'));
          if(width===1024)await b.screenshot('module-projects-create');
          await click('#projects-show');
        }
        await b.send('Emulation.clearDeviceMetricsOverride');
        await click('[data-scene="lab-merge"]');
        await wait('window.smartTwinViewer?.getStats().sceneId==="lab-merge" && smartTwinViewer.getStats().primaryRenders>=5');
        await b.evaluate('document.getElementById("menu-measure").click()');
        await wait('smartTwinViewer.context.workshop.mode==="distance"');
        await b.evaluate('document.getElementById("menu-monitor").click()');
        await wait('smartTwinViewer.context.workshop.items.some(i=>i.kind==="browser" && i.showAddress)');
        await b.screenshot('module-study-monitor');
        await b.evaluate('document.getElementById("menu-sketch").click()');
        await wait('smartTwinViewer.context.workshop.mode==="draw"');
        await click('.study-back');
        await wait('location.hash==="#proyectos/industria" && !document.getElementById("module-home").hidden');
        for(const base of ['empty','lobby']){
          await visit('artes');
          await submit('Prueba '+base,base);
          await wait('window.smartTwinViewer?.getStats().moduleId==="artes" && smartTwinViewer.getStats().primaryRenders>=8');
          const info=await b.call(()=>{const c=smartTwinViewer.context;return {count:c.editorRoots.hall.getObjectByName('Estaciones del módulo').children.length,key:c.workshop.key(),url:location.hash};});
          assert.equal(!!info.count,base==='lobby');
          assert(info.key.includes(info.url.split('/').pop()));
          await b.screenshot('module-projects-'+base);
          if(base==='empty'){
            assert(await b.evaluate('!smartTwinViewer.context.assets.hall_model.scene.visible && ![...smartTwinViewer.context.workshop.view.nodes.values()].some(row=>row.bench?.root.visible)'));
            await b.evaluate('smartTwinViewer.context.hallModules.visit("board")');
            await wait('smartTwinViewer.context.workshop.mode==="draw"');
          }
          await b.evaluate('history.back()');
          await wait('document.querySelector("#saved-projects")?.innerText.includes("Prueba '+base+'")');
        }
        await visit('turismo');
        assert(await b.evaluate('!document.querySelector("#saved-projects").children.length'));
        await visit('artes');
        await b.send('Page.reload',{ignoreCache:true});
        await wait('document.querySelectorAll("#saved-projects button").length===2');
        await b.screenshot('module-projects-saved');
        await click('#saved-projects button');
        await wait('window.smartTwinViewer?.getStats().moduleId==="artes" && smartTwinViewer.getStats().primaryRenders>=5');
        console.log('Sala original y copias locales OK');
      }
    });
    assert.deepEqual(report.exceptions,[]);
  }catch(error){
    console.log(report.pageText?.slice(-610),report.exceptions.slice(-2),report.consoleErrors.slice(-3),report.screenshots.slice(-1));throw error;
  }finally{await fixture.close();}
}
run().catch(error=>{console.error(error.stack);process.exitCode=1;});
