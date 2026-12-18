'use strict';
// Real Chrome against either the published read-only build or disposable local data.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const {randomUUID} = require('node:crypto');
const {startFixture,withBrowser,completeAvatarOnboarding} = require('./workspace-production.cjs');
const pages = process.argv.includes('--pages'), editor = process.argv.includes('--editor');
const output = path.resolve(__dirname,'../../data/qa-studio/workspace-production');
const label = editor ? 'module-controls' : pages ? 'warehouse-pages' : 'warehouse-local';
const report = {exceptions:[],consoleErrors:[],failedRequests:[],responses:[],screenshots:[]};
const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));

async function warehouse(b,url){
  await b.send('Emulation.setDeviceMetricsOverride',{width:1600,height:850,deviceScaleFactor:1,mobile:false});
  await b.send('Page.navigate',{url:url+'#demostracion/vr-robot-dispatch'});
  await b.until(()=>b.evaluate('!!window.smartTwinViewer?.context?.workshop?.stationPrepared'),'La bodega no arrancó.',120000);
  report.initial = await b.call(()=>{
    const viewer=window.smartTwinViewer, ctx=viewer.context;
    return {path:location.href,panels:[...ctx.workshop.projectSurfaces.values()].map(({owner,config})=>({
      id:owner.userData.editorId,type:config.type,mode:config.startMode,grid:config.showGrid,
      pattern:config.pattern,address:config.showAddress,url:config.startUrl,visible:owner.visible
    })),frames:viewer.getStats().primaryRenders,publicOnly:!ctx.editor&&!ctx.studio};
  });
  const {panels,frames,publicOnly}=report.initial;
  assert(publicOnly);assert.equal(panels.length,4);
  assert(panels.every(item=>item.visible));
  assert(panels.some(p=>p.type==='workshopBoard'&&p.pattern==='grid'));
  assert(panels.some(p=>p.type==='facilityPlan'&&p.grid));
  const {defaultMonitor}=require('../../packages/project-model/shared/demo-workshop-panels.cjs');
  assert(panels.some(p=>p.mode==='video'&&!p.address&&p.url===defaultMonitor.startUrl));
  assert(panels.some(p=>p.mode==='presentation'));
  // Stand in the aisle between the instructional sign and the workshop wall.
  // An ultrawide viewport keeps the four independent surfaces in one shot.
  await b.send('Emulation.setDeviceMetricsOverride',{width:3160,height:650,deviceScaleFactor:1,mobile:false});
  await b.call(()=>{
    const c=smartTwinViewer.context;
    c.camera.position.set(-5.65,1.62,2.49);c.camera.lookAt(-8.5,1.52,2.49);
    c.cameraRig.updateMatrixWorld(true);
  });
  await b.until(()=>b.call(previous=>smartTwinViewer.getStats().primaryRenders>previous+8,frames),'El visor no siguió dibujando.',30000);
  await sleep(850);await b.screenshot(label);
  report.render=await b.call(()=>{
    const a=smartTwinViewer;
    return {error:a.getStats().frameError,gl:a.context.renderer.getContext().getError(),requests:performance.getEntriesByType('resource').map(e=>e.name).filter(url=>/\/(config|viewer|demo-scene)\.js|vr-robot-dispatch\.json/.test(url))};
  });
  assert.equal(report.render.gl,0);assert.equal(report.render.error,null);
  for (const name of ['viewer.js','config.js','demo-scene.js','vr-robot-dispatch.json']) {
    assert(report.render.requests.some(url=>url.includes('/'+name+'?v=')),name);
  }
}

