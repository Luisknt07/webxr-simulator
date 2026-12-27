import {scanGaussians} from './ScanGaussians.mjs';
import {surroundViews} from './SceneWalk.mjs';
import nativePhoto from './NativePhoto.cjs';

// Inspect the browser-decoded photo at one image pixel per CSS pixel.
// Reuse the displayed image instead of allocating a second full-size canvas.
export function photoDetail(stage,photo,button,pause){
  let active=false,x=0,y=0,drag;
  const control=button(stage,'Detalle 1:1',()=>{
    pause();
    if(active){reset();return;}
    if(!photo.naturalWidth)return;
    active=true;
    control.setAttribute('aria-pressed','true');
    control.textContent='Foto completa';
    photo.classList.add('scan-original-size');
    pan(0,0);
  });
  control.name='scan-original-size';control.hidden=true;
  control.title='Inspeccionar el enfoque a tamaño real. Arrastra para desplazarte.';
  function pan(dx,dy){
    const offset=(n,delta,max)=>max>0?Math.max(-max/2,Math.min(max/2,n+delta)):0;
    const w=photo.naturalWidth-photo.clientWidth,h=photo.naturalHeight-photo.clientHeight;
    x=offset(x,dx,w);y=offset(y,dy,h);
    photo.style.objectPosition=Math.round(x-w/2)+'px '+Math.round(y-h/2)+'px';
  }
  function reset(){
    active=false;x=y=0;drag=null;control.textContent='Detalle 1:1';
    control.setAttribute('aria-pressed','false');
    photo.classList.remove('scan-original-size');
    photo.style.removeProperty('object-position');
  }
  photo.draggable=false;
  photo.onpointerdown=e=>{
    if(!active||drag)return;
    photo.setPointerCapture(e.pointerId);drag=e;
  };
  photo.onpointermove=e=>{
    if(drag?.pointerId!==e.pointerId)return;
    pan(e.clientX-drag.clientX,e.clientY-drag.clientY);drag=e;
  };
  photo.onlostpointercapture=photo.onpointerup=photo.onpointercancel=e=>{
    if(drag?.pointerId===e.pointerId)drag=null;
  };
  photo.onload=()=>{control.disabled=false;};
  photo.onerror=()=>{reset();control.disabled=true;};
  return (visible,changed=false)=>{
    if(!visible||changed)reset();
    control.hidden=!visible;
    control.disabled=!photo.complete||!photo.naturalWidth;
  };
}

// Pull/push inverse depth, for viewing a single photograph with limited
// parallax. Keep the original estimate and its unknown cells intact. This
// temporary geometry never feeds registration, measurements or GLB export.
function fillHoles(grid,w,h){
  if(w===1&&h===1)return grid;
  const a=Math.ceil(w/2),b=Math.ceil(h/2);
  const down=new Float32Array(a*b),count=new Uint8Array(a*b);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const v=grid[y*w+x],i=(y>>1)*a+(x>>1);
    if(v>0){down[i]+=v;count[i]++;}
  }
  for(let i=0;i<down.length;i++)if(count[i])down[i]/=count[i];
  const coarse=fillHoles(down,a,b);
  const result=grid.slice();
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const k=y*w+x;
    if(result[k])continue;
    const i=(x>>1),j=(y>>1);
    const p=Math.min(a-1,Math.max(0,i+(x%2?1:-1)));
    const q=Math.min(b-1,Math.max(0,j+(y%2?1:-1)));
    result[k]=(9*coarse[j*a+i]+3*coarse[j*a+p]+3*coarse[q*a+i]+coarse[q*a+p])/16;
  }
  return result;
}

export function photoRelief(mesh){
  const {grid,cols,rows,width,height,focal,spacing}=mesh;
  const count=cols*rows;
  if(!grid||count>65535||count!==grid.length||!grid.some(v=>v>0))throw Error('Vuelve a calcular el modelo con originales.');
  let depth=fillHoles(grid,cols,rows);
  // Attenuate isolated depth spikes before turning the view. All vertices
  // remain on their source rays, including the narrow border of the image.
  for(let pass=0;pass<4;pass++){
    const next=depth.slice();
    for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
      const k=y*cols+x;
      const v=depth[k];
      const avg=((x?depth[k-1]:v)+(x+1<cols?depth[k+1]:v)+
        (y?depth[k-cols]:v)+(y+1<rows?depth[k+cols]:v))/4;
      next[k]=v*.35+avg*.65;
    }
    depth=next;
  }
  const positions=new Float32Array(count*3),uv=new Float32Array(count*2);
  const triangles=new Uint16Array((cols-1)*(rows-1)*6);
  let t=0;
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
    const k=y*cols+x;
    const u=x===0?0:x===cols-1?1:(x*spacing+4.5)/width;
    const v=y===0?0:y===rows-1?1:(y*spacing+4.5)/height;
    const z=1/depth[k];
    uv[k*2]=u;uv[k*2+1]=v;
    positions[k*3]=(u-.5)*width*z/focal;
    positions[k*3+1]=(.5-v)*height*z/focal;
    positions[k*3+2]=-z;
    if(x+1<cols&&y+1<rows){
      triangles[t++]=k;triangles[t++]=k+cols;triangles[t++]=k+1;
      triangles[t++]=k+1;triangles[t++]=k+cols;triangles[t++]=k+cols+1;
    }
  }
  return {index:mesh.index,visualOnly:true,positions,uv,triangles,count,width,height,focal};
}

