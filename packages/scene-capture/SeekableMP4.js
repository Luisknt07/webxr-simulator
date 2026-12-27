// Chrome writes a fragmented MP4 with empty movie tables. Rebuild a regular
// movie index on save, keeping the encoded AVC/AAC samples as Blob slices.
// Only handle layouts we can verify. Safari's already indexed files pass through.
const requireBox = ok => { if (!ok) throw Error('Unsupported MP4 layout'); };
const word = (data, i) => new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(i);
const set = (data, i, n) => {
    requireBox(Number.isSafeInteger(n) && n >= 0 && n <= 0xffffffff);
    new DataView(data.buffer, data.byteOffset, data.byteLength).setUint32(i, n);
};
function join(parts) {
    const out = new Uint8Array(parts.reduce((sum,p)=>sum+p.length,0));
    let i=0;
    for (const part of parts) { out.set(part,i); i+=part.length; }
    return out;
}
function box(type, ...parts) {
    const out = join([new Uint8Array(8),...parts]);
    set(out,0,out.length);
    for (let k=0;k<4;k++) out[4+k]=type.charCodeAt(k);
    return out;
}
const tag = (data,i=0) => String.fromCharCode(...data.subarray(i+4,i+8));
function children(data) {
    const list=[];
    for(let i=8;i<data.length;){
        const size=word(data,i);
        requireBox(size>=8 && i+size<=data.length && list.length<1024);
        list.push(data.subarray(i,i+size)); i+=size;
    }
    return list;
}
const find = (data,name) => children(data).find(child=>tag(child)===name);
function replace(data, parts) {
    return box(tag(data), ...children(data).map(child=>parts[tag(child)]??child));
}
function table(name,rows,extra=0) {
    const data=new Uint8Array(8+extra+4*rows.reduce((sum,row)=>sum+row.length,0));
    set(data,4+extra,rows.length);
    let i=8+extra;
    for(const row of rows) for(const n of row){ set(data,i,n); i+=4; }
    return box(name,data);
}
function runs(samples,key) {
    const rows=[];
    for(const item of samples){
        const last=rows[rows.length-1];
        if(last && last[1]===item[key]) last[0]++;
        else rows.push([1,item[key]]);
    }
    return rows;
}
const field = header => header[8]===1 ? 28 : 20;
const wide = n => [Math.floor(n / 0x100000000), n % 0x100000000];
function mediaHeader(size) {
    if (size + 8 <= 0xffffffff) {
        const header = box('mdat');
        set(header,0,size+8);
        return header;
    }
    const header=box('mdat',new Uint8Array(8)), [hi,lo]=wide(size+16);
    set(header,0,1); set(header,8,hi); set(header,12,lo);
    return header;
}
function mediaAt(media,offset) {
    let lo=0, hi=media.length;
    while (lo<hi) {
        const mid=Math.floor((hi+lo)/2);
        if (media[mid].end<=offset) lo=mid+1;
        else hi=mid;
    }
    const block=media[lo];
    requireBox(block && offset>=block.from && offset<block.end);
    return block;
}
function duration(header,ticks) {
    const copy=header.slice(), i=field(copy)+(tag(copy)==='tkhd'?8:4);
    const [hi,lo]=wide(ticks);
    if (copy[8]===1) {
        set(copy,i,hi); set(copy,i+4,lo);
    } else if (hi) {
        // Version 1 also widens creation and modification times.
        const v1=box(tag(copy),copy.subarray(8,12),new Uint8Array(4),copy.subarray(12,16),
            new Uint8Array(4),copy.subarray(16,i),new Uint8Array(8),copy.subarray(i+4));
        v1[8]=1; set(v1,i+8,hi); set(v1,i+12,lo);
        return v1;
    } else set(copy,i,ticks);
    return copy;
}
function trackInfo(trak,defaults) {
    const tkhd=find(trak,'tkhd'), mdia=find(trak,'mdia'), mdhd=find(mdia,'mdhd');
    const id=word(tkhd,field(tkhd)), rate=word(mdhd,field(mdhd));
    const trex=defaults.find(t=>tag(t)==='trex'&&word(t,12)===id);
    requireBox(trex && rate && !find(trak,'edts') && word(trex,16)===1);
    return {trak,tkhd,mdia,mdhd,id,rate,trex,video:tag(find(mdia,'hdlr'),12)==='vide',chunks:[],samples:[]};
}
function readFragment(moof,start,tracks,media) {
    for(const traf of children(moof).filter(c=>tag(c)==='traf')){
        const tfhd=find(traf,'tfhd'), tfdt=find(traf,'tfdt');
        const t=tracks.find(t=>t.id===word(tfhd,12)), flags=word(tfhd,8);
        requireBox(t && (flags&0x020000) && !(flags&3) && tfdt);
        const time=tfdt[8] ? word(tfdt,12)*0x100000000+word(tfdt,16) : word(tfdt,12);
        requireBox(Number.isSafeInteger(time));
        if(!t.samples.length) t.first=time;
        else {
            // Correct the last sample at fragment boundaries using decode time.
            const last=t.samples[t.samples.length-1], delta=time-t.end;
            if(last.duration+delta>0 && Math.abs(delta)<t.rate) last.duration+=delta;
        }
        t.end=time;
        let p=16;
        const def=(flag,at)=> flags&flag ? word(tfhd,(p+=4)-4) : word(t.trex,at);
        const ticks=def(8,20), size=def(16,24), sampleFlags=def(32,28);
        let offset;
        for(const run of children(traf).filter(c=>tag(c)==='trun')){
            const mask=word(run,8)&0xffffff, count=word(run,12);
            let at=16;
            const next=()=>word(run,(at+=4)-4);
            if(mask&1) offset=start+(next()|0);
            const first=mask&4 ? next() : sampleFlags;
            const block=mediaAt(media,offset);
            requireBox(count>0 && count<=block.end-offset && count+t.samples.length<=0xffffffff);
            t.chunks.push({count,offset:block.to+offset-block.from});
            for(let i=0;i<count;i++){
                const d=mask&256?next():ticks, n=mask&512?next():size;
                const f=mask&1024?next():i===0?first:sampleFlags;
                const cts=mask&2048?next():0;
                requireBox(d && n && offset+n<=block.end && cts<=0x7fffffff);
                t.samples.push({duration:d,size:n,sync:!(f&65536),cts});
                offset+=n; t.end+=d;
            }
            requireBox(at===run.length);
        }
    }
}
function indexedTrack(t,scale,origin) {
    const {mdia,tkhd,mdhd,chunks,samples}=t;
    const minf=find(mdia,'minf'), stsd=find(find(minf,'stbl'),'stsd');
    requireBox(stsd && samples.length && (!t.video || samples[0].sync));
    const stsc=[];
    chunks.forEach(({count},i)=>{ if(!i || chunks[i-1].count!==count) stsc.push([i+1,count,1]); });
    const tables=[stsd,table('stts',runs(samples,'duration'))];
    if(samples.some(s=>s.cts)) tables.push(table('ctts',runs(samples,'cts')));
    if(t.video) tables.push(table('stss',samples.flatMap((s,i)=>s.sync?[[i+1]]:[])));
    const sizes=new Uint8Array(12+4*samples.length), view=new DataView(sizes.buffer);
    view.setUint32(8,samples.length);
    samples.forEach((s,i)=>view.setUint32(12+i*4,s.size));
    const large=chunks.some(c=>c.offset>0xffffffff);
    tables.push(table('stsc',stsc),box('stsz',sizes),
        table(large?'co64':'stco',chunks.map(c=>large?wide(c.offset):[c.offset])));
    const ticks=samples.reduce((sum,s)=>sum+s.duration,0);
    const length=Math.round(ticks*scale/t.rate), gap=Math.round((t.first/t.rate-origin)*scale);
    t.duration=length+gap;
    const edits=gap ? [box('edts',table('elst',[[gap,0xffffffff,65536],[length,0,65536]]))] : [];
    return box('trak',duration(tkhd,t.duration),...edits,
        replace(mdia,{mdhd:duration(mdhd,ticks),minf:replace(minf,{stbl:box('stbl',...tables)})}));
}

