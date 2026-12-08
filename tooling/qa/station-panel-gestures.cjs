'use strict';
const assert = require('node:assert/strict');
const {randomBytes} = require('node:crypto');
const {startFixture, withBrowser} = require('./workspace-production.cjs');

// Project a grip on the actual station into the viewport, then exercise it with
// browser mouse events. This includes all the other input handlers in the demo.
async function exercisePanel(browser) {
  await browser.call(() => {
    const {context:c, THREE} = smartTwinViewer;
    const panel = [...c.demo.monitors.entries.values()].find(entry => entry.config.stationView === 'packing');
    if (!panel) throw new Error('Packing station is missing.');
    window.__stationPanel = panel;
    c.input.reset();
    c.desktopFlight = true;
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
  const state = () => browser.call(() => {
    const {context:c, THREE} = smartTwinViewer, {frame,grip} = window.__stationPanel;
    return {p:c.camera.worldToLocal(frame.getWorldPosition(new THREE.Vector3())).toArray(),
      q:frame.quaternion.toArray(), scale:frame.scale.x, grip:grip.gesture?.grip.kind || null};
  });
  const coordinate = (u,v) => browser.call((u,v) => {
    const {context:c, THREE} = smartTwinViewer, plane = window.__stationPanel.plane;
    const canvas = c.renderer.domElement, rect = canvas.getBoundingClientRect();
    if (!plane.geometry.boundingBox) plane.geometry.computeBoundingBox();
    const bounds = plane.geometry.boundingBox;
    const local = new THREE.Vector3(bounds.min.x + (bounds.max.x-bounds.min.x)*u,
      bounds.min.y + (bounds.max.y-bounds.min.y)*v,0);
    const ndc = plane.localToWorld(local).project(c.camera);
    const x = rect.left + (ndc.x+1)*rect.width/2, y = rect.top + (1-ndc.y)*rect.height/2;
    if (document.elementFromPoint(x,y) !== canvas) throw new Error('Projected grip outside the visible canvas: '+x+', '+y);
    return {x,y};
  },u,v);
  const mouse = (type,point,options = {}) => browser.send('Input.dispatchMouseEvent',{type,...point,...options});
  const press = async (u,v,kind) => {
    const point = await coordinate(u,v);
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
  const rotationDifference = (a,b) => 1-Math.abs(a.reduce((sum,n,i) => sum+n*b[i],0));

  let point = await press(.46,.96,'move');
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

  point = await press(.59,.96,'rotate');
  point = await drag(point,50,-28);
  const turned = await state();
  assert.ok(rotationDifference(turned.q,initial.q)>.0001);
  await wheel(point,120);
  await browser.until(async () => rotationDifference((await state()).q,turned.q)>.001,'Wheel did not roll the screen.',6500);
  await release(point);

  point = await press(.966,.047,'resize');
  point = await drag(point,55,32);
  await release(point);
  assert.ok((await state()).scale>initial.scale+.01);

  const center = await browser.call(() => {
    const {context:c, THREE} = smartTwinViewer;
    const {plane,regions} = window.__stationPanel;
    const tab = regions.find(region => region.key === 'stock');
    const bounds = plane.geometry.boundingBox;
    const u = (tab.x + tab.width / 2) / 1024, v = 1 - (tab.y + tab.height / 2) / 576;
    const target = new THREE.Vector3(
      bounds.min.x + (bounds.max.x - bounds.min.x) * u,
      bounds.min.y + (bounds.max.y - bounds.min.y) * v, 0);
    c.camera.lookAt(plane.localToWorld(target));
    c.camera.updateMatrixWorld(true);
    const rect = c.renderer.domElement.getBoundingClientRect();
    return {x:rect.left + rect.width/2, y:rect.top + rect.height/2};
  });
  const clickTab = async () => {
    await mouse('mousePressed',center,{button:'left',buttons:1,clickCount:1});
    await mouse('mouseReleased',center,{button:'left',clickCount:1});
  };
  await mouse('mouseMoved',center);
  await clickTab();
  if (!(await browser.evaluate("__stationPanel.page === 'stock'"))) {
    await browser.until(() => browser.evaluate('!!document.pointerLockElement || smartTwinViewer.context.input.pointerLockUnavailable'),
      'The scene did not capture the mouse.',6500);
    await clickTab();
  }
  await browser.until(() => browser.evaluate("__stationPanel.page === 'stock'"),'The transformed stock tab did not open.',6500);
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
    });
    assert.deepEqual(report.exceptions,[]);
    assert.deepEqual(report.consoleErrors,[]);
    console.log('Packing station: mouse translation, depth, rotation, roll, resize and stock tab passed.');
  } finally {
    await fixture.close();
  }
}
if (require.main === module) run().catch(error => {console.error(error);process.exitCode=1;});