// Exact subset for inspection and GLB. Compact the vertex streams too,
// so measurements in a third-party editor cannot snap to hidden estimates.
export function observedSurface(mesh){
  const {observed,triangles,uv,positions,count}=mesh;
  const ids=new Uint16Array(count);
  let n=0,size=0;
  for(let i=0;i<triangles.length;i+=3){
    const a=triangles[i],b=triangles[i+1],c=triangles[i+2];
    if(!observed[a]||!observed[b]||!observed[c])continue;
    ids[a]=ids[b]=ids[c]=1;
    size+=3;
  }
  if(!size)return;
  const faces=new Uint16Array(size);
  for(let i=0;i<count;i++)if(ids[i])ids[i]=++n;
  let p=0;
  for(let i=0;i<triangles.length;i+=3){
    const a=ids[triangles[i]],b=ids[triangles[i+1]],c=ids[triangles[i+2]];
    if(a&&b&&c){faces[p++]=a-1;faces[p++]=b-1;faces[p++]=c-1;}
  }
  const xyz=new Float32Array(n*3),tex=new Float32Array(n*2);
  for(let i=0;i<count;i++)if(ids[i]){
    const k=ids[i]-1;
    for(let c=0;c<3;c++)xyz[3*k+c]=positions[3*i+c];
    tex[2*k]=uv[2*i];tex[2*k+1]=uv[2*i+1];
  }
  const {width,height,index,focal,refs,transform,refined}=mesh;
  return {width,height,index,focal,refs,transform,refined,detailPatch:mesh.detailPatch,deferred:mesh.deferred,support:mesh.support,fused:mesh.fused,count:n,triangles:faces,
    positions:xyz,uv:tex,observed:new Uint8Array(n).fill(1),measured:n,coverage:mesh.cols>1&&mesh.rows>1?
      size/(6*(mesh.cols-1)*(mesh.rows-1)):mesh.coverage==null?undefined:mesh.coverage*size/triangles.length};
}

// Both native and optimized textures are stripped of camera metadata.
export function surfaceGlb(group,textures){
  if(group.some(m=>m.visualOnly))throw Error('El relieve interpolado solo sirve para visualizar.');
  const doc={asset:{version:'2.0',generator:'SMART-TWIN · relative reconstruction'},
    scene:0,scenes:[{nodes:[]}],nodes:[],meshes:[],materials:[],textures:[],images:[],
    extensionsUsed:['KHR_materials_unlit'],bufferViews:[],accessors:[],buffers:[]};
  if(group[0]?.deferred)doc.scenes[0].extras={excludedDepthViews:group[0].deferred.map(d=>d.index+1)};
  const chunks=[];
  let size=0;
  function append(data,target){
    const byteLength=data.byteLength??data.size;
    const index=doc.bufferViews.push({buffer:0,byteOffset:size,byteLength,target})-1;
    const pad=(4-byteLength%4)%4;
    chunks.push(data,new Uint8Array(pad));size+=byteLength+pad;
    return index;
  }
  for(const [i,m] of group.entries()){
    const min=[Infinity,Infinity,Infinity],max=min.map(x=>-x);
    for(let k=0;k<m.positions.length;k++){
      min[k%3]=Math.min(min[k%3],m.positions[k]);max[k%3]=Math.max(max[k%3],m.positions[k]);
    }
    const p=doc.accessors.push({bufferView:append(m.positions,34962),componentType:5126,count:m.count,type:'VEC3',min,max})-1;
    const attributes={POSITION:p};
    const pbrMetallicRoughness={metallicFactor:0,roughnessFactor:1};
    if(m.vertexRGB){
      // Mesh colours come from the scan in sRGB. glTF expects linear values.
      const rgb=Float32Array.from(m.vertexRGB,v=>{
        const c=v/255;
        return c<=.04045?c/12.92:((c+.055)/1.055)**2.4;
      });
      attributes.COLOR_0=doc.accessors.push({bufferView:append(rgb,34962),componentType:5126,count:m.count,type:'VEC3'})-1;
    }else{
      attributes.TEXCOORD_0=doc.accessors.push({bufferView:append(m.uv,34962),componentType:5126,count:m.count,type:'VEC2'})-1;
      const source=doc.images.push({bufferView:append(textures[i]),mimeType:textures[i].type==='image/png'?'image/png':'image/jpeg'})-1;
      pbrMetallicRoughness.baseColorTexture={index:doc.textures.push({source})-1};
    }
    const indices=doc.accessors.push({bufferView:append(m.triangles,34963),componentType:m.triangles.BYTES_PER_ELEMENT===4?5125:5123,count:m.triangles.length,type:'SCALAR'})-1;
    doc.materials.push({doubleSided:true,extensions:{KHR_materials_unlit:{}},pbrMetallicRoughness});
    if(m.provenance?.length===m.count){
      // 0 base mesh, 1 neural detail, 2 inferred interior. All relative.
      attributes._STWIN_ORIGIN=doc.accessors.push({bufferView:append(Float32Array.from(m.provenance),34962),
        componentType:5126,count:m.count,type:'SCALAR'})-1;
    }
    if(m.observed?.length===m.count){
      // Aligned glTF scalar per vertex, including both sides of texture seams.
      attributes._OBSERVED=doc.accessors.push({bufferView:append(Float32Array.from(m.observed),34962),
        componentType:5126,count:m.count,type:'SCALAR'})-1;
    }
    doc.meshes.push({primitives:[{attributes,indices,material:i}]});
    doc.nodes.push({name:m.objectLabel||'Vista '+(m.index+1),mesh:i,extras:{relativeScale:true,photos:m.refs?.map(k=>k+1),fused:m.fused||undefined,support:m.support?.map(k=>k+1),sector:m.detailPatch?m.detailPatch.region+1:undefined,neuralAssistance:m.neural?true:undefined,observedVertices:m.measured,estimatedVertices:Number.isInteger(m.measured)?m.count-m.measured:undefined}});
    doc.scenes[0].nodes.push(i);
  }
  if(!doc.images.length){delete doc.images;delete doc.textures;}
  doc.buffers.push({byteLength:size});
  const json=new TextEncoder().encode(JSON.stringify(doc));
  const pad=(4-json.length%4)%4,length=json.length+pad;
  const header=new Uint32Array([0x46546c67,2,28+length+size,length,0x4e4f534a]);
  return new Blob([header,json,new Uint8Array(pad).fill(32),new Uint32Array([size,0x004e4942]),...chunks],
    {type:'model/gltf-binary'});
}