export async function seekableMP4(blob) {
    const load=async (start,end)=>new Uint8Array(await blob.slice(start,end).arrayBuffer());
    const fragments=[], media=[];
    let moov,ftyp,written=0;
    for(let i=0;i<blob.size;){
        const head=await load(i,i+8), n=word(head,0), name=tag(head);
        requireBox(n>=8 && i+n<=blob.size);
        if(name==='mdat'){
            media.push({from:i+8,end:i+n,to:written}); written+=n-8;
        }else if(name==='moof') fragments.push({start:i,end:i+n});
        else if(name==='moov' || name==='ftyp'){
            requireBox(n<=2097152);
            if(name==='moov') moov=await load(i,i+n);
            else ftyp=await load(i,i+n);
        }
        i+=n;
    }
    if(!fragments.length) return blob;
    requireBox(moov && ftyp && media.length);
    const mvhd=find(moov,'mvhd'), scale=word(mvhd,field(mvhd));
    const defaults=children(find(moov,'mvex'));
    const tracks=children(moov).filter(b=>tag(b)==='trak').map(b=>trackInfo(b,defaults));
    requireBox(scale && tracks.length>0 && tracks.length<=2);
    const data=mediaHeader(written);
    for(const block of media) block.to+=ftyp.length+data.length;
    for(const {start,end} of fragments){
        requireBox(end-start<=2097152);
        readFragment(await load(start,end),start,tracks,media);
    }
    const origin=Math.min(...tracks.map(t=>t.first/t.rate));
    const indexed=tracks.map(t=>indexedTrack(t,scale,origin));
    const movie=box('moov',duration(mvhd,Math.max(...tracks.map(t=>t.duration))),...indexed);
    return new Blob([ftyp,data,...media.map(m=>blob.slice(m.from,m.end)),movie],{type:blob.type});
}
