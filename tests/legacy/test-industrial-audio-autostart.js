const __layout = require("../../tooling/layout.cjs");
'use strict';
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), THREE = require('three');
const schema = require('../../modules/logistica-industrial/contracts/behaviors'), {createRequire} = require('node:module');
const test = __layout.map(path.join(__layout.oldDir("scripts/test-industrial-audio-autostart.js"), 'test-industrial-audio.js')), fixture = fs.readFileSync(test, 'utf8');
const {Device} = new Function('require', '__dirname', fixture.slice(0, fixture.indexOf('async function runtime()')) + '\nreturn {Device};')(createRequire(test), __dirname);
const code = fs.readFileSync(__layout.map(path.join(__layout.oldDir("scripts/test-industrial-audio-autostart.js"), '../src/editor/IndustrialAudioSystem.js')), 'utf8').replace(/^import .*;\r?\n/gm, '').replace('export default class IndustrialAudioSystem', 'return class IndustrialAudioSystem');
const Audio = new Function('THREE', 'schema',code)(THREE,schema.machineAudio);
class Events {
  constructor() { this.events = new Map(); }
  addEventListener(type, listener) { if (!this.events.has(type)) this.events.set(type, new Set()); this.events.get(type).add(listener); }
  removeEventListener(type, listener) { if (this.events.has(type)) this.events.get(type).delete(listener); }
  async fire(type, event = {}) { for (const listener of [...this.events.get(type) || []]) await listener(event); }
  count(type) { return (this.events.get(type) || new Set()).size; }
}
async function run() {
  const originalWindow = global.window, originalStorage = global.localStorage;
  let saved = JSON.stringify({muted: true, ambienceMuted:true, volume: .3}); global.localStorage = {getItem: () => saved, setItem: (key, value) => { saved = value; }};
  const dom = new Events(); global.window = {document: dom};
  const make = state => {
    const device = new Device(); device.state = state; const native = device.createGain(), xr = new Events(); xr.isPresenting = false;
    const ctx = {audioListener: {context: device, getInput: () => native}, camera: new THREE.PerspectiveCamera(), renderer: {xr}};
    const document = {studio: {environments: [{roomId: 'hall', ambientPreset: 'warehouse', ambientVolume: .12}]}, getObjects: () => []};
    const audio = new Audio(ctx, document, {events: [], records: new Map(), runSequence: 1}, {}); audio.start('hall'); return {audio, device, ctx, native, xr};
  };
  try {
    const f = make('suspended'); assert.equal(f.audio.muted, false, 'Every new visit enables sound, including an old saved mute preference.'); assert.equal(f.audio.volume, .3);
    assert.equal(f.audio.ambienceMuted, false, 'Legacy browser settings cannot mute a new scenario.');
    assert.equal(f.device.resumes, 0); assert.equal(f.device.nodes.length, 1, 'A locked browser has no audio sources, extra nodes, requests or resume attempts before interaction.');
    await dom.fire('pointerdown', {isTrusted: false}); assert.equal(f.device.resumes, 0);
    await dom.fire('pointerdown', {isTrusted: true, target: {closest: () => ({})}}); assert.equal(f.device.resumes, 0, 'The sound toggle handles its own action once.');
    await dom.fire('pointerdown', {isTrusted: true}); assert(f.audio.activated); assert.equal(f.device.resumes, 1); assert.equal(dom.count('pointerdown'), 0);
    f.audio.sync('hall', .1); assert(f.audio.voices.size > 0, 'The actual ambient waveform starts after an ordinary scene interaction.');
    f.audio.setMuted(true); await dom.fire('keydown', {isTrusted: true}); assert.equal(f.audio.voices.size, 0); assert(f.audio.muted, 'Later gestures respect an intentional mute during this visit.');
    f.audio.dispose(); assert.equal(dom.count('touchend'), 0); assert.equal(f.native.disconnects, 0); assert.equal(f.device.closes, 0); assert.equal(f.device.suspends, 0);
    const locked = make('suspended');
    locked.audio.setMuted(true);
    locked.audio.start('next');
    assert.equal(locked.audio.muted,false);
    assert.equal(locked.device.resumes,0);
    await dom.fire('touchend',{isTrusted:true});
    assert(locked.audio.activated, 'A new room must re-arm audio after muting before the first gesture.');
    locked.audio.dispose();
    const allowed = make('running'); assert(allowed.audio.activated, 'An already permitted browser starts audio as soon as the level starts.'); assert.equal(allowed.device.resumes, 0); allowed.audio.dispose();
    const resumed = make('suspended'); resumed.device.state = 'running'; resumed.audio.sync('hall', .1); assert(resumed.audio.activated, 'A native audio unlock is shared without requiring a second click.'); resumed.audio.dispose();
    const xr = make('suspended'); xr.ctx.vrMode = true; xr.xr.isPresenting = true; await xr.xr.fire('sessionstart'); await Promise.resolve(); assert(xr.audio.activated); xr.audio.dispose(); assert.equal(xr.xr.count('sessionstart'), 0);
    const retry = make('suspended'); let unlock;
    retry.device.resume = () => {
      if (++retry.device.resumes === 1) return new Promise(resolve => { unlock = resolve; });
      retry.device.state = 'running'; unlock(); return Promise.resolve();
    };
    const first = dom.fire('keydown', {isTrusted:true, key:'Shift'});
    retry.audio.sync('hall', .1);
    assert.equal(retry.device.resumes, 1, 'Animation frames must not retry a suspended context.');
    const second = dom.fire('pointerup', {isTrusted:true});
    assert.equal(retry.device.resumes, 2, 'A subsequent gesture must be able to unlock a pending resume.');
    await Promise.all([first, second]); retry.audio.sync('hall', .1);
    assert.equal(retry.audio.voices.size, 1); retry.audio.dispose();
    const museum = make('running');
    museum.ctx.roomAmbience = require('../../modules/turismo/functions/museo/public-assets.cjs').ambience;
    const mixer = museum.audio;
    mixer.buffers.set('ogg/chopin.ogg', museum.device.createBuffer(1, 8000, 8000));
    mixer.start('photogrammetry'); mixer.sync('photogrammetry', .1);
    const piano = mixer.voices.get('loop:ambient:photogrammetry');
    assert.equal(piano.signature, 'ogg/chopin.ogg');
    assert.equal(piano.gain.gain.value, mixer.environment.ambientVolume * mixer.environment.recordingGain);
    mixer.failed.add('ogg/forest.ogg');
    mixer.start('panorama3'); mixer.sync('panorama3', .1);
    assert(piano.disposed);
    const fallback = mixer.voices.get('loop:ambient:panorama3');
    assert.equal(fallback.signature, 'procedural:ventilation:loop');
    assert.equal(fallback.gain.gain.value, mixer.environment.ambientVolume, 'Fallback does not inherit the recording gain.');
    museum.ctx.panoramaTour={active:true,background:{ambientSound:'ogg/forest.ogg',ambientVolume:.2}};
    mixer.sync('panorama3',.1);museum.device.advance(.2);mixer.sync('panorama3',.1);
    assert.equal(mixer.voices.size,0,'A missing panorama recording must not play generated noise.');
    delete museum.ctx.panoramaTour;
    mixer.document.studio.environments = [{roomId:'hall',ambientPreset:'off'}];
    mixer.start('hall'); mixer.sync('hall', .1);
    assert.equal(mixer.voices.size, 0, 'The editor can explicitly silence the room.');
    assert.equal(mixer.hasAmbience,false);
    const layers = {roomId:'hall',ambientPreset:'warehouse',ambientRate:.85,ambientTracks:[
      {ambientSound:'ogg/chopin.ogg',ambientVolume:.15,ambientLoop:false,ambientRate:1.25},{ambientPreset:'factory',ambientVolume:0}]};
    mixer.document.studio.environments = [layers];
    mixer.start('hall'); mixer.sync('hall',.1);
    assert.equal(mixer.voices.size,2,'Muted tracks do not allocate a source.');
    const secondTrack = mixer.voices.get('loop:ambient:hall:1');
    assert.equal(secondTrack.source.loop,false);
    assert.equal(secondTrack.source.playbackRate.value,1.25);
    assert.equal(secondTrack.gain.gain.value,.15*14);
    secondTrack.source.onended(); mixer.sync('hall',.1);
    assert.equal(mixer.voices.size,1,'A one-shot recording does not restart at the next frame.');
    assert.equal(mixer.hasAmbience,true);
    mixer.setVolume(.42);
    mixer.toggleAmbience(); mixer.sync('hall',.1); museum.device.advance(.1); mixer.sync('hall',.1);
    assert.equal(mixer.muted,false); assert.equal(mixer.voices.size,0);
    assert.deepEqual(JSON.parse(saved),{volume:.42});
    const next = make('running');
    next.audio.sync('hall',.1);
    assert.equal(next.audio.ambienceMuted,false);
    assert.equal(next.audio.voices.size,1,'A different scenario with the same room name starts with its own sound.');
    next.audio.dispose();
    mixer.toggleAmbience(); mixer.sync('hall',.1);
    assert.equal(mixer.voices.size,1,'A completed one-shot must not return after toggling ambience.');
    mixer.toggleAmbience(); mixer.setMuted(true); mixer.setVolume(0);
    mixer.start('hall'); mixer.sync('hall',.1);
    assert(mixer.ambienceMuted && mixer.muted && mixer.volume===0, 'Refreshing the current room must keep local adjustments.');
    mixer.start('photogrammetry'); mixer.sync('photogrammetry',.1);
    assert(!mixer.ambienceMuted && !mixer.muted);
    assert.equal(mixer.volume,.42);
    assert.equal(mixer.voices.get('loop:ambient:photogrammetry').signature, 'ogg/chopin.ogg');
    mixer.toggleAmbience();
    mixer.start('hall'); mixer.sync('hall',.1);
    assert.equal(mixer.voices.size,2,'Returning to the hall restores its authored tracks.');
    assert.equal(mixer.voices.get('loop:ambient:hall').source.playbackRate.value,.85);
    mixer.toggleAmbience(); mixer.setMuted(true);
    museum.ctx.editor={projectGeneration:2};
    mixer.start('hall'); mixer.sync('hall',.1);
    assert.equal(mixer.voices.size,2,'Opening another project resets even when the room ID is unchanged.');
    layers.features={ambience:true};
    museum.ctx.sceneFeaturePolicy={ambience:'blocked'};
    mixer.start('hall');mixer.sync('hall',.1);
    assert.equal(mixer.hasAmbience,false);
    mixer.toggleAmbience();
    assert.equal(mixer.ambienceMuted,false);
    assert.equal(mixer.voices.size,0);
    mixer.dispose();
    saved = JSON.stringify({volume:0,muted:true,ambienceMuted:true});
    const legacy = make('running'); legacy.audio.sync('hall',.1);
    assert(legacy.audio.volume>0 && legacy.audio.voices.size===1);
    legacy.audio.dispose();
    const pending = make('suspended'); let finish; pending.device.resume = () => { pending.device.resumes++; return new Promise(resolve => { finish = () => { pending.device.state = 'running'; resolve(); }; }); };
    const operation = pending.audio.activate(); pending.audio.dispose(); finish(); assert.equal(await operation, false); assert.equal(pending.device.nodes.length, 1, 'Disposal while a permission resume is pending cannot re-create a stale audio branch.');
    console.log('Audio autostart: enabled default, trusted first interaction, permitted/native/XR startup, no pre-permission work, mute intent, no double toggle, listener cleanup and pending-resume disposal passed.');
  } finally { global.window = originalWindow; global.localStorage = originalStorage; }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
