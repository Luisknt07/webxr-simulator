'use strict';
const assert = require('node:assert/strict');
const {randomBytes} = require('node:crypto');
const {startFixture, withBrowser} = require('./workspace-production.cjs');

async function exerciseStationXR(browser) {
  await browser.call(() => {
    const {context:c,THREE} = smartTwinViewer;
    const panel = window.__stationPanel;
    const {frame,grip,plane,bar} = panel, ray = c.raycontrol;
    const controller = new THREE.Group();
    c.scene.add(controller);
    const data = ray.addController(controller,{handedness:'left',targetRayMode:'tracked-pointer'});
    const position = frame.position.clone(), orientation = frame.quaternion.clone(), scale = frame.scale.clone();
    const oldMode = c.vrMode, wasMoved = grip.moved;
    c.vrMode = true;
    const step = () => {
      c.scene.updateMatrixWorld(true);
      ray.execute(c,1/90,performance.now()/1000);
      grip.update();
    };
    const press = (u,v,kind,surface=plane) => {
      surface.updateWorldMatrix(true,false);
      surface.geometry.computeBoundingBox();
      const {min,max} = surface.geometry.boundingBox;
      const target = surface.localToWorld(new THREE.Vector3(min.x + u*(max.x-min.x),min.y + v*(max.y-min.y),0));
      const normal = new THREE.Vector3(0,0,1).transformDirection(plane.matrixWorld);
      controller.position.copy(plane.getWorldPosition(new THREE.Vector3())).addScaledVector(normal,1.7);
      controller.position.y -= .3;
      controller.quaternion.setFromUnitVectors(new THREE.Vector3(0,0,-1),target.sub(controller.position).normalize());
      step();
      if (data.currentIntersection?.state !== ray.states[panel.name]) throw Error('XR ray missed the station panel.');
      ray.onSelectStart({target:controller});
      if (kind && grip.gesture?.grip.kind !== kind) throw Error('XR did not grab the station grip for '+kind);
    };
    const release = () => ray.onSelectEnd({target:controller});
    const pressBar = (action,kind) => {
      const strip = bar.planes[0], items = strip.userData.spatialPanelControls;
      const index = items.findIndex(item => item.id === action);
      if (index < 0) throw Error('Missing station bar action '+action);
      press((index+.5)/items.length,.5,kind,strip);
    };
    const clickBar = action => {pressBar(action);release();};
    try {
      pressBar('move','move');
      controller.position.y += .18;
      step();
      release();
      if (frame.position.distanceTo(position) < .08) throw Error('The station panel did not move in XR.');
      pressBar('rotate','rotate');
      const right = new THREE.Vector3(1,0,0).applyQuaternion(c.camera.getWorldQuaternion(new THREE.Quaternion()));
      controller.position.addScaledVector(right,.27);
      step();
      release();
      const angles = new THREE.Euler().setFromQuaternion(frame.quaternion,'YXZ');
      if (Math.abs(angles.y) < .02 || Math.abs(angles.x)+Math.abs(angles.z) > 1e-6) throw Error('XR horizontal turning must lock to yaw.');
      clickBar('align');
      if (Math.abs(frame.quaternion.w) < .999999) throw Error('Align did not level the station panel in XR.');
      press(.97,.951,'resize');
      controller.position.y += .23;
      step();
      release();
      if (frame.scale.x <= scale.x+.02) throw Error('The station corner did not resize the panel in XR.');
      clickBar('minimize');
      if (bar.mode !== 'minimized' || plane.visible) throw Error('The station panel did not minimize in XR.');
      clickBar('restore');
      clickBar('close');
      if (bar.mode !== 'closed' || plane.visible) throw Error('The station panel did not close in XR.');
      clickBar('restore');
      if (bar.mode !== 'open' || !plane.visible) throw Error('The station panel did not reopen in XR.');
    } finally {
      ray.removeController(controller);
      c.scene.remove(controller);
      frame.position.copy(position);
      frame.quaternion.copy(orientation);
      frame.scale.copy(scale);
      grip.moved = wasMoved;
      bar.setMode('open');
      c.vrMode = oldMode;
      c.scene.updateMatrixWorld(true);
    }
  });
}