export async function photograph(file,limit){
  const bitmap=await nativePhoto.decodePhoto(file,limit);
  try{
    const canvas=document.createElement('canvas'),s=Math.min(1,limit/Math.max(bitmap.width,bitmap.height));
    canvas.width=Math.round(bitmap.width*s);canvas.height=Math.round(bitmap.height*s);
    const ctx=canvas.getContext('2d');
    ctx.imageSmoothingQuality='high';ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
    return canvas;
  }finally{bitmap.close();}
}

// In native mode preserve the compressed pixel stream whenever possible.
// Normalize rotated images and colour profiles before removing metadata.
export async function textureFile(file,limit,signal){
  signal.throwIfAborted();
  const native=limit===Infinity;
  let type='image/jpeg';
  if(native){
    const encoded=nativePhoto.inspect(new Uint8Array(await file.arrayBuffer()),true);
    signal.throwIfAborted();
    if(!encoded||!nativePhoto.valid(encoded))throw Error('No se pudo verificar la foto. Prueba la exportación optimizada.');
    if(encoded.type==='png')type='image/png';
    if(!encoded.recode)return new Blob(encoded.parts,{type});
  }
  const image=await photograph(file,limit);
  try{
    signal.throwIfAborted();
    const blob=await new Promise(resolve=>image.toBlob(resolve,type,native ? .99 : .94));
    if(!blob)throw Error('No hay memoria para la textura. Prueba la exportación optimizada.');
    return blob;
  }finally{image.width=1;}
}

export async function exportSurface(group,source,signal,native=false){
  const textures=[],limit=native?Infinity:group.some(m=>m.refined)?3840:2560;
  for(const m of group){
    textures.push(await textureFile(source(m.index),limit,signal));
  }
  signal.throwIfAborted();
  return surfaceGlb(group,textures);
}

const vertex=`
attribute vec3 position;attribute vec2 texcoord;
uniform vec2 angle;uniform vec2 scale;
uniform vec3 origin;
uniform mat3 orientation;
uniform float unitScale;
varying vec2 uv;
void main(){
  vec3 p=orientation*(position-origin)/unitScale+vec3(0.,0.,1.);
  vec2 c=cos(angle),s=sin(angle);
  float a=p.x*c.x+p.z*s.x;
  float b=p.z*c.x-p.x*s.x;
  float y=p.y*c.y-b*s.y;
  float z=1.-b*c.y-p.y*s.y;
  gl_Position=vec4(vec2(a,y)*scale,z*1.002-.06,z);
  uv=texcoord;
}`;
const precision=`
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif`;
const fragment=`
${precision}
uniform sampler2D photo;
varying vec2 uv;
void main(){gl_FragColor=texture2D(photo,uv);}`;

// Compact source-view z-buffer for rejecting a colour projected through a
// foreground object onto a more distant surface. A zero texel is unknown.
// Compute it once from registered vertices, never from the smoothed panorama.
const depthSide=128;
export function visibilityDepth({positions,uv,transform,width,height,focal},grid=new Uint8Array(depthSide**2)){
  const {offset,basis,scale}=transform;
  for(let i=0,j=0;i<positions.length;i+=3,j+=2){
    const dx=positions[i]-offset[0],dy=positions[i+1]-offset[1],dz=positions[i+2]-offset[2];
    const depth=-(dx*basis[0][2]+dy*basis[1][2]+dz*basis[2][2]),z=depth/scale;
    if(!(z>.065&&z<15))continue;
    const u=uv?uv[j]:.5+(dx*basis[0][0]+dy*basis[1][0]+dz*basis[2][0])*focal/(depth*width);
    const v=uv?uv[j+1]:.5-(dx*basis[0][1]+dy*basis[1][1]+dz*basis[2][1])*focal/(depth*height);
    if(!(u>=0&&u<1&&v>=0&&v<1))continue;
    const k=Math.floor(v*depthSide)*depthSide+Math.floor(u*depthSide);
    const code=128+Math.round(32*Math.log2(z));
    if(!grid[k]||code<grid[k])grid[k]=code;
  }
  return grid;
}

// The guided view needs a continuous translation field across triangles.
// G stores low-frequency inverse depth in camera units. R and A keep only
// observed visibility. Never count a filled pixel as a depth observation.
export function projectionMask(grid,observed=true){
  const side=depthSide,mask=new Uint8Array(grid.length*4);
  let field=fillHoles(new Float32Array(grid),side,side);
  const radius=5;
  let temp=new Float32Array(grid.length);
  // Two separable box filters suppress isolated depth spikes without
  // expanding the silhouettes used for occlusion testing.
  for(let pass=0;pass<4;pass++){
    for(let y=0;y<side;y++){
      const start=y*side;
      let sum=0;
      for(let x=-radius;x<side;x++){
        if(x+radius<side)sum+=field[start+x+radius];
        if(x<0)continue;
        if(x>radius)sum-=field[start+x-radius-1];
        const count=1+Math.min(x,radius)+Math.min(side-1-x,radius);
        temp[x*side+y]=sum/count;
      }
    }
    [field,temp]=[temp,field];
  }
  for(let i=0;i<grid.length;i++){
    const ratio=field[i]>0?2**((128-field[i])/32):1;
    mask[i*4+1]=Math.round(96*Math.max(.4,Math.min(2.6,ratio)));
    if(observed&&grid[i]){mask[i*4]=grid[i];mask[i*4+3]=255;}
  }
  return mask;
}

