import {monitorClock, validVideo} from '../tools/collaboration/src/MonitorClock.js';

// STREC holds a browser recording plus timed monitor projections. The source
// media stays on the provider. Imported files cannot supply URLs, CSS or HTML.
const limit=16*1024*1024;
const magic='STREC1';
const number=n=>Number.isFinite(n) && Math.abs(n)<1e9;
const pathOK=s=>typeof s==='string' && s.length<=8192 && (!s || /^path\("M[MLZ0-9 .-]+Z"\)$/.test(s));
function validRow(row) {
    if (!Array.isArray(row) || !number(row[0]) || row[0]<0) return false;
    if (row.length===1) return true;
    const [,id,seconds,state,rate,matrix,clip]=row;
    return row.length===7 && validVideo(id) && number(seconds) && seconds>=0 &&
        Number.isInteger(state) && state>=-1 && state<=5 && number(rate) && rate>0 && rate<=4 &&
        Array.isArray(matrix) && matrix.length===16 && matrix.every(number) && pathOK(clip);
}
export class ReplayTrack {
    constructor() {
        this.rows=[];
        this.bytes=0;
        this.sampled=-Infinity;
    }
    sample(time,frame,read) {
        if (this.full || !number(time) || time-this.sampled<48) return;
        this.sampled=time;
        const panel=read?.();
        const last=this.rows.at(-1);
        let row=[Math.max(0,Math.round(time))];
        if (panel && frame) {
            const {id,seconds,state,rate,transform,clipPath,w,h}=panel;
            const m=transform?.match(/^matrix3d\(([^()]+)\)$/)?.[1].split(',').map(Number);
            if (m?.length===16 && w>0 && h>0) {
                // Apply letterboxing, portrait changes and encoder resolution.
                for (let i=0;i<16;i+=4) {
                    m[i]=+(m[i]*frame.width/w+frame.x*m[i+3]).toFixed(6);
                    m[i+1]=+(m[i+1]*frame.height/h+frame.y*m[i+3]).toFixed(6);
                }
                const candidate=[row[0],id,Math.round(seconds*1000)/1000,state,rate,m,clipPath||''];
                if (validRow(candidate)) row=candidate;
            }
        }
        if (row.length===1 && (!last || last.length===1)) return;
        if (row.length>1 && last?.[1]===row[1] && row[0]-last[0]<500 && row[3]===last[3] &&
            row[4]===last[4] && row[6]===last[6] && row[5].every((n,i)=>n===last[5][i])) return;
        this.bytes+=JSON.stringify(row).length+1;
        if (this.bytes>limit-1024 || this.rows.length>=249999) {
            this.full=true;
            this.rows.push([row[0]]);
        } else this.rows.push(row);
    }
}

export function replayFile(result) {
    const {blob,replay}=result;
    const type=blob.type.split(';')[0];
    const meta=JSON.stringify({type,rows:replay.rows,full:!!replay.full});
    if (meta.length>limit) throw Error('La repetición es demasiado larga para guardar los enlaces.');
    return new Blob([magic,String(meta.length).padStart(8,'0'),meta,blob],{type:'application/octet-stream'});
}

export async function readReplay(file) {
    const header=await file.slice(0,14).text();
    const n=Number(header.slice(6));
    const invalid=()=>Error('Elige una grabación .strec válida de SmartTwin.');
    if (!header.startsWith(magic) || !Number.isInteger(n) || n<=0 || n>limit || n+14>=file.size) throw invalid();
    let meta;
    try { meta=JSON.parse(await file.slice(14,14+n).text()); } catch { throw invalid(); }
    if (!['video/mp4','video/webm'].includes(meta?.type) || !Array.isArray(meta.rows) ||
        !meta.rows.length || meta.rows.length>250000 ||
        !meta.rows.every((row,i)=>validRow(row) && (!i || row[0]>=meta.rows[i-1][0]))) throw invalid();
    return {blob:file.slice(14+n,file.size,meta.type),replay:{rows:meta.rows,full:!!meta.full}};
}

export function currentRow(rows,ms) {
    let low=0,high=rows.length;
    while(low<high) {
        const mid=(low+high)>>>1;
        if (rows[mid][0]<=ms) low=mid+1;
        else high=mid;
    }
    return rows[low-1];
}