// Project a grip on the actual station into the viewport, then exercise it with
// browser mouse events. This includes all the other input handlers in the demo.
async function exercisePanel(browser) {
  await browser.call(() => {
    const {context:c, THREE} = smartTwinViewer;
    const panel = [...c.demo.monitors.entries.values()].find(entry => entry.config.stationView === 'packing');
    if (!panel) throw new Error('Packing station is missing.');
    window.__stationPanel = panel;
    c.input.reset();
    c.desktopFlight = false;
    c.cameraRig.position.set(0,0,0);
    c.cameraRig.quaternion.set(0,0,0,1);
    panel.plane.updateWorldMatrix(true,false);
    const center = panel.plane.getWorldPosition(new THREE.Vector3());
    const normal = new THREE.Vector3(0,0,1).transformDirection(panel.plane.matrixWorld);
    c.camera.position.copy(center).addScaledVector(normal,2.4);
    c.camera.lookAt(center);
    c.scene.updateMatrixWorld(true);
  });
  await browser.until(() => browser.evaluate('__stationPanel.active'), 'Packing station out of reach.');
  await exerciseStationXR(browser);
  const state = () => browser.call(() => {
    const {context:c, THREE} = smartTwinViewer, {frame,grip,bar,plane} = window.__stationPanel;
    return {p:c.camera.worldToLocal(frame.getWorldPosition(new THREE.Vector3())).toArray(),
      q:frame.quaternion.toArray(), scale:frame.scale.x, grip:grip.gesture?.grip.kind || null, mode:bar.mode, visible:plane.visible};
  });
  const coordinate = (u,v,action=null) => browser.call((u,v,action) => {
    const {context:c, THREE} = smartTwinViewer, panel = window.__stationPanel;
    const plane = action ? panel.bar.planes[0] : panel.plane;
    if (action) {
      const controls = plane.userData.spatialPanelControls;
      const index = controls.findIndex(control => control.id === action);
      if (index < 0) throw Error('Missing station bar action '+action);
      u = (index+.5)/controls.length;
    }
    plane.updateWorldMatrix(true,false);
    const canvas = c.renderer.domElement, rect = canvas.getBoundingClientRect();
    if (!plane.geometry.boundingBox) plane.geometry.computeBoundingBox();
    const bounds = plane.geometry.boundingBox;
    const local = new THREE.Vector3(bounds.min.x + (bounds.max.x-bounds.min.x)*u,
      bounds.min.y + (bounds.max.y-bounds.min.y)*v,0);
    const ndc = plane.localToWorld(local).project(c.camera);
    const x = rect.left + (ndc.x+1)*rect.width/2, y = rect.top + (1-ndc.y)*rect.height/2;
    if (document.elementFromPoint(x,y) !== canvas) throw new Error('Projected grip outside the visible canvas: '+x+', '+y);
    return {x,y};
  },u,v,action);
  const mouse = (type,point,options = {}) => browser.send('Input.dispatchMouseEvent',{type,...point,...options});
  const press = async (kind,u=.5,v=.5) => {
    const point = await coordinate(u,v,kind==='resize' ? null : kind);
    await mouse('mouseMoved',point);
    await mouse('mousePressed',point,{button:'left',buttons:1,clickCount:1});
    assert.equal((await state()).grip,kind);
    return point;
  };
  const drag = async (point,dx,dy) => {
    const next = {x:point.x+dx,y:point.y+dy};
    await mouse('mouseMoved',next,{button:'left',buttons:1});
    return next;
  };
  const wheel = (point,deltaY) => mouse('mouseWheel',point,{deltaX:0,deltaY,buttons:1});
  const release = async point => {
    await mouse('mouseReleased',point,{button:'left',clickCount:1});
    assert.equal((await state()).grip,null);
  };
  const clickBar = async action => {
    const point = await coordinate(.5,.5,action);
    await mouse('mouseMoved',point);
    await mouse('mousePressed',point,{button:'left',buttons:1,clickCount:1});
    await release(point);
  };
  const rotationDifference = (a,b) => 1-Math.abs(a.reduce((sum,n,i) => sum+n*b[i],0));

  await browser.screenshot('station-panel-toolbar');
  let point = await press('move');
  const initial = await state();
  point = await drag(point,45,25);
  const shifted = await state();
  assert.ok(shifted.p[0] > initial.p[0]+.02 && shifted.p[1] < initial.p[1]-.01,
    'Drag in camera coordinates: '+JSON.stringify({initial,shifted}));
  await wheel(point,120);
  await browser.until(async () => (await state()).p[2]<shifted.p[2]-.1,'Wheel did not move the screen away.',6500);
  await wheel(point,-120);
  await browser.until(async () => Math.abs((await state()).p[2]-shifted.p[2])<.02,'Wheel did not bring the screen back.',6500);
  point = await drag(point,-45,-25);
  const returned = await state();
  assert.ok(returned.p[0]<shifted.p[0]-.02 && returned.p[1]>shifted.p[1]+.01);
  await release(point);

  point = await press('rotate');
  point = await drag(point,50,-28);
  const turned = await state();
  assert.ok(rotationDifference(turned.q,initial.q)>.0001);
  await wheel(point,120);
  assert.ok(rotationDifference((await state()).q,turned.q)<1e-9);
  assert.ok(Math.abs(turned.q[0])<1e-6 && Math.abs(turned.q[2])<1e-6);
  point = await drag(point,0,-45);
  assert.ok(rotationDifference((await state()).q,turned.q)<1e-9);
  await release(point);

  point = await press('rotate');
  point = await drag(point,0,-50);
  await release(point);
  const angles = await browser.call(() => {
    const euler = new smartTwinViewer.THREE.Euler().setFromQuaternion(window.__stationPanel.frame.quaternion,'YXZ');
    return {pitch:euler.x,yaw:euler.y,roll:euler.z};
  });
  assert.ok(Math.abs(angles.pitch) > .02 && Math.abs(angles.roll) < 1e-6);
  assert.ok(Math.abs(angles.yaw - 2*Math.atan2(turned.q[1],turned.q[3])) < 1e-6);

  point = await press('resize',.966,.047);
  point = await drag(point,55,32);
  await release(point);
  const scaled = await state();
  assert.ok(scaled.scale>initial.scale+.01);
  await clickBar('minimize');
  assert.equal((await state()).mode,'minimized');
  assert.equal((await state()).visible,false);
  await clickBar('restore');
  await clickBar('close');
  assert.equal((await state()).mode,'closed');
  await clickBar('restore');
  assert.deepEqual(await state(),scaled,'Opening the station panel must keep its adjusted layout.');

  const clickRegion = async key => {
    await browser.until(() => browser.call(id => window.__stationPanel.regions.some(r => r.key === id && !r.disabled),key),
      'Missing panel button '+key,6500);
    const uv = await browser.call(id => {
      const r = window.__stationPanel.regions.find(region => region.key === id);
      return [(r.x+r.width/2)/1024,1-(r.y+r.height/2)/576];
    },key);
    const at = await coordinate(...uv);
    await mouse('mouseMoved',at);
    await mouse('mousePressed',at,{button:'left',buttons:1,clickCount:1});
    await release(at);
  };
  const progressCount = n => browser.until(() => browser.call(count =>
    smartTwinViewer.context.demo.monitors.progress.saves.length === count,n),'Saved scene count '+n,6500);
  await clickRegion('stock');
  await browser.until(() => browser.evaluate("__stationPanel.page === 'stock'"),'The transformed stock tab did not open.',6500);
  await clickRegion('progress');
  await clickRegion('quick-save');
  await progressCount(1);
  const firstId = await browser.evaluate('smartTwinViewer.context.demo.monitors.progress.saves[0].id');
  await clickBar('align');
  const aligned = await state();
  assert.ok(rotationDifference(aligned.q,[0,0,0,1])<1e-9);
  assert.ok(aligned.p.every((value,i) => Math.abs(value-scaled.p[i])<1e-5));
  assert.equal(aligned.scale,scaled.scale);
  await clickRegion('quick-save');
  await progressCount(2);
  await clickRegion('stock');
  await clickRegion('progress');
  await clickRegion('resume-'+firstId);
  await browser.until(async () => rotationDifference((await state()).q,scaled.q)<1e-9,'Earlier scene did not reopen.',6500);
}