// Keep each request independent so a cancelled tour cannot reuse another
// component's depths. An adjacent camera can guide colour, never visibility.
export function routeMask({camera,parts,observed}){
  let grid;
  for(const {positions,uv} of parts)grid=visibilityDepth({...camera,positions,uv},grid);
  return grid&&(observed||grid.some(Boolean))?projectionMask(grid,observed):null;
}

// All aligned surfaces share one perspective camera. Peripheral photographs
// can fill the background inside the route, never the overview or depth map.
// Their calibrated frusta use a median-depth plane for small translations.
const walkVertex=`
attribute vec3 position;
attribute vec2 texcoord;
uniform vec2 scale;
uniform mat3 view,from,fromB;
uniform vec3 eye,sourceEye,sourceEyeB;
uniform float unitScale;
uniform mediump float plane,planeB;
uniform vec2 guideDepth;
varying vec3 ray,rayB,anchor,anchorB,shift,shiftB;
varying vec2 uv;
void main(){
  vec3 delta=from*(eye-sourceEye),deltaB=fromB*(eye-sourceEyeB);
  shift=guideDepth.x>0.?delta/guideDepth.x:vec3(0.,0.,-1.);
  shiftB=guideDepth.y>0.?deltaB/guideDepth.y:vec3(0.,0.,-1.);
  if(plane>0.){
    gl_Position=vec4(position.xy,1.,1.);
    vec3 v=vec3(position.xy/scale,-1.)*view;
    vec3 dir=from*v;
    ray=dir*(plane+delta.z)-delta*dir.z;
    vec3 dirB=fromB*v;
    rayB=dirB*(planeB+deltaB.z)-deltaB*dirB.z;
    anchor=ray;anchorB=rayB;
  }else{
    vec3 v=view*(position-eye)/unitScale;
    gl_Position=vec4(v.xy*scale,-v.z*1.0002-.024,-v.z);
    ray=from*(position-sourceEye);rayB=fromB*(position-sourceEyeB);
    vec3 local=from*(position-eye),localB=fromB*(position-eye);
    anchor=local*(guideDepth.x+delta.z)-delta*local.z;
    anchorB=localB*(guideDepth.y+deltaB.z)-deltaB*localB.z;
  }
  uv=texcoord;
}`;
const walkFragment=`
${precision}
uniform sampler2D photo,detail,other,depthA,depthB;
uniform vec2 sourceScales;
uniform vec2 lens,lensB;
uniform mediump float plane;
uniform float opacity,amount;
varying vec3 ray,rayB,anchor,anchorB,shift,shiftB;
varying vec2 uv;
vec4 projectImage(sampler2D tex,vec3 dir,vec3 reference,vec3 shift,vec2 f,sampler2D ranges,float unit,out float confidence){
  vec2 q=dir.xy*f/max(.0001,-dir.z);
  // Apply the same parallax to the photographic background and mesh.
  // Ray through the capture centre plus translation divided by depth.
  if(shift.z>-.85&&reference.z<-.00001&&dir.z<-.00001){
    vec2 aligned=reference.xy*f/(-reference.z);
    if(unit>0.){
      float inverseZ=texture2D(ranges,.5+aligned).g*(255./96.);
      vec2 offset=(f*shift.xy+aligned*shift.z)*((inverseZ-1.)/(1.+shift.z));
      // Bound unsupported translations and folds near the lens.
      aligned+=offset*inversesqrt(1.+dot(offset,offset)*400.);
    }
    if(plane>0.)q=aligned;
    else{
      vec2 residual=q-aligned;
      const float maxShift=1./150.;
      q=aligned+residual*inversesqrt(1.+dot(residual,residual)/(maxShift*maxShift));
    }
  }
  float edge=.5-max(abs(q.x),abs(q.y));
  // Frustum coverage and occlusion confidence are different. An occlusion
  // should change the preferred source, not expose unrelated atlas triangles.
  vec3 color=texture2D(tex,.5+q).rgb;
  confidence=1.;
  if(plane==0.&&unit>0.){
    vec4 sampleZ=texture2D(ranges,.5+q);
    float z=255.*sampleZ.r/max(.001,sampleZ.a);
    float depth=unit*exp2((z-128.)/32.);
    confidence-=.96*sampleZ.a*smoothstep(1.06,1.19,-dir.z/max(.00001,depth));
  }
  return vec4(color,dir.z<0.?smoothstep(0.,.055,edge):0.);
}
void main(){
  float ca,cb;
  vec4 a=projectImage(detail,ray,anchor,shift,lens,depthA,sourceScales.x,ca);
  if(amount>0.){
    vec4 b=projectImage(other,rayB,anchorB,shiftB,lensB,depthB,sourceScales.y,cb);
    float conflict=smoothstep(.14,.42,length(a.rgb-b.rgb))*min(a.a,b.a);
    float t=mix(amount,smoothstep(.42,.58,amount),conflict);
    float x=a.a*(1.-t),y=b.a*t;
    a=vec4((a.rgb*(x*ca)+b.rgb*(y*cb))/max(.0001,x*ca+y*cb),x+y);
  }
  a.a*=opacity;
  if(plane>0.){
    if(a.a<=0.)discard;
    gl_FragColor=a;
  }else gl_FragColor=vec4(mix(texture2D(photo,uv).rgb,a.rgb,a.a),1.);
}`;

