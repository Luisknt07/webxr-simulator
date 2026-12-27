import test from 'node:test';
import assert from 'node:assert/strict';
import CaptureAudio, {roomInputs} from '../CaptureAudio.js';
import RecordingBuffer from '../RecordingBuffer.js';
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
test('compacting thousands of recording parts keeps their exact order',async()=>{
    const buffer=new RecordingBuffer(Blob), parts=[];
    for (let i=0;i<4097;i++) {
        const value='frame '+i+' ';
        parts.push(value);
        buffer.append(new Blob([value],{type:'video/mp4'}));
    }
    assert(buffer.levels.flat().length<16);
    assert.equal(await buffer.finish(buffer.type).text(),parts.join(''));
});

function movieHeader(){
    const ftyp=atom('ftyp',Buffer.from('isom'));
    const track=atom('trak',atom('tkhd',u32(0,0,0,1,0,0)),atom('mdia',atom('mdhd',u32(0,0,0,1000,0)),atom('hdlr',u32(0,0),Buffer.from('vide')),atom('minf',atom('stbl',atom('stsd',u32(0,1))))));
    const moov=atom('moov',atom('mvhd',u32(0,0,0,1000,0)),track,atom('mvex',atom('trex',u32(0,1,1,0,0,0))));
    return [ftyp,moov];
}
test('fragmented recording is indexed for seeking without altering the payload',async()=>{
    const [ftyp,moov]=movieHeader();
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

test('a long fragmented MP4 keeps its sample table and promotes durations to 64 bits',async()=>{
    const count=60001, ticks=90000;
    const part=offset=>atom('moof',atom('traf',atom('tfhd',u32(0x20038,1,ticks,1,0)),
        atom('tfdt',u32(0x01000000,1,0)),atom('trun',u32(1,count,offset))));
    const source=new Blob([...movieHeader(),part(part(0).length+8),atom('mdat',Buffer.alloc(count))],{type:'video/mp4'});
    const result=await seekableMP4(source), data=Buffer.from(await result.arrayBuffer());
    assert.equal(data.readUInt32BE(data.indexOf('stsz')+12),count);
    const header=data.indexOf('mvhd');
    assert.equal(data[header+4],1);
    assert.equal(data.readBigUInt64BE(header+28),BigInt(count*ticks));
});

test('over 2,048 fragment boxes remain indexed and seekable',async()=>{
    const parts=movieHeader();
    for (let i=0;i<1025;i++) {
        const part=offset=>atom('moof',atom('traf',atom('tfhd',u32(0x20038,1,1000,1,0)),
            atom('tfdt',u32(0,i*1000)),atom('trun',u32(1,1,offset))));
        parts.push(part(part(0).length+8),atom('mdat',Buffer.from([i%256])));
    }
    const source=new Blob([Buffer.concat(parts)],{type:'video/mp4'});
    const data=Buffer.from(await (await seekableMP4(source)).arrayBuffer());
    const table=data.indexOf('stco');
    assert.equal(data.readUInt32BE(table+8),1025);
    assert.equal(data[data.readUInt32BE(table+12+4*1009)],1009%256);
});

test('media crossing 4 GiB uses a 64-bit mdat size and chunk positions',async()=>{
    // Simulate a sparse recording. Only the headers and one real sample
    // are read; omit the unreferenced padding when constructing the test output.
    const [ftyp,moov]=movieHeader(), padding=0xfffffff7;
    const header=Buffer.concat([ftyp,moov,u32(padding+8),Buffer.from('mdat')]);
    const part=offset=>atom('moof',atom('traf',atom('tfhd',u32(0x20038,1,1,1,0)),
        atom('tfdt',u32(0,0)),atom('trun',u32(1,1,offset))));
    const tail=Buffer.concat([part(part(0).length+8),atom('mdat',Buffer.from('a'))]);
    const base=header.length+padding;
    const sparse={size:base+tail.length,type:'video/mp4',slice(from,to){
        if (from===header.length && to===base) return new Blob([]);
        assert(to<=header.length || from>=base);
        return new Blob([from>=base?tail.subarray(from-base,to-base):header.subarray(from,to)]);
    }};
    const data=Buffer.from(await (await seekableMP4(sparse)).arrayBuffer());
    const mdat=data.indexOf('mdat'), offsets=data.indexOf('co64');
    assert.equal(data.readUInt32BE(mdat-4),1);
    assert.equal(data.readBigUInt64BE(mdat+4),BigInt(16+padding+1));
    assert(offsets>0);
    assert.equal(data.readBigUInt64BE(offsets+12),BigInt(ftyp.length+16+padding));
});
