'use strict';
// Temporary database, ephemeral credentials, actual production editor.
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {startFixture,withBrowser,completeAvatarOnboarding,isolateDemoVideo,request}=require('./workspace-production.cjs');

async function run(){
  const reduced=process.argv.includes('--reduced');
  if(reduced){
    const {distribute}=await import('../modules/distribution.mjs');
    const installation=distribute(['artes'],undefined,{studio:true});
    process.env.SMARTTWIN_INSTALLATION_ROOT=installation.dir;
    console.log(installation);
  }
  const password=randomUUID(), fixture=await startFixture(password);
  const report={exceptions:[],consoleErrors:[],failedRequests:[],responses:[],screenshots:[]};
  try{
    await withBrowser(fixture,report,async browser=>{
      await isolateDemoVideo(browser);
      const wait=expr=>browser.until(()=>browser.evaluate(expr),expr,50000);
      await browser.send('Page.navigate',{url:fixture.origin+'/editor'});
      await wait('location.pathname==="/login" && !!document.getElementById("login")');
      await browser.call(password=>{
        const form=document.getElementById('login');
        form.elements.username.value='qa_production_owner';form.elements.password.value=password;form.requestSubmit();
      },password);
      await wait('window.context?.studio?.ready && !context.editor.initializing && !context.editor.loadingProject');
      await browser.evaluate('context.studio.ready');
      await completeAvatarOnboarding(browser);
      await wait('context.editor.active && !context.editor.busy');
      await browser.evaluate('context.studio.administration.openModal("modules")');
      await wait('document.querySelectorAll(".studio-admin-body input[type=checkbox]").length==='+(reduced?1:6));
      await browser.call(()=>{
        const form=document.querySelector('.studio-admin-body form');
        for(const input of form.querySelectorAll('input'))input.checked=input.closest('label').textContent==='Artes';
        form.requestSubmit();
      });
      await wait('context.studio.client.capabilities.modules.length===1 && document.querySelector(".studio-admin-save-status")?.textContent.length>0');
      await browser.evaluate('context.studio.administration.close()');
      assert.deepEqual((await request(fixture.origin,'/api/public/scenes')).json.scenes.map(row=>row.id),['original-hall']);
      const landing=await browser.call(async()=>{
        const res=await fetch('/play');
        return new URL(res.url).search;
      });
      assert.equal(landing,'?scene=original-hall&lobby=artes');
      await browser.call(()=>{window.creating=context.editor.studioTools.newProject('Estudio de color');});
      await wait('document.querySelector(".ed-scene-create[open]")!==null');
      const selections=await browser.call(()=>{
        const dialog=document.querySelector('.ed-scene-create');
        const ids=[...dialog.querySelector('select').options].map(o=>o.value);
        if(dialog.querySelector('.ed-scene-create-choice:last-child').hidden)dialog.querySelector('form').requestSubmit();
        return ids;
      });
      assert.deepEqual(selections,['sector.arts']);
      await browser.evaluate('window.creating.then(()=>true)');
      const result=await browser.call(()=>{
        const e=context.editor;e.renderAssets();
        const r=e.resourceBrowser;
        return {sector:e.currentProject?.moduleId,path:e.currentProject?.storage?.relativePath,
          modules:e.projectModules.availableModules().map(m=>m.id),ids:r.resources.map(v=>v.id),
          hideTours:r.tourButton.hidden,hideEquipment:e.prefabRow.hidden};
      });
      assert.equal(result.sector,'sector.arts');
      assert.deepEqual(result.modules,['sector.arts']);
      assert.match(result.path,/\/modules\/artes\/projects\//);
      assert(result.hideTours && result.hideEquipment);
      for(const name of ['workshop.board','workshop.facility','workshop.browser','museo.painting','museo.portal','museo.info','museo.case','museo.pedestal','museo.light','museo.frame'])assert(result.ids.includes('library:'+name),name);
      for(const name of ['museo.panorama','conveyor.straight','warehouse.scanner'])assert(!result.ids.includes('library:'+name),name);
      for(const [id,count] of [['case',12],['pedestal',4],['frame',5]]){
        const pieces=await browser.call(async kind=>{
          const e=context.editor;
          await e.placeResource(e.resourceBrowser.resources.find(r=>r.id==='library:museo.'+kind));
          const group=e.document.studio.groups.find(g=>g.members.includes(e.selected.userData.editorId));
          const objects=group.members.map(key=>e.document.getObject(key)).filter(Boolean);
          if(kind==='case' && objects.filter(o=>e.document.getBehaviors(o).some(v=>v.type==='surfaceMaterial'&&v.opacity===.12)).length!==3)
            throw Error('Faltan vidrios de la vitrina');
          return objects.length;
        },id);
        assert.equal(pieces,count,id);
      }
      const info=await browser.call(async()=>{
        const e=context.editor;
        await e.placeResource(e.resourceBrowser.resources.find(item=>item.id==='library:museo.info'));
        return {name:e.selected?.name,behaviors:e.document.getBehaviors(e.selected).map(item=>item.type)};
      });
      assert.match(info.name,/Panel informativo/);
      assert(info.behaviors.length>0);
      const origin=await browser.evaluate('context.editor.roomId');
      await browser.evaluate('context.editor.studioTools.newScene({name:"Segunda sala"}).then(()=>true)');
      await browser.call(()=>{
        const e=context.editor;e.renderAssets();
        e.resourceBrowser.place(e.resourceBrowser.resources.find(item=>item.id==='library:museo.portal'));
      });
      await wait('!!document.querySelector(".ed-scene-catalog [name=tour-target]")');
      assert.equal(await browser.evaluate('document.querySelector("[name=tour-target]").value'),origin);
      assert.equal(await browser.evaluate('document.querySelector("[name=tour-entrance]").value'),'portal');
      await browser.screenshot('portal-picker');
      await browser.evaluate('document.querySelector(".ed-tour-group button.primary").click()');
      await wait('!document.querySelector(".ed-scene-catalog[open]") && !context.editor.pastingObject');
      const pair=await browser.call(source=>{
        const e=context.editor,t=e.studioTools;
        return [source,e.roomId].map(room=>t.levelPortals(room).filter(p=>p.visible && p.config.destination==='project').map(p=>p.object.name));
      },origin);
      assert(pair.every(list=>list.length===1 && list[0].startsWith('Portal · ')),JSON.stringify(pair));
      if(reduced) {
        assert.deepEqual(report.consoleErrors,[]);
        assert.deepEqual(report.responses.filter(r=>r.status>=400),[]);
      }
      console.log('OK · Superadmin, proyecto de Artes, instalaciones, pizarra y monitor compartidos');
    });
    assert.deepEqual(fixture.errors,[]);
    assert.deepEqual(report.exceptions,[]);
  }catch(error){
    console.error(JSON.stringify([fixture.errors,report.exceptions.slice(0,3),report.consoleErrors.slice(0,3)]).slice(-1200));
    throw error;
  }finally{await fixture.close();}
}
run().catch(error=>{console.error(error.stack);process.exitCode=1;});