export {blendPose} from './SceneWalk.mjs';

// One WebGL context for the review. Buffers and images are released when
// switching components. No render loop while the user is stationary.
export function surfaceViewer(canvas,createWorker){
  const options={alpha:false,antialias:true};
  const modern=canvas.getContext('webgl2',options);
  const gl=modern||canvas.getContext('webgl',options);
  if(!gl)throw Error('Este navegador no tiene WebGL activo. Puedes descargar el modelo GLB.');
  const aniso=gl.getExtension('EXT_texture_filter_anisotropic');
  const taps=aniso?Math.min(4,gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)):1;
  function compile(vertex,fragment){
    const program=gl.createProgram();
    for(const [type,text] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
      const shader=gl.createShader(type);
      gl.shaderSource(shader,text);gl.compileShader(shader);
      gl.attachShader(program,shader);gl.deleteShader(shader);
    }
    gl.bindAttribLocation(program,0,'position');gl.bindAttribLocation(program,1,'texcoord');
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS)){
      gl.deleteProgram(program);
      throw Error('No se pudo abrir el visor. Puedes descargar el GLB.');
    }
    return program;
  }
  const program=compile(vertex,fragment);
  gl.useProgram(program);gl.clearColor(.028,.075,.097,1);
  gl.enable(gl.DEPTH_TEST);
  const pos=gl.getAttribLocation(program,'position'),uv=gl.getAttribLocation(program,'texcoord');
  const angle=gl.getUniformLocation(program,'angle'),scale=gl.getUniformLocation(program,'scale');
  const origin=gl.getUniformLocation(program,'origin'),orientation=gl.getUniformLocation(program,'orientation');
  const unit=gl.getUniformLocation(program,'unitScale');
  function observe(transform={}){
    const {x=0,y=0,z=0,basis,scale=1}=transform;
    // GLSL reads the row-major camera basis as its transpose, the inverse
    // rotation needed to follow the latest registered camera.
    gl.uniformMatrix3fv(orientation,false,basis?basis.flat():[1,0,0,0,1,0,0,0,1]);
    gl.uniform3f(origin,x,y,z);gl.uniform1f(unit,scale);
  }
  gl.enableVertexAttribArray(pos);gl.enableVertexAttribArray(uv);
  const buffers=[],touches=new Map();
  let yaw=0,pitch=0,magnification=1,token=0,frame,request;
  let world,programWalk,quad,generation=0,photoSide=1600,detail,timer,pending;
  const locations=new Map(),drafts=new Map();
  const depths=new Map();
  let frames=[],geometry=[],gaussian,options3d,loadedGroup;
  function stopLayer(error){
    gaussian?.dispose();gaussian=null;
    const previous=options3d;options3d=null;
    if(error)previous?.fallback(error.message);
  }
  function uniform(name){
    if(!locations.has(name))locations.set(name,gl.getUniformLocation(programWalk,name));
    return locations.get(name);
  }
  function clearTour(preserve=false){
    if(!preserve){stopLayer();cancelWarm();}
    ++generation;clearTimeout(timer);world=pending=null;
    if(detail)gl.deleteTexture(detail.texture);
    for(const m of drafts.values())gl.deleteTexture(m.texture);
    frames=[];drafts.clear();
    detail=null;gl.useProgram(program);gl.activeTexture(gl.TEXTURE0);
  }
  // One optional sharp reference at rest. Camera motion and navigation
  // never wait for a decoded frame, even on a route with 160 photographs.
  function startWalk(){
    if(!programWalk){
      programWalk=compile(walkVertex,walkFragment);
      quad=upload(new Float32Array([-1,-1,0,3,-1,0,-1,3,0]));
    }
  }
  function navigate(state,source,preview,stations=[]){
    world=state;repaint();
    // Cache the active pair and at most five complementary, already decoded
    // tracking frames. An in-flight full-resolution decode never blocks them.
    if(source&&state.mix>0){
      for(const camera of state.pair)prepareDepth(camera);
      const pair=state.pair.concat(surroundViews(stations,state));
      for(const [c,m] of drafts)if(!pair.includes(c)){
        gl.deleteTexture(m.texture);drafts.delete(c);
      }
      frames=pair.map(camera=>{
        const available=buffers.find(m=>m.camera.index===camera.index);
        if(available)return {camera,texture:available.texture};
        if(!drafts.has(camera))drafts.set(camera,{camera,texture:uploadImage(preview(camera.index))});
        return drafts.get(camera);
      });
    }else frames=[];
    if(source||options3d)anticipate(stations,state.at);
    const camera=state.overview?null:state.station;
    if(!source||pending===camera&&!state.moving)return;
    ++generation;clearTimeout(timer);pending=null;
    if(!camera||state.moving||camera===detail?.camera)return;
    const id=generation;
    pending=camera;
    timer=setTimeout(async()=>{
      try{
        const image=await photograph(source(camera.index),Math.min(photoSide,gl.getParameter(gl.MAX_TEXTURE_SIZE)));
        try{
          if(id!==generation||world?.moving)return;
          if(detail)gl.deleteTexture(detail.texture);
          detail={camera,texture:uploadImage(image),time:performance.now()};
          repaint();
        }finally{image.width=1;}
      }catch{/* A failed full-size decode leaves the uploaded surfaces usable. */}
      finally{if(id===generation)pending=null;}
    },120);
  }
  function walkDraw(){
    const {view,eye,scale,station,projection,mix,at}=world;
    gl.useProgram(programWalk);
    gl.uniformMatrix3fv(uniform('view'),false,view);
    gl.uniform3fv(uniform('eye'),eye);
    gl.uniform1f(uniform('unitScale'),scale);
    gl.uniform2fv(uniform('scale'),projection);
    gl.uniform1i(uniform('photo'),0);
    gl.uniform1i(uniform('detail'),1);
    gl.uniform1i(uniform('other'),2);
    gl.uniform1f(uniform('amount'),0);
    const fallback=buffers[0]?.texture||detail?.texture;
    if(!fallback)return;
    gl.bindTexture(gl.TEXTURE_2D,fallback);
    gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,fallback);
    const a=depths.get(frames[0]?.camera.index),b=depths.get(frames[1]?.camera.index);
    gl.activeTexture(gl.TEXTURE3);gl.bindTexture(gl.TEXTURE_2D,a?.texture||fallback);
    gl.activeTexture(gl.TEXTURE4);gl.bindTexture(gl.TEXTURE_2D,b?.texture||fallback);
    gl.uniform1i(uniform('depthA'),3);gl.uniform1i(uniform('depthB'),4);
    gl.uniform2f(uniform('sourceScales'),a?.scale||0,b?.scale||0);
    gl.uniform2f(uniform('guideDepth'),0,0);
    gl.activeTexture(gl.TEXTURE1);
    function project(m,second=false){
      const {camera:c,texture}=m,suffix=second?'B':'';
      gl.bindTexture(gl.TEXTURE_2D,texture);
      if(second)gl.uniform1f(uniform('planeB'),c.transform.scale);
      gl.uniform2f(uniform('lens'+suffix),c.focal/c.width,-c.focal/c.height);
      gl.uniformMatrix3fv(uniform('from'+suffix),false,c.transform.basis.flat());
      gl.uniform3fv(uniform('sourceEye'+suffix),c.transform.offset);
    }
    gl.uniform1f(uniform('opacity'),0);
    if(mix>0){
      const overlays=[];
      for(const m of buffers){
        const {offset,scale:s,basis:b}=m.camera.transform;
        const d=Math.hypot(...eye.map((v,k)=>v-offset[k]))/s;
        const cosine=view[2]*b[0][2]+view[5]*b[1][2]+view[8]*b[2][2];
        if(cosine<-.5||d>.72)continue;
        overlays.push({m,score:cosine-2*d,a:Math.min(1,(.72-d)*4)*mix});
      }
      overlays.sort((a,b)=>b.score-a.score);
      // Retain neighbouring directions instead of stacking identical frames.
      const chosen=[];
      for(const {m,a} of overlays){
        const axis=m.camera.transform.basis;
        if(chosen.some(n=>axis.reduce((sum,row,k)=>sum+row[2]*n.m.camera.transform.basis[k][2],0)>.969))continue;
        chosen.push({m,a});if(chosen.length===5)break;
      }
      chosen.reverse();
      gl.disable(gl.DEPTH_TEST);gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
      gl.bindBuffer(gl.ARRAY_BUFFER,quad);gl.vertexAttribPointer(pos,3,gl.FLOAT,false,0,0);
      gl.disableVertexAttribArray(uv);
      function layer(m,a){
        project(m);gl.uniform1f(uniform('opacity'),a);
        gl.uniform1f(uniform('plane'),m.camera.transform.scale);
        gl.drawArrays(gl.TRIANGLES,0,3);
      }
      for(const {m,a} of chosen)layer(m,a);
      // Auxiliary views come from calibrated camera frusta only. Never paint
      // the overview, the raw mesh view, or the measurement layer.
      for(let i=frames.length-1;i>=2;i--)layer(frames[i],mix);
      const [first,second]=frames;
      if(first){
        if(world.guided)gl.uniform2f(uniform('guideDepth'),first.camera.transform.scale,second?.camera.transform.scale||0);
        const sharp=detail?.camera===station?detail:null;
        let fraction=world.weight??(at-Math.floor(at)),a=first,b=second;
        if(sharp){
          const fade=Math.min(1,(performance.now()-sharp.time)/210);
          if(fade<1)repaint();
          if(first.camera===second?.camera&&!world.moving){
            a=station===first.camera?first:second;
            b=sharp;fraction=fade;
          }else if(sharp.camera===first.camera)a=sharp;
          else b=sharp;
        }
        if(b&&fraction>0){
          gl.activeTexture(gl.TEXTURE2);project(b,true);gl.activeTexture(gl.TEXTURE1);
          gl.uniform1f(uniform('amount'),fraction);
        }
        layer(a,mix);
      }else gl.uniform1f(uniform('opacity'),0);
      gl.enableVertexAttribArray(uv);gl.disable(gl.BLEND);gl.enable(gl.DEPTH_TEST);
    }else if(buffers.length)project(buffers[0]);
    gl.uniform1f(uniform('plane'),0);
    gl.activeTexture(gl.TEXTURE0);
  }
  function draw(){
    request=null;
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(!w||!h||!frame)return;
    const pixels=gaussian?.pixels||(world?(navigator.deviceMemory<=4?900000:1600000):3500000);
    const ratio=Math.min(2,devicePixelRatio||1,Math.sqrt(pixels/(w*h)));
    const width=Math.round(w*ratio),height=Math.round(h*ratio);
    if(width!==canvas.width||height!==canvas.height){canvas.width=width;canvas.height=height;}
    gl.viewport(0,0,width,height);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.uniform2f(angle,yaw,pitch);
    const k=2*frame.focal*Math.min(width/frame.width,height/frame.height)*magnification;
    if(world&&gaussian){
      try{gaussian.begin(width,height);}catch(error){stopLayer(error);}
    }
    if(world){
      walkDraw();
      gaussian?.mark();
    }else gl.uniform2f(scale,k/width,k/height);
    for(const m of buffers){
      gl.bindTexture(gl.TEXTURE_2D,m.texture);
      gl.bindBuffer(gl.ARRAY_BUFFER,m.p);gl.vertexAttribPointer(pos,3,gl.FLOAT,false,0,0);
      gl.bindBuffer(gl.ARRAY_BUFFER,m.uv);gl.vertexAttribPointer(uv,2,gl.FLOAT,false,0,0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,m.tri);gl.drawElements(gl.TRIANGLES,m.n,gl.UNSIGNED_SHORT,0);
    }
    if(world&&gaussian){
      try{
        if(gaussian.render(world,width,height,options3d.stations))repaint();
      }catch(error){
        stopLayer(error);repaint();
      }
    }
    if(world)gl.useProgram(program);
  }
  function repaint(){if(!request)request=requestAnimationFrame(draw);}
  function zoom(factor){magnification=Math.max(.35,Math.min(6,magnification*factor));repaint();}
  function reset(){yaw=pitch=0;magnification=1;repaint();}
  function clear(){
    clearTour();token++;touches.clear();loadedGroup=null;
    for(const m of buffers)release(m);
    buffers.length=0;
    for(const d of depths.values())if(d?.texture)gl.deleteTexture(d.texture);
    depths.clear();geometry=[];
  }
  function upload(data,target=gl.ARRAY_BUFFER){
    const buffer=gl.createBuffer();
    gl.bindBuffer(target,buffer);gl.bufferData(target,data,gl.STATIC_DRAW);
    return buffer;
  }
  function release(m){
    gl.deleteTexture(m.texture);gl.deleteBuffer(m.p);gl.deleteBuffer(m.uv);gl.deleteBuffer(m.tri);
  }
  function uploadImage(image,texture=gl.createTexture()){
    gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,gl.RGB,gl.UNSIGNED_BYTE,image);
    // Downsample before texture minification. Oblique walls otherwise
    // shimmer with every small head turn, especially on high-DPI displays.
    const power=n=>n>0&&!(n&(n-1));
    if(modern||power(image.width)&&power(image.height)){
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
      if(aniso&&taps>1)gl.texParameterf(gl.TEXTURE_2D,aniso.TEXTURE_MAX_ANISOTROPY_EXT,taps);
    }
    return texture;
  }
  function prepare(m,image){
    const texture=uploadImage(image);
    return {camera:m,texture,p:upload(m.positions),uv:upload(m.uv),tri:upload(m.triangles,gl.ELEMENT_ARRAY_BUFFER),n:m.triangles.length};
  }
  // Retain uploaded geometry when the scanner appends a new observation.
  function stream(anchor,parts,create){
    observe(parts.at(-1).transform);
    const keep=new Set(parts.map(item=>item.part));
    if(frame!==anchor){clear();frame=anchor;reset();}
    for(let j=buffers.length-1;j>=0;j--){
      if(!keep.has(buffers[j].key))release(buffers.splice(j,1)[0]);
    }
    for(const item of parts){
      if(buffers.some(m=>m.key===item.part))continue;
      const {mesh,image}=create(item);
      buffers.push({...prepare(mesh,image),key:item.part});
    }
    repaint();
  }
  function look(camera){
    const {basis,scale,offset:[x,y,z]}=camera.transform;
    observe({basis,scale,x,y,z});frame=camera;reset();
  }
  function depthRequest(camera,copy=false){
    const {index,width,height,focal,transform}=camera;
    const mesh=geometry.find(m=>m.index===index);
    const distance=m=>Math.abs(m.index-index);
    const nearby=mesh?[mesh]:geometry.filter(m=>distance(m)<=6).sort((a,b)=>distance(a)-distance(b)).slice(0,2);
    const take=array=>copy?array.slice():array;
    const parts=nearby.map(m=>({positions:take(m.positions),uv:mesh?take(m.uv):null}));
    return {camera:{width,height,focal,transform},observed:!!mesh,parts};
  }
  // Anticipate stops on a dedicated worker. Transfer only one or two sets
  // of XYZ/UV, never the full backing GLB, photos or the live mesh buffers.
  const depthCap=navigator.deviceMemory<=4?32:96;
  let warmer,depthBusy,depthQueue=[],prior=0,sign=1,prefetchDisabled=false;
  function cancelWarm(){
    warmer?.terminate();warmer=null;depthBusy=false;depthQueue=[];
  }
  function makeRoom(){
    if(depths.size<depthCap)return;
    // Never evict one of the two active cameras during look-ahead.
    for(const [key,entry] of depths){
      if(world?.pair?.some(c=>c.index===key))continue;
      if(entry?.texture)gl.deleteTexture(entry.texture);
      depths.delete(key);break;
    }
  }
  function failWarm(){
    cancelWarm();prefetchDisabled=true;
  }
  function warm(){
    if(!createWorker||depthBusy||!depthQueue.length||prefetchDisabled)return;
    const camera=depthQueue.shift();
    if(depths.has(camera.index))return warm();
    try{
      const worker=warmer??=createWorker();
      const guide=depthRequest(camera,true);
      depthBusy=true;
      worker.onmessage=({data})=>{
        if(worker!==warmer)return;
        depthBusy=false;
        if(data.error){failWarm();return;}
        if(!depths.has(camera.index)){
          makeRoom();depths.set(camera.index,data.mask?{mask:data.mask}:null);
        }
        warm();
      };
      worker.onerror=event=>{event.preventDefault();if(worker===warmer)failWarm();};
      worker.postMessage({guide},guide.parts.flatMap(m=>m.uv?[m.positions.buffer,m.uv.buffer]:[m.positions.buffer]));
    }catch{failWarm();}
  }
  function anticipate(stations,at){
    if(!geometry.length||!createWorker||!stations.length||prefetchDisabled)return;
    const k=Math.round(at);
    if(prior!==k)sign=k>prior?1:-1;
    prior=k;
    depthQueue=[];
    // A partially filled cache may already contain every nearby station.
    // Search beyond those hits, otherwise each move cancels the uncached tail.
    const horizon=depths.size>=depthCap?8:depthCap;
    const free=Math.max(8,depthCap-depths.size);
    for(let i=0;i<Math.min(horizon,stations.length)&&depthQueue.length<free;i++){
      const c=stations[k+i*sign];
      if(c&&!depths.has(c.index))depthQueue.push(c);
    }
    warm();
  }
  function prepareDepth(camera){
    if(!geometry.length)return;
    const key=camera.index,hit=depths.get(key);
    if(hit===null||hit?.texture){
      depths.delete(key);depths.set(key,hit);return;
    }
    const mask=hit?.mask||routeMask(depthRequest(camera));
    if(!hit)makeRoom();
    depths.delete(key);
    if(!mask){depths.set(key,null);return;}
    const texture=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,depthSide,depthSide,0,gl.RGBA,gl.UNSIGNED_BYTE,mask);
    depths.set(camera.index,{texture,scale:camera.transform.scale});
  }
  function setLayer(layer,progressive){
    if(!layer){stopLayer();return;}
    options3d=layer;
    try{
      if(!modern||!progressive)throw Error('Se requiere WebGL 2 y una malla observada.');
      if(gaussian)gaussian.select(layer);
      else gaussian=scanGaussians(gl,compile,buffers,layer.mode,layer.report);
    }catch(error){stopLayer(error);}
  }
  async function show(group,source,camera,meshes=[],preview,layer){
    // Texture upgrades in flight belong to this exact group. A different
    // component, undo or refinement has a different identity and a new token.
    if(group===loadedGroup&&buffers.length===group.length){
      geometry=meshes.filter(m=>m.transform?.offset&&m.uv);
      setLayer(layer,true);repaint();return;
    }
    clear();
    geometry=meshes.filter(m=>m.transform?.offset&&m.uv);
    if(camera)look(camera);
    else{observe();frame=group[0];reset();}
    const detailed=group.some(m=>m.refined);
    const lowMemory=navigator.deviceMemory&&navigator.deviceMemory<=4;
    photoSide=detailed&&!lowMemory?2560:1600;
    const pixels=detailed&&!lowMemory?20000000:10000000;
    const current=token,maxSide=Math.min(photoSide===2560?2560:2048,gl.getParameter(gl.MAX_TEXTURE_SIZE),Math.floor(Math.sqrt(pixels/group.length)));
    // Decoding all originals can take seconds on a phone. Draw every triangle
    // with its tracking frame first. Upgrade textures in place so the pair
    // used by the walk never points at a discarded WebGL texture.
    const progressive=preview&&(group.length>1||layer);
    if(progressive){
      for(const m of group)buffers.push(prepare(m,preview(m.index)));
      repaint();
    }
    if(progressive)loadedGroup=group;
    setLayer(layer,progressive);
    // Always preserve texture/mesh indices. Decode the selected stop and
    // its neighbours first, and abandon an obsolete full-size request.
    const remaining=new Set(group.map((m,i)=>i));
    while(remaining.size){
      const active=world?.station?.index??camera?.index;
      let i=remaining.values().next().value;
      if(progressive&&active!=null)for(const k of remaining)
        if(Math.abs(group[k].index-active)<Math.abs(group[i].index-active))i=k;
      remaining.delete(i);
      const m=group[i],image=await photograph(source(m.index),maxSide);
      try{
        if(current!==token)return;
        if(progressive)uploadImage(image,buffers[i].texture);
        else buffers.push(prepare(m,image));
      }finally{image.width=1;}
      repaint();
    }
  }
  const observer=new ResizeObserver(repaint);observer.observe(canvas);
  canvas.onwheel=e=>{if(world)return;e.preventDefault();zoom(e.deltaY<0?1.12:1/1.12);};
  canvas.onpointerdown=e=>{if(world)return;canvas.setPointerCapture(e.pointerId);touches.set(e.pointerId,[e.clientX,e.clientY]);};
  const distance=()=>{const [a,b]=touches.values();return Math.hypot(a[0]-b[0],a[1]-b[1]);};
  canvas.onpointermove=e=>{
    const old=touches.get(e.pointerId);
    if(!old)return;
    const d=touches.size===2?distance():0;
    touches.set(e.pointerId,[e.clientX,e.clientY]);
    if(d>5){zoom(distance()/d);return;}
    const relief=frame?.visualOnly;
    const speed=relief ? .36 : 2,limit=relief ? .16 : 1.5;
    yaw+=(e.clientX-old[0])*speed/canvas.clientWidth;
    if(relief)yaw=Math.max(-limit,Math.min(limit,yaw));
    pitch=Math.max(-limit,Math.min(limit,pitch+(e.clientY-old[1])*speed/canvas.clientHeight));repaint();
  };
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>touches.delete(e.pointerId);
  return {show,stream,look,startWalk,navigate,clearTour,clear,zoom,reset,dispose(keepContext=false){
    clear();if(quad)gl.deleteBuffer(quad);if(programWalk)gl.deleteProgram(programWalk);cancelAnimationFrame(request);observer.disconnect();gl.deleteProgram(program);
    if(!keepContext)gl.getExtension('WEBGL_lose_context')?.loseContext();
  }};
}
