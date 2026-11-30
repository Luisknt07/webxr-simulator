import {FaceLandmarker, FilesetResolver} from '@mediapipe/tasks-vision';

const tasks='packages/tools/collaboration/assets/face-landmarks/';
const clamp=value=>Math.max(-1,Math.min(1,value));
const median=values=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)];
const hex=channels=>'#'+channels.map(value=>value.toString(16).padStart(2,'0')).join('');

function skinSample(canvas, points) {
  const {width,height}=canvas,ctx=canvas.getContext('2d',{willReadFrequently:true});
  const samples=points.flatMap(point=>{
    const x=Math.round(point.x*width),y=Math.round(point.y*height);
    if(x<2||y<2||x>width-3||y>height-3)return [];
    const rgba=ctx.getImageData(x-2,y-2,5,5).data;
    return Array.from({length:25},(_,index)=>Array.from(rgba.subarray(index*4,index*4+3)));
  });
  if(!samples.length)return 'original';
  const channels=[0,1,2].map(index=>median(samples.map(rgb=>rgb[index])));
  if(channels[0]<30||channels[0]>250||channels[0]<channels[2]+5)return 'original';
  return hex(channels);
}

function irisSample(canvas,points){
  const ctx=canvas.getContext('2d',{willReadFrequently:true}),samples=[];
  for(const center of [468,473]){
    const pupil=points[center],edges=points.slice(center+1,center+5);
    if(!pupil||edges.length!==4)continue;
    for(const edge of edges){
      const width=canvas.width,height=canvas.height,radius=Math.hypot((edge.x-pupil.x)*width,(edge.y-pupil.y)*height);
      if(radius<3)continue;
      const x=Math.round((pupil.x*.36+edge.x*.64)*width),y=Math.round((pupil.y*.36+edge.y*.64)*height);
      if(x<0||y<0||x>=width||y>=height)continue;
      const [r,g,b]=ctx.getImageData(x,y,1,1).data,brightness=.2126*r+.7152*g+.0722*b;
      if(brightness>30&&brightness<168)samples.push([r,g,b]);
    }
  }
  if(samples.length<5)return 'original';
  const channels=[0,1,2].map(index=>median(samples.map(rgb=>rgb[index])));
  const stable=samples.filter(rgb=>rgb.every((channel,i)=>Math.abs(channel-channels[i])<30)).length;
  return stable>=.75*samples.length?hex(channels):'original';
}

export function fitPhotoLandmarks(landmarks,canvas) {
  if(landmarks.length!==1)throw Error(landmarks.length?'Usa una foto donde aparezca una sola persona.':'No se detectó un rostro. Prueba con una foto frontal y bien iluminada.');
  const p=landmarks[0],dist=(a,b)=>Math.hypot(p[a].x-p[b].x,p[a].y-p[b].y);
  const width=dist(234,454),length=dist(10,152),eyes=dist(33,263),a=dist(33,1),b=dist(263,1);
  if(!Number.isFinite(width+length+eyes)||width<.16||length<.16||eyes<.07||Math.abs(a-b)/(a+b)>.20||Math.abs(p[33].y-p[263].y)/eyes>.38)
    throw Error('Centra el rostro y mira de frente a la cámara.');
  const chin=dist(17,152)/length,jaw=dist(172,397)/width;
  const skinTone=skinSample(canvas,[p[50],p[280],p[151],p[205],p[425]]);
  const eyeColor=irisSample(canvas,p);
  return {
    ...(skinTone==='original'?{}:{skinTone}),
    ...(eyeColor==='original'?{}:{eyeColor}),
    face:{
      width:clamp((width/eyes-1.47)/.38),
      height:clamp((length/eyes-1.79)/.38),
      jaw:clamp((jaw-.74)/.20),
      cheeks:clamp((dist(93,323)/width-.94)/.11),
      chin:clamp((chin-.18)/.08),
      nose:clamp(((.5*(p[234].z+p[454].z)-p[1].z)/width-.44)/.36)
    }
  };
}

/** A single bounded image runs against a local model. Retain only selectors. */
export async function fitPhoto(image,baseURI) {
  if(!image.naturalWidth||!image.naturalHeight)throw Error('La foto todavía no está disponible.');
  const canvas=document.createElement('canvas');canvas.width=canvas.height=512;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  const scale=512/Math.max(image.naturalWidth,image.naturalHeight),w=image.naturalWidth*scale,h=image.naturalHeight*scale;
  ctx.fillStyle='#ecece9';ctx.fillRect(0,0,512,512);ctx.drawImage(image,(512-w)/2,(512-h)/2,w,h);
  const root=new URL(tasks,baseURI),files=await FilesetResolver.forVisionTasks(new URL('wasm',root).href);
  const model=await FaceLandmarker.createFromOptions(files,{
    baseOptions:{modelAssetPath:new URL('face_landmarker.task',root).href,delegate:'CPU'},
    runningMode:'IMAGE',numFaces:2,outputFaceBlendshapes:false,outputFacialTransformationMatrixes:false
  });
  try{return fitPhotoLandmarks(model.detect(canvas).faceLandmarks,canvas);}
  finally{model.close();canvas.width=canvas.height=0;}
}
