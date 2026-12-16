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
      for (const [screen,mobile] of [['inicio',false],['demostracion',false],['demostracion',true]]) {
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
            width:innerWidth,draws:stats?.render?.calls,triangles:stats?.render?.triangles,frameError:stats?.frameError,gl:v?.context.renderer.getContext().getError()};
        });
        const {items,...metrics}=result;
        report.visits.push({screen,mobile,...result});
        console.log(screen,mobile?'mobile':'desktop',JSON.stringify(metrics));
        assert.equal(items.filter(item=>item.name.endsWith('.css')).length,3);
        if(screen==='inicio') {
          assert(!items.some(item=>/demo-scene\.js|vr-robot-dispatch\.json/.test(item.name)));
          assert(items.some(item=>item.name==='cover.jpg'));
        }
        else {
          assert.equal(result.panels,4);assert.equal(result.frameError,null);assert.equal(result.gl,0);
          assert(!items.some(item=>item.name==='cover.jpg'));
          assert.equal(items.filter(item=>item.name.endsWith('/vr-robot-dispatch.json')).length,1);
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
