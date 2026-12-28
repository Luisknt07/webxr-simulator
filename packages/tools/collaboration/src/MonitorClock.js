// Keep only the public playback clock. No access to the contents of the iframe.
const origin = 'https://www.youtube-nocookie.com';
export const validVideo = id => typeof id === 'string' && /^[\w-]{11}$/.test(id) && id !== 'videoseries';

export function monitorClock(frame, embed, win) {
    const url = new URL(embed);
    if (url.origin !== origin || !url.pathname.startsWith('/embed/') || !win?.location?.origin) return null;
    url.searchParams.set('enablejsapi','1');
    url.searchParams.set('origin',win.location.origin);
    const clock = {src:url.href, id:url.pathname.split('/').pop(), seconds:0, state:-1, rate:1};
    const send = data => frame.contentWindow?.postMessage(JSON.stringify(data),origin);
    const command = (func,...args) => send({event:'command',func,args});
    const listen = () => {
        send({event:'listening',id:1,channel:'widget'});
        command('addEventListener','onStateChange');
    };
    const receive = event => {
        if (event.origin !== origin || !frame.contentWindow || event.source !== frame.contentWindow) return;
        let message;
        try { message = typeof event.data === 'string' ? JSON.parse(event.data) : event.data; } catch { return; }
        if (message?.event === 'onReady') { clock.ready=true; return; }
        if (message?.event === 'onStateChange' && Number.isInteger(message.info)) clock.state=message.info;
        if (!['initialDelivery','infoDelivery'].includes(message?.event)) return;
        const info=message.info;
        if (!info || typeof info!=='object') return;
        clock.ready=true;
        if (validVideo(info.videoData?.video_id)) clock.id=info.videoData.video_id;
        if (Number.isFinite(info.currentTime) && info.currentTime>=0) {
            clock.seconds=info.currentTime;
            clock.updated=win.performance.now();
        }
        if (Number.isInteger(info.playerState)) clock.state=info.playerState;
        if (info.playbackRate>0 && info.playbackRate<=4) clock.rate=Number(info.playbackRate);
    };
    frame.addEventListener('load',listen);
    win.addEventListener('message',receive);
    clock.command=command;
    clock.time=()=>clock.seconds+(clock.state===1 && clock.updated!=null
        ? Math.min(1,Math.max(0,(win.performance.now()-clock.updated)/1000))*clock.rate : 0);
    clock.dispose=()=>{
        frame.removeEventListener('load',listen);
        win.removeEventListener('message',receive);
    };
    return clock;
}
