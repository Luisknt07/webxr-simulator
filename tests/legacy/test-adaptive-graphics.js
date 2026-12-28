const __layout = require("../../tooling/layout.cjs");
'use strict';
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const quality = require('../../packages/render-three/schema/graphics-quality');
const source = fs.readFileSync(__layout.map(path.join(__layout.oldDir("scripts/test-adaptive-graphics.js"), '../src/lib/AdaptiveGraphics.js')), 'utf8').replace(/^import .*;\r?\n/gm, '').replace('export default class AdaptiveGraphics', 'return class AdaptiveGraphics');
const Adaptive = new Function('quality', source)(quality);
function setup(options = {}) {
  const calls = [], listeners = new Map(), storage = new Map(), renderer = {ratio: 2, getPixelRatio() { return this.ratio; }, setPixelRatio(value) { this.ratio = value; calls.push(value); },
    domElement: {clientWidth: 1600, clientHeight: 1000, addEventListener: (name, callback) => listeners.set(name, callback), removeEventListener: name => listeners.delete(name)},
    xr: {isPresenting: false, setFramebufferScaleFactor() { throw new Error('r112 XR framebuffer stub must never be called.'); }, setFoveation() { throw new Error('Use the real session layer, never an absent manager API.'); }}};
  const controller = new Adaptive(renderer, Object.assign({window: {devicePixelRatio: 2, document: {hidden: false}}, navigator: {deviceMemory: 8, hardwareConcurrency: 8}, storage: {getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value)}}, options));
  return {controller, renderer, calls, listeners, storage};
}
{
  const limits = {maxWidth:7680,maxPixels:33177600};
  for (const [hints,gpu,edge] of [[{},8192,7680],[{mobile:true},8192,3840],[{deviceMemory:2},8192,1920],[{},2048,2048]]) {
    const {controller,renderer}=setup({hints});
    renderer.getSize=target=>target.set(1280,720);
    renderer.getContext=()=>({MAX_VIEWPORT_DIMS:3,getParameter:key=>key===3?[gpu,gpu]:gpu});
    controller.setViewport(1280,720,1);
    const before=renderer.ratio;
    assert.equal(controller.photoSize(limits).width,edge);
    const ticket=controller.requestPhotoFrame(limits);
    assert(ticket); assert.equal(controller.requestPhotoFrame(limits),null);
    assert.equal(renderer.ratio,before);
    controller.tick(.016);
    assert.equal(Math.floor(1280*renderer.ratio),edge);
    assert.equal(Math.floor(720*renderer.ratio),edge*9/16);
    ticket.release(); controller.tick(.016);
    assert.equal(renderer.ratio,before);
    renderer.xr.isPresenting=true;
    assert.equal(controller.requestPhotoFrame(limits),null);
    controller.dispose();
  }
}

function feed(controller, seconds, dt = 1 / 60, frame) { for (let elapsed = 0; elapsed < seconds; elapsed += dt) controller.tick(dt, frame); }

{
  for (const options of [{}, {mode:'ultra'}, {mode:'balanced'}, {hints:{coarse:true}}, {hints:{deviceMemory:2}}]) {
    const {controller,renderer}=setup(options);
    controller.setViewport(1920,1080,2);
    const before=renderer.ratio;
    controller.setVideoCapture(true);
    assert.equal(renderer.ratio, options.mode==='balanced'||options.hints ? before : 2);
    controller.setVideoCapture(true,'hd');
    assert.equal(renderer.ratio, options.mode==='balanced'||options.hints ? before : 1);
    controller.setVideoCapture(false);
    assert.equal(renderer.ratio,before);
    controller.dispose();
  }
}
assert.equal(quality.initialTier({coarse: true}), 0); assert.equal(quality.initialTier({deviceMemory: 8, hardwareConcurrency: 8}), 1);
assert.equal(quality.ceilingFor('auto', {deviceMemory: 2}), 1);
for (const tier of quality.TIERS) {
  const low = quality.limitsFor(tier, {coarse: true, deviceMemory: 2});
  assert(low.maxPixels <= 800000 && low.shadowMapSize <= 512 && low.xrShadowMapSize <= 1024 && low.pointLights <= 2);
}
assert.equal(quality.targetFrameRate(true, {frameRate: 90}), 90); assert.equal(quality.targetFrameRate(true, null), 72);
assert.throws(() => quality.limitsFor('not-a-tier')); assert.throws(() => quality.ceilingFor('unsafe'));

const f = setup({mode: 'high'}), c = f.controller;
assert.equal(c.getStats().effectiveProfile, 'high'); assert(f.renderer.ratio <= 2 && 1600 * 1000 * f.renderer.ratio * f.renderer.ratio <= 4000000.01);
c.setViewport(3840, 2160, 3); assert(3840 * 2160 * f.renderer.ratio * f.renderer.ratio <= 4000000.01);
feed(c, 15, .2, {loading: true}); assert.equal(c.getStats().effectiveProfile, 'high'); assert.equal(c.getStats().frameMs, null);
feed(c, 4); c.tick(2); feed(c, 1); assert.equal(c.getStats().effectiveProfile, 'high', 'An isolated post-loading spike does not lower quality.');
feed(c, 12, 1 / 30); assert.equal(c.getStats().effectiveProfile, 'economy'); assert.equal(c.getMode(), 'high', 'Pressure lowers the effective tier below the selected ceiling without rewriting the preference.');
feed(c, 36); assert.equal(c.getStats().effectiveProfile, 'balanced', 'Quality recovers slowly after sustained healthy frame pacing.');
feed(c, 40); assert.equal(c.getStats().effectiveProfile, 'high'); feed(c, 45); assert.equal(c.getStats().effectiveProfile, 'high', 'Healthy trials never exceed the selected high ceiling.');
c.setMode('economy'); feed(c, 90); assert.equal(c.getStats().effectiveProfile, 'economy'); assert.equal(f.storage.get('hello-webxr.graphics-mode.v1'), 'economy');

