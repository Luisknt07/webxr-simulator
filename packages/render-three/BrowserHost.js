import * as THREE from 'three';
import AdaptiveGraphics from './src/AdaptiveGraphics.js';
import {VRButton} from './src/VRButton.js';
import BrowserInput from './BrowserInput.js';

/** Browser/Three adapter, independent of sectors and authoring. The application
 * supplies one before/after pair. This object owns the only animation loop,
 * primary render, XR session transition, viewport and input lifecycle. */
export function createBrowserHost(options = {}) {
  const container = options.container;
  if (!container || !container.appendChild) throw new Error('A browser host needs a canvas container.');
  const renderer = new THREE.WebGLRenderer({antialias: true, alpha: false});
  renderer.domElement.tabIndex = 0; renderer.domElement.setAttribute('aria-label', options.label || 'Escena 3D interactiva');
  renderer.outputEncoding = THREE.sRGBEncoding; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = options.shadows === true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.xr.enabled = true;
  container.appendChild(renderer.domElement);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(options.fov || 55, 1, .08, options.far || 100), cameraRig = new THREE.Group();
  cameraRig.name = 'XR visitor rig'; cameraRig.add(camera); scene.add(cameraRig);
  const ctx = {scene, camera, cameraRig, renderer, vrMode: false, goto: null, performanceRenderTargets: new Set(), notify: options.notify || (() => {})};
  const graphics = new AdaptiveGraphics(renderer, {storage: null}); ctx.graphics = graphics;
  const input = new BrowserInput(ctx, renderer.domElement, options.input || {}); ctx.input = input;
  let inputWasBlocked = false;
  const listeners = [], cleanup = []; let disposed = false, started = false, lost = false, lastTime = null, frames = 0, primaryRenders = 0, workMs = 0, callbacks = {}, desktop = null, xrButton = null;
  let frameError = null, lastFrameError = null, frameErrors = 0, frameAttempts = 0, failedFrames = 0, skippedSimulationFrames = 0, notificationErrors = 0;
  let contextLosses=0, contextResources=null;
  const listen = (target, name, handler, settings) => {target.addEventListener(name, handler, settings); listeners.push(() => target.removeEventListener(name, handler, settings));};
  const resize = () => {
    if (disposed || ctx.vrMode || renderer.xr.isPresenting) return;
    const width = container.clientWidth || window.innerWidth, height = container.clientHeight || window.innerHeight;
    camera.aspect = width / height; camera.updateProjectionMatrix();
    graphics.setViewport(width, height, window.devicePixelRatio || 1); renderer.setSize(width, height, false);
  };
  listen(window, 'resize', resize); resize();
  function loseContext(event){
    if(event&&event.preventDefault)event.preventDefault();if(lost||disposed)return;
    lost=true;contextLosses++;lastTime=null;
    try{input.reset();}catch(_){notificationErrors++;}
    // Retire r112's listeners while they still refer to the old GPU handles.
    // CPU geometry, image data and authored state remain available for upload.
    const resources={geometries:new Set(),materials:new Set(),textures:new Set()};
    scene.traverse(node=>{
      if(node.geometry)resources.geometries.add(node.geometry);
      if(node.skeleton&&node.skeleton.boneTexture)resources.textures.add(node.skeleton.boneTexture);
      for(const material of Array.isArray(node.material)?node.material:node.material?[node.material]:[]){resources.materials.add(material);for(const key of Object.keys(material))if(material[key]&&material[key].isTexture)resources.textures.add(material[key]);}
    });
    const retire=value=>{try{value.dispose();}catch(_){notificationErrors++;}};
    resources.geometries.forEach(retire);resources.materials.forEach(retire);
    resources.textures.forEach(value=>{if(!ctx.performanceRenderTargets.has(value)&&!value.isRenderTargetTexture){retire(value);value.needsUpdate=true;}});
    contextResources={geometries:resources.geometries.size,materials:resources.materials.size,textures:resources.textures.size};
    if(graphics.contextLost)graphics.contextLost();
    if(graphics.changeTier)graphics.changeTier(0,'context-loss-recovery');
    // A lost XRWebGLLayer framebuffer belongs to the old context. End that
    // session so a fresh user entry creates a valid layer after restoration.
    const session=renderer.xr.getSession();if(session&&session.end)try{const ended=session.end();if(ended&&ended.catch)ended.catch(()=>{});}catch(_){}
    try{if(options.onContextLost)options.onContextLost();}catch(_){notificationErrors++;}
  }
  listen(renderer.domElement, 'webglcontextlost', loseContext);
  listen(renderer.domElement, 'webglcontextrestored', () => {
    if(disposed)return;lost=false;lastTime=null;workMs=0;
    if(renderer.setFramebuffer)renderer.setFramebuffer(null);if(renderer.setRenderTarget)renderer.setRenderTarget(null);
    if(graphics.contextRestored)graphics.contextRestored();
    try{if(options.onContextRestored)options.onContextRestored();}catch(_){notificationErrors++;}
  });
  function containFrameError(error, phase, time) {
    let message = 'Unknown frame error', stack = '';
    try {message = String(error && error.message || error).slice(0, 1000); stack = String(error && error.stack || '').slice(0, 5000);} catch (_) { /* Even diagnostic coercion must not escape the native RAF callback. */ }
    // Presentation stages can be retried without replaying a partially run
    // material-flow step. Hold simulation until that same stage succeeds.
    const recoverable=options.recoverPresentationErrors===true&&['graphics','render','after'].includes(phase);
    const detail = Object.freeze({phase, message, stack, time, frameAttempt: frameAttempts, simulationBlocked: !recoverable, recoverable});
    lastFrameError = detail; frameErrors++;
    if (frameError && (!frameError.recoverable || recoverable)) return;
    frameError = detail;
    // Reset a held input once, while still allowing subsequent input/render
    // frames. The app must explicitly repair/restart before clearing the latch.
    try {input.reset();} catch (_) {notificationErrors++;}
    try {
      if (options.onFrameError) options.onFrameError(Object.freeze({...detail, error}));
      else ctx.notify('La simulación se ha detenido por un error de ' + phase + ': ' + message);
    } catch (_) {notificationErrors++;}
  }
  function frame(time, xrFrame) {
    if (disposed) return;
    frameAttempts++;
    const now = Number.isFinite(time) ? time : performance.now(), delta = lastTime === null ? 0 : Math.max(0, Math.min(.1, (now - lastTime) / 1000)); lastTime = now;
    const gl=renderer.getContext&&renderer.getContext();
    if(gl&&gl.isContextLost&&gl.isContextLost())loseContext();
    if(lost)return;
    let failed = false;
    const attempt = (phase, action) => {try {action(); if(frameError&&frameError.recoverable&&frameError.phase===phase){const recovered=frameError;frameError=null;lastTime=null;if(options.onFrameRecovered)try{options.onFrameRecovered(recovered);}catch(_){notificationErrors++;}}return true;} catch (error) {failed = true; containFrameError(error, phase, now); return false;}};
    const session = ctx.vrMode ? renderer.xr.getSession() : null;
    let hidden = ctx.vrMode ? session?.visibilityState === 'hidden' : document.hidden;
    if (!hidden && !ctx.vrMode && callbacks.suspended) attempt('suspended', () => {hidden = !!callbacks.suspended();});
    attempt('graphics', () => graphics.tick(delta, {hidden, xr: ctx.vrMode, session, camera, workMs}));
    if (disposed || lost || hidden) {if (hidden) lastTime = null; if (failed) failedFrames++; return;}
    const start = performance.now(), collision = ctx.collisionWorld;
    if (collision && collision.beginFrame) attempt('collision.begin', () => collision.beginFrame());
    try {
      if (!disposed) attempt('input', () => {
        const blocked = !!options.inputBlocked?.();
        if (blocked && !inputWasBlocked) input.reset();
        inputWasBlocked = blocked;
        if (!blocked) input.step(delta, xrFrame);
      });
      if (!disposed && callbacks.before) {
        if (frameError) skippedSimulationFrames++;
        else attempt('before', () => callbacks.before({delta, frame: xrFrame, ctx}));
      }
      // A failed matrix update may represent invalid physical transforms. Do
      // not render those stale matrices; retry the update on the next RAF.
      let active=scene;
      if (!disposed && attempt('matrices', () => {
        active=callbacks.renderScene?.()||scene;
        active.updateMatrixWorld(true);
      })) {
        // Three r112 otherwise repeats the entire hierarchy walk immediately
        // after the checked update. Auxiliary renders keep their own policy.
        const autoUpdate = active.autoUpdate;
        try {
          active.autoUpdate = false;
          if (attempt('render', () => renderer.render(active, camera))) {primaryRenders++; frames++;}
        } finally {active.autoUpdate = autoUpdate;}
      }
      // UI and post-render cleanup continue even if a prior phase failed.
      if (!disposed && callbacks.after) attempt('after', () => callbacks.after({delta, frame: xrFrame, ctx}));
    } finally {
      if (collision && collision.endFrame) attempt('collision.end', () => collision.endFrame());
      workMs = performance.now() - start; if (failed) failedFrames++;
    }
  }
  const api = {
    context: ctx,
    setFrameHandler(value = {}) {if (disposed) throw new Error('Browser host is disposed.'); callbacks = value;},
    start() {if (disposed) throw new Error('Browser host is disposed.'); if (!started) {started = true; lastTime = null; renderer.setAnimationLoop(frame);} return api;},
    onDispose(callback) {if (disposed) throw new Error('Browser host is disposed.'); cleanup.push(callback);},
    stats() {return {frames, primaryRenders, contextLost: lost, contextLosses, contextResources, started, disposed, renderWorkMs: workMs, frameAttempts, failedFrames, frameErrors, skippedSimulationFrames, notificationErrors, frameError, lastFrameError};},
    clearFrameError() {if (disposed) throw new Error('Browser host is disposed.'); const prior = frameError; frameError = null; lastTime = null; return prior;},
    mountXR(target, settings = {}) {
      if (disposed) throw new Error('Browser host is disposed.');
      if (xrButton || !target) return xrButton;
      xrButton = VRButton.createButton(renderer, (event, details) => {
        const active = event === 'sessionStarted';
        if (disposed) {
          // An outstanding permission request can settle after navigation.
          // Retire its session; never resurrect disposed input or app hooks.
          const session = renderer.xr.getSession();
          if (active && session) try {const end = session.end(); if (end && end.catch) end.catch(() => {});} catch (_) { /* Session already ended. */ }
          return;
        }
        if (settings.beforeChange) settings.beforeChange(active, details);
        if (active) {
          desktop = {position: camera.position.clone(), quaternion: camera.quaternion.clone(), rig: cameraRig.position.clone(), rotation: cameraRig.quaternion.clone()};
          ctx.vrMode = true; ctx.xrReferenceSpaceType = details && details.referenceSpaceType || 'local-floor';
          const spawn = settings.spawn || [0, 0, 0]; cameraRig.position.fromArray(spawn); if (ctx.xrReferenceSpaceType === 'local') cameraRig.position.y += 1.65;
          cameraRig.quaternion.set(0, 0, 0, 1); cameraRig.updateWorldMatrix(true, true);
        } else {
          ctx.vrMode = false;
          if (desktop) {camera.position.copy(desktop.position); camera.quaternion.copy(desktop.quaternion); cameraRig.position.copy(desktop.rig); cameraRig.quaternion.copy(desktop.rotation); desktop = null;}
          // r112 clears isPresenting after the session's end handlers.
          Promise.resolve().then(resize);
        }
        input.xrChanged(active); lastTime = null; if (settings.afterChange) settings.afterChange(active, details);
      }, () => !disposed && !lost && (!settings.canStart || settings.canStart()) || 'Espera a que termine la carga.', {...settings.buttonOptions, preferredFrameRate: settings.preferredFrameRate || 72,
        onUnavailable: settings.onUnavailable ? details => {if(!disposed)settings.onUnavailable(details,xrButton);} : undefined});
      xrButton.removeAttribute('style'); xrButton.className = settings.className || 'xr-browser-button'; target.appendChild(xrButton); return xrButton;
    },
    async dispose() {
      if (disposed) return; disposed = true; renderer.setAnimationLoop(null); listeners.splice(0).forEach(off => off());
      const errors = [];
      const session = renderer.xr.getSession(); if (session) try {await session.end();} catch (_) { /* The device may already have ended it. */ }
      for (let index = cleanup.length - 1; index >= 0; index--) try {await cleanup[index]();} catch (error) {errors.push(error);}
      cleanup.length = 0;
      try {input.dispose();} catch (error) {errors.push(error);}
      graphics.dispose(); renderer.dispose(); renderer.domElement.remove(); if (xrButton) xrButton.remove();
      if (errors.length) throw new AggregateError(errors, 'Browser host cleanup failed.');
    }
  };
  listen(window, 'pagehide', event => {if (!event.persisted) api.dispose().catch(error => {if (options.onError) options.onError(error);});});
  return Object.freeze(api);
}
