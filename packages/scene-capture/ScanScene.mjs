import {cameraRows} from './SceneWalk.mjs';
import writer from './TwinWriter.cjs';
import {cloudPoints} from './PointFusion.mjs';
import {previewPly} from './PreviewDepth.mjs';
import {textureFile} from './PhotoSurface.mjs';
import surface from './CaptureSurface.cjs';

// Match the normalisation performed by PointCloudReader on the exported PLY,
// including extremal vertices. The scan origin is not its bounding-box centre.
function coordinates(map){
  const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
  for(let i=0;i<3*(map.size??map.count);i++){
    const k=i%3,n=map.positions[i];
    lo[k]=Math.min(lo[k],n);hi[k]=Math.max(hi[k],n);
  }
  const span=Math.max(...hi.map((v,k)=>v-lo[k]));
  if(!(span>0&&Number.isFinite(span)))throw Error('Faltan puntos válidos para guardar la escena.');
  return origin=>origin.map((n,k)=>(n-(hi[k]+lo[k])/2)/span);
}
const identity=[[1,0,0],[0,1,0],[0,0,1]];
const select=(parts,count)=>parts.length<=count?parts:Array.from({length:count},(_,i)=>parts[Math.round(i*(parts.length-1)/(count-1))]);

// A stop corresponds to the central photograph of an actual registered
// surface. Never infer a camera for an unrelated or unregistered image.
export function sceneCameras(source,rebuilt=false){
  const views=[];
  for(const item of source){
    const m=rebuilt?item:item.part;
    const t=item.transform;
    if(!t)continue;
    const R=t.basis||identity;
    const column=j=>R.map(row=>row[j]);
    const f=m.focal||Math.max(m.width,m.height);
    views.push({index:rebuilt?m.index:item.index+1,eye:t.offset||[t.x,t.y,t.z||0],
      right:column(0),up:column(1),forward:column(2).map(x=>-x),lens:[m.width/(2*f),m.height/(2*f)]});
  }
  const samples=select(views,640),stops=select(samples,24);
  let start=0;
  return stops.map(c=>{
    const end=samples.indexOf(c,start);
    const path=end>start+1?samples.slice(start,end+1):null;
    start=end;
    return path?{...c,path}:c;
  });
}

export async function encodeScene(map,cameras,photo,signal,notify=()=>{}){
  const normalize=coordinates(map);
  const entries=[],files=[],views=[];
  function add(id,name,file){
    if(!file?.size)throw Error('No se pudo guardar '+name);
    entries.push({id,name,size:file.size});files.push(file);
  }
  signal.throwIfAborted();
  add('scan','Captura.ply',previewPly(cloudPoints(map),map.size??map.count,!photo));
  for(const c of cameras){
    signal.throwIfAborted();
    const pos=normalize(c.eye),target=pos.map((v,k)=>v+.08*c.forward[k]);
    if([...pos,...target].some(n=>!Number.isFinite(n)||Math.abs(n)>16))continue;
    const view={name:'Vista '+(c.index+1),pos,target};
    if(photo){
      const asset='view-'+c.index;
      notify('Guardando referencia '+(views.length+1)+' de '+cameras.length);
      const image=await photo(c.index);
      add(asset,asset+(image.type==='image/png'?'.png':'.jpg'),image);
      if(c.path)view.cameraPath=cameraRows(c.path.map(p=>({pos:normalize(p.eye),forward:p.forward})));
      view.lens=c.lens;
      view.photo={asset,right:c.right,up:c.up};
    }
    views.push(view);
  }
  signal.throwIfAborted();
  return writer.encode({pointCloud:{asset:'scan',up:'y',shared:false,collisions:false,views}},entries,files);
}

export function textureChoice(node,aside,session){
  const label=node('label','Texturas al guardar',aside);
  const choice=node('select',undefined,label);choice.name='scan-textures';
  node('option','Nativas · Resolución original',choice).value='original';
  node('option','Optimizadas · Menor peso',choice).value='optimized';
  if(session.shots.some(id=>session.assets.get(id)?.enhanced))choice.value='optimized';
  return choice;
}

// Encode display pixels only. Metadata and unrelated originals never enter
// the scene. The separate route ZIP keeps the source images for retraining.
export async function saveScene(map,session,source,cameras,signal,notify,refined=false,native=false){
  const image=index=>textureFile(source(index),native?Infinity:refined?3840:1600,signal);
  const file=await encodeScene(map,cameras,source?image:null,signal,notify);
  signal.throwIfAborted();
  const stem=session.route.name.replace(/[^a-zA-Z0-9_-]+/g,'-').slice(0,32)||'escena';
  surface.download(file,stem+'-'+new Date().toISOString().replace(/\D/g,'').slice(0,14)+'.stwin',file.type);
  notify('En Studio abre Fotogrametría → Importar gemelo. Guarda también el ZIP para reprocesar las fotos.');
}
