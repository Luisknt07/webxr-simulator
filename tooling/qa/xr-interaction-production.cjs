'use strict';
// Immutable public bundle in real Chrome/WebGL. Only XR hardware poses/session
// are adapted: this is integration/visual QA, never a physical Quest result.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const {createHash, randomBytes} = require('node:crypto');
const {startFixture, withBrowser, request} = require('./workspace-production.cjs');
const inspectPackingGuidance = require('./packing-guide-probe.cjs');
const ROOT = path.resolve(__dirname, '../..'), OUT = path.join(ROOT, 'data/qa-studio/xr-interaction-production');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
async function run({expectedPublicSha256} = {}) {
  assert.match(expectedPublicSha256 || '', /^[a-f0-9]{64}$/);
  const bundle = fs.readFileSync(path.join(ROOT, 'artifacts/public-viewer/viewer.js'));
  assert.equal(hash(bundle), expectedPublicSha256);
  const publication = JSON.parse(fs.readFileSync(path.join(ROOT, 'artifacts/public-viewer/publication.json')));
  assert.equal(publication.bundleSha256, expectedPublicSha256);
  const demoSha256 = hash(fs.readFileSync(path.join(ROOT, 'artifacts/public-viewer/demo-scene.js')));
  assert.equal(publication.files.find(file => file.path === 'demo-scene.js')?.sha256, demoSha256);
  fs.mkdirSync(OUT, {recursive: true}); fs.mkdirSync(path.join(ROOT, 'data/qa-studio/workspace-production'), {recursive: true});
  const report = {startedAt: new Date().toISOString(), publicSha256: expectedPublicSha256, demoSha256, physicalQuestTest: false,
    hardwareAdapter: 'XRInputSource/gamepad and XRFrame poses', syntheticUIProbe: true, temporaryDataOnly: true,
    exceptions: [], consoleErrors: [], failedRequests: [], responses: [], screenshots: []};
  const fixture = await startFixture('Disposable-XR-' + randomBytes(16).toString('hex'), {httpLoopback: true, voice: {enabled: false, key: ''}});
  fixture.renderBackend = process.env.STUDIO_QA_ANGLE || 'd3d11';
  try {
    const served = await request(fixture.origin, '/viewer.js'); assert.equal(served.status, 200); assert.equal(served.sha256, expectedPublicSha256);
    const servedDemo = await request(fixture.origin, '/demo-scene.js'); assert.equal(servedDemo.status, 200); assert.equal(servedDemo.sha256, demoSha256);
    await withBrowser(fixture, report, async b => {
      const shot = async name => {const value = await b.send('Page.captureScreenshot', {format: 'png'}), file = path.join(OUT, name + '.png'); fs.writeFileSync(file, Buffer.from(value.data, 'base64')); report.screenshots.push(file);};
      await b.send('Emulation.setDeviceMetricsOverride', {width: 1280, height: 800, deviceScaleFactor: 1, mobile: false});
      await b.send('Page.navigate', {url: fixture.origin + '/#demostracion'});
      await b.until(() => b.call(() => !!document.querySelector('.scene-open[data-scene-id="vr-robot-dispatch"]')), 'Public scenario card did not appear.', 30000);
      await b.call(() => document.querySelector('.scene-open[data-scene-id="vr-robot-dispatch"]').click());
      await b.until(() => b.evaluate('!!window.smartTwinViewer?.context?.demo'), 'Public demonstration did not start.', 120000);
      report.pointer = await b.call(() => {
        const api = smartTwinViewer, ctx = api.context, THREE = api.THREE;
        ctx.renderer.setAnimationLoop(null); ctx.vrMode = true; ctx.publicDialogOpen = false;
        const input = ctx.input, sources = ['left', 'right'].map(handedness => ({handedness, targetRayMode: 'tracked-pointer',
          profiles: ['oculus-touch-v3', 'generic-trigger-squeeze-thumbstick'], gripSpace: {}, targetRaySpace: {},
          gamepad: {mapping: 'xr-standard', buttons: Array.from({length: 6}, () => ({pressed: false, touched: false, value: 0})), axes: [0, 0, 0, 0]}}));
        const session = {inputSources: sources, visibilityState: 'visible'}, reference = {};
        ctx.renderer.xr.getSession = () => session; ctx.renderer.xr.getReferenceSpace = () => reference;
        ctx.renderer.xr.isPresenting = true; ctx.renderer.xr.getCamera = camera => camera;
        ctx.cameraRig.position.set(0, 0, 0); ctx.cameraRig.quaternion.set(0, 0, 0, 1);
        ctx.camera.position.set(3, 1.65, 7); ctx.camera.lookAt(3, 1.4, 0);
        const matrix = new THREE.Matrix4(), frame = {getPose(space) {const source = sources.find(s => s.gripSpace === space || s.targetRaySpace === space); return source?.pose ? {transform: {matrix: source.pose}} : null;}};
        const pose = (index, point, target) => {
          const controller = input.controllers[index]; controller.visible = true; controller.position.copy(point);
          controller.quaternion.setFromRotationMatrix(matrix.lookAt(point, target, new THREE.Vector3(0, 1, 0)));
          controller.updateMatrix(); sources[index].pose = controller.matrix.toArray();
        };
        input.xrChanged(true);
        pose(0, new THREE.Vector3(2.82, 1.47, 6.4), new THREE.Vector3(3, 1.4, 4));
        pose(1, new THREE.Vector3(3.18, 1.47, 6.4), new THREE.Vector3(3, 1.4, 4));
        input.step(1 / 72, frame);
        const probe = new THREE.Mesh(new THREE.PlaneBufferGeometry(.8, .5), new THREE.MeshBasicMaterial({color: 0x12685e}));
        probe.name = 'QA world dashboard UV probe'; probe.position.set(3, 1.4, 4); ctx.scene.add(probe); ctx.scene.updateMatrixWorld(true);
        let presses = 0, uv = null;
        const state = input.ray.addState('qa-xr-probe', {order: -100000, controller: 'both', colliderMesh: probe, captureSelect: true, consumeSelect: true,
          onSelectStart(hit) {presses++; uv = hit.uv.toArray();}}, true);
        const data = input.ray.controllers.find(d => d.inputSource === sources[1]);
        input.step(1 / 72, frame);
        const hit = data.currentIntersection?.intersection;
        if (!hit || data.currentIntersection.state !== state || !data.pointer?.visible) throw Error('The bundled right ray must reach the exact world dashboard surface.');
        const cursorError = data.pointer.getWorldPosition(new THREE.Vector3()).distanceTo(hit.point);
        input.ray.onSelectStart({target: input.controllers[1]}); input.ray.onSelectEnd({target: input.controllers[1]});
        const visuals = input.controllers.map(controller => {
          const grip = controller.userData.gripObject, skin = grip.xrInputVisual.skin;
          const fingers = ['thumb','index-finger','middle-finger','ring-finger','pinky-finger'];
          return {mode: controller.userData.xrHandVisualMode, visible: grip.visible && skin.root.visible,
            fingers: fingers.filter(finger => skin.bones.has(finger + '-tip')).length};
        });
        const before = data.grip.xrInputVisual.fingers.map(f => f.map(j => j.rotation.x));
        sources[1].gamepad.buttons[0] = {pressed: true, touched: true, value: 1}; sources[1].gamepad.buttons[1] = {pressed: true, touched: true, value: 1};
        input.step(1 / 72, frame);
        const after = data.grip.xrInputVisual.fingers.map(f => f.map(j => j.rotation.x));
        sources[1].gamepad.buttons[0] = {pressed: false, value: 0}; sources[1].gamepad.buttons[1] = {pressed: false, value: 0};
        input.controllers[1].userData.xrRaySuppressed = true; input.step(1 / 72, frame);
        const heldHandPointerHidden = !data.pointer.visible;
        delete input.controllers[1].userData.xrRaySuppressed; input.step(1 / 72, frame);
        input.controllers[1].visible = false; const savedPose = sources[1].pose; sources[1].pose = null; input.step(1 / 72, frame);
        const lostTrackingCancelled = !data.pointer.visible && !data.currentIntersection && !data.grip.visible;
        sources[1].pose = savedPose; input.controllers[1].visible = true; input.step(1 / 72, frame);
        ctx.renderer.render(ctx.scene, ctx.camera);
        window.xrQA = {ctx, input, sources, session, frame, pose, THREE, probe};
        return {presses, uv, cursorError, beamLength: data.lineBasic.scale.z, distance: hit.distance, visuals,
          fingersAnimated: JSON.stringify(before) !== JSON.stringify(after), heldHandPointerHidden, lostTrackingCancelled};
      });
      assert.equal(report.pointer.presses, 1); assert(report.pointer.uv.every(v => Math.abs(v - .5) < .002));
      assert(report.pointer.cursorError < .004); assert(report.pointer.beamLength > 2);
      assert(report.pointer.visuals.every(v => v.visible && v.mode === 'controller-animated' && v.fingers === 5));
      assert(report.pointer.fingersAnimated); assert(report.pointer.heldHandPointerHidden); assert(report.pointer.lostTrackingCancelled); await shot('controllers-and-exact-hit');
      report.teleport = await b.call(() => {
        const {ctx, input, sources, session, frame, pose, THREE, probe} = xrQA;
        input.ray.deactivateState('qa-xr-probe'); ctx.scene.remove(probe); probe.geometry.dispose(); probe.material.dispose();
        const defaultArc = ctx.xrTeleportArc;
        ctx.xrTeleportArc = true;
        const before = ctx.cameraRig.position.clone(), head = ctx.camera.position.clone(), destination = new THREE.Vector3(3, 0, 5);
        pose(1, new THREE.Vector3(3.3, 1.35, 6.6), destination); input.step(1 / 72, frame);
        sources[1].gamepad.axes[3] = -1; input.step(1 / 72, frame);
        const aiming = !!ctx.teleport.aimController, valid = ctx.teleport.hit === true, visible = ctx.teleport.teleportEntity.children.some(c => c.visible);
        sources[1].gamepad.axes[3] = 0; input.step(1 / 72, frame);
        const moved = ctx.cameraRig.position.distanceTo(before), headUnchanged = ctx.camera.position.equals(head);
        // A menu cancels an in-progress arc rather than confirming on release.
        sources[1].gamepad.axes[3] = -1; input.step(1 / 72, frame); ctx.studioMenuOpen = true; input.step(1 / 72, frame);
        const menuCancelled = !ctx.teleport.aimController;
        sources[1].gamepad.axes[3] = 0; ctx.studioMenuOpen = false; input.step(1 / 72, frame);
        session.inputSources = []; input.step(1 / 72, frame);
        const disconnected = input.controllers.every(c => !c.userData.gripObject.visible);
        ctx.xrTeleportArc = defaultArc;
        return {aiming, valid, visible, moved, headUnchanged, menuCancelled, disconnected};
      });
      assert(report.teleport.aiming && report.teleport.valid && report.teleport.visible);
      assert(report.teleport.moved > .1); assert(report.teleport.headUnchanged); assert(report.teleport.menuCancelled && report.teleport.disconnected);
      await b.evaluate('xrQA.inspectPackingGuidance = (' + inspectPackingGuidance.toString() + '); true');
      report.warehouse = await b.call(async () => {
        const {ctx,input,sources,session,frame,pose,THREE} = xrQA;
        const terminal=ctx.demo.warehouse, driving=ctx.demo.driving;
        session.inputSources=sources;
        input.step(1/72,frame);
        const [left,right]=input.controllers;
        function aim(mesh, x=0, y=0, distance=.22) {
          ctx.scene.updateMatrixWorld(true);
          mesh.geometry.computeBoundingBox();
          const box=mesh.geometry.boundingBox, target=box.getCenter(new THREE.Vector3());
          target.x+=x*(box.max.x-box.min.x);target.y+=y*(box.max.y-box.min.y);
          const start=mesh.localToWorld(target.clone().add(new THREE.Vector3(0,0,distance)));
          mesh.localToWorld(target);
          pose(1,right.parent.worldToLocal(start),right.parent.worldToLocal(target));
          input.step(1/72,frame);
          terminal.update();
        }
        function trigger() {
          for(const type of ['selectstart','selectend']) right.dispatchEvent({type});
          terminal.update();
        }
        function aimAndSelect(mesh,x,y){aim(mesh,x,y);trigger();}
        function scanBottleLabel(sticker){
          ctx.scene.updateMatrixWorld(true);
          sticker.geometry.computeBoundingBox();
          const target=sticker.localToWorld(sticker.geometry.boundingBox.getCenter(new THREE.Vector3()));
          // Read the curved label from above the next row of bottles.
          const forward=new THREE.Vector3(0,0,1).transformDirection(sticker.matrixWorld);
          const start=target.clone().addScaledVector(forward,.17).add(new THREE.Vector3(0,.31,0));
          pose(1,right.parent.worldToLocal(start),right.parent.worldToLocal(target));
          input.step(1/72,frame);terminal.update();trigger();
        }
        function collectScanner(){
          const dock=terminal.docks[0];
          if(!dock?.view.visible)throw Error('Falta el lector en la mesa de embalaje.');
          const palm=dock.anchor.getWorldPosition(new THREE.Vector3());palm.y+=.035;
          const local=right.parent.worldToLocal(palm);
          pose(1,local,local.clone().add(new THREE.Vector3(0,0,-1)));
          input.step(1/72,frame);
          for(const type of ['squeezestart','squeezeend'])right.dispatchEvent({type});
          terminal.update();
          if(terminal.opened||dock.view.visible||!terminal.usesScannerHand(right))throw Error('El agarre sobre la mesa no equipó el lector de forma independiente.');
        }
        async function scanPallet(){
          const label=[...terminal.labels.values()].find(label=>label.code==='REC-01-P01');
          const sticker=label?.root.children.find(mesh=>!mesh.userData.warehouseBoxes);
          if(!sticker)throw Error('Falta la etiqueta física de recepción para la prueba RV.');
          const until=async (condition,error)=>{
            const end=performance.now()+5000;
            while(!condition()){
              if(performance.now()>end)throw Error(error);
              await new Promise(requestAnimationFrame);
              terminal.update();
            }
          };
          aim(sticker,0,0,.65);
          await until(()=>terminal.laser?.visible&&terminal.laser.material.color.getHex()===0xffbe43,'El mando no resaltó la etiqueta visible.');
          const screen=terminal.screenSurface.ctx,drawImage=screen.drawImage;
          let painted;
          // Observe the actual image painted to the texture of the wrist display.
          screen.drawImage=function(image,...args){
            const result=drawImage.call(this,image,...args);
            if(image===terminal.productPhoto?.canvas)painted=image;
            return result;
          };
          try{
            trigger();
            if(terminal.selected?.code!==label.code||terminal.laser.material.color.getHex()!==0x39f79b)throw Error('El gatillo no confirmó el pallet de recepción.');
            await until(()=>painted&&terminal.productPhoto.source,'La pantalla RV no dibujó la imagen del producto escaneado.');
            return {code:terminal.selected.code,sku:terminal.selected.sku,source:terminal.productPhoto.source};
          }finally{delete screen.drawImage;}
        }
        async function packBottle(){
          const runtime=terminal.runtime, products=[...runtime.products.values()];
          const bySKU=sku=>products.find(p=>p.record?.components.product?.config.sku===sku);
          const bottle=bySKU('PACK-BOTTLE-2'), carton=bySKU('PACK-BOX');
          const label=terminal.labels.get(bottle);
          scanBottleLabel(label.root.children[0]);
          if(terminal.selection?.product!==bottle){
            const hit=terminal.aimResult?.hit,ancestors=[];
            for(let node=hit?.object;node;node=node.parent)ancestors.push(node.name);
            throw Error('La botella de la mesa no se pudo leer. '+JSON.stringify({ancestors,point:hit?.point,distance:hit?.distance,origin:terminal.ray.ray.origin,label:label.root.children[0].getWorldPosition(new THREE.Vector3()),sku:terminal.selected?.sku}));
          }
          aimAndSelect(terminal.screen,.055,.083);
          if(terminal.opened||!terminal.usesScannerHand(right)||bottle.heldBy)throw Error('Tomar producto no dejó el lector en la mano derecha.');
          function moveGrip(point){
            const local=left.parent.worldToLocal(point.clone());
            pose(0,local,local.clone().add(new THREE.Vector3(0,0,-1)));
            input.step(1/72,frame);runtime.updateHeldProducts();terminal.update();
          }
          const initial=bottle.bounds.clone().applyMatrix4(bottle.object.matrixWorld).getCenter(new THREE.Vector3());
          moveGrip(initial);left.dispatchEvent({type:'squeezestart'});terminal.update();
          if(runtime.held.get(left)!==bottle||!terminal.usesScannerHand(right))throw Error('No se pudo sostener la botella y el lector con manos distintas.');
          const scansBefore=terminal.logs.length;
          scanBottleLabel(label.root.children[0]);
          if(terminal.logs.length!==scansBefore+1||terminal.selection?.product!==bottle||runtime.held.get(left)!==bottle)
            throw Error('La lectura de la mano derecha interrumpió el agarre izquierdo.');
          const bounds=carton.bounds.clone().applyMatrix4(carton.object.matrixWorld),end=bounds.getCenter(new THREE.Vector3());
          end.y=bounds.max.y+.1;
          const from=initial.clone(),high=end.y+.35;
          for(const to of [initial.clone().setY(high),end.clone().setY(high),end]){
            for(let i=1;i<=16;i++)moveGrip(from.clone().lerp(to,i/16));
            from.copy(to);
          }
          // Lean over the opening while keeping the tracked hand over the carton.
          const head=ctx.camera, previousPosition=head.position.clone(), previousOrientation=head.quaternion.clone();
          const eye=end.clone().add(new THREE.Vector3(0,.63,.8));
          head.position.copy(head.parent.worldToLocal(eye));head.lookAt(end);head.updateWorldMatrix(true,false);
          const deadline=performance.now()+5000;
          do{
            await new Promise(requestAnimationFrame);
            runtime.updateHeldProducts();runtime.productFeedback.update(1/72);
            if(performance.now()>deadline)throw Error('La guía RV no apuntó al interior de la caja.');
          }while(runtime.productFeedback.bindings.get(bottle.object)?.placement?.target!==carton.object);
          const guide=xrQA.inspectPackingGuidance();
          ctx.renderer.render(ctx.scene,head);
          xrQA.packingView=ctx.renderer.domElement.toDataURL('image/png');
          left.dispatchEvent({type:'squeezeend'});terminal.update();
          if(bottle.packedInto!==carton||carton.packing.items.size!==1)throw Error('El agarre RV no dejó la botella dentro de la caja.');
          head.position.copy(previousPosition);head.quaternion.copy(previousOrientation);head.updateWorldMatrix(true,false);
          return {sku:bottle.classification.sku,box:carton.classification.sku,guide};
        }
        const results=[];
        for (const cab of [false,true]) {
          const before=terminal.logs.length;
          if (cab && !driving.mount(ctx.demo.stats().vehicle.id)) throw Error('No se pudo montar la cabina RV.');
          terminal.update();
          if (terminal.opened || !terminal.xrLauncher?.mesh?.visible) throw Error('El acceso RV no está disponible con la tableta guardada.');
          aimAndSelect(terminal.xrLauncher.mesh);
          if (!terminal.opened || !terminal.tablet.visible) throw Error('El gatillo no abrió la tableta RV.');
          if (terminal.scannerEquipped||terminal.gun.visible) throw Error('Abrir la tableta equipó el lector.');
          if(!cab){
            aimAndSelect(terminal.screen,.125,-.415);
            collectScanner();
            aimAndSelect(terminal.xrLauncher.mesh);
          }
          const firstPage=terminal.page;
          aimAndSelect(terminal.screen,.33,-.415);
          if (terminal.page===firstPage) throw Error('No se pudo pasar de página en la pantalla RV.');
          const scanned=cab?null:await scanPallet();
          aimAndSelect(terminal.screen,.125,-.415);
          if (terminal.opened) throw Error('No se pudo guardar la tableta desde su pantalla RV.');
          aimAndSelect(terminal.xrLauncher.mesh);
          aimAndSelect(terminal.xrLauncher.mesh);
          if (terminal.opened) throw Error('El acceso directo RV no guardó la tableta.');
          let packing=null;
          if(!cab){
            aimAndSelect(terminal.xrLauncher.mesh);packing=await packBottle();
            aimAndSelect(terminal.xrLauncher.mesh);
            if(!terminal.opened)throw Error('El lector RV no volvió después de embalar.');
            aimAndSelect(terminal.screen,-.125,-.415);
            if(terminal.scannerEquipped||!terminal.docks[0].view.visible)throw Error('Guardar el lector no lo devolvió a la mesa.');
            aimAndSelect(terminal.xrLauncher.mesh);
          }
          results.push({cab,openedAndClosed:true,changedPage:true,scanned,packing,extraScans:terminal.logs.length-before-(scanned?1:0)-(packing?2:0)});
        }
        driving.unmount(true);
        return results;
      });
      assert(report.warehouse.every(row=>row.extraScans===0));
      const delivery=report.warehouse.find(row=>row.packing).packing.guide.physics;
      assert(delivery.canPack && delivery.snapped && delivery.localGrip && delivery.displayed===delivery.hint);
      const packingView=await b.call(()=>xrQA.packingView);
      assert.match(packingView,/^data:image\/png;base64,/);
      const packingImage=path.join(OUT,'packing-placement.png');
      fs.writeFileSync(packingImage,Buffer.from(packingView.split(',')[1],'base64'));
      report.screenshots.push(packingImage);
      assert.deepEqual(report.exceptions, []); assert.deepEqual(report.consoleErrors, []); assert.deepEqual(report.failedRequests, []); report.passed = true;
    });
  } catch (error) {report.failure = error.stack; throw error;}
  finally {report.serverErrors = fixture.errors; await fixture.close(); fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2) + '\n');}
  return report;
}
module.exports = {run};
if (require.main === module) run({expectedPublicSha256: process.argv[2] || process.env.ST_REVIEWED_PUBLIC_SHA256})
  .then(r => console.log(JSON.stringify({passed: r.passed, output: OUT}))).catch(error => {console.error(error); process.exitCode = 1;});
