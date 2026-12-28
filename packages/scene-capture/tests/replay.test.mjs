import test from 'node:test';
import assert from 'node:assert/strict';
import {ReplayTrack, replayFile, readReplay, currentRow} from '../SceneReplay.js';
import {monitorClock} from '../../tools/collaboration/src/MonitorClock.js';

const mp4=new Blob([Uint8Array.of(0,0,0,16),'ftypisom0000','recorded video'],{type:'video/mp4;codecs=avc1'});
const webm=new Blob([Uint8Array.of(0x1a,0x45,0xdf,0xa3),'recorded video'],{type:'video/webm'});
const panel={id:'A23456789_n',seconds:6.5,state:1,rate:1,w:300,h:400,
    transform:'matrix3d(1,0,0,0,0,1,0,0,0,0,1,0,25,50,0,1)',clipPath:'path("M0 0L1 1L2 2Z")'};
const frame={x:0,y:40,width:600,height:800};

test('replay keeps monitor perspective, occlusion, visibility gaps, playback time and recorded bytes',async()=>{
    const replay=new ReplayTrack();
    replay.sample(0,frame,()=>panel);
    replay.sample(90,frame,()=>panel);
    replay.sample(160,frame,()=>null);
    replay.sample(220,frame,()=>({...panel,seconds:65,state:2}));
    assert.equal(replay.rows.length,3);
    const data=mp4;
    const parsed=await readReplay(replayFile({replay,blob:data}));
    assert.equal(parsed.blob.type,'video/mp4');
    assert.equal(await parsed.blob.text(),await data.text());
    const rows=parsed.replay.rows;
    assert.equal(currentRow(rows,-1),undefined);
    assert.deepEqual(currentRow(rows,120)[5].slice(12),[50,140,0,1]);
    assert.equal(currentRow(rows,120)[6],panel.clipPath);
    assert.deepEqual(currentRow(rows,195),[160]);
    assert.equal(currentRow(rows,230)[2],65);
    assert.equal(currentRow(rows,0)[2],6.5);
});

test('standard containers start with the unmodified video, including after upgrading STREC1',async()=>{
    const track=new ReplayTrack();track.sample(0,frame,()=>panel);
    for (const blob of [mp4,webm]) {
        const type=blob.type.split(';')[0];
        const meta=JSON.stringify({type,rows:track.rows,full:false});
        const legacy=new Blob(['STREC1',String(meta.length).padStart(8,'0'),meta,blob]);
        legacy.name='mi-toma.strec';
        const old=await readReplay(legacy);
        assert.equal(old.filename,'mi-toma.'+type.split('/')[1]);
        const file=replayFile(old);
        assert.equal(file.type,type);
        assert.deepEqual(await file.slice(0,blob.size).arrayBuffer(),await blob.arrayBuffer());
        const trailer=new DataView(await file.slice(blob.size).arrayBuffer());
        if (blob===mp4) {
            assert.equal(trailer.getUint32(0),trailer.byteLength);
            assert.equal(trailer.getUint32(4),0x75756964);
        } else {
            assert.equal(trailer.getUint8(0),0xec);
            assert.equal(trailer.getUint32(1)-0x10000000,trailer.byteLength-5);
        }
        const opened=await readReplay(file);
        assert.deepEqual(opened.replay.rows,track.rows);
        assert.equal(opened.blob.size,blob.size);
        assert.equal(replayFile(opened).size,file.size);
        const plain=await readReplay(blob);
        assert(!plain.replay);
        assert.equal(plain.blob.size,blob.size);
        await assert.rejects(readReplay(new Blob([blob,'STREC299999999'])),/válido/);
        const damaged=new Blob([blob,'X',file.slice(blob.size+1)]);
        await assert.rejects(readReplay(damaged),/válido/);
        const swapped=blob===mp4?webm:mp4;
        await assert.rejects(readReplay(new Blob([legacy.slice(0,14+meta.length),swapped])),/válido/);
    }
});

test('replay cannot open arbitrary destinations or imported styles',async()=>{
    const track=new ReplayTrack();
    track.sample(0,frame,()=>panel);
    const blob=webm;
    for (const [i,value] of [[1,'https://example.org'],[5,[0]],[6,'url(https://example.org)'],[4,-1]]) {
        const row=[...track.rows[0]]; row[i]=value;
        await assert.rejects(readReplay(replayFile({blob,replay:{rows:[row]}})),/strec/);
    }
    await assert.rejects(readReplay(new Blob(['STREC199999999'])),/strec/);
    await assert.rejects(readReplay(new Blob(['un vídeo sin cabecera'])),/strec/);
});

test('playback clock accepts only its own iframe and provider, and removes listeners',()=>{
    const frame=new EventTarget(), win=new EventTarget(),commands=[];
    const origin='https://www.youtube-nocookie.com';
    frame.contentWindow={postMessage:(data,host)=>commands.push([JSON.parse(data),host])};
    win.location={origin:'https://example.org'};win.performance={now:()=>2100};
    const clock=monitorClock(frame,origin+'/embed/'+panel.id+'?rel=0',win);
    assert.equal(new URL(clock.src).searchParams.get('origin'),win.location.origin);
    frame.dispatchEvent(new Event('load'));assert.equal(commands[0][1],origin);
    const send=(host,source,currentTime)=>win.dispatchEvent(Object.assign(new Event('message'),{origin:host,source,data:JSON.stringify({event:'infoDelivery',info:{currentTime,playerState:1}})}));
    send('https://example.org',frame.contentWindow,7);send(origin,{},9);
    assert.equal(clock.time(),0);send(origin,frame.contentWindow,11);
    assert.equal(clock.time(),11);clock.dispose();send(origin,frame.contentWindow,12);
    assert.equal(clock.time(),11);
});
