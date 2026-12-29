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
        if(!r.width||!button.contains(document.elementFromPoint(x,y)))throw Error('Control oculto '+s);
        return [x,y];
      },selector));
      const portal=async id=>click(await b.call(key=>{
        const c=smartTwinViewer.context;
        const group=c.editorRoots.hall.getObjectByName('Actividades del módulo');
        const panel=group.children.find(o=>o.userData.destination===key);
        if(!group.visible || !panel)throw Error('Portal oculto '+key);
        const p=panel.getWorldPosition(c.camera.position.clone()).project(c.camera);
        return [(p.x+1)*innerWidth/2,(1-p.y)*innerHeight/2];
      },id));
      const back=async()=>{
        await ui('.lobby-nav>button:first-child');
        await wait('window.smartTwinViewer?.context.room===0 && !document.querySelector(".lobby-nav>button:nth-child(2)").hidden');
        await delay(350);
      };
      const choose=async name=>{
        await ui('.lobby-nav>button:nth-child(2)');
        await ui('.lobby-choices [data-module="'+name+'"]');
      };
      const check=async (activity,mode)=>{
        await wait('window.smartTwinViewer?.getStats().activityId==="'+activity+'" && smartTwinViewer.context.workshop.mode==="'+mode+'"');
      };
      await size(1600,825);
      await b.send('Page.navigate',{url:fixture.origin+'/webxr-simulator/#inicio'});
      await wait('!!window.smartTwinGallery');
      await ui('#explore-artes');
      await wait('window.smartTwinViewer?.getStats().primaryRenders>=8');
      await portal('retrato');await check('retrato','draw');
      await click([795,410]);
      const count=await b.evaluate('smartTwinViewer.context.workshop.items.length');
      assert(count>3);
      await back();await portal('retrato');await check('retrato','draw');
      assert.equal(await b.evaluate('smartTwinViewer.context.workshop.items.length'),count);
      await back();await portal('paisaje');await check('paisaje','draw');
      assert(await b.evaluate('smartTwinViewer.context.workshop.items.length>100'));
      await back();await size(390,844,true);
      await portal('angel');await check('angel','pen3d');
      assert(await b.evaluate('smartTwinViewer.context.workshop.surfaceMode && smartTwinViewer.context.room===2'));
      await back();await choose('turismo');await portal('galeria');
      await wait('smartTwinViewer.context.panoramaTour.active');
      await b.call(()=>smartTwinViewer.context.panoramaTour.exit());
      await wait('smartTwinViewer.context.room===0 && !smartTwinViewer.context.panoramaTour.active');
      await size(1600,825);await choose('industria');
      await portal('medicion');await check('medicion','distance');
      await back();await portal('web');await check('web','select');await back();
      await portal('bodega');
      await wait('window.smartTwinViewer?.context.publicSceneId==="vr-robot-dispatch" && document.body.classList.contains("ready")');
      await ui('.lobby-return');
      await wait('window.smartTwinViewer?.getStats().moduleId==="industria" && document.body.classList.contains("ready")');
      await choose('hall');
      assert(await b.evaluate('!smartTwinViewer.getStats().moduleId && !smartTwinViewer.context.editorRoots.hall.getObjectByName("Actividades del módulo").visible'));
    });
    assert.deepEqual(report.exceptions,[]);
    console.log('OK · Artes, Turismo, Industria y vuelta a Hello');
  }finally{await fixture.close();}
}
if(require.main===module)run().catch(error=>{console.error(error.stack);process.exitCode=1;});
module.exports={run};