async function library(b,fixture,password){
  await b.send('Page.navigate',{url:fixture.origin+'/editor'});
  await b.until(()=>b.evaluate('!!document.getElementById("login")'),'Falta el formulario de acceso.');
  await b.call(pass=>{const f=document.getElementById('login');f.elements.username.value='qa_production_owner';f.elements.password.value=pass;f.requestSubmit();},password);
  await b.until(()=>b.evaluate('!!window.context?.studio?.ready && !!context.editor && !context.editor.initializing'),'Falta el editor.',120000);
  await b.evaluate('context.studio.ready');await completeAvatarOnboarding(b);
  await b.until(()=>b.evaluate('context.editor.active&&!context.editor.busy&&!context.editor.loadingProject'),'El editor sigue ocupado.');
  await b.call(async()=>{await context.editor.projectLibrary.open();});
  const click=text=>b.call(label=>{
    const library=context.editor.projectLibrary;
    const node=[...library.dialog.querySelectorAll('button')].find(btn=>btn.textContent===label&&!btn.disabled&&btn.getClientRects().length);
    if(!node) throw Error('Falta '+label+' · '+library.dialog.innerText);
    node.click();
  },text);
  const wait=expression=>b.until(()=>b.evaluate('!context.editor.projectLibrary.busy && !context.editor.projectLibrary.loading && ('+expression+')'),'No se actualizó '+expression,30000);
  await click('Modulares');await wait('document.querySelectorAll(".ed-project-module-form option").length===5');
  await click('Crear copia');await wait('!!context.editor.projectLibrary.selected?.modular');
  await click('Bloquear');await wait('context.editor.projectLibrary.selected?.locked===true');
  assert(await b.evaluate('document.querySelector(".ed-project-management .danger").disabled'));
  await b.screenshot(label);
  await click('Ocultar');await wait('context.editor.projectLibrary.filteredCollection().length===0');
  await b.evaluate('context.editor.projectLibrary.showHidden.click()');await wait('context.editor.projectLibrary.filteredCollection().length===1');
  await b.evaluate('context.editor.projectLibrary.list.querySelector("button").click()');
  await click('Mostrar');await wait('context.editor.projectLibrary.selected?.hidden===false');
  await click('Desbloquear');await wait('context.editor.projectLibrary.selected?.locked===false');
  const entityWait=expression=>wait('!!document.querySelector(".ed-project-entities select") && ('+expression+')');
  await entityWait('true');
  await click('Ocultar objeto');await entityWait('document.querySelector(".ed-project-entities select").selectedOptions[0].textContent.includes("Oculto")');
  await click('Bloquear objeto');await entityWait('document.querySelector(".ed-project-entities .danger").disabled');
  await click('Desbloquear objeto');await entityWait('!document.querySelector(".ed-project-entities .danger").disabled');
  await click('Mostrar objeto');await entityWait('!document.querySelector(".ed-project-entities select").selectedOptions[0].textContent.includes("Oculto")');
  await b.screenshot(label+'-entities');
  // Only the disposable local account gets a confirmation dialog.
  const removeEntity=click('Eliminar objeto');
  await sleep(500);await b.send('Page.handleJavaScriptDialog',{accept:true});await removeEntity;
  await wait('document.querySelector(".ed-project-entities h4")?.textContent.endsWith("· 0")');
  const deleting=click('Eliminar');
  await sleep(500);await b.send('Page.handleJavaScriptDialog',{accept:true});await deleting;
  await wait('context.editor.projectLibrary.filteredCollection().length===0');
  report.library=true;
  await b.evaluate('context.editor.projectLibrary.close()');
  report.object=await b.call(async()=>{
    const e=context.editor,o=e.document.addPrimitive(e.roomId,'box');
    e.select(o);
    const check=label=>{
      const field=[...e.inspector.querySelectorAll('label')].find(row=>row.textContent.trim()===label);
      if(!field)throw Error('Falta el campo '+label);
      return field.querySelector('input');
    };
    check('Bloqueado').click();
    await new Promise(r=>setTimeout(r,100));
    const locked=e.document.isLocked(o)&&check('Visible').disabled;
    check('Bloqueado').click();await new Promise(r=>setTimeout(r,100));
    check('Visible').click();await new Promise(r=>setTimeout(r,100));
    const hidden=!o.visible;
    e.document.remove(o);
    return {locked,hidden,removed:!e.document.getObject(o.userData.editorId)};
  });
  assert.deepEqual(report.object,{locked:true,hidden:true,removed:true});
}

async function run(){
  assert(!(editor&&pages));
  fs.mkdirSync(output,{recursive:true});
  const password='TemporaryTest-'+randomUUID(),fixture=await startFixture(password,{voice:{enabled:false,key:''}});
  fixture.renderBackend='d3d11';
  try{
    await withBrowser(fixture,report,async b=>{
      await b.send('Network.setBlockedURLs',{urls:['https://code.cdn.mozilla.net/*','https://fonts.googleapis.com/*','https://fonts.gstatic.com/*']});
      try{
        if(editor)await library(b,fixture,password);
        else await warehouse(b,pages?'https://luisknt07.github.io/webxr-simulator/':fixture.origin+'/');
      }catch(e){await b.screenshot(label+'-failure').catch(()=>{});throw e;}
    });
    assert.deepEqual(report.exceptions,[]);assert.deepEqual(report.consoleErrors,[]);
    assert.deepEqual(report.responses.filter(r=>r.status>=400&&r.url.startsWith(pages?'https://luisknt07.github.io/':fixture.origin)),[]);
    assert.deepEqual(fixture.errors,[]);report.passed=true;
  }finally{
    await fixture.close();
    fs.writeFileSync(path.join(output,label+'.json'),JSON.stringify(report,null,2));
    console.log(JSON.stringify({passed:!!report.passed,label,panels:report.initial?.panels.length,object:report.object,render:report.render}));
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
