'use strict';

// The photo track and video stream may use different sensor crops. Ask for
// a supported still size, then measure the decoded result on every capture.
function photoSize(caps){
  const w=caps?.imageWidth,h=caps?.imageHeight;
  if(!Number.isFinite(w?.max)||!Number.isFinite(h?.max)||w.max<=0||h.max<=0)return;
  const s=Math.min(1,Math.sqrt(64000000/(w.max*h.max)),16384/w.max,16384/h.max);
  function fit({max,min=0,step=1}){
    const stride=Math.max(1,step);
    return Math.floor(min+Math.floor((s*max-min)/stride)*stride);
  }
  const imageWidth=fit(w),imageHeight=fit(h);
  if(imageWidth>=Math.max(w.min||0,240)&&imageHeight>=Math.max(h.min||0,240))
    return {imageWidth,imageHeight};
}

function dimensions(w,h){
  return w+' × '+h+' · '+(w*h/1000000).toLocaleString('es-EC',{maximumFractionDigits:2})+' MP';
}

// The API reports dimensions independently. A sensor may reject the
// combination while honoring the largest width or height on its own.
// Only retry rejected settings. A shot that succeeds is always kept.
const negotiated=new WeakMap();
async function requestPhoto(sensor,settings,active=()=>true){
  const previous=negotiated.get(sensor);
  const attempts=previous&&previous.settings===settings?[previous.choice]:
    settings?[settings,{imageWidth:settings.imageWidth},{imageHeight:settings.imageHeight},undefined]:[undefined];
  for(const choice of attempts){
    if(!active())throw new DOMException('Cancelado','AbortError');
    try{
      const photo=choice?await sensor.takePhoto(choice):await sensor.takePhoto();
      negotiated.set(sensor,{settings,choice});
      return photo;
    }catch(e){
      if(!choice||attempts.length===1||!['OverconstrainedError','NotSupportedError','TypeError','OperationError','RangeError'].includes(e.name))throw e;
    }
  }
}

// Estimate fine structure relative to local contrast. Work only on the
// bounded reference image, so even a 50 MP still needs no extra full buffer.
function inspectFrame({width:w,height:h,data}){
  const luma=new Uint8Array(w*h);
  let dark=0,bright=0;
  for(let i=0;i<w*h;i++){
    const v=luma[i]=(data[4*i]+2*data[4*i+1]+data[4*i+2])>>2;
    if(v<7)dark++;
    if(v>248)bright++;
  }
  let high=0,contrast=0;
  for(let y=2;y<h-2;y++)for(let x=2;x<w-2;x++){
    const k=y*w+x;
    const d=4*luma[k]-luma[k-1]-luma[k+1]-luma[k-w]-luma[k+w];
    high+=Math.abs(d);
    contrast+=Math.abs(luma[k+2]-luma[k-2])+Math.abs(luma[k+2*w]-luma[k-2*w]);
  }
  return {dark:dark/(w*h),bright:bright/(w*h),edge:high/(w*h),focus:high/Math.max(contrast,1)};
}

// A sphere is photographed from one place. In a room a single door frame
// can be sharp even when most of the 128 x 80 luminance preview is a wall.
// Count local transitions, and compare frames after subtracting exposure.
function sphereSample({pixels,detail},previous){
  let sum=0,shift=0,clipped=0,edges=0,soft=0,changed=0;
  const n=pixels.length,compare=previous?.length===n;
  for(let i=0;i<n;i++){
    const v=pixels[i];
    sum+=v;
    if(v<6||v>249)clipped++;
    if(compare)shift+=v-previous[i];
    const edge=Math.max(i%128?Math.abs(v-pixels[i-1]):0,i>=128?Math.abs(v-pixels[i-128]):0);
    if(edge>=10)edges++;
    if(edge>=4)soft++;
  }
  if(compare){
    shift/=n;
    for(let i=0;i<n;i++)if(Math.abs(pixels[i]-previous[i]-shift)>8)changed++;
  }
  const light=sum/n;
  const warning=light<26?'Busca más luz':light>238?'Evita el contraluz':
    clipped>.46*n?'Ajusta la exposición':compare&&changed<.008*n?'Vista repetida · Cambia el encuadre':
    detail<.22||soft<.003*n?'Busca un borde o pulsa Siguiente':'';
  const ready=!warning&&(edges>=.004*n||soft>=.025*n&&detail>=1.5);
  return {light,clipped:clipped/n,ready,warning,manual:!warning};
}

function retryPhoto(now,previous,sphere=false){
  if(now.dark>.48)return 'Sombras sin detalle. Busca más luz y repite la toma.';
  if(now.bright>.48)return 'Luces saturadas. Evita el contraluz y repite la toma.';
  if(now.edge<(sphere ? .12 : .7)||previous&&now.edge<previous.edge*.48&&now.focus<previous.focus*.62)
    return 'Pérdida de nitidez. Detente un instante y enfoca un borde.';
  return '';
}

// Use exposure compensation only when both sides of the current setting
// are available. A driver may ignore the request. Fusion verifies actual
// brightness ratios, and the original setting is restored even on failure.
function exposures(track){
  const range=track.getCapabilities?.().exposureCompensation;
  const ev=track.getSettings?.().exposureCompensation;
  if(!track.applyConstraints||!range||!Number.isFinite(ev))return;
  const step=range.step>0?range.step:1;
  const span=Math.round(1/step)*step;
  if(span<.5||span>1.5||ev-span<range.min||ev+span>range.max)return;
  return [ev-span,ev+span,ev];
}

async function burstFrames(track,read,next){
  const frames=[read()];
  const levels=exposures(track);
  const constraints=track.getConstraints?.()||{};
  const adjust=value=>track.applyConstraints({...constraints,advanced:[
    {exposureCompensation:value},...(constraints.advanced||[]).filter(item=>!('exposureCompensation' in item))
  ]});
  await next(false);frames.push(read());
  if(!levels){
    for(let i=0;i<2;i++){await next(false);frames.push(read());}
  }else{
    try{
      for(const ev of levels.slice(0,2)){
        await adjust(ev);await next(true,Math.sign(ev-levels[2]));frames.push(read());
      }
    }finally{
      if(track.readyState==='live'){
        try{await adjust(levels[2]);}
        catch{track.stop();throw Error('Activa de nuevo la cámara para recuperar la exposición.');}
      }
    }
  }
  return frames;
}

module.exports={sphereSample,burstFrames,exposures,dimensions,inspectFrame,photoSize,requestPhoto,retryPhoto};
