'use strict';
// Compiled application, disposable accounts/database/browser profiles only.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{randomBytes}=require('node:crypto');
const {startFixture,withBrowser,completeAvatarOnboarding}=require('./workspace-production.cjs');
const OUT=path.resolve(__dirname,'../../data/qa-studio/industrial-signage');
async function run(){
 fs.mkdirSync(OUT,{recursive:true});
 const password='Signage-QA-'+randomBytes(12).toString('hex'),fixture=await startFixture(password,{httpLoopback:true,voice:{enabled:false,key:''}});
 const report={exceptions:[],consoleErrors:[],failedRequests:[],responses:[],screenshots:[],physicalHeadset:false};fixture.renderBackend='d3d11';fixture.chromeArgs=['--mute-audio'];
 const shot=async(b,name,eye,target)=>{
  await b.call(async(eye,target)=>{const c=context;c.studio.close();c.editor.hooks.clearKeyboard();c.editor.hooks.unlock();c.desktopFlight=true;c.cameraRig.position.set(0,0,0);c.cameraRig.quaternion.set(0,0,0,1);c.camera.position.fromArray(eye);c.camera.lookAt(new c.camera.position.constructor().fromArray(target));c.scene.updateMatrixWorld(true);await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));},eye,target);
  const result=await b.send('Page.captureScreenshot',{format:'png'}),file=path.join(OUT,name+'.png');fs.writeFileSync(file,Buffer.from(result.data,'base64'));report.screenshots.push(file);
 };
 try{
  for(const [name,browserBinary]of [['chrome',undefined],['edge','C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe']]){
   await withBrowser({...fixture,browserBinary},report,async b=>{
    await b.send('Page.navigate',{url:fixture.origin+'/play?scene=vr-robot-dispatch'});
    await b.until(()=>b.evaluate('!!document.querySelector("#login")'),'Login unavailable.');
    await b.call(password=>{const f=document.querySelector('#login');f.elements.username.value='qa_production_owner';f.elements.password.value=password;f.requestSubmit();},password);
    await b.until(()=>b.evaluate('!!window.context?.studio&&!context.editor.initializing&&!context.editor.loadingProject'),'Scene unavailable.',90000);
    await b.evaluate('context.studio.ready');await completeAvatarOnboarding(b);
    await b.until(()=>b.evaluate('context.studio.workshop?.items.filter(item=>item.stationSlot).length===2'),'Workshop station unavailable.');
    report[name]=await b.call(()=>{
     const c=context,objects=c.editor.document.getObjects('hall'),floor=objects.find(o=>o.userData.editorDescriptor?.type==='industrialFloor'),visual=floor.children[0],face=visual.children.find(m=>m.name.startsWith('Señales de seguridad')),headers=[];c.scene.traverse(n=>{if(n.userData.industrialSpatialSign)headers.push(n);});
     const maps=new Set(visual.children.filter(n=>n.material.map).map(n=>n.material.map));
     const signs=floor.userData.editorDescriptor.signs;
     const pedestrian=signs.find(s=>s[3]===0&&s[4]===4),station=c.studio.workshop.items.filter(item=>item.stationSlot);
     const queues=objects.filter(o=>/camión (REC|DES)-01/.test(o.name)&&c.editor.document.getBehaviors(o).some(b=>b.type==='palletQueue'));
     return{meshes:visual.children.length,atlasCount:maps.size,opaque:!face.material.transparent&&face.material.depthWrite,vertexColours:face.geometry.attributes.color.count,signs:signs.length,floorSigns:signs.filter(s=>s.length===5||s[6]===0).length,wallSigns:signs.filter(s=>s[6]===1).length,truckQueues:queues.length,arrivingPallets:objects.filter(o=>/^REC-01-P/.test(o.name)).length,pedestrianClear:station.length===2&&station.every(item=>Math.abs(pedestrian[1]-item.position[2])>.68+(item.size?.[0]||2.8)/2+.1),headersMounted:headers.every(h=>Math.abs(Math.abs(h.position.z)-10)<.082&&Math.abs(h.position.y-3.03)<.001),headersOpaque:headers.length===2&&headers.every(h=>!h.material.transparent&&h.material.depthWrite),headerColours:headers.map(h=>{const canvas=h.material.map.image;return [...canvas.getContext('2d').getImageData(canvas.width-8,8,1,1).data];}),webgl:c.renderer.getContext().getError()};
    });
    const result=report[name];assert(result.opaque&&result.headersOpaque&&result.headersMounted&&result.pedestrianClear);assert.equal(result.floorSigns,2);assert.equal(result.wallSigns,6);assert.equal(result.truckQueues,2);assert.equal(result.arrivingPallets,2);assert.equal(result.atlasCount,1);assert(result.meshes<=8&&result.signs===8&&result.vertexColours>100);assert.equal(result.webgl,0);
    assert(result.headerColours.some(c=>c[1]>100&&c[0]===0&&c[3]===255),'Exit has an opaque green field.');
    await shot(b,name+'-pedestrian-wall',[-5.6,1.8,8.2],[-8.92,1.75,7.8]);
    await shot(b,name+'-warehouse-wall',[11.5,1.8,2.7],[14.92,1.75,2.7]);
    await shot(b,name+'-forklift-warning',[6.35,2.8,5.6],[6.35,.03,3.8]);
    await shot(b,name+'-prohibition',[-1.65,2.8,4.8],[-1.65,.03,2.95]);
    await shot(b,name+'-floor',[10,4.7,8],[1,0,0]);
    await shot(b,name+'-exit',[-6.8,2.1,6.5],[-6.8,3.03,10]);
    await shot(b,name+'-receiving-dock',[12.4,1.65,-6.5],[12.4,1.2,-12.8]);
    await shot(b,name+'-dispatch-dock',[12.4,1.65,6.5],[12.4,1.2,12.8]);
    await shot(b,name+'-truck-interior',[12.4,1.65,-9.7],[12.4,.95,-14.8]);
    await shot(b,name+'-warehouse-layout',[-5.6,4.7,8.7],[5,.5,-3.5]);
   });
  }
  assert.deepEqual(report.exceptions,[]);assert.deepEqual(report.consoleErrors,[]);assert.deepEqual(report.failedRequests,[]);assert.deepEqual(fixture.errors,[]);report.passed=true;
 }catch(error){report.failure=error.stack;throw error;}
 finally{fs.writeFileSync(path.join(OUT,'report.json'),JSON.stringify(report,null,2));await fixture.close();console.log(JSON.stringify({passed:!!report.passed,path:OUT}));}
}
if(require.main===module)run().catch(error=>{console.error(error);process.exitCode=1;});
module.exports={run};
