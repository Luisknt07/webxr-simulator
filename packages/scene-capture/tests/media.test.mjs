import test from 'node:test';
import assert from 'node:assert/strict';
import CaptureAudio, {roomInputs} from '../CaptureAudio.js';
import {seekableMP4} from '../SeekableMP4.js';

const native = () => ({readyState:'live',enabled:true,stop(){this.readyState='ended';}});
const participant = () => ({mediaStreamTrack:native()});
function room() {
    const mine=participant(), other=participant();
    const media={status:'connected',studio:{client:{user:{id:'me'}}},
        member:()=>true,isMuted:()=>false,
        audio:new Map([['other',{volume:.4,track:other}]]),
        connection:{localParticipant:{getTrackPublication:()=>({track:mine})}}};
    return {media,mine:mine.mediaStreamTrack,other:other.mediaStreamTrack};
}
test('only active participants contribute, with proximity, moderator and local mute applied',()=>{
    const {media,mine,other}=room();
    assert.equal(roomInputs(media,false,false).size,0);
    assert.equal(roomInputs(media,true,false).get(other),.4);
    assert.equal(roomInputs(media,true,true).get(mine),1);
    media.muted=true;
    assert.deepEqual([...roomInputs(media,true,true).keys()],[other]);
    media.deafened=true;
    assert.equal(roomInputs(media,true,true).size,0);
    media.deafened=media.muted=false;
    media.isMuted=id=>id==='other';
    assert.deepEqual([...roomInputs(media,true,true).keys()],[mine]);
    mine.enabled=false;
    assert.equal(roomInputs(media,true,true).size,0);
});

const node=()=>({connect(){},disconnect(){}});
class Context {
    state='running';
    async resume(){}
    async close(){}
    createAnalyser(){return node();}
    createMediaStreamDestination(){return {stream:{getAudioTracks:()=>[native()]}};}
    createMediaStreamSource(){return node();}
    createGain(){return {...node(),gain:{value:1}};}
}
const win={AudioContext:Context,MediaStream:class{}};
test('tab plus room has one remote playback path and never opens or stops the call microphone',async()=>{
    const {media,mine,other}=room();
    const audio=new CaptureAudio(win,{inRoom:true,voices:true,microphone:true,tabSound:true},()=>media);
    const tab=native();
    await audio.open({audioTrack:tab});
    assert.deepEqual([...audio.inputs.keys()],[mine,tab]);
    media.muted=true; audio.update(); assert.deepEqual([...audio.inputs.keys()],[tab]);
    audio.close();
    assert.equal(audio.track.readyState,'ended');
    for(const t of [mine,other,tab]) assert.equal(t.readyState,'live');
});
test('room participants can join and leave without replacing the encoder track',async()=>{
    const {media,other}=room();
    const audio=new CaptureAudio(win,{inRoom:true,voices:true},()=>media);
    await audio.open();
    const track=audio.track;
    assert(audio.inputs.has(other));
    media.audio.clear();audio.update();assert.equal(audio.inputs.size,0);
    media.audio.set('new',{volume:.6,track:participant()});audio.update();
    assert.equal(audio.inputs.size,1);assert.equal(audio.track,track);
    audio.close();
});
test('late microphone permission after cancellation releases the owned track',async()=>{
    const mic=native();
    let resolve;
    const request=new Promise(done=>{resolve=done;});
    const audio=new CaptureAudio({...win,navigator:{mediaDevices:{getUserMedia:()=>request}}},{microphone:true});
    const pending=audio.open();
    await new Promise(done=>setImmediate(done));
    audio.close();resolve({getTracks:()=>[mic]});
    await pending;assert.equal(mic.readyState,'ended');
});

const u32=(...values)=>{const b=Buffer.alloc(4*values.length);values.forEach((v,i)=>b.writeUInt32BE(v,i*4));return b;};
const atom=(type,...parts)=>{const b=Buffer.concat(parts);return Buffer.concat([u32(8+b.length),Buffer.from(type),b]);};
test('fragmented recording is indexed for seeking without altering the payload',async()=>{
    const ftyp=atom('ftyp',Buffer.from('isom'));
    const track=atom('trak',atom('tkhd',u32(0,0,0,1,0,0)),atom('mdia',atom('mdhd',u32(0,0,0,1000,0)),atom('hdlr',u32(0,0),Buffer.from('vide')),atom('minf',atom('stbl',atom('stsd',u32(0,1))))));
    const moov=atom('moov',atom('mvhd',u32(0,0,0,1000,0)),track,atom('mvex',atom('trex',u32(0,1,1,0,0,0))));
    const part=offset=>atom('moof',atom('traf',atom('tfhd',u32(0x20020,1,65536)),atom('tfdt',u32(0,0)),atom('trun',u32(0x305,2,offset,0,400,3,600,4))));
    const source=new Blob([ftyp,moov,part(part(0).length+8),atom('mdat',Buffer.from('abcdefg'))],{type:'video/mp4'});
    const result=await seekableMP4(source), data=Buffer.from(await result.arrayBuffer());
    assert.equal(data.indexOf('moof'),-1);
    assert.equal(data.readUInt32BE(data.indexOf('mvhd')+20),1000);
    assert.equal(data.readUInt32BE(data.indexOf('stss')+8),1);
    const offset=data.readUInt32BE(data.indexOf('stco')+12);
    assert.equal(data.toString('ascii',offset,offset+7),'abcdefg');
    assert.equal(await seekableMP4(result),result);
    await assert.rejects(seekableMP4(source.slice(0,-1)));
});