async function exerciseWorkshopAndSaves(browser) {
  const layout = () => browser.call(() => smartTwinViewer.context.workshop.view.capturePanelLayout());
  const initial = await layout();
  const aimAt = (kind,action) => browser.call(async (kind,action) => {
    const {context:c,THREE} = smartTwinViewer;
    const panel = [...c.workshop.view.nodes.values()].find(entry => entry.item.kind === kind);
    c.input.reset();
    c.desktopFlight = false;
    c.cameraRig.position.set(0,0,0);
    c.cameraRig.quaternion.set(0,0,0,1);
    const target = panel.frame.getWorldPosition(new THREE.Vector3());
    const normal = new THREE.Vector3(0,0,1).transformDirection(panel.frame.matrixWorld);
    c.camera.position.copy(target).addScaledVector(normal,2.7);
    c.camera.lookAt(target);
    c.scene.updateMatrixWorld(true);
    let point;
    if (action === 'resize') {
      const face = panel.planes.find(part => part.userData.spatialPanelResizeArea);
      const {max} = face.geometry.boundingBox;
      point = face.localToWorld(new THREE.Vector3(max.x-.06,max.y-.06,0));
    } else {
      const strip = panel.bar.planes[0], controls = strip.userData.spatialPanelControls;
      const index = controls.findIndex(control => control.id === action);
      if (index < 0) throw Error('Missing workshop bar action '+action);
      strip.geometry.computeBoundingBox();
      const {min,max} = strip.geometry.boundingBox;
      point = strip.localToWorld(new THREE.Vector3(min.x+(max.x-min.x)*(index+.5)/controls.length,0,0));
    }
    if (action === 'restore') {
      c.camera.lookAt(point);
      c.camera.updateMatrixWorld(true);
    }
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const pos = point.project(c.camera);
    const canvas = c.renderer.domElement, rect = canvas.getBoundingClientRect();
    const x = rect.left + (pos.x+1)*rect.width/2, y = rect.top + (1-pos.y)*rect.height/2;
    if (document.elementFromPoint(x,y) !== canvas) throw Error(`Workshop target ${kind}/${action} obstructed at ${x}, ${y}`);
    return {x,y,id:panel.item.id};
  },kind,action);
  const drag = async ({x,y},dx,dy) => {
    await browser.send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y});
    await browser.send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',buttons:1,clickCount:1});
    await browser.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:x+dx,y:y+dy,buttons:1,button:'left'});
    await browser.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:x+dx,y:y+dy,button:'left',clickCount:1});
  };
  const clickBar = async (kind,action) => {
    const {x,y} = await aimAt(kind,action);
    await browser.send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y});
    await browser.send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',buttons:1,clickCount:1});
    await browser.send('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',clickCount:1});
  };
  const panelState = id => browser.call(id => {
    const entry = smartTwinViewer.context.workshop.view.nodes.get(id);
    const layer = document.querySelector('.studio-station-browser-layer');
    return {mode:entry.bar.mode,visible:entry.resizeMarks.parent.visible,web:layer?.style.display ?? null};
  },id);
  for (const kind of ['board','browser']) {
    const move = await aimAt(kind,'move');
    const {id} = move;
    await browser.screenshot('workshop-'+kind+'-toolbar');
    await drag(move,36,16);
    assert.notDeepEqual((await layout())[id].position,initial[id].position,kind+' should move from its header bar.');
    await drag(await aimAt(kind,'resize'),24,-18);
    assert((await layout())[id].scale > initial[id].scale,kind+' should resize from its screen corner.');
    const adjusted = (await layout())[id];
    if (kind === 'browser') {
      await browser.call(id => {
        const workshop = smartTwinViewer.context.workshop;
        workshop.openBrowser(workshop.view.nodes.get(id).item);
      },id);
      await browser.until(async () => (await panelState(id)).web === '', 'The desktop monitor did not open.');
    }
    await clickBar(kind,'minimize');
    await browser.until(async () => {
      const state = await panelState(id);
      return state.mode === 'minimized' && !state.visible && (kind !== 'browser' || state.web === 'none');
    },kind+' content remained visible after minimizing.');
    await clickBar(kind,'restore');
    await browser.until(async () => {
      const state = await panelState(id);
      return state.mode === 'open' && state.visible && (kind !== 'browser' || state.web === '');
    },kind+' did not restore from its compact bar.');
    await clickBar(kind,'close');
    await browser.until(async () => {
      const state = await panelState(id);
      return state.mode === 'closed' && !state.visible && state.web === null;
    },kind+' content remained visible after closing.');
    await clickBar(kind,'restore');
    assert.equal((await panelState(id)).mode,'open');
    assert.deepEqual((await layout())[id],adjusted);
  }

  const edited = await layout();
  const show = async () => {
    const { x, y } = await browser.call(() => {
      const button = document.querySelector('.st-app-header [data-st-action="save"]');
      const rooms = document.querySelector('.st-app-header [data-st-action="rooms"]');
      const rect = button.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      if (button.textContent.trim() !== 'Guardar' || rect.height < 44 || rect.left < 0 ||
          rect.right > rooms.getBoundingClientRect().left || !button.contains(document.elementFromPoint(x, y))) {
        throw Error('The labelled Save action must be visible and clickable before Rooms.');
      }
      return { x, y };
    });
    await browser.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
    await browser.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    await browser.until(() => browser.evaluate('!!document.querySelector(".st-scene-saves[open] form button:enabled")'),
      'The saved scenes manager did not open.');
  };
  const click = (action,rowName = '',value) => browser.call((action,rowName,value) => {
    const dialog = document.querySelector('.st-scene-saves[open]');
    const root = rowName ? [...dialog.querySelectorAll('li')].find(li => li.querySelector('strong')?.textContent === rowName) : dialog;
    if (value !== undefined && value !== null) root.querySelector('input').value = value;
    const button = [...root.querySelectorAll('button')].find(b => b.textContent === action);
    if (!button || button.disabled) throw Error('Unavailable save action: '+action);
    button.click();
  },action,rowName,value ?? null);
  const contains = (name,present = true) => browser.until(() => browser.call((name,present) => {
    const dialog = document.querySelector('.st-scene-saves[open]');
    return !!dialog && !dialog.querySelector('form button:disabled') &&
      [...dialog.querySelectorAll('li strong')].some(node => node.textContent === name) === present;
  },name,present),'Unexpected save list for '+name);
  const openSave = async name => {
    await click('Abrir',name);
    await browser.until(() => browser.evaluate('!document.querySelector(".st-scene-saves[open]")'),'Scene did not reopen.');
  };
  await show();
  await click('Guardar progreso','','Taller');
  await contains('Taller');
  await click('Renombrar','Taller');
  await click('Guardar nombre','Taller','Taller editado');
  await contains('Taller editado');
  await click('Duplicar','Taller editado');
  await contains('Taller editado (copia)');
  await click('Eliminar','Taller editado (copia)');
  await click('Cancelar','Taller editado (copia)');
  await contains('Taller editado (copia)');
  await click('Eliminar','Taller editado (copia)');
  await click('Confirmar eliminación','Taller editado (copia)');
  await contains('Taller editado (copia)',false);
  await click('Nueva desde la original','','Taller inicial');
  await contains('Taller inicial');
  await openSave('Taller inicial');
  assert.deepEqual(await layout(),initial,'The original should contain the initial workshop layout.');
  await browser.evaluate('document.querySelector("[data-warehouse-action=tablet]").click()');
  await browser.until(() => browser.evaluate('!!document.querySelector(".st-warehouse-tablet:not([hidden])")'),
    'The warehouse tablet must be open while testing Save.');
  await browser.send('Emulation.setDeviceMetricsOverride',{width:360,height:780,deviceScaleFactor:1,mobile:false});
  await browser.until(() => browser.evaluate('window.innerWidth === 360'), 'The compact viewport was not applied.');
  await show();
  await openSave('Taller editado');
  assert.deepEqual(await layout(),edited,'Opening a snapshot should restore both workshop panels.');
}

