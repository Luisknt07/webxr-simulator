import test from 'node:test';
import assert from 'node:assert/strict';
import {connectAndroidCapture} from '../../apps/public-viewer/AndroidCapture.mjs';

function host(marker = ' SmartTwinCapture/1') {
    const win = new EventTarget();
    const classes = new Set(), messages = [];
    Object.assign(win,{
        top:win, navigator:{userAgent:'Android'+marker}, Event,
        document:{body:{classList:{add:key=>classes.add(key), remove:key=>classes.delete(key)}}},
        setTimeout(fn){win.timeout = fn; return 42;},clearTimeout(){win.timeout = null;}
    });
    const port = {postMessage:s=>messages.push(s),close(){this.closed=true;}};
    const connect=(source=null)=>win.dispatchEvent(Object.assign(new Event('message'),{
        source,data:'smarttwin-camera-v1',ports:[port]
    }));
    connectAndroidCapture(win);
    return {win,messages,classes,port,connect};
}

test('ordinary browsers and child frames cannot supply the camera port',()=>{
    const browser=host('');
    browser.connect();
    assert.equal(browser.win.smartTwinCamera,undefined);
    const {win,connect}=host();
    connect({});
    assert(!win.smartTwinCamera.ready);
    assert.throws(()=>win.smartTwinCamera.prepare(true,'hd'),/disponible/);
});

test('Android can only prepare a preview and restores controls on cancel, timeout and page exit',()=>{
    const {win,connect,messages,classes,port}=host();
    const camera=win.smartTwinCamera;
    connect();
    camera.prepare(true,'uhd');
    assert.deepEqual(messages,['preview-uhd']);
    assert(!camera.ready && classes.has('scene-device-clean'));
    assert.throws(()=>camera.prepare(true,'hd'));
    port.onmessage({data:'preview'});
    assert.equal(win.timeout,null);
    port.onmessage({data:'closed'});
    assert(camera.ready && !classes.size);
    camera.prepare(false,'hd');
    assert(!classes.size);
    assert.deepEqual(messages,['preview-uhd','preview-hd']);
    win.timeout();
    assert(camera.ready);
    camera.prepare(true,'hd');
    win.dispatchEvent(new Event('pagehide'));
    assert(!classes.size && port.closed && !camera.ready);
});