const xr = setup({mode: 'high'}), layer = {fixedFoveation: .25}, session = {frameRate: 90, renderState: {baseLayer: layer}}, beforeXR = xr.calls.length;
xr.controller.tick(1 / 90, {xr: true, session}); assert.equal(xr.controller.getStats().targetFPS, 90); assert.equal(layer.fixedFoveation, .2);
xr.controller.setViewport(3000, 2000, 3); xr.controller.setMode('economy'); feed(xr.controller, 5, 1 / 90, {xr: true, session});
assert.equal(xr.calls.length, beforeXR, 'Changing mode or viewport never changes the desktop pixel ratio while XR owns presentation.'); assert.equal(layer.fixedFoveation, .65);
xr.controller.tick(1 / 60, {xr: false}); assert.equal(layer.fixedFoveation, .25, 'Ending XR restores the actual session layer preference.'); assert(xr.calls.length > beforeXR);
const readOnly = {}; Object.defineProperty(readOnly, 'fixedFoveation', {get: () => .25});
xr.controller.tick(1 / 90, {xr: true, session: {frameRate: 90, renderState: {baseLayer: readOnly}}}); assert.equal(xr.controller.getStats().foveationSupported, false);
xr.controller.tick(1 / 90, {xr: true, session: {frameRate: 90, renderState: {baseLayer: {fixedFoveation: null}}}}); assert.equal(xr.controller.getStats().foveationSupported, false);
xr.controller.tick(1 / 60, {xr: false}); xr.controller.dispose(); assert.equal(xr.renderer.ratio, 2); assert.equal(xr.listeners.size, 0);

let notified = 0; const unsubscribe = c.subscribe(() => notified++); assert.equal(notified, 1);
f.listeners.get('webglcontextlost')({preventDefault() {}}); const lostCount = f.calls.length; c.setViewport(800, 600, 1); feed(c, 5); assert.equal(f.calls.length, lostCount); assert.equal(c.getStats().status, 'context-lost');
f.listeners.get('webglcontextrestored')(); assert.equal(c.getStats().status, 'warming-up'); assert(f.calls.length > lostCount); unsubscribe(); c.dispose(); assert.equal(f.renderer.ratio, 2);
const restored = setup({storage: {getItem: () => 'ultra', setItem() {}}}); assert.equal(restored.controller.getMode(), 'ultra'); restored.controller.dispose();
console.log('Adaptive graphics: pure device/resource ceilings, actual pixel budgets, startup/hidden/loading rejection, sustained pressure and slow recovery, persistent local mode, XR refresh/foveation feature detection without manager stubs or pixel-ratio changes, context recovery and exact renderer restoration passed.');
const quest=setup({navigator:{userAgent:'OculusBrowser Quest 3',deviceMemory:8,hardwareConcurrency:8}}), sharpLayer={fixedFoveation:0,antialias:true},sharpSession={frameRate:72,renderState:{baseLayer:sharpLayer}};
const depthCamera={near:.005,far:10000,updates:0,updateProjectionMatrix(){this.updates++;}};
assert.equal(quest.controller.getXRClarity(),'balanced');assert.equal(quest.controller.getStats().tier,'economy');assert.equal(quest.controller.getStats().ceiling,'balanced');quest.controller.setXRClarity('sharp');quest.controller.tick(1/72,{xr:true,session:sharpSession,camera:depthCamera});assert.equal(depthCamera.near,.02);assert.equal(depthCamera.far,10000);
assert(sharpLayer.fixedFoveation<=.25);assert.equal(quest.controller.getStats().antialias,true);
feed(quest.controller,12,1/30,{xr:true,session:sharpSession});assert(sharpLayer.fixedFoveation<=.5,'Sharp mode bounds peripheral detail loss even during pressure.');assert.equal(quest.controller.getStats().effectiveProfile,'economy','Frame-pressure adaptation remains available.');
quest.controller.setXRClarity('balanced');assert(sharpLayer.fixedFoveation>=.65);assert.equal(quest.storage.get('hello-webxr.xr-clarity.v1'),'balanced');
quest.controller.tick(1/60,{xr:false});assert.equal(sharpLayer.fixedFoveation,0);assert.equal(depthCamera.near,.005);assert.equal(depthCamera.updates,2);quest.controller.dispose();
console.log('Quest clarity: balanced startup, explicit sharp preference, bounded foveation with frame-pressure recovery, actual layer antialias diagnostic and exact XR-layer restoration passed.');
for(const navigator of [{userAgent:'Desktop Chrome',deviceMemory:8,hardwareConcurrency:8},{userAgent:'OculusBrowser Quest 3',deviceMemory:8,hardwareConcurrency:8}]){
 const sample=setup({navigator}),camera={near:.05,far:10000,updateProjectionMatrix(){}};sample.controller.tick(1/60,{xr:false,camera});assert.equal(camera.near,.05);
 sample.controller.tick(1/90,{xr:true,camera});assert.equal(camera.near,.02,'Tethered and standalone hands share the same close interaction plane.');assert.equal(camera.far,10000);
 sample.controller.tick(1/60,{xr:false,camera});assert.equal(camera.near,.05,'Desktop depth precision returns after XR.');sample.controller.dispose();
}