async function run() {
  const fixture = await startFixture(randomBytes(20).toString('hex'),{voice:{enabled:false,key:''},roomMedia:{}});
  fixture.renderBackend = 'd3d11';
  fixture.chromeArgs = ['--mute-audio'];
  const report = {exceptions:[],consoleErrors:[],failedRequests:[],responses:[],screenshots:[]};
  try {
    await withBrowser(fixture,report,async browser => {
      await browser.send('Page.navigate',{url:fixture.origin+'/'});
      await browser.until(() => browser.evaluate('!!window.smartTwinGallery'),'Public gallery unavailable.');
      await browser.evaluate('document.querySelector("#explore-demo").click()');
      await browser.until(() => browser.evaluate('!!window.smartTwinViewer?.context.demo?.monitors?.entries.size'),'Public monitor unavailable.',90000);
      await exercisePanel(browser);
      const ids = await browser.call(() => smartTwinViewer.context.demo.monitors.progress.saves.map(row => row.id));
      await browser.evaluate('window.__stationTestBeforeReload = true');
      await browser.send('Page.reload',{ignoreCache:true});
      await browser.until(() => browser.evaluate('!window.__stationTestBeforeReload && !!document.querySelector("#gallery:not([hidden]) button.scene-open")'),
        'The demo gallery did not return after reloading.',15000);
      await browser.evaluate('document.querySelector("#gallery button.scene-open").click()');
      await browser.until(() => browser.evaluate('!!window.smartTwinViewer?.context.demo?.monitors?.entries.size'),
        'The demo did not reopen from the gallery.',90000);
      const stored = await browser.call(async () => {
        const progress = smartTwinViewer.context.demo.monitors.progress;
        await progress.run('status');
        return progress.saves.map(row => row.id);
      });
      assert.deepEqual(stored,ids,'Both saved scenes must survive a reload.');
      await exerciseWorkshopAndSaves(browser);
    });
    assert.deepEqual(report.exceptions,[]);
    assert.deepEqual(report.consoleErrors,[]);
    console.log('Station, whiteboard and web monitor gestures and the saved scenes manager passed.');
  } finally {
    await fixture.close();
  }
}
if (require.main === module) run().catch(error => {console.error(error);process.exitCode=1;});
