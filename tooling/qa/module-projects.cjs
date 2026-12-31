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
      const submit=async (name,base,link=null)=>{
        await click('#projects-create');
        await b.call((name,base,link)=>{
          const f=document.querySelector('#project-creation');
          f.elements.base.value=base;
          document.querySelector('#new-project-name').value=name;
          if(link){
            const select=document.querySelector('#portal-targets select');
            select.value=link;
            if(select.value!==link)throw Error('El proyecto no está disponible como destino.');
          }
          f.requestSubmit();
        },name,base,link);
      };
      const configure=async mode=>{
        const root='.library-manager';
        await b.call(mode=>{
          const el=document.querySelector('.library-manager');
          const select=el.querySelectorAll('select')[1];
          select.value=mode;select.dispatchEvent(new Event('change'));
          const levels=el.querySelectorAll('.lm-level');
          const set=(node,value)=>{node.value=value;node.dispatchEvent(new Event('input'));};
          if(mode==='missions'){
            const inputs=levels[1].querySelectorAll('input:not([type=checkbox])');
            set(inputs[0],'Escribe el código del docente');set(inputs[1],'tiza');
            set(levels[2].querySelector('input[type=number]'),'10');
          }
        },mode);
        await click(root+' .lm-save');
        await wait('/guardados|actualizada/.test(document.querySelector(".library-manager [role=status]").textContent)');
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
        await b.evaluate('context.studio.administration.openModal("projects")');
        await wait('!!document.querySelector(".library-manager .lm-save")');
        await b.evaluate('(()=>{const select=document.querySelector(".studio-admin-body select");select.value="artes";select.dispatchEvent(new Event("change"))})()');
        await wait('document.querySelector(".library-manager input")?.value==="Taller de artes"');
        await configure('missions');
        await b.evaluate('document.querySelector(".studio-admin-modal-content").scrollTop=0');
        await b.screenshot('module-admin');
        await visit('artes');
        assert(await b.evaluate('document.querySelector("#manage-projects").hidden'));
        await click('[data-project=atelier] .project-card');
        assert(await b.evaluate('document.querySelector("[data-level=angel]").disabled'));
        await click('[data-level=retrato]');
        await b.evaluate('document.querySelector("#level-answer").value="tiza";document.querySelector("#level-mission").requestSubmit()');
        await wait('document.querySelector("#level-access").innerText.includes("10 XP")');
        assert(await b.evaluate('!document.querySelector("[data-level=angel]").disabled'));
        await click('#level-picker header button');
        console.log('Studio · Superadministrador y progreso de misiones OK');
        for(const [id,sector,base] of [['salud','sector.health','lobby'],['artes','sector.arts','lobby'],['industria','sector.logistics-industrial','empty']]){
          await visit(id);
          await wait('document.querySelector("#projects-status").textContent===""');
          if(id==='industria'){
            await click('[data-project="industrial-study-fundamentals"] .project-card');
            assert.equal(await b.evaluate('document.querySelectorAll("#project-levels a").length'),9);
            await click('#level-picker header button');
          }
          await submit('Prueba '+id,base);
          await wait('window.context?.editor?.currentProject?.name==="Prueba '+id+'" && !context.editor.creatingProject');
          const saved=await b.call(()=>{const p=context.editor.currentProject;return {id:p.id,moduleId:p.moduleId,lobby:context.editor.document.studio.lobby||null};});
          assert.equal(saved.moduleId,sector);
          assert.equal(saved.lobby,base==='lobby'?id:null);
          await visit(id);
          await wait('!!document.querySelector("#library-cards a.project-card")');
          assert(await b.call(project=>document.querySelector('[data-category="Mis proyectos"] a.project-card').href.endsWith('?project='+project),saved.id));
          if(id==='salud'){
            await click('[data-category="Mis proyectos"] a.project-card');
            await wait('window.context?.studio?.meeting?.profile?.id==="salud"');
            await b.evaluate('context.studio.meeting.visit("hospital")');
            await wait('context.editorRoots.hall.getObjectByName("Ala clínica")?.userData.ready');
            assert(await b.evaluate('context.cameraRig.position.x>30'));
            await b.evaluate('context.studio.meeting.visit("cirugia")');
            assert(await b.evaluate('!context.editorRoots.hall.getObjectByName("Ala clínica")'));
            await wait('context.editorRoots.hall.getObjectByName("Laboratorio de salud")?.children[1]?.children[0]?.name==="Colon ascendente"');
            assert.equal(await b.evaluate('context.studio.meeting.portals.lab.track'),'cirugia');
            assert.equal(await b.evaluate('document.querySelector(".studio-brand small").textContent'),'Salud y medicina');
            await b.screenshot('salud-studio');
          }else if(base==='lobby'){
            await click('[data-category="Mis proyectos"] a.project-card');
            await wait('window.context?.studio?.meeting?.profile?.id==="artes"');
            assert(await b.evaluate('context.editorRoots.hall.getObjectByName("Estaciones del módulo").children.length>0'));
            assert(await b.evaluate('context.studio.meeting.slots.some(item=>item?.id==="angel")'));
            await b.evaluate('context.studio.meeting.visit("angel")');
            await wait('context.editor.roomId==="photogrammetry" && context.studio.workshop.mode==="pen3d"');
            await visit(id);
            await wait('!!document.querySelector("#library-cards a.project-card")');
            await submit('Origen con enlace',base,saved.id);
            await wait('window.context?.editor?.currentProject?.name==="Origen con enlace" && !context.editor.creatingProject');
            assert.equal(await b.evaluate('context.editor.document.studio.lobbyLinks[0]'),saved.id);
            const source=await b.evaluate('context.editor.currentProject.id');
            await b.evaluate('context.editor.projectLibrary.open()');
            await wait('!!document.querySelector(".ed-project-levels select")');
            await b.call(()=>context.editor.projectLibrary.close());
            await visit(id);
            await wait('!!document.querySelector("#library-cards a.project-card")');
            await click('[data-project="'+source+'"] a.project-card');
            await wait('window.context?.studio?.meeting?.slots?.[0]?.projectId==="'+saved.id+'"');
            await b.evaluate('void context.studio.meeting.visit("project-0")');
            await wait('window.context?.editor?.currentProject?.id==="'+saved.id+'"');
            console.log('Enlace de Studio OK');
          }
          console.log('Studio',id,base,'OK');
        }
      }else{
        await b.send('Page.navigate',{url:url+'#inicio'});
        await wait('!!window.smartTwinGallery && !document.getElementById("welcome").hidden');
        for(const module of ['industria','artes','turismo','agropecuaria','alimentos','educacion','salud']){
          await click('#explore-'+module);
          await wait('!document.getElementById("module-home").hidden && document.getElementById("module-photo").naturalWidth>0');
          assert(await b.call(id=>location.hash==='#proyectos/'+id && !window.smartTwinViewer && document.querySelector('#library-cards').firstElementChild.querySelector('.is-template')!==null && !document.querySelector('[data-project="medicion"],[data-project="web"],[data-project="board"],[data-project="angel"]'),module));
          assert(await b.call(id=>document.querySelector('#library-cards .is-template img').src.endsWith('/covers/lobby-'+id+'.webp'),module));
          await click('#library-cards .project-action');
          assert.equal(await b.evaluate('document.querySelector("#project-creation").elements.base.value'),'lobby');
          await click('#projects-show');
          if(module==='artes'){
            await click('[data-project="atelier"] .project-card');
            await wait('document.querySelector("#level-picker").open && !!document.querySelector("[data-level=angel]")');
            await b.evaluate('Promise.all([...document.querySelectorAll("#project-levels img")].map(img=>img.decode()))');
            assert.deepEqual(await b.evaluate('[...document.querySelectorAll("#project-levels [data-level]")].map(n=>n.dataset.level)'),['lobby','retrato','angel','paisaje','mural']);
            assert.equal(await b.evaluate('document.querySelectorAll("#library-cards .project-card").length'),1);
            await b.screenshot('module-projects-levels');
            await click('[data-level="angel"]');
            await wait('window.smartTwinViewer?.context.room===2 && smartTwinViewer.context.workshop.mode==="pen3d"');
            await b.evaluate('history.back()');
            await wait('!window.smartTwinViewer && !document.getElementById("module-home").hidden');
            console.log('Taller de artes → El Ángel OK');
            await click('#manage-projects');
            await configure('lobby');
            await click('#library-manager header button');
            await click('[data-project=atelier] .project-card');
            assert.equal(await b.evaluate('document.querySelectorAll("#project-levels button:disabled").length'),4);
            await click('#module-lobby');
            await wait('window.smartTwinViewer?.getStats().primaryRenders>=6');
            await b.evaluate('document.querySelector(".lobby-choices [data-levels]").click()');
            await wait('document.querySelector("#level-picker").open');
            assert.equal(await b.evaluate('document.querySelectorAll("#project-levels button:disabled").length'),0);
            await click('[data-level=angel]');
            await wait('window.smartTwinViewer?.context.room===2');
            await b.evaluate('history.back()');
            await wait('!window.smartTwinViewer && !document.getElementById("module-home").hidden');
            await click('#manage-projects');
            await configure('missions');
            await b.screenshot('module-manager-local');
            await click('#library-manager header button');
            await click('[data-project=atelier] .project-card');
            await click('[data-level=retrato]');
            await b.evaluate('document.querySelector("#level-answer").value="tiza";document.querySelector("#level-mission").requestSubmit()');
            await wait('document.querySelector("#level-access").innerText.includes("10 XP")');
            await click('#level-picker header button');
            await click('#manage-projects');
            await configure('open');
            await click('.library-manager fieldset > .lm-row:first-child button');
            await b.call(()=>{
              const root=document.querySelector('.library-manager');
              const name=root.querySelector('input');name.value='Clase aparte';name.dispatchEvent(new Event('input'));
              for(const id of ['retrato','angel','mural']){
                const select=root.querySelectorAll('select')[2];
                select.value=id;select.dispatchEvent(new Event('change'));
              }
              root.querySelectorAll('.lm-level')[2].querySelector('input').click();
              root.querySelectorAll('.lm-level')[3].querySelector('button').click();
            });
            await click('.library-manager .lm-save');
            await click('#library-manager header button');
            await click('#library-cards > :nth-child(2) .project-card');
            assert.deepEqual(await b.evaluate('[...document.querySelectorAll("#project-levels [data-level]")].map(n=>n.dataset.level)'),['lobby','retrato']);
            await click('#module-lobby');
            await wait('window.smartTwinViewer?.getStats().primaryRenders>=4');
            assert(await b.evaluate('location.hash.startsWith("#demostracion/artes/p-") && !document.querySelector(".lobby-choices [data-activity=angel]") && !!document.querySelector(".lobby-choices [data-activity=retrato]")'));
            await b.send('Page.reload',{ignoreCache:true});
            await wait('window.smartTwinViewer?.context.hallModules?.project?.title==="Clase aparte" && smartTwinViewer.getStats().primaryRenders>=3');
            assert(await b.evaluate('!smartTwinViewer.context.hallModules.allows("mural")'));
            await b.evaluate('history.back()');
            await wait('!window.smartTwinViewer && !document.getElementById("module-home").hidden');
            await click('#manage-projects');
            await b.call(()=>{
              const root=document.querySelector('.library-manager');
              const select=root.querySelector('select');select.selectedIndex=1;select.dispatchEvent(new Event('change'));
              root.querySelector('input[type=checkbox]').click();
            });
            await click('.library-manager .lm-save');
            await click('#library-manager header button');
            assert.equal(await b.evaluate('document.querySelectorAll("#library-cards .project-card").length'),1);
            console.log('Proyecto independiente, asociación, visibilidad y recarga OK');
            console.log('Lobby obligatorio y misiones locales OK');
          }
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
        assert.equal(await b.evaluate('document.querySelectorAll("[data-project=vr-robot-dispatch]").length'),0);
        await click('[data-project="operations"] .project-card');
        assert.deepEqual(await b.evaluate('[...document.querySelectorAll("#project-levels [data-level]")].map(n=>n.dataset.level)'),['lobby','vr-robot-dispatch']);
        assert(await b.evaluate('document.querySelector("[data-level=vr-robot-dispatch]").textContent.includes("Bodega Industrial")'));
        await b.screenshot('module-operations-levels');
        await click('[data-level="vr-robot-dispatch"]');
        await wait('window.smartTwinViewer?.context.publicSceneId==="vr-robot-dispatch" && document.body.classList.contains("ready")');
        await click('.lobby-return');
        await wait('window.smartTwinViewer?.context.hallModules?.project?.id==="operations" && document.body.classList.contains("ready")');
        await visit('industria');
        const ids=await b.call(()=>{
          const result=[];
          for(const button of document.querySelectorAll('#library-cards [aria-haspopup=dialog]')){
            button.click();
            result.push(...Array.from(document.querySelectorAll('#project-levels [data-level]'),item=>item.dataset.level).filter(id=>id!=='lobby'));
            document.querySelector('#level-picker').close();
          }
          return result;
        });
        assert.deepEqual(ids.sort(),expected.slice().sort());
        await b.evaluate('Promise.all([...document.querySelectorAll("#library-cards img")].slice(0,6).map(img=>img.decode()))');
        await b.screenshot('module-projects-industry');
        await b.call(()=>{
          const search=document.querySelector('#filter-library');
          search.value='robotica';search.dispatchEvent(new Event('input'));
        });
        assert(await b.evaluate('document.querySelectorAll("#library-cards > :not([hidden])").length>=3'));
        await b.call(()=>{
          const search=document.querySelector('#filter-library'), category=document.querySelector('#library-category');
          search.value='acumulacion';category.value='Con niveles';category.dispatchEvent(new Event('change'));
        });
        assert.equal(await b.evaluate('document.querySelectorAll("#library-cards > :not([hidden])").length'),1);
        assert(await b.evaluate('document.querySelector("#library-cards").firstElementChild.hidden'));
        await b.evaluate('document.getElementById("filter-library").value=""');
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
        await click('[data-project="industrial-study-fundamentals"] .project-card');
        assert.equal(await b.evaluate('document.querySelectorAll("#project-levels [data-level]").length'),9);
        await click('[data-level="lab-merge"]');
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
        let previous;
        for(const base of ['empty','lobby']){
          await visit('artes');
          await submit('Prueba '+base,base,previous);
          await wait('window.smartTwinViewer?.getStats().moduleId==="artes" && smartTwinViewer.getStats().primaryRenders>=8');
          const info=await b.call(()=>{const c=smartTwinViewer.context;return {objects:c.editorRoots.hall.getObjectByName('Estaciones del módulo').children.map(node=>node.name),key:c.workshop.key(),url:location.hash};});
          // A blank project covers the original mural but has no interactive stations.
          if(base==='empty')assert.deepEqual(info.objects,['Revestimiento posterior']);
          else assert.ok(info.objects.includes('Acceso · Prueba empty'));
          assert(info.key.includes(info.url.split('/').pop()));
          await b.screenshot('module-projects-'+base);
          if(base==='empty'){
            assert(await b.evaluate('!smartTwinViewer.context.assets.hall_model.scene.visible && ![...smartTwinViewer.context.workshop.view.nodes.values()].some(row=>row.bench?.root.visible)'));
            await b.evaluate('smartTwinViewer.context.hallModules.visit("board")');
            await wait('smartTwinViewer.context.workshop.mode==="draw"');
          }
          if(base==='lobby'){
            await b.evaluate('smartTwinViewer.context.hallModules.visit("project-0")');
            await wait('window.smartTwinViewer?.context.lobbyCopy?.id==="'+previous+'"');
            await b.evaluate('history.back()');
            await wait('window.smartTwinViewer?.context.lobbyCopy?.base==="lobby" && smartTwinViewer.getStats().primaryRenders>=4');
          }
          previous=info.url.split('/').pop();
          await b.evaluate('history.back()');
          await wait('document.querySelector("#library-cards")?.innerText.includes("Prueba '+base+'")');
        }
        await visit('turismo');
        assert(await b.evaluate('!document.querySelector("#library-cards").innerText.includes("Prueba ")'));
        await visit('artes');
        await b.send('Page.reload',{ignoreCache:true});
        await wait('document.querySelectorAll("#library-cards .project-card").length===3');
        await b.screenshot('module-projects-saved');
        await click('[data-category="Mis proyectos"] .project-action');
        assert(await b.evaluate('!!document.querySelector("#portal-targets select").value'));
        await b.evaluate('document.querySelector("#portal-targets select").value="";document.querySelector("#project-creation").requestSubmit()');
        await click('[data-category="Mis proyectos"] .project-card');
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
