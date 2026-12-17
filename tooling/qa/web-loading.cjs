'use strict';
// Reproducible cold visits to the isolated Pages build, with no network cache.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {staticServer} = require('../../apps/public-viewer/tests/browser.cjs');
const {withBrowser} = require('./workspace-production.cjs');
const {verifyPublic} = require('../deploy/verify-public.cjs');

async function run() {
  const {directory,manifest} = verifyPublic();
  const fixture = await staticServer(directory);
  fixture.certificate = require('./test-tls.cjs')();
  fixture.renderBackend = process.platform === 'win32' ? 'd3d11' : 'swiftshader';
  const report={exceptions:[],consoleErrors:[],failedRequests:[],responses:[],screenshots:[],bundle:manifest.bundleSha256,visits:[]};
  const output=path.resolve(__dirname,'../../data/qa-studio');
  fs.mkdirSync(path.join(output,'workspace-production'),{recursive:true});
  try {
    await withBrowser(fixture,report,async b=>{
      await b.send('Network.setCacheDisabled',{cacheDisabled:true});
      await b.send('Network.setBlockedURLs',{urls:['https://code.cdn.mozilla.net/*','https://fonts.googleapis.com/*','https://fonts.gstatic.com/*']});
      for (const [screen,mobile] of [['inicio',false],['demostracion',false],['demostracion',true],['demostracion/vr-robot-dispatch',false],['demostracion/vr-robot-dispatch',true]]) {
        await b.send('Page.navigate',{url:'about:blank'});
        await b.until(()=>b.evaluate('location.href==="about:blank"'),'No se restableció el navegador.');
        await b.send('Emulation.setDeviceMetricsOverride',{width:mobile?390:1440,height:mobile?844:900,deviceScaleFactor:mobile?2:1,mobile});
        await b.send('Emulation.setTouchEmulationEnabled',{enabled:mobile,maxTouchPoints:mobile?5:1});
        await b.send('Page.navigate',{url:fixture.origin+'/webxr-simulator/#'+screen});
        const ready=screen==='inicio' ? 'window.smartTwinGallery?.getStats().screen==="welcome" && document.readyState==="complete"' : 'window.smartTwinViewer?.getStats().primaryRenders>=12';
        await b.until(()=>b.evaluate(ready),'No se completó la visita a '+screen);
        await b.evaluate('new Promise(done=>setTimeout(done,1000))');
        const result=await b.call(()=>{
          const items=[...performance.getEntriesByType('navigation'),...performance.getEntriesByType('resource')].filter(row=>row.name.startsWith(location.origin+'/')).map(row=>({
            name:new URL(row.name).pathname.replace(/^\/webxr-simulator\//,''),bytes:row.decodedBodySize,start:Math.round(row.startTime),end:Math.round(row.responseEnd)
          }));
          const v=window.smartTwinViewer, stats=v?.getStats();
          return {items,bytes:items.reduce((total,item)=>total+item.bytes,0),requests:items.length,panels:v?.context.workshop?.projectSurfaces.size,
            sceneId:stats?.sceneId,width:innerWidth,draws:stats?.render?.calls,triangles:stats?.render?.triangles,frameError:stats?.frameError,gl:v?.context.renderer.getContext().getError()};
        });
        const {items,...metrics}=result;
        report.visits.push({screen,mobile,...result});
        console.log(screen,mobile?'mobile':'desktop',JSON.stringify(metrics));
        assert.equal(items.filter(item=>item.name.endsWith('.css')).length,3);
        if(screen==='inicio') {
          assert(!items.some(item=>/demo-(?:scene|shared)\.js|museum-scene\.js|(?:original-hall|vr-robot-dispatch)\.json/.test(item.name)));
          assert(items.some(item=>item.name==='cover.jpg'));
        }
        else {
          const museum=screen==='demostracion';
          assert.equal(result.sceneId,museum?'original-hall':'vr-robot-dispatch');
          if (!museum) assert.equal(result.panels,4);
          assert.equal(result.frameError,null);assert.equal(result.gl,0);
          assert(items.some(item=>item.name==='demo-shared.js'));
          assert(!items.some(item=>item.name===(museum?'demo-scene.js':'museum-scene.js')));
          assert.equal(await b.evaluate('document.querySelectorAll("#viewer canvas").length'),1);
          assert(!items.some(item=>item.name==='cover.jpg'));
          assert.deepEqual(items.filter(item=>item.name.startsWith('projects/smarttwin/scenes/')).map(item=>item.name),['projects/smarttwin/scenes/'+result.sceneId+'.json']);
          if (museum && !mobile) {
            for (const [index,room] of [[1,'sound'],[2,'photogrammetry'],[3,'vertigo'],[4,'panoramastereo'],[5,'panorama1']]) {
              await b.call(id=>{smartTwinViewer.context.goto=id;},index);
              await b.until(()=>b.call(id=>smartTwinViewer.getStats().roomId===id,room),'No se abrió '+room,45000);
              await b.evaluate('document.querySelector("[data-tour-tool=overview]").click()');
              await b.until(()=>b.evaluate('smartTwinViewer.getStats().roomId==="hall"'),'No se pudo volver al museo.');
              assert.equal(await b.evaluate('smartTwinViewer.getStats().frameErrors'),0);
            }
          }
          await b.evaluate('smartTwinViewer.dispose()');
        }
      }
    });
    assert.deepEqual(report.exceptions,[]);assert.deepEqual(report.consoleErrors,[]);
    assert.deepEqual(fixture.requests.filter(item=>item.status>=400),[]);
  } finally {
    await fixture.close();
    fs.writeFileSync(path.join(output,'web-loading-'+manifest.bundleSha256.slice(0,12)+'.json'),JSON.stringify(report,null,2));
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
