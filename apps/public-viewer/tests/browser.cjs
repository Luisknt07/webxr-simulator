const __layout = require("../../../tooling/layout.cjs");
'use strict';
// Run only after the reviewed public artifact exists. This server cannot serve
// the source checkout, private workspace, API or any other example snapshot.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), https = require('node:https');
const {createHash} = require('node:crypto');
const ROOT = __layout.map(path.resolve(__layout.oldDir("apps/public-viewer/tests/browser.cjs"), '../../..')), OUTPUT = __layout.map(path.join(ROOT, 'data/qa-studio'));
const {withBrowser} = require(__layout.map(path.join(ROOT, "tooling/qa/qa-public-publication-browser.js")));
const {verifyPublic} = require(path.join(ROOT, 'tooling/deploy/verify-public.cjs'));
const arg = name => {const index = process.argv.indexOf(name); return index < 0 ? null : process.argv[index + 1];};
const digest = value => createHash('sha256').update(value).digest('hex');
async function clickVisible(browser, selector) {
  const sector={'#explore-scanner':'turismo','#explore-warehouse':'industria'}[selector];
  if(sector && !await browser.evaluate('document.getElementById("sector-options").open'))
    await clickVisible(browser,'[data-sector="'+sector+'"] .sector-more');
  const point = await browser.call(selector => {
    const element = document.querySelector(selector); if (!element) throw Error('Missing control: ' + selector);
    element.scrollIntoView({block:'center', inline:'nearest', behavior:'instant'});
    const rect = element.getBoundingClientRect();
    if (element.disabled || rect.width < 1 || rect.height < 1) throw Error('Unavailable control: ' + selector);
    return {x:rect.x + rect.width / 2, y:rect.y + rect.height / 2};
  }, selector);
  await browser.send('Input.dispatchMouseEvent', {type:'mousePressed', button:'left', clickCount:1, ...point});
  await browser.send('Input.dispatchMouseEvent', {type:'mouseReleased', button:'left', clickCount:1, ...point});
}
function probe(origin, route, method = 'GET') {
  return new Promise((resolve, reject) => {
    const request = https.request(origin + route, {method, rejectUnauthorized:false}, response => {
      let bytes = 0; response.on('data', chunk => {bytes += chunk.length;}); response.on('end', () => resolve({method, route, status:response.statusCode, bytes}));
    }); request.on('error', reject); request.end();
  });
}
async function staticServer(artifact, {ranges = false,previous,unavailableDepth=false} = {}) {
  const current=fs.realpathSync(artifact),prior=previous&&fs.realpathSync(previous);
  let base=current;
  const requests = [], pem = require('../../../tooling/qa/test-tls.cjs')();
  const mime = {'.mjs':'application/javascript','.wasm':'application/wasm','.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml'};
  const server = https.createServer({key: pem, cert: pem}, (request, response) => {
    const entry = {method: request.method, path: new URL(request.url, 'https://localhost').pathname}; requests.push(entry);
    const fail = code => {entry.status = code; response.writeHead(code); response.end();};
    if (!['GET', 'HEAD'].includes(request.method)) return fail(405);
    let relative; try {relative = decodeURIComponent(entry.path).replace(/^\/webxr-simulator\//, '').replace(/^\/+/, '') || 'index.html';} catch (_) {return fail(400);}
    if(unavailableDepth&&relative==='packages/tools/ai/assets/depth-worker.js'){
      entry.simulatedDepthFailure=true;
      return fail(503);
    }
    const file = path.resolve(base, relative);
    if (!file.startsWith(base + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return fail(404);
    const size = fs.statSync(file).size;
    const range = ranges && /^bytes=(\d+)-(\d+)$/.exec(request.headers.range || '');
    const start = range ? Number(range[1]) : 0, end = range ? Math.min(Number(range[2]),size-1) : size-1;
    if (range && (start > end || start >= size)) return fail(416);
    entry.bytes = request.method === 'HEAD' ? 0 : end - start + 1;
    entry.status = range ? 206 : 200;
    const headers = {'Content-Type': mime[path.extname(file)] || 'application/octet-stream', 'Cache-Control': prior&&/[?&]v=[a-f0-9]{16}$/.test(request.url)?'private, max-age=3600, immutable':'no-store','Content-Length':end-start+1};
    if (range) headers['Content-Range'] = 'bytes '+start+'-'+end+'/'+size;
    response.writeHead(entry.status,headers);
    if (!entry.bytes) return response.end();
    if (!range) return response.end(fs.readFileSync(file));
    fs.createReadStream(file,{start,end}).on('error',()=>response.destroy()).pipe(response);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return {origin: 'https://localhost:' + server.address().port, requests,
    usePrevious:prior?enabled=>{base=enabled?prior:current;}:undefined,close: () => new Promise(resolve => server.close(resolve))};
}
async function verifyDepthScanner(b){
  // Synthetic XR sensor in the isolated QA tab. No camera or headset required.
  await b.call(()=>{
    const original=Object.getOwnPropertyDescriptor(navigator,'xr'),layer=window.XRWebGLLayer;
    const test=window.depthTrial={finished:0,mode:'pending',restore(){
      if(original)Object.defineProperty(navigator,'xr',original);else delete navigator.xr;
      if(layer)window.XRWebGLLayer=layer;else delete window.XRWebGLLayer;
      delete window.depthTrial;
    }};
    window.XRWebGLLayer=class {
      getViewport(){return {width:320,height:240};}
      get framebuffer(){return null;}
    };
    Object.defineProperty(navigator,'xr',{configurable:true,value:{
      isSessionSupported:async mode=>mode==='immersive-ar',
      requestSession:async(mode,options)=>{
        if(!options.domOverlay.root.isConnected)throw Error('Missing depth overlay');
        if(test.mode==='denied')throw new DOMException('Cancelled','NotAllowedError');
        const session=new EventTarget();
        session.end=async()=>{test.finished++;session.dispatchEvent(new Event('end'));};
        session.depthUsage='cpu-optimized';
        session.requestReferenceSpace=async()=>new EventTarget();
        session.updateRenderState=()=>{};
        session.requestAnimationFrame=render=>{test.render=render;};
        if(test.mode==='pending')await new Promise(resolve=>{test.grant=resolve;});
        return session;
      }
    }});
  });
  await clickVisible(b,'#explore-scanner');
  const start=async()=>{
    await b.until(()=>b.evaluate('!!document.querySelector("[name=scan-ar]:not([hidden]):not(:disabled)")'),'AR library missing');
    await clickVisible(b,'[name=scan-ar]');
    await clickVisible(b,'[name=start-depth]');
  };
  await start();
  await b.call(()=>{
    document.querySelector('.scan-spatial').dispatchEvent(new Event('cancel',{cancelable:true}));
    depthTrial.grant();
  });
  await b.until(()=>b.evaluate('depthTrial.finished===1&&!document.querySelector(".scan-spatial")'),'Late XR permission left a session running');
  await b.call(()=>{depthTrial.mode='denied';});
  await start();
  await b.until(()=>b.evaluate('document.querySelector(".scan-spatial [role=status]")?.textContent.includes("cancelado")&&!document.querySelector(".scan-depth-overlay")'),'Failed XR session blocked retry');
  await b.call(()=>{depthTrial.mode='live';});
  await clickVisible(b,'[name=start-depth]');
  await b.until(()=>b.evaluate('!!depthTrial.render'),'No XR loop');
  await b.call(()=>{
    const transform={matrix:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]};
    const view={projectionMatrix:[1,0,0,0,0,1,0,0,0,0,-1,-1,0,0,-.2,0],transform};
    const frame={getViewerPose:()=>({views:[view]}),getDepthInformation:()=>({width:48,height:36,getDepthInMeters:()=>2})};
    for(let i=0;i<4;i++){
      transform.matrix[12]=.025*i;
      depthTrial.render(i*151,frame);
    }
  });
  assert.match(await b.evaluate('document.querySelector(".scan-depth-overlay strong").textContent'),/puntos/);
  for(const [width,height] of [[360,740],[640,320]]){
    await b.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});
    await b.until(()=>b.call(w=>innerWidth===w,width),'AR viewport failed to resize');
    const ok=await b.call(()=>{
      const button=document.querySelector('[name=end-depth]'),r=button.getBoundingClientRect();
      const p=document.querySelector('.scan-depth-overlay canvas').getBoundingClientRect();
      return r.width>=44&&r.height>=44&&r.top>=0&&r.bottom<=innerHeight&&r.left>=0&&r.right<=innerWidth&&
        p.width>=100&&p.height>=80&&p.top>=0&&p.bottom<=innerHeight&&
        document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===button;
    });
    assert(ok,'Cannot reach AR save control at '+width+'x'+height);
  }
  await clickVisible(b,'[name=end-depth]');
  await b.until(()=>b.evaluate('depthTrial.finished===2&&!document.querySelector(".scan-depth-overlay")&&!!document.querySelector("[name=depth-scene]:not([hidden])")'),'Depth replay missing');
  await b.call(()=>document.querySelector('.scan-spatial').dispatchEvent(new Event('cancel',{cancelable:true})));
  await clickVisible(b,'[name=scan-ar]');
  await clickVisible(b,'.scan-spatial .scan-routes button');
  await b.until(()=>b.evaluate('!!document.querySelector(".scan-spatial > canvas:not([hidden])")'),'Could not reopen saved sensor data');
  await b.call(()=>{
    document.querySelector('.scan-spatial').dispatchEvent(new Event('cancel',{cancelable:true}));
    document.querySelector('[name=scan-close]').click();
    depthTrial.restore();
  });
  await b.until(()=>b.evaluate('location.hash==="#inicio"&&!document.querySelector(".scan-spatial")'),'Depth overlay survived close');
  await b.send('Emulation.clearDeviceMetricsOverride');
}

async function verifyGuidedCapture(b,press,captured){
  const count=n=>b.until(()=>b.call(n=>document.querySelector('.sphere-badge b')?.dataset.count===String(n),n),
    'The map did not reflect '+n+' committed photos.',10000);
  await count(1);
  const first=await b.evaluate('document.querySelector(".sphere-badge b").textContent');
  assert.match(first,/Mapa · [1-9]/);
  const placement=()=>b.call(()=>{
    const stage=document.querySelector('.is-spherical'),box=stage.getBoundingClientRect();
    const rect=sel=>stage.querySelector(sel).getBoundingClientRect();
    const frame=rect('.sphere-frame'),spot=rect('.sphere-point'),ring=rect('.sphere-reticle'),live=rect('video');
    const canvas=stage.querySelector('.sphere-view>canvas'),{width,height}=canvas;
    const pixels=canvas.getContext('2d').getImageData(0,0,width,height).data;
    return {
      x:spot.x+spot.width/2,y:spot.y+spot.height/2,ringX:ring.x+ring.width/2,
      midX:box.x+box.width/2,midY:box.y+box.height/2,visible:spot.width>0&&spot.height>0,
      framed:frame.width>110&&live.width<frame.width&&live.left>spot.right,
      grey:getComputedStyle(stage).backgroundColor,
      uncovered:pixels[4*(Math.floor(height/2)*width+Math.floor(width/2))+3]===0,
      saved:pixels.some((v,i)=>i%4===3&&v===255)
    };
  });
  // A different picture with the same orientation cannot advance the sphere.
  await b.call(()=>{window.showFrame(1);});
  await b.call(()=>new Promise(done=>setTimeout(done,950)));
  const start=await placement();
  assert(start.visible&&start.framed&&Math.abs(start.x-start.midX)<1&&Math.abs(start.y-start.midY)<1);
  assert.equal(start.grey,'rgb(98, 98, 98)');
  assert(start.uncovered&&start.saved&&start.ringX<start.x);
  assert.equal(await b.evaluate('document.querySelectorAll(".scan-track button").length'),1);
  // Turning past target 2 to the next azimuth must not swap targets or
  // capture. The ring changes sides while the yellow dot stays put.
  await b.call(()=>{window.spherePose.alpha=280;});
  await b.call(()=>new Promise(done=>setTimeout(done,700)));
  const past=await placement();
  assert(past.visible&&past.ringX>past.x&&Math.abs(start.x-past.x)<1&&Math.abs(start.y-past.y)<1);
  assert(past.uncovered&&past.saved);
  assert.equal(await b.evaluate('document.querySelectorAll(".scan-track button").length'),1);
  // Aiming close to the second target enables the independent tap path.
  await b.call(()=>{window.spherePose.alpha=328.5;});
  await b.until(()=>b.evaluate('!!document.querySelector(".sphere-tools:not([hidden]) [name=sphere-take]:enabled")'),'Manual capture unavailable.');
  await press('sphere-take');
  await captured(2);await count(2);
  assert.notEqual(await b.evaluate('document.querySelector(".sphere-badge b").textContent'),first);
  await press('sphere-map');
  assert(await b.call(()=>{
    const panel=document.querySelector('.sphere-panel[open]');
    return panel.scrollWidth<=panel.clientWidth+1&&!panel.querySelector('[name=sphere-gap]').disabled;
  }));
  await press('sphere-gap');
  await b.until(()=>b.evaluate('!document.querySelector(".sphere-panel[open]")'),'Gap not selected.');
  await press('sphere-map');
  await b.call(()=>{
    const original=window.confirm;
    try{window.confirm=()=>true;document.querySelector('[name=sphere-undo]').click();}
    finally{window.confirm=original;}
  });
  await captured(1);
  await b.until(()=>b.evaluate('document.querySelector(".sphere-panel[open] p").textContent.startsWith("1 foto")'),'Map did not roll back.');
  await press('sphere-next');
  await b.call(()=>{window.spherePose.alpha=0;window.showFrame(2);});
  await b.until(()=>b.evaluate('document.querySelector(".st-scanner footer span").textContent.includes("Posición 2")'),'Second station not active.');
  await captured(2);await count(1);
  await press('sphere-map');
  assert.match(await b.evaluate('document.querySelector(".sphere-panel h2").textContent'),/Posición 2/);
  await b.call(()=>{
    const original=window.confirm;
    try{window.confirm=()=>true;document.querySelector('[name=sphere-undo]').click();}
    finally{window.confirm=original;}
  });
  await captured(1);
  await b.until(()=>b.evaluate('document.querySelector("[name=sphere-undo]").disabled'),'Undo crossed station boundary.');
}

async function verifyScanner(b,fixture) {
  const initial=fixture.requests.length;
  const shown=()=>b.evaluate('!!document.querySelector(".st-scanner[open]")');
  assert(!fixture.requests.some(r=>r.path.endsWith('/camera-scanner.js')),'The scanner must load on demand.');
  await clickVisible(b,'#explore-scanner');
  await b.until(shown,'The scanner did not open from the welcome page.',15000);
  assert.equal(await b.evaluate('location.hash'),'#escaner');
  assert.equal(await b.evaluate('document.querySelector(".st-scanner video").srcObject===null'),true);
  assert.equal(await b.evaluate('document.querySelector("[name=scan-native-photo]").getAttribute("capture")'),'environment');
  await b.call(()=>document.querySelector('[name=scan-plan-start]').click());
  assert.match(await b.evaluate('document.querySelector(".capture-plan strong").textContent'),/126 fotos/);
  await b.call(()=>document.querySelector('.capture-plan button').click());
  // Retain manual inspection for the first batch. Check the automatic path
  // separately with the synthetic camera, without granting device access.
  assert(await b.evaluate('document.querySelector("[name=scan-auto-result]").checked'));
  await b.call(()=>document.querySelector('[name=scan-auto-result]').click());
  // Supply an ordered lateral sweep entirely in memory. No real device access.
  await b.call(async()=>{
    const input=document.querySelector('.st-scanner input[type=file][multiple]');
    const files=new DataTransfer(),canvas=document.createElement('canvas');
    window.sweepFrames=[];
    const w=canvas.width=320,h=canvas.height=240,ctx=canvas.getContext('2d');
    for(let p=-2;p<=2;p++){
      const img=ctx.createImageData(w,h);
      for(let y=0;y<h;y++)for(let x=0;x<w;x++){
        const near=Math.abs(x+12*p-160)<57&&y>45&&y<205;
        const dx=x+(near?12:6)*p;
        const v=Math.imul(Math.imul(dx,73856093)^Math.imul(y,19349663),31337)>>>24;
        const j=(w*y+x)*4;
        img.data[j]=near?v:35;img.data[j+1]=v;img.data[j+2]=near?70:v;img.data[j+3]=255;
      }
      window.sweepFrames.push(img);
      ctx.putImageData(img,0,0);
      const file=await new Promise(resolve=>canvas.toBlob(resolve));
      files.items.add(new File([file],'Frame-'+(p+3)+'.png',{type:file.type}));
    }
    input.files=files.files;input.dispatchEvent(new Event('change'));
  });
  const waitViews=async count=>b.until(()=>b.call(n=>document.querySelectorAll('.scan-track button').length===n&&
    !document.querySelector('[name=scan-finish]').disabled,count),'Missing references in the active route.',12000);
  const press=name=>b.call(key=>document.querySelector('[name='+key+']').click(),name);
  await waitViews(5);
  assert.match(await b.evaluate('document.querySelector("[name=scan-rebuild]").textContent'),/Ver avance|Ver modelo/);
  await b.until(()=>b.evaluate('!!document.querySelector(".scan-mini:not([hidden])")'),'Live 3D preview unavailable.',18000);
  await press('scan-live');
  assert.equal(await b.evaluate('document.querySelector("[name=scan-live]").getAttribute("aria-expanded")'),'true');
  await b.call(()=>{
    const select=document.querySelector('[name=scan-display]');
    select.value='support';select.dispatchEvent(new Event('change'));
  });
  await b.until(()=>b.call(()=>{
    const c=document.querySelector('.scan-mini canvas');
    if(c.hidden||!c.width||!c.height)return false;
    const pixels=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
    let samples=0;
    for(let i=0;i<pixels.length;i+=4){
      const rgb=(pixels[i]<<16)+(pixels[i+1]<<8)+pixels[i+2];
      if(rgb===0x07141c)continue;
      if(rgb!==0xf8892d&&rgb!==0x37e1a4)return false;
      samples++;
    }
    return samples>20;
  }),'Support must use the observation count of each point.',8000);
  await b.call(()=>{
    const select=document.querySelector('[name=scan-display]');
    select.value='surface';select.dispatchEvent(new Event('change'));
  });
  await press('scan-live');
  await press('scan-finish');
  await b.until(()=>b.evaluate('!!document.querySelector("[name=preview-ply]:enabled")'),'A lateral sweep should yield a local PLY.',18000);
  const text=await b.evaluate('document.querySelector(".st-scan-preview aside strong").textContent');
  assert(text.includes('puntos'));
  assert(await b.evaluate('!!document.querySelector("[name=scan-save-scene]:not([hidden])")'));
  await b.call(()=>{
    const colors=document.querySelector('.st-scan-preview main select');
    colors.value='path';colors.dispatchEvent(new Event('change'));
  });
  assert.match(await b.evaluate('document.querySelector(".st-scan-preview main small").textContent'),/Posiciones estimadas/);
  await b.call(()=>document.querySelector('.st-scan-preview footer button:last-child').click());
  await press('scan-rebuild');
  await b.until(()=>b.evaluate('!!document.querySelector("[name=scan-glb]:not([hidden])")'),'Missing textured surface from original views.',30000);
  assert.match(await b.evaluate('document.querySelector(".scan-model aside strong").textContent'),/puntos/);
  assert(await b.evaluate('!!document.querySelector("[name=scan-save-model]:not([hidden])")'));
  assert.equal(await b.evaluate('document.querySelector("[name=scan-station]").options.length'),5);
  assert.equal(await b.evaluate('document.querySelector("[name=scan-textures]").value'),'original');
  assert.equal(await b.evaluate('document.querySelector("[name=scan-view-mode]").value'),'scene');
  await b.until(()=>b.evaluate('!!document.querySelector(".scan-model .walk-pin:not([hidden])")'),'Missing projected waypoints.',8000);
  await press('scan-expand');
  const stop=await b.call(()=>{
    const pin=document.querySelector('.scan-model .walk-pin:not([hidden])');
    pin.click();return Number(pin.dataset.station);
  });
  await b.until(()=>b.call(i=>document.querySelector('[name=scan-station]').selectedIndex===i&&
    !!document.querySelector('.scan-walk.is-inside'),stop),'The pin must enter the registered position.');
  await b.until(()=>b.evaluate('document.querySelector("[name=scan-guided]")?.getAttribute("aria-pressed")==="true"'),'The captured tour should enter guided mode.');
  async function checkTourRenderer(){
    const state=await b.call(async()=>{
      // Navigation is applied on one frame and the WebGL canvas paints on the next.
      for(let i=0;i<3;i++)await new Promise(resolve=>requestAnimationFrame(resolve));
      const canvas=document.querySelector('.scan-model canvas:not([hidden])');
      const gl=canvas.getContext('webgl2')||canvas.getContext('webgl');
      return gl&&[gl.isContextLost(),gl.getError(),gl.drawingBufferWidth>0&&gl.drawingBufferHeight>0];
    });
    assert.deepEqual(state,[false,0,true],'The 3D tour must render without WebGL errors.');
  }
  for(const mode of ['Libre','Guiado']){
    await press('scan-guided');
    await b.until(()=>b.call(value=>document.querySelector('[name=scan-guided]').textContent===value,mode),'Could not switch guide mode.');
    await checkTourRenderer();
  }
  await press('scan-path');
  await b.until(()=>b.evaluate('document.querySelector("[name=scan-map]").hidden'),'The path must be dismissible.');
  await press('scan-path');
  await b.call(()=>{
    const range=document.querySelector('[name=scan-progress]');
    range.value='1.5';range.dispatchEvent(new Event('input'));
  });
  await b.until(()=>b.evaluate('document.querySelector("[name=scan-station]").selectedIndex===2'),'Missing continuous camera interpolation.');
  await checkTourRenderer();
  await press('scan-tour');
  await b.until(()=>b.evaluate('Number(document.querySelector("[name=scan-progress]").value)>1.5'),'The continuous tour did not advance.');
  await press('scan-enter');
  await b.until(()=>b.evaluate('!document.querySelector(".scan-walk.is-inside")&&document.querySelector("[name=scan-tour]").textContent==="Recorrer"'),'Missing return to overview.');
  await press('scan-expand');
  const fusedAvailable=await b.evaluate('!document.querySelector("[name=scan-view-mode] option[value=fusedObserved]").disabled');
  assert(fusedAvailable,'Expected fusion from the calibrated three-view test.');
  const selectedStation=()=>b.evaluate('document.querySelector("[name=scan-station]").value');
  const position=await selectedStation();
  const switchLayer=layer=>b.call(value=>{
      const el=document.querySelector('[name=scan-view-mode]');
      el.value=value;el.dispatchEvent(new Event('change'));
    },layer);
  const layerValue=()=>b.evaluate('document.querySelector("[name=scan-view-mode]").value');
  const checkGaussian=async layer=>{
    await b.until(()=>b.call(expected=>{
      const c=document.querySelector('.scan-model canvas:not([hidden])');
      const data=JSON.parse(c?.dataset.gaussianLayer||'null');
      return data?.mode===expected&&data.ready&&data.count>0&&data.count<=data.limit&&data.peak<=16*1048576;
    },layer),'Missing settled Gaussian blocks in '+layer,30000);
    await checkTourRenderer();
    assert.equal(await selectedStation(),position);
    assert.equal(await b.evaluate('document.querySelector("[name=scan-glb]").textContent'),'GLB observado');
  };
  const available=await b.evaluate('!!document.querySelector(".scan-model canvas:not([hidden])").getContext("webgl2")?.getExtension("EXT_color_buffer_float")');
  for(const layer of ['points','observed','fused','fusedObserved','gaussian','hybrid','mesh','scene']){
    await switchLayer(layer);
    if(layer==='gaussian'||layer==='hybrid'){
      if(!available){assert.equal(await layerValue(),'fusedObserved');continue;}
      await checkGaussian(layer);
    }
    assert.equal(await layerValue(),layer);
    if(layer==='hybrid'){
      await press('scan-geometry');
      assert.equal(await layerValue(),'fusedObserved');
      assert.equal(await selectedStation(),position);
      await checkTourRenderer();
    }
    if(layer==='observed'||layer==='fusedObserved'){
      await checkTourRenderer();
      assert.equal(await b.evaluate('document.querySelector("[name=scan-glb]").textContent'),'GLB observado');
      assert.match(await b.evaluate('document.querySelector(".scan-model aside").textContent'),/tres vértices observados/);
    }
  }
  if(available){
    // The optional layer must never prevent access to the observed mesh.
    await b.call(()=>{
      const gl=document.querySelector('.scan-model canvas:not([hidden])').getContext('webgl2');
      const native=gl.getExtension.bind(gl);
      gl.getExtension=name=>name==='EXT_color_buffer_float'?null:native(name);
    });
    try{
      await switchLayer('hybrid');
      await b.until(async()=>await layerValue()==='fusedObserved','Missing observed mesh fallback');
      await checkTourRenderer();
      assert.equal(await selectedStation(),position);
    }finally{
      await b.call(()=>{delete document.querySelector('.scan-model canvas:not([hidden])').getContext('webgl2').getExtension;});
    }
    await switchLayer('gaussian');
    await checkGaussian('gaussian');
    const lost=await b.call(()=>{
      const c=document.querySelector('.scan-model canvas:not([hidden])');
      const ext=c.getContext('webgl2').getExtension('WEBGL_lose_context');
      if(!ext)return false;
      c.addEventListener('webglcontextlost',()=>setTimeout(()=>ext.restoreContext(),100),{once:true});
      c.addEventListener('webglcontextrestored',()=>c.dataset.qaRestored='yes',{once:true});
      ext.loseContext();
      return true;
    });
    if(lost){
      await b.until(()=>b.evaluate('!!document.querySelector(".scan-model canvas[data-qa-restored]")'),'WebGL context did not recover',15000);
      assert.equal(await layerValue(),'points');
      await switchLayer('hybrid');
      await checkGaussian('hybrid');
    }
    await switchLayer('scene');
    await checkTourRenderer();
  }
  await press('scan-compare');
  assert.equal(await b.evaluate('document.querySelector("[name=scan-compare]").getAttribute("aria-pressed")'),'true');
  await b.until(()=>b.evaluate('!!document.querySelector("[name=scan-original-size]:enabled:not([hidden])")'),'Original photo unavailable.');
  await press('scan-original-size');
  assert.equal(await b.evaluate('getComputedStyle(document.querySelector(".scan-model img.scan-original-size")).objectFit'),'none');
  await press('scan-compare');
  // Round-trip an actual painted mask through the solver and the saved
  // revision, including the narrow phone layout and the undo transaction.
  await press('scan-materials');
  const mark=()=>b.call(()=>{
    const d=document.querySelector('.material-review[open]');
    d.querySelector('[name=material-brush]').value='2';
    d.querySelector('canvas').dispatchEvent(new KeyboardEvent('keydown',{key:' ',bubbles:true}));
    return [d.scrollWidth<=d.clientWidth+1,d.querySelector('strong').textContent,d.querySelector('[name=material-apply]').disabled];
  });
  const [fits,material,disabled]=await mark();
  assert(fits&&!disabled);
  assert.match(material,/Espejo.*Manual/);
  await press('material-visibility');await press('material-visibility');
  await press('material-undo');
  assert(await b.evaluate('document.querySelector("[name=material-apply]").disabled'));
  await mark();await press('material-apply');
  const ready=()=>b.until(()=>b.evaluate('!!document.querySelector("[name=scan-materials]:enabled:not([hidden])")'),'Material revision did not complete',60000);
  await ready();await press('scan-materials');
  assert(await b.evaluate('!document.querySelector("[name=material-restore]").hidden'));
  await press('material-restore');await ready();
  await press('scan-materials');
  assert(await b.evaluate('document.querySelector("[name=material-restore]").hidden'));
  await press('material-close');
  await checkTourRenderer();
  await press('scan-check-coverage');
  assert.equal(await b.evaluate('document.querySelector("[name=scan-priority]").options.length'),5);
  assert.equal(await b.evaluate('document.querySelector("[name=scan-sector]").options.length'),24);
  assert(await b.evaluate('document.querySelector("[name=scan-refine-sector]").disabled'),'Full-size inputs cannot be upscaled to claim a gain.');
  await b.call(()=>document.querySelector('.capture-plan button').click());
  await press('scan-coverage360');
  await b.until(()=>b.evaluate('!!document.querySelector(".coverage-inspector [name=coverage-report]:enabled")'),'The geometry coverage worker did not finish.',20000);
  const inspection=await b.call(()=>{
    const panel=document.querySelector('.coverage-inspector');
    const direction=panel.querySelector('[name=coverage-direction]');
    const select=panel.querySelector('[name=coverage-position]');
    select.value='0.5';select.dispatchEvent(new Event('change'));
    direction.value='12';direction.dispatchEvent(new Event('change'));
    return [panel.scrollWidth<=panel.clientWidth+1,direction.options.length,select.options.length];
  });
  assert.deepEqual(inspection,[true,74,9]);
  await b.until(()=>b.evaluate('document.querySelector(".coverage-numbers span:last-child b")?.textContent==="100 %"'),'A forward-only sweep must leave the back unobserved.');
  await b.call(()=>{
    const click=HTMLAnchorElement.prototype.click,url=URL.createObjectURL;
    let report;
    URL.createObjectURL=blob=>{report=blob;return url.call(URL,blob);};
    HTMLAnchorElement.prototype.click=function(){
      if(!this.download.endsWith('.json'))return click.call(this);
      HTMLAnchorElement.prototype.click=click;URL.createObjectURL=url;
      report.text().then(s=>{window.coverageReport=JSON.parse(s);});
    };
  });
  await press('coverage-report');
  await b.until(()=>b.evaluate('window.coverageReport?.samples.length===9'),'Missing coverage report.');
  assert(await b.evaluate('window.coverageReport.captures.every(c=>c.sha256?.length===64)&&window.coverageReport.samples.every(s=>s.counts[12].missing===window.coverageReport.settings.pixels)'));
  await press('coverage-look');
  await b.until(()=>b.evaluate('!document.querySelector(".coverage-inspector")&&document.querySelector("[name=scan-progress]").value==="0.5"&&document.querySelector("[name=scan-guided]").textContent==="Libre"'),'Could not inspect the uncovered direction at the half step.');
  await checkTourRenderer();
  await b.call(()=>{
    const el=document.querySelector('[name=scan-view-mode]');
    el.value='scene';el.dispatchEvent(new Event('change'));
  });
  await press('scan-geometry');
  assert.match(await b.evaluate('document.querySelector(".scan-model aside strong").textContent'),/triángulos/);
  assert(!fixture.requests.some(r=>/\/(scan-twin|scan-renderer)\.js$/.test(r.path)),'The file viewer should only load after selecting a scene.');
  // Round-trip real exports without writing files or replacing the draft.
  const intercept=(ext,key)=>b.call(({ext,key})=>{
    const click=HTMLAnchorElement.prototype.click,url=URL.createObjectURL;
    const blobs=new Map();
    URL.createObjectURL=blob=>{const id=url.call(URL,blob);blobs.set(id,blob);return id;};
    HTMLAnchorElement.prototype.click=function(){
      if(!this.download.endsWith(ext))return click.call(this);
      window[key]=new File([blobs.get(this.href)],this.download);
      HTMLAnchorElement.prototype.click=click;URL.createObjectURL=url;
    };
  },{ext,key});
  await intercept('.stwin','savedTwin');
  await press('scan-save-model');
  await b.until(()=>b.evaluate('window.savedTwin?.size>1000'),'Expected an STWIN file with original images.',20000);
  await b.call(()=>document.querySelector('.scan-model header button').click());
  await press('scan-project');
  const sheet=await b.call(()=>{
    const form=document.querySelector('.survey-field fieldset');
    form.closest('.survey-field').open=true;form.parentElement.open=true;
    const error=form.querySelector('[name=survey-tolerance]'),mode=form.querySelector('[name=survey-source]');
    const initial=error.value;
    error.value=12;mode.value='field';mode.dispatchEvent(new Event('change'));
    const result={initial,current:error.value,meta:!form.querySelector('section').hidden,
      width:form.closest('dialog').scrollWidth-form.closest('dialog').clientWidth,
      reports:document.querySelectorAll('.survey-compare input[type=file]').length};
    mode.value='trial';mode.dispatchEvent(new Event('change'));
    form.parentElement.open=form.closest('.survey-field').open=false;
    return result;
  });
  assert.equal(sheet.initial,'');assert.equal(sheet.current,'');
  assert(sheet.meta&&sheet.width<=1&&sheet.reports===2,JSON.stringify(sheet));
  await b.call(()=>{
    const dt=new DataTransfer(),input=document.querySelector('[name=open-scan-twin]');
    dt.items.add(window.savedTwin);delete window.savedTwin;
    input.files=dt.files;input.dispatchEvent(new Event('change'));
  });
  await b.until(()=>b.evaluate('!!document.querySelector(".scan-twin[open] footer:not([hidden])")'),'Could not preview the saved scene.',20000);
  assert.equal(await b.evaluate('document.querySelector(".scan-twin select").value'),'points');
  await b.until(()=>b.evaluate('!!document.querySelector(".scan-twin [name=scan-enter]")'),'No route on the re-opened point scene.');
  await press('scan-enter');
  await b.until(()=>b.evaluate('!!document.querySelector(".scan-twin .scan-walk.is-inside")'),'The saved route must be navigable.');
  await b.call(()=>{
    const mode=document.querySelector('.scan-twin select');
    mode.value='photo';mode.dispatchEvent(new Event('change'));
  });
  await b.until(()=>b.evaluate('document.querySelector(".scan-twin img")?.naturalWidth>0'),'Missing calibrated photo.');
  await b.call(()=>document.querySelector('.scan-twin header button').click());
  await b.call(()=>document.querySelector('.scan-options[open] > button:last-of-type').click());
  await waitViews(5);
  assert.match(await b.evaluate('document.querySelector(".scan-mini small").textContent'),/Modelo · 5 cámaras/);
  await press('scan-close');
  await b.until(()=>b.evaluate('location.hash==="#inicio"&&!document.querySelector(".st-survey")'),'Closing the scan must restore the welcome page.');
  await clickVisible(b,'#explore-scanner');
  await b.until(shown,'Could not resume a local draft.');
  await waitViews(5);
  assert.equal(await b.evaluate('document.querySelector("[name=scan-rebuild]").textContent'),'Ver modelo');
  await b.until(()=>b.evaluate('!!document.querySelector(".scan-mini:not([hidden])")'),'Saved depth preview not available.');
  assert.equal(await b.evaluate('document.querySelector(".st-scanner video").srcObject===null'),true);
  await press('scan-rebuild');
  await b.until(()=>b.evaluate('!!document.querySelector(".scan-model [name=scan-coverage360]:enabled:not([hidden])")'),'No coverage on the restored model.');
  await press('scan-coverage360');
  await b.until(()=>b.evaluate('!!document.querySelector("[name=coverage-add]:enabled")'),'No targeted capture action.');
  await b.call(()=>{
    const d=document.querySelector('[name=coverage-direction]');
    d.value='12';d.dispatchEvent(new Event('change'));
  });
  await press('coverage-add');
  const guiding=()=>b.evaluate('!document.querySelector(".scan-model")&&!document.querySelector(".coverage-inspector")&&document.querySelector("[name=scan-end-guide]")?.textContent==="Terminar refuerzo"');
  await b.until(guiding,'Could not return to the anchor from the 360° inspection.');
  await press('scan-close');
  await b.until(()=>b.evaluate('location.hash==="#inicio"&&!document.querySelector(".st-survey")'),'Scanner did not close.');
  await clickVisible(b,'#explore-scanner');
  await b.until(guiding,'Lost the selected repair after re-opening the scanner.');
  assert.match(await b.evaluate('document.querySelector(".st-scanner footer span").textContent'),/arco hacia atrás/);
  await press('scan-end-guide');
  await b.until(()=>b.evaluate('document.querySelector("[name=scan-end-guide]").hidden'),'Guide did not end.');
  await b.call(()=>document.querySelector('.scan-track button:nth-child(2)').click());
  await press('scan-coverage');
  assert.equal(await b.evaluate('document.querySelector(".scan-density").hidden'),false);
  await press('scan-insert');
  assert.match(await b.evaluate('document.querySelector(".st-scanner footer span").textContent'),/vista 2/);
  // The shutter must also accept a different wall without requiring a match
  // or a manual confirmation. Keep the synthetic camera off the network.
  await press('scan-add-route');
  await b.until(()=>b.evaluate('!!document.querySelector("[name=route-create]")'),'Missing new route action.');
  await press('route-create');
  await b.until(()=>b.evaluate('!document.querySelector(".scan-track button")&&!document.querySelector(".scan-options[open]")'),'Could not start the next route.');
  await b.call(()=>{
    const canvas=document.createElement('canvas');
    canvas.width=320;canvas.height=240;
    const ctx=canvas.getContext('2d');
    const stream=canvas.captureStream(30);
    window.savedMotion=Object.getOwnPropertyDescriptor(window,'DeviceOrientationEvent');
    Object.defineProperty(window,'DeviceOrientationEvent',{configurable:true,value:{
      requestPermission:async()=>{window.deniedMotion=true;return 'denied';}
    }});
    window.showFrame=i=>{
      ctx.putImageData(window.sweepFrames[i],0,0);
      stream.getVideoTracks()[0].requestFrame();
    };
    navigator.mediaDevices.getUserMedia=async options=>{
      if(options.audio!==false)throw Error('Unexpected audio request');
      ctx.setTransform(-1,0,0,-1,320,240);
      const flipped=await createImageBitmap(window.sweepFrames[0]);
      ctx.drawImage(flipped,0,0);flipped.close();
      ctx.resetTransform();
      return stream;
    };
  });
  assert.equal(await b.evaluate('document.querySelector("[name=scan-auto-result]").checked'),true);
  await press('scan-shutter');
  const captured=async n=>b.until(()=>b.call(count=>document.querySelectorAll('.scan-track button').length===count,n),'Continuous capture stopped at view '+n,12000);
  await captured(1);
  assert(await b.evaluate('window.deniedMotion&&!!document.querySelector("[name=room-coverage]:not([hidden])")'));
  await press('room-coverage');
  assert(await b.call(()=>{
    const panel=document.querySelector('.room-plan[open]');
    const profile=panel.querySelector('[name=room-profile]');
    profile.value='object';profile.dispatchEvent(new Event('change'));
    const rows=panel.querySelectorAll('.room-sectors');
    rows[1].children[3].click();
    return rows[2].hidden&&panel.scrollWidth<=panel.clientWidth+1;
  }));
  await press('room-apply');
  await b.until(()=>b.evaluate('!document.querySelector(".room-plan[open]")'),'Could not use manual guidance.');
  assert.match(await b.evaluate('document.querySelector(".room-compass b").textContent'),/4\/12.*0\/24/);
  for(let i=0;i<4;i++){
    await b.call(index=>window.showFrame(index),i);
    await captured(i+2);
  }
  await press('scan-shutter');
  await waitViews(5);
  await b.until(()=>b.evaluate('!!document.querySelector(".scan-model[open] .scan-walk.is-inside")'),'The end of a sweep must open the aligned scene.',35000);
  await b.until(()=>b.evaluate('document.querySelector("[name=scan-tour]").textContent==="Pausar"||Number(document.querySelector("[name=scan-progress]").value)>0'),'The supported run did not start.',15000);
  assert.equal(await b.evaluate('document.querySelector(".st-scanner video").srcObject'),null);
  await b.call(()=>document.querySelector('.scan-model header button').click());
  await b.until(()=>b.evaluate('document.querySelector("[name=scan-rebuild]").textContent==="Ver modelo"'),'The result must persist.');
  // Interrupt a second synthetic camera session and reopen the saved route.
  await press('scan-add-route');
  await b.until(()=>b.evaluate('!!document.querySelector("[name=route-create]")'),'Missing route after playback.');
  await press('route-create');
  await b.until(()=>b.evaluate('!document.querySelector(".scan-track button")&&!document.querySelector(".scan-options[open]")'),'Could not start the interruption test.');
  // Deny a request, then background the page as the next one resolves.
  // Neither path can silently reopen a camera or change the saved project.
  await b.call(()=>{
    window.DeviceOrientationEvent.requestPermission=async()=>'granted';
    navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('Blocked','NotAllowedError');};
  });
  await press('scan-shutter');
  await b.until(()=>b.evaluate('document.querySelector(".st-scanner footer span").textContent.includes("Permite la cámara")'),'Missing camera permission notice.');
  await b.call(()=>{
    navigator.mediaDevices.getUserMedia=()=>new Promise(resolve=>{
      const canvas=document.createElement('canvas');
      const incoming=canvas.captureStream(30);
      window.lateCamera=incoming.getVideoTracks()[0];
      Object.defineProperty(document,'hidden',{value:true,configurable:true});
      try{document.dispatchEvent(new Event('visibilitychange'));}finally{delete document.hidden;}
      resolve(incoming);
    });
  });
  await press('scan-shutter');
  await b.until(()=>b.evaluate('window.lateCamera?.readyState==="ended"&&!document.querySelector(".st-scanner video").srcObject'),'Pending background camera leaked.');
  await b.call(()=>{
    delete window.lateCamera;
    window.spherePose={alpha:0,beta:90,gamma:0};
    window.motionTick=setInterval(()=>window.dispatchEvent(Object.assign(new Event('deviceorientation'),window.spherePose)),50);
    navigator.mediaDevices.getUserMedia=async()=>{
      const canvas=document.createElement('canvas');
      canvas.width=320;canvas.height=240;
      const stream=canvas.captureStream(30);
      window.showFrame=i=>{
        canvas.getContext('2d').putImageData(window.sweepFrames[i],0,0);
        stream.getVideoTracks()[0].requestFrame();
      };
      // A flat wall cannot be used for matching. Postpone it, then try a
      // room with a clear door and very little average high-frequency detail.
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='#c6bfb9';ctx.fillRect(0,0,320,240);
      stream.getVideoTracks()[0].requestFrame();
      window.drawDoor=()=>{
        ctx.fillStyle='#867767';ctx.fillRect(45,46,80,164);
        ctx.fillStyle='#a39588';ctx.fillRect(50,51,70,159);
        stream.getVideoTracks()[0].requestFrame();
      };
      return stream;
    };
  });
  await press('scan-shutter');
  await b.until(()=>b.evaluate('document.querySelector(".st-scanner main section>span").textContent.includes("Siguiente")'),'No way past a blank wall.');
  await press('sphere-skip');
  await b.until(()=>b.evaluate('/Apunta|Gira/.test(document.querySelector(".st-scanner main section>span").textContent)'),'The yellow target did not advance.');
  assert.equal(await b.evaluate('document.querySelector(".sphere-badge b").textContent'),'Mapa · 0 %');
  await press('sphere-map');
  assert.match(await b.evaluate('document.querySelector("[name=sphere-continue]").textContent'),/Retomar/);
  await press('sphere-continue');
  await b.call(()=>{window.drawDoor();delete window.drawDoor;});
  await captured(1);
  await verifyGuidedCapture(b,press,captured);
  await b.call(()=>{
    clearInterval(window.motionTick);delete window.motionTick;delete window.spherePose;
    const track=document.querySelector('.st-scanner video').srcObject.getVideoTracks()[0];
    track.dispatchEvent(new Event('ended'));
  });
  await b.until(()=>b.evaluate('document.querySelector(".st-scanner video").srcObject===null&&document.querySelector(".st-scanner footer span").textContent.includes("desconectó")'),'Camera interruption was not handled.');
  await press('scan-settings');
  const timing=await b.evaluate('document.querySelector(".scan-options[open] .scan-camera-timing").textContent');
  assert.match(timing,/320 × 240/);assert.match(timing,/guardado P95/);
  assert.match(timing,/Permisos denegados 1 · Desconexiones 1 · Pausas en segundo plano 1/);
  await b.call(()=>document.querySelector('.scan-options[open] > button:last-of-type').click());
  await press('scan-close');
  await b.until(()=>b.evaluate('location.hash==="#inicio"&&!document.querySelector(".st-survey")'),'Scanner did not close after interruption.');
  await clickVisible(b,'#explore-scanner');
  await b.until(shown,'Could not re-open after interruption.');
  await captured(1);
  assert.equal(await b.evaluate('document.querySelector(".st-scanner video").srcObject'),null);
  // Restore the three-route backup while the original still exists. Switch
  // routes to exercise deferred decoding and check the original is untouched.
  await press('scan-project');
  const before=await b.evaluate('document.querySelector("[name=scan-route]").value');
  await intercept('.zip','savedProject');
  await press('project-backup');
  await b.until(()=>b.evaluate('window.savedProject?.size>1000&&!document.querySelector(".scan-options[open]").inert'),'Missing project backup.');
  await b.call(()=>{
    const dt=new DataTransfer(),input=document.querySelector('[name=scan-open-zip]');
    dt.items.add(window.savedProject);delete window.savedProject;
    input.files=dt.files;input.dispatchEvent(new Event('change'));
  });
  await b.until(()=>b.evaluate('!document.querySelector(".scan-options[open]")'),'Backup restore failed.',20000);
  const restored=await b.call(()=>{
    const routes=document.querySelector('[name=scan-route]');
    return [routes.value,routes.selectedIndex,routes.options.length];
  });
  assert.notEqual(restored[0],before);
  assert.equal(restored[1],2);
  assert.equal(restored[2],3);
  await captured(1);
  assert.equal(await b.evaluate('document.querySelector(".st-scanner footer select").value'),'sphere');
  await b.call(()=>{
    const routes=document.querySelector('[name=scan-route]');
    routes.selectedIndex=0;routes.dispatchEvent(new Event('change'));
  });
  await b.until(()=>b.evaluate('document.querySelectorAll(".scan-track button").length>=3&&!document.querySelector(".st-scanner").inert'),'Could not open an inactive route from backup.');
  await press('scan-project');
  await b.call(()=>{
    const projects=document.querySelector('[name=project-list]');
    if(projects.options.length!==2||!projects.selectedOptions[0].textContent.includes('(copia)'))throw Error('Missing copy');
    projects.selectedIndex=1;projects.dispatchEvent(new Event('change'));
  });
  await b.until(()=>b.evaluate('!document.querySelector(".scan-options[open]")'),'Could not reopen original project.');
  await captured(1);
  assert.equal(await b.evaluate('document.querySelector("[name=scan-route]").value'),before);
  await press('scan-close');
  await b.call(()=>{
    if(window.savedMotion)Object.defineProperty(window,'DeviceOrientationEvent',window.savedMotion);
    else delete window.DeviceOrientationEvent;
    delete window.savedMotion;delete window.deniedMotion;
    delete navigator.mediaDevices.getUserMedia;delete window.sweepFrames;delete window.showFrame;
  });
  await b.until(()=>b.evaluate('location.hash==="#inicio"&&!document.querySelector(".st-survey")'),'Unexpected scanner state after resume.');
  const requests=fixture.requests.slice(initial);
  assert(!requests.some(r=>r.method!=='GET'||/\/(api|workspace|login|editor)(\/|$)|\/(museum-scene|demo-scene|demo-shared)\.js$/.test(r.path)));
  return {text,requests};
}

async function run() {
  const artifact = arg('--artifact'), expected = arg('--expected-bundle-sha256');
  assert(artifact, 'Pass --artifact for the exact packaged public site.'); assert(expected && /^[a-f0-9]{64}$/.test(expected), 'Pass the reviewed --expected-bundle-sha256.');
  assert.equal(digest(fs.readFileSync(__layout.map(path.join(artifact, 'viewer.js')))), expected, 'Wrong public viewer bundle.');
  const verified = verifyPublic({root:ROOT});
  assert.equal(fs.realpathSync(artifact), verified.directory, 'Only the exact verified public artifact may be served.');
  fs.mkdirSync(OUTPUT, {recursive: true});
  const fixture = await staticServer(artifact), report = {bundle: expected, artifact: __layout.map(path.resolve(artifact)), physicalHeadsetTested: false,
    publication:{files:verified.files, scenes:verified.manifest.scenes, bytes:verified.bytes}, sessions: []};
  try {
    report.privateProbes = await Promise.all(['/api/auth/me','/editor','/data/private.sqlite','/apps/workspace/index.html'].map(route => probe(fixture.origin, route)));
    report.privateProbes.push(await probe(fixture.origin, '/api/projects', 'POST'));
    assert(report.privateProbes.every(value => value.status >= 400 && value.bytes === 0), 'The static public site must expose neither private data nor writable API routes.');
    await withBrowser(fixture.origin, async b => {
      report.sessions.push(b.report);
      await b.send('Page.navigate', {url: fixture.origin + '/webxr-simulator/'});
      await b.until(() => b.evaluate('!!window.smartTwinGallery&&!document.getElementById("welcome").hidden&&document.getElementById("scene-grid").getAttribute("aria-busy")==="false"'), 'The welcome screen did not appear.');
      report.welcome=await b.call(()=>({screen:smartTwinGallery.getStats().screen,canvas:document.querySelectorAll('#viewer canvas').length,galleryHidden:document.getElementById('gallery').hidden,loadingHidden:document.getElementById('loading').hidden,title:document.getElementById('welcome-title').textContent}));
      report.welcome.entries = await b.call(() => Array.from(document.querySelectorAll('.module-entry')).map(element => ({id:element.id, label:element.querySelector('strong')?.textContent,
        icon:!!element.querySelector('svg'), width:element.getBoundingClientRect().width, height:element.getBoundingClientRect().height})));
      assert.equal(report.welcome.screen,'welcome');assert.equal(report.welcome.canvas,0);assert.equal(report.welcome.galleryHidden,true);assert.equal(report.welcome.loadingHidden,true);assert(report.welcome.title.includes('módulos'));
      assert.deepEqual(report.welcome.entries.map(value => value.id), ['explore-industria','explore-artes','explore-turismo','explore-agropecuaria','explore-alimentos','explore-educacion','explore-salud']);
      assert.deepEqual(report.welcome.entries.slice(0,2).map(value => value.label), ['Industria y logística','Artes']);
      assert(report.welcome.entries.every(value => value.icon && value.width >= 44 && value.height >= 44), 'Each entry needs an icon and a usable hit area.');
      assert(!fixture.requests.some(value=>/projects\/.*\.json$/.test(value.path)),'The welcome screen must not load a 3D scene.');await b.screenshot('public-welcome-desktop');
      for(const [width,height] of [[390,844],[320,568],[844,390]]){
        await b.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});
        await b.until(()=>b.evaluate('innerWidth==='+width),'Welcome mobile dimensions did not apply.');
        assert.equal(await b.evaluate('document.documentElement.scrollWidth>innerWidth'),false);
        assert(await b.call(()=>[...document.querySelectorAll('.module-entry')].every(card=>{
          card.scrollIntoView({block:'center',behavior:'instant'});
          const r=card.getBoundingClientRect();
          return r.top>=0 && r.bottom<=innerHeight && card.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
        })),'Every module must be reachable and tappable.');
        await b.screenshot('public-welcome-mobile-'+width);
      }
      await b.send('Emulation.clearDeviceMetricsOverride');
      report.scanner=await verifyScanner(b,fixture);
      await verifyDepthScanner(b);
      if(await b.evaluate('document.getElementById("sector-options").open'))await clickVisible(b,'#sector-options form button');
      await clickVisible(b, '#editor-access');
      assert(await b.evaluate('document.getElementById("workspace-access").open'), 'Editor access requires a private workspace; the public site explains how to sign in.');
      assert.equal(await b.evaluate('document.querySelectorAll("#viewer canvas").length'), 0);
      await clickVisible(b, '#workspace-access button');
      await b.send('Emulation.clearDeviceMetricsOverride');await b.call(()=>document.getElementById('demo-gallery').click());
      await b.until(()=>b.evaluate('!document.getElementById("gallery").hidden&&smartTwinGallery.getStats().screen==="gallery"'),'Explore must open the catalogue.');
      await b.evaluate('history.back()');await b.until(()=>b.evaluate('smartTwinGallery.getStats().screen==="welcome"'),'Browser Back must return to welcome.');await b.evaluate('history.forward()');await b.until(()=>b.evaluate('smartTwinGallery.getStats().screen==="gallery"'),'Browser Forward must restore the catalogue without 3D.');
      report.gallery = await b.call(() => ({state: smartTwinGallery.getStats(), canvas: document.querySelectorAll('#viewer canvas').length, demo: !!window.smartTwinViewer, cards: document.querySelectorAll('.scene-card').length, title: document.getElementById('gallery-title').textContent, access:document.getElementById('gallery-access').textContent, open:document.querySelector('.scene-open').textContent, description:document.querySelector('.gallery-description').textContent}));
      assert.equal(report.gallery.canvas, 0); assert.equal(report.gallery.demo, false); assert.deepEqual(report.gallery.state.sceneIds, ['original-hall','vr-robot-dispatch']); assert.equal(report.gallery.cards, 2);
      assert.equal(report.gallery.access,'Iniciar sesión');assert.equal(report.gallery.open,'Explorar escenario');assert(report.gallery.description.length>20);
      await b.until(()=>b.evaluate('Array.from(document.querySelectorAll(".scene-card img")).every(image=>image.complete&&image.naturalWidth>0)'),'The real scene thumbnail did not load.');
      assert.equal(await b.evaluate('document.querySelectorAll(".scene-card img").length'),2);
      assert(!fixture.requests.some(value => /projects\/.*\.json$/.test(value.path)), 'Opening the catalogue must not download or simulate a scene.');
      await b.screenshot('public-gallery-desktop');
      await b.send('Emulation.setDeviceMetricsOverride', {width:390,height:844,deviceScaleFactor:1,mobile:true});
      await b.until(() => b.evaluate('innerWidth===390'), 'Gallery mobile dimensions did not apply.');
      report.gallery.mobile = await b.call(() => ({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,visible:!document.getElementById('gallery').hidden}));
      assert.equal(report.gallery.mobile.width,report.gallery.mobile.scrollWidth); await b.screenshot('public-gallery-mobile');
      await b.send('Emulation.clearDeviceMetricsOverride');
      await b.call(() => document.getElementById('home-link').click());
      await b.until(() => b.evaluate('smartTwinGallery.getStats().screen==="welcome"'), 'Home did not return to the entry choices.');
      await clickVisible(b, '#explore-warehouse');
      await b.until(async () => {if (b.report.exceptions.length) throw new Error(b.report.exceptions[0]); const value = await b.evaluate('({ready:!!window.smartTwinViewer,failed:document.querySelector("#loading.failed")?.innerText})'); if (value.failed) throw new Error(value.failed); return value.ready;}, 'Public app did not initialize.');
      const initial = await b.call(async () => {
        const api = smartTwinViewer, bytes = await fetch('viewer.js').then(value => value.arrayBuffer()), hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), value => value.toString(16).padStart(2, '0')).join('');
        return {hash, stats: api.getStats(), editor: !!api.context.editor, studio: !!api.context.studio, canvas: {width: api.context.renderer.domElement.width, height: api.context.renderer.domElement.height}, login: document.getElementById('workspace-link').href, title: document.title};
      });
      assert.equal(initial.hash, expected); assert(!initial.editor && !initial.studio); assert(initial.canvas.width > 300 && initial.canvas.height > 300); report.initial = initial;
      assert(!new URL(await b.evaluate('location.href')).pathname.includes('login'), 'The demo launches anonymously without redirecting to login.');
      await b.until(() => b.evaluate('smartTwinViewer.context.workshop?.stationPrepared'), 'The factory workshop did not initialize in the anonymous scene.');
      report.workshop = await b.call(() => {
        const ctx=smartTwinViewer.context, workshop=ctx.workshop;
        return {slots:workshop.items.filter(item=>item.stationSlot).map(item=>item.stationSlot).sort(),
          panels:Array.from(workshop.projectSurfaces.values(), surface=>surface.config.type).sort(),
          wall:workshop.view.group.parent===ctx.scene,room:!!workshop.roomId};
      });
      assert.deepEqual(report.workshop,{slots:['board','browser'],panels:['facilityPlan','workshopBoard','workshopBrowser','workshopBrowser'],wall:true,room:false});
      report.contextual = await b.call(() => {
        const {context, document: scene} = smartTwinViewer;
        const authored = scene.getObjects(scene.roomId).filter(object => scene.getBehaviors(object).some(config => config.type === 'info' && config.enabled && config.presentation === 'contextual'));
        return {authored: authored.map(object => object.userData.editorId).sort(), active: context.demo.interactions.contextual.map(guide => guide.object.userData.editorId).sort()};
      });
      assert(report.contextual.authored.length > 0);
      assert.deepEqual(report.contextual.active, report.contextual.authored, 'Every authored contextual guide should initialize.');
      // Station displays bind on the first simulation tick, after the workshop
      // surfaces are available. Wait for that tick even on a cold GPU.
      await b.until(()=>b.evaluate('smartTwinViewer.context.demo.monitors?.entries?.size===9'),'The nine dashboard and station displays did not mount.');
      report.installation = await b.call(() => {
        const api=smartTwinViewer, demo=api.context.demo, records=Array.from(demo.simulation.records.values()), rack=records.find(value=>value.components.palletQueue?.rack);
        return {robots:records.filter(value=>value.components.robot).map(value=>({id:value.id,enabled:value.components.robot.config.enabled,powered:value.components.robot.config.powered})),
          conveyors:records.filter(value=>value.components.conveyor).length, rack:rack?{id:rack.id,slots:rack.components.palletQueue.rack.layout.cells.length,stock:rack.components.palletQueue.queue.length}:null,
          monitors:Array.from(demo.monitors?.entries?.values()||[]).map(entry=>({id:entry.owner.userData.editorId,live:entry.model?.live,machines:entry.model?.records.map(record=>record.id),analytics:!!entry.model?.analytics,draws:demo.monitors.stats.draws}))};
      });
      assert.equal(report.installation.robots.length,1); assert(report.installation.robots.every(value=>value.enabled&&value.powered));
      assert.equal(report.installation.conveyors,6); assert(report.installation.rack?.slots>=4&&report.installation.rack.stock>0);
      assert.equal(report.installation.monitors.length,9,'The receiving dashboard and eight station monitors must mount.');
      assert.equal(new Set(report.installation.monitors.map(item=>item.id)).size,9);
      if (initial.login.endsWith('#workspace-access')) {
        await b.call(() => document.getElementById('workspace-link').click());
        assert(await b.evaluate('document.getElementById("workspace-access").open'), 'Unconfigured static deployment must explain private access, not navigate to a missing login page.');
        await b.call(() => document.querySelector('#workspace-access button').click());
      }
      await b.screenshot('public-viewer-desktop');
      report.xrInputFixture = await b.call(() => {
        const api = smartTwinViewer, ctx = api.context, xr = ctx.renderer.xr, T = api.THREE, before = {position: ctx.camera.position.toArray(), quaternion: ctx.camera.quaternion.toArray()},
          saved = {session: xr.getSession, camera: xr.getCamera, presenting: xr.isPresenting, mode: ctx.vrMode, rig: ctx.cameraRig.position.clone(), rotation: ctx.cameraRig.quaternion.clone()},
          left = {handedness: 'left', targetRayMode: 'tracked-pointer', gamepad: {mapping: 'xr-standard', axes: [0, 0, 0, 0], buttons: []}},
          right = {handedness: 'right', targetRayMode: 'tracked-pointer', gamepad: {mapping: 'xr-standard', axes: [0, 0, 0, 0], buttons: []}},
          session = {inputSources: [left, right], visibilityState: 'visible'}, tracked = new T.PerspectiveCamera();
        const beforeControllers = ctx.raycontrol.controllers.length;
        try {
          xr.getSession = () => session; xr.getCamera = () => {tracked.matrixWorld.multiplyMatrices(ctx.cameraRig.matrixWorld, new T.Matrix4().makeTranslation(0, 1.65, 0)); return tracked;}; xr.isPresenting = true; ctx.vrMode = true;
          ctx.cameraRig.position.set(4, 0, 8); ctx.cameraRig.quaternion.set(0, 0, 0, 1); ctx.input.xrChanged(true);
          // A fixture session has no native XRFrame poses. Mark both grips as
          // tracked explicitly; r112 normally does this when applying poses.
          ctx.controllers.forEach(controller => {controller.visible = true;});
          ctx.input.step(1 / 60); const centered = ctx.cameraRig.position.clone(), mountedControllers = ctx.raycontrol.controllers.length;
          left.gamepad.axes[3] = -.8; ctx.input.step(1 / 60); const moved = ctx.cameraRig.position.distanceTo(centered);
          right.gamepad.axes[2] = .8; ctx.input.step(1 / 60);
          return {fixtureOnly: true, nativeSession: false, moved, beforeControllers, mountedControllers, headUnchanged: before.position.every((value, i) => value === ctx.camera.position.toArray()[i]) && before.quaternion.every((value, i) => value === ctx.camera.quaternion.toArray()[i])};
        } finally {
          ctx.controllers.forEach(controller => controller.dispatchEvent({type: 'disconnected'})); xr.getSession = saved.session; xr.getCamera = saved.camera; xr.isPresenting = saved.presenting; ctx.vrMode = saved.mode;
          ctx.cameraRig.position.copy(saved.rig); ctx.cameraRig.quaternion.copy(saved.rotation); ctx.input.xrChanged(false);
        }
      });
      assert(report.xrInputFixture.headUnchanged); assert(report.xrInputFixture.moved > 0); assert.equal(report.xrInputFixture.mountedControllers - report.xrInputFixture.beforeControllers, 2);
      assert.equal(await b.evaluate('smartTwinViewer.context.raycontrol.controllers.length'), report.xrInputFixture.beforeControllers, 'Disconnected XR fixture controllers must be removed.');
      await b.call(() => document.getElementById('pause').click());
      const paused = await b.evaluate('smartTwinViewer.getStats().simulation.time');
      await b.until(() => b.evaluate('smartTwinViewer.getStats().frameCount > 15'), 'Primary frame loop did not continue.');
      await new Promise(resolve => setTimeout(resolve, 400));
      assert.equal(await b.evaluate('smartTwinViewer.getStats().simulation.time'), paused, 'Pause must freeze the actual simulation.');
      await b.call(() => document.getElementById('pause').click());
      const liveBefore = await b.evaluate('smartTwinViewer.getStats().simulation.time');
      await b.until(() => b.evaluate('smartTwinViewer.getStats().simulation.time>' + (liveBefore + .1)), 'The real animation loop must resume the simulation after pause.');
      await clickVisible(b,'#viewer-menu-toggle');await clickVisible(b,'#operations');
      await clickVisible(b,'[data-receiving="prepare"]');await clickVisible(b,'[data-receiving="authorize"]');
      report.receiving = await b.call(() => smartTwinViewer.context.demo.operations.snapshot().orders);
      assert.equal(report.receiving.length,1);assert.equal(report.receiving[0].quantity,4);assert(report.receiving[0].authorized);
      await clickVisible(b,'.demo-operations-header button');
      report.flowClockFixture = await b.call(async () => {
        // SwiftShader may render only a few frames per wall-clock second.
        // After proving real RAF progress, advance the SAME native runtime in
        // fixed steps. Do not fabricate counters, custody or product poses.
        const ctx=smartTwinViewer.context, simulation=ctx.demo.simulation, before=ctx.demo.stats(), start=performance.now();
        let frames=0, peak=simulation.products.size;
        const ready=()=>ctx.demo.stats().robots.every(robot=>robot.completed>=1)&&ctx.demo.stats().belt.packages===1;
        while(!ready()&&frames<90*60) {
          for(let n=0;n<180&&!ready()&&frames<90*60;n++,frames++) {
            ctx.scene.updateMatrixWorld(true);ctx.demo.step(1/60);peak=Math.max(peak,simulation.products.size);
            const fault=Array.from(simulation.records.values()).find(record=>record.components.robot?.fault);
            if(fault)throw Error(fault.id+': '+fault.components.robot.fault);
          }
          await new Promise(resolve=>setTimeout(resolve,0));
        }
        return {fixtureOnly:true,nativeFixedStep:1/60,frames,before,after:ctx.demo.stats(),peak,wallSeconds:(performance.now()-start)/1000};
      });
      assert(report.flowClockFixture.after.robots.length===1&&report.flowClockFixture.after.robots.every(robot=>robot.completed>=1)&&report.flowClockFixture.after.belt.packages===1,
        'The actual robot must complete a cycle while the pallet reaches the manual collection conveyor: '+JSON.stringify(report.flowClockFixture));
      report.flow = await b.call(() => {
        const s = smartTwinViewer.context.demo.simulation, products = Array.from(s.products.values()), records=Array.from(s.records.values());
        return {stats: smartTwinViewer.getStats(), robots:records.filter(record=>record.components.robot).map(record=>({id:record.id,completed:record.components.robot.completed,fault:record.components.robot.fault})),
          sources:records.filter(record=>record.components.source).map(record=>({id:record.id,generated:record.components.source.generated,limit:record.components.source.config.totalLimit,delivery:record.components.source.config.delivery})),
          products: products.map(product => ({metadata: s.productMetadata(product), id: product.id, pockets: !!s.vehicleRuntime.productPockets(product)}))};
      });
      assert(report.flow.robots.every(robot=>robot.completed>=1&&!robot.fault));
      assert(report.flow.sources.every(source=>source.generated>=0&&source.generated<=source.limit));
      assert(report.flow.sources.filter(source=>source.delivery==='automatic').every(source=>source.limit>0&&source.limit<=32));
      assert(report.flow.sources.some(source=>source.generated===report.receiving[0].quantity));
      assert(report.flow.products.length<=initial.stats.simulation.products+report.receiving[0].quantity);
      assert(report.flow.products.some(value => value.metadata.units === 4 && value.metadata.mass === 33 && value.pockets));
      await b.screenshot('public-viewer-single-robot-connected-belts');
      // A reviewable capture of the exact live installation, independent from
      // its runtime walk spawn. Restore every pose/visibility immediately.
      report.preview = await b.call(() => {
        const {context:ctx,document:doc,THREE:T}=smartTwinViewer, camera=ctx.camera,
          saved={position:camera.position.clone(),quaternion:camera.quaternion.clone(),fov:camera.fov}, hidden=[];
        try {
          camera.position.set(-7.4,4.6,7.8);camera.lookAt(3,1,-2.8);camera.updateProjectionMatrix();ctx.scene.updateMatrixWorld(true);
          ctx.renderer.render(ctx.scene,camera);
          const overview=ctx.renderer.domElement.toDataURL('image/png');
          for(const entry of doc.additions.values()) if (/CEDI.*(?:pared|cubierta|viga|luminaria)/i.test(entry.object.name)||/guía de la práctica/i.test(entry.object.name)) {
            hidden.push({object:entry.object,visible:entry.object.visible});entry.object.visible=false;
          }
          camera.fov=46;camera.position.set(-13,11,17);camera.lookAt(2,1,-3);camera.updateProjectionMatrix();ctx.scene.updateMatrixWorld(true);
          ctx.renderer.render(ctx.scene,camera);
          return {overview,thumbnail:ctx.renderer.domElement.toDataURL('image/png'),source:'exact packaged public scene, temporary presentation camera and cutaway only'};
        } finally {
          hidden.forEach(value=>{value.object.visible=value.visible;});camera.position.copy(saved.position);camera.quaternion.copy(saved.quaternion);camera.fov=saved.fov;camera.updateProjectionMatrix();
          ctx.scene.updateMatrixWorld(true);ctx.renderer.render(ctx.scene,camera);
        }
      });
      for(const name of ['overview','thumbnail']) {
        const file=path.join(OUTPUT,'public-demo-'+name+'.png');fs.writeFileSync(file,Buffer.from(report.preview[name].split(',')[1],'base64'));report.preview[name]=file;
      }
      report.vehicleApproachFixture = await b.call(async () => {
        const ctx=smartTwinViewer.context,T=smartTwinViewer.THREE,simulation=ctx.demo.simulation,
          record=Array.from(simulation.records.values()).find(record=>record.components.vehicle),v=record.components.vehicle,
          belt=simulation.records.get(v.config.sourceId),api=simulation.vehicleRuntime;
        for(let frame=0;frame<30*60&&belt.components.conveyor.actualSpeed;frame++) {ctx.scene.updateMatrixWorld(true);ctx.demo.step(1/60);if(frame%180===0)await new Promise(resolve=>setTimeout(resolve,0));}
        const product=belt.components.conveyor.packages[0]?.product,dock=product&&api.pickupDock(record,{targetId:belt.id},product);
        if(!dock)throw Error('The native forklift source has no collectable pallet.');
        // Stage the endwise R1 approach. Accelerate, brake and insert the two
        // tines using the running simulation from outside the pallet.
        const direction=new T.Vector3(Math.sin(dock.yaw),0,Math.cos(dock.yaw));
        record.object.position.copy(dock.position).addScaledVector(direction,-1.25);
        record.object.quaternion.setFromAxisAngle(new T.Vector3(0,1,0),dock.yaw);
        ctx.scene.updateMatrixWorld(true);simulation.invalidateCollision(record.object);
        const before=record.object.position.toArray();
        if(!api.applyPose(record,{...v.pose,lift:dock.toolY-v.originWorld.y-v.config.forkBaseHeight},true))throw Error('Native lift adjustment failed.');
        api.command(record,'parkingBrake',false);
        let frames=0;
        while(dock.position.clone().sub(record.object.position).dot(direction)>.015&&frames<40*60) {
          api.setInput(record,{throttle:.08});ctx.scene.updateMatrixWorld(true);simulation.execute(1/60);frames++;
          if(frames%180===0)await new Promise(resolve=>setTimeout(resolve,0));
        }
        for(let frame=0;frame<90;frame++){api.setInput(record,{brake:1});ctx.scene.updateMatrixWorld(true);simulation.execute(1/60);}
        api.setInput(record,{});api.command(record,'parkingBrake',true);
        // Place the observer by the stationary cab to mount through its UI.
        ctx.input.reset();ctx.desktopLook.unlock();ctx.cameraRig.position.set(0,0,0);ctx.cameraRig.quaternion.set(0,0,0,1);
        ctx.camera.position.copy(record.object.position).add(new T.Vector3(1.5,1.65,1.5));ctx.camera.lookAt(record.object.position);ctx.scene.updateMatrixWorld(true);
        return {fixtureOnly:true,frames,before,after:record.object.position.toArray(),dockingReady:api.getDockingState(record).ready,warning:v.warning};
      });
      assert(report.vehicleApproachFixture.dockingReady,'The native forklift must physically reach its pickup dock: '+JSON.stringify(report.vehicleApproachFixture));
      await clickVisible(b,'#viewer-menu-toggle');await clickVisible(b,'#drive');
      await b.until(() => b.evaluate('!!smartTwinViewer.context.drivingVehicle'), 'The public drive action did not mount the real truck.');
      await b.until(() => b.evaluate('smartTwinViewer.context.demo.driving.docking.forkCamera.hasCurrentFrame()&&!!smartTwinViewer.context.demo.driving.docking.forkCamera.target'), 'The real front camera did not initialize near the native pallet.');
      report.cab = await b.call(() => ({stats: smartTwinViewer.getStats(), front: smartTwinViewer.context.demo.driving.docking.forkCamera.getStats(), hud: !document.querySelector('.vehicle-driving-hud').hidden}));
      assert(report.cab.hud&&report.cab.front.targetAllocated&&!report.cab.front.mirrorTargetAllocated);
      await b.screenshot('public-viewer-driving-front');
      await clickVisible(b,'[data-vehicle-rear-view-toggle]');
      await b.until(()=>b.evaluate('smartTwinViewer.context.demo.driving.docking.forkCamera.selectedFeed==="mirror"&&smartTwinViewer.context.demo.driving.docking.forkCamera.hasCurrentFrame()'),'The real rear camera did not initialize after its visible toggle.');
      report.cab.mirror=await b.call(()=>smartTwinViewer.context.demo.driving.docking.forkCamera.getStats());
      assert(report.cab.mirror.mirrorTargetAllocated&&!report.cab.mirror.targetAllocated,'Only the selected camera allocates a render target.');
      await b.screenshot('public-viewer-driving-mirror');
      await b.call(() => {smartTwinViewer.context.demo.driving.unmount(true); document.getElementById('restart').click();});
      await b.send('Emulation.setDeviceMetricsOverride', {width: 390, height: 844, deviceScaleFactor: 1, mobile: true});
      await b.send('Emulation.setTouchEmulationEnabled', {enabled: true, maxTouchPoints: 2});
      await b.until(() => b.evaluate('innerWidth===390&&getComputedStyle(document.querySelector(".xr-browser-touch")).display!=="none"'), 'Mobile navigation did not appear.');
      report.mobile = await b.call(() => ({stats: smartTwinViewer.getStats(), width: innerWidth, scrollWidth: document.documentElement.scrollWidth, pads: document.querySelectorAll('.touch-pad').length}));
      assert.equal(report.mobile.scrollWidth, report.mobile.width); assert.equal(report.mobile.pads, 2);
      await b.screenshot('public-viewer-mobile');
      report.contextLoss = await b.call(() => {const gl = smartTwinViewer.context.renderer.getContext(), extension = gl.getExtension('WEBGL_lose_context'); if (!extension) return {supported: false}; window.__publicRestoreContext = () => extension.restoreContext(); extension.loseContext(); return {supported: true};});
      if (report.contextLoss.supported) {
        await b.until(() => b.evaluate('smartTwinViewer.getStats().contextLost'), 'The context-loss gate did not activate.');
        await b.evaluate('__publicRestoreContext()');
        await b.until(() => b.evaluate('!smartTwinViewer.getStats().contextLost'), 'The renderer did not recover after context restoration.');
        const frames = await b.evaluate('smartTwinViewer.getStats().frameCount');
        await b.until(() => b.evaluate('smartTwinViewer.getStats().frameCount>' + frames), 'No primary frame after context restoration.');
        report.contextLoss.recovered = true;
      }
      report.resources = await b.evaluate('performance.getEntriesByType("resource").map(value=>({url:value.name,bytes:value.transferSize}))');
      assert(report.resources.every(value => new URL(value.url).origin === fixture.origin), 'The app must not request telemetry, remote fonts or other hosts.');
      assert(!report.resources.some(value => /\/api\//.test(new URL(value.url).pathname)), 'Anonymous demo interactions must not request private APIs.');
      assert(!fixture.requests.some(value => value.status<400 && /\.gl(?:b|tf)$|\.(?:mp3|ogg|wav)$/.test(value.path)), 'The single example must use its authored geometry without additional model or audio downloads.');
      assert.equal(fixture.requests.filter(value => /projects\/.*\.json$/.test(value.path)).length, 1, 'Exactly one selected project snapshot must be fetched.');
      report.final = await b.call(() => {const ctx = smartTwinViewer.context; return {stats: smartTwinViewer.getStats(), gl: ctx.renderer.getContext().getError()};});
      assert.equal(report.final.gl, 0); assert.equal(report.final.stats.frameCount, report.final.stats.primaryRenders);
      report.cleanup = await b.call(async () => {const disposedViewer = smartTwinViewer, monitors=disposedViewer.context.demo.monitors; await disposedViewer.dispose(); return {canvas: document.querySelectorAll('#viewer canvas').length, touch: document.querySelectorAll('.xr-browser-touch').length, driving: !!disposedViewer.context.vehicleDriving, targets: disposedViewer.context.performanceRenderTargets.size, root: !!disposedViewer.document.root.parent, monitors:monitors.entries.size};});
      assert.deepEqual(report.cleanup, {canvas: 0, touch: 0, driving: false, targets: 0, root: false, monitors:0});
      assert.equal(await b.evaluate('window.smartTwinViewer'),null,'The disposed viewer facade must be cleared.');
      await b.call(() => document.getElementById('back-scenes').click());
      await b.until(() => b.evaluate('!document.getElementById("gallery").hidden&&!window.smartTwinViewer'), 'Returning to the catalogue failed.');
      assert.equal(await b.evaluate('document.querySelectorAll("#viewer canvas").length'),0);
      await b.call(() => document.querySelector('.scene-open[data-scene-id="vr-robot-dispatch"]').click());
      await b.until(() => b.evaluate('!!window.smartTwinViewer&&smartTwinViewer.getStats().frameCount>3'), 'The selected scenario could not reopen after returning to the catalogue.');
      report.gallery.reentry = await b.call(() => ({canvas:document.querySelectorAll('#viewer canvas').length,sceneId:smartTwinViewer.getStats().sceneId,galleryHidden:document.getElementById('gallery').hidden}));
      assert.equal(report.gallery.reentry.canvas,1);assert.equal(report.gallery.reentry.galleryHidden,true);await b.evaluate('smartTwinViewer.dispose()');
      await b.call(()=>document.getElementById('home-link').click());await b.until(()=>b.evaluate('smartTwinGallery.getStats().screen==="welcome"&&!window.smartTwinViewer'),'Home must restore welcome.');assert.equal(await b.evaluate('document.querySelectorAll("#viewer canvas").length'),0);
      assert.deepEqual(b.report.exceptions, []); assert.deepEqual(b.report.consoleErrors, []); assert.deepEqual(b.report.apiFailures, []); assert.deepEqual(b.report.writes, []);
    });
    report.requests = fixture.requests; report.passed = true;
  } catch (error) {report.failure = error.stack; throw error;}
  finally {report.requests = fixture.requests; fs.writeFileSync(__layout.map(path.join(OUTPUT, 'public-viewer-browser.json')), JSON.stringify(report, null, 2)); await fixture.close();}
  console.log(JSON.stringify({passed: true, bundle: expected, report: __layout.map(path.join(OUTPUT, 'public-viewer-browser.json'))}));
}
module.exports = {staticServer,verifyScanner,verifyDepthScanner};
if (require.main === module) run().catch(error => {console.error(error); process.exitCode = 1;});