// Use a separate modal so replay, seeking and downloads work with touch.
export function showReplay(doc,result,release) {
    const win=doc.defaultView;
    const dialog=doc.createElement('dialog');
    dialog.className='scene-replay';
    dialog.setAttribute('aria-label','Revisar grabación');
    const make=(tag,parent,text)=>{
        const node=doc.createElement(tag);
        if (text) node.textContent=text;
        parent.appendChild(node);
        return node;
    };
    const header=make('div',dialog);
    const note=make('span',header,result.replay?'Reproduce el recorrido abajo. Si YouTube no inicia, toca el monitor.':'Revisar grabación');
    const close=make('button',header,'Cerrar');
    close.type='button';
    const viewport=make('div',dialog);
    viewport.className='scene-replay-viewport';
    const video=make('video',viewport);
    video.playsInline=true;
    video.controls=true;
    const src=win.URL.createObjectURL(result.blob);
    video.src=src;
    const layer=make('div',viewport);
    layer.className='scene-replay-layer';
    let player,clock,id,raf,disposed=false,wasPlaying=false,previous;
    const clear=()=>{
        clock?.dispose();
        player?.remove();
        player=clock=id=null;
        wasPlaying=false;
    };
    const sync=()=>{
        if (!result.replay || !video.videoWidth || disposed) return;
        const ms=video.currentTime*1000;
        const row=currentRow(result.replay.rows,ms);
        if (!row?.[1]) {
            layer.hidden=true;
            if (clock && previous) clock.command('pauseVideo');
            wasPlaying=false;
            previous=null;
            return;
        }
        const [time,key,position,state,rate,matrix,path]=row;
        const scale=Math.min(viewport.clientWidth/video.videoWidth,viewport.clientHeight/video.videoHeight);
        layer.hidden=false;
        layer.style.width=video.videoWidth+'px';
        layer.style.height=video.videoHeight+'px';
        layer.style.transform='translate(-50%,-50%) scale('+scale+')';
        const target=position+(state===1?(ms-time)*rate/1000:0);
        if (key!==id) {
            clear();
            id=key;
            player=doc.createElement('iframe');
            player.title='Monitor de YouTube';
            player.allow='autoplay; fullscreen; encrypted-media';
            player.setAttribute('sandbox','allow-scripts allow-same-origin allow-presentation');
            player.referrerPolicy='strict-origin-when-cross-origin';
            const embed='https://www.youtube-nocookie.com/embed/'+key+'?playsinline=1&rel=0&start='+Math.floor(target);
            clock=monitorClock(player,embed,win);
            player.src=clock.src;
            layer.appendChild(player);
        }
        if (previous!==row) {
            player.style.transform='matrix3d('+matrix.join(',')+')';
            player.style.clipPath=path;
            previous=row;
        }
        if (!clock.ready) return;
        const play=!video.paused && !video.seeking && !video.ended && state===1;
        const seek=state>=0 && (play!==wasPlaying || Math.abs(clock.time()-target)>0.34) &&
            (!clock.seekAt || Date.now()-clock.seekAt>1300 || video.seeking || play!==wasPlaying);
        if (seek) {
            clock.command('seekTo',target,true);
            clock.seekAt=Date.now();
        }
        if (play!==wasPlaying || (seek && !play)) {
            if (play && rate!==clock.rate) clock.command('setPlaybackRate',rate);
            clock.command(play?'playVideo':'pauseVideo');
            wasPlaying=play;
        }
    };
    const update=()=>{
        sync();
        if (!disposed && !video.paused && !video.ended) raf=win.requestAnimationFrame(update);
    };
    video.onplay=()=>{win.cancelAnimationFrame(raf);update();};
    video.onloadedmetadata=video.onseeking=video.onseeked=video.onpause=video.onended=sync;
    video.onerror=()=>{if (disposed) return; note.textContent='El navegador no pudo abrir la pista de vídeo.';};
    win.addEventListener('resize',sync);
    const dispose=()=>{
        if (disposed) return;
        disposed=true;
        win.cancelAnimationFrame(raf);
        win.removeEventListener('resize',sync);
        clear();
        video.pause();
        video.removeAttribute('src');
        video.load();
        win.URL.revokeObjectURL(src);
        dialog.remove();
        release();
    };
    close.onclick=dispose;
    dialog.addEventListener('close',dispose);
    for (const type of ['click','keydown','keyup','pointerdown','pointerup']) dialog.addEventListener(type,event=>event.stopPropagation());
    (doc.fullscreenElement || doc.body).appendChild(dialog);
    try { dialog.showModal(); } catch (error) { dispose(); throw error; }
    return dispose;
}
