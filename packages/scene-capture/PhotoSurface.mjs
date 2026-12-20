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

// Export the exact indexed surfaces shown by the scanner. Textures are
// re-encoded locally so EXIF and sensor metadata never enter the model.
export function surfaceGlb(group,textures){
  if(group.some(m=>m.visualOnly))throw Error('El relieve interpolado solo sirve para visualizar.');
  const doc={asset:{version:'2.0',generator:'SMART-TWIN · relative reconstruction'},
    scene:0,scenes:[{nodes:[]}],nodes:[],meshes:[],materials:[],textures:[],images:[],
    extensionsUsed:['KHR_materials_unlit'],bufferViews:[],accessors:[],buffers:[]};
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
    const uv=doc.accessors.push({bufferView:append(m.uv,34962),componentType:5126,count:m.count,type:'VEC2'})-1;
    const indices=doc.accessors.push({bufferView:append(m.triangles,34963),componentType:5123,count:m.triangles.length,type:'SCALAR'})-1;
    doc.images.push({bufferView:append(textures[i]),mimeType:'image/jpeg'});
    doc.textures.push({source:i});
    doc.materials.push({doubleSided:true,extensions:{KHR_materials_unlit:{}},
      pbrMetallicRoughness:{baseColorTexture:{index:i},metallicFactor:0,roughnessFactor:1}});
    doc.meshes.push({primitives:[{attributes:{POSITION:p,TEXCOORD_0:uv},indices,material:i}]});
    doc.nodes.push({name:'Vista '+(m.index+1),mesh:i,extras:{relativeScale:true,photos:m.refs.map(k=>k+1)}});
    doc.scenes[0].nodes.push(i);
  }
  doc.buffers.push({byteLength:size});
  const json=new TextEncoder().encode(JSON.stringify(doc));
  const pad=(4-json.length%4)%4,length=json.length+pad;
  const header=new Uint32Array([0x46546c67,2,28+length+size,length,0x4e4f534a]);
  return new Blob([header,json,new Uint8Array(pad).fill(32),new Uint32Array([size,0x004e4942]),...chunks],
    {type:'model/gltf-binary'});
}

export async function photograph(file,limit){
  const bitmap=await createImageBitmap(file);
  try{
    const canvas=document.createElement('canvas'),s=Math.min(1,limit/Math.max(bitmap.width,bitmap.height));
    canvas.width=Math.round(bitmap.width*s);canvas.height=Math.round(bitmap.height*s);
    const ctx=canvas.getContext('2d');
    ctx.imageSmoothingQuality='high';ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
    return canvas;
  }finally{bitmap.close();}
}

export async function exportSurface(group,source,signal){
  const textures=[];
  for(const m of group){
    signal.throwIfAborted();
    const image=await photograph(source(m.index),2560);
    const blob=await new Promise(resolve=>image.toBlob(resolve,'image/jpeg',.94));
    image.width=1;
    if(!blob)throw Error('No queda memoria para exportar la textura.');
    textures.push(blob);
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
const fragment=`
precision mediump float;
uniform sampler2D photo;
varying vec2 uv;
void main(){gl_FragColor=texture2D(photo,uv);}`;

// One WebGL context for the review. Buffers and images are released when
// switching components. No render loop while the user is stationary.
export function surfaceViewer(canvas){
  const gl=canvas.getContext('webgl',{alpha:false,antialias:true});
  if(!gl)throw Error('Este navegador no tiene WebGL activo. Puedes descargar el modelo GLB.');
  const program=gl.createProgram();
  for(const [type,text] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
    const shader=gl.createShader(type);
    gl.shaderSource(shader,text);gl.compileShader(shader);
    gl.attachShader(program,shader);gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('No se pudo abrir el visor. Puedes descargar el GLB.');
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
  function draw(){
    request=null;
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(!w||!h||!frame)return;
    const ratio=Math.min(2,devicePixelRatio||1,Math.sqrt(3500000/(w*h)));
    const width=Math.round(w*ratio),height=Math.round(h*ratio);
    if(width!==canvas.width||height!==canvas.height){canvas.width=width;canvas.height=height;}
    gl.viewport(0,0,width,height);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.uniform2f(angle,yaw,pitch);
    const k=2*frame.focal*Math.min(width/frame.width,height/frame.height)*magnification;
    gl.uniform2f(scale,k/width,k/height);
    for(const m of buffers){
      gl.bindTexture(gl.TEXTURE_2D,m.texture);
      gl.bindBuffer(gl.ARRAY_BUFFER,m.p);gl.vertexAttribPointer(pos,3,gl.FLOAT,false,0,0);
      gl.bindBuffer(gl.ARRAY_BUFFER,m.uv);gl.vertexAttribPointer(uv,2,gl.FLOAT,false,0,0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,m.tri);gl.drawElements(gl.TRIANGLES,m.n,gl.UNSIGNED_SHORT,0);
    }
  }
  function repaint(){if(!request)request=requestAnimationFrame(draw);}
  function zoom(factor){magnification=Math.max(.35,Math.min(6,magnification*factor));repaint();}
  function reset(){yaw=pitch=0;magnification=1;repaint();}
  function clear(){
    token++;touches.clear();
    for(const m of buffers)release(m);
    buffers.length=0;
  }
  function upload(data,target=gl.ARRAY_BUFFER){
    const buffer=gl.createBuffer();
    gl.bindBuffer(target,buffer);gl.bufferData(target,data,gl.STATIC_DRAW);
    return buffer;
  }
  function release(m){
    gl.deleteTexture(m.texture);gl.deleteBuffer(m.p);gl.deleteBuffer(m.uv);gl.deleteBuffer(m.tri);
  }
  function prepare(m,image){
    const texture=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,gl.RGB,gl.UNSIGNED_BYTE,image);
    return {texture,p:upload(m.positions),uv:upload(m.uv),tri:upload(m.triangles,gl.ELEMENT_ARRAY_BUFFER),n:m.triangles.length};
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
  async function show(group,source){
    clear();observe();frame=group[0];reset();
    const current=token,maxSide=Math.min(2048,gl.getParameter(gl.MAX_TEXTURE_SIZE),Math.floor(Math.sqrt(10000000/group.length)));
    for(const m of group){
      const image=await photograph(source(m.index),maxSide);
      if(current!==token){image.width=1;return;}
      buffers.push(prepare(m,image));
      image.width=1;
      repaint();
    }
  }
  const observer=new ResizeObserver(repaint);observer.observe(canvas);
  canvas.onwheel=e=>{e.preventDefault();zoom(e.deltaY<0?1.12:1/1.12);};
  canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);touches.set(e.pointerId,[e.clientX,e.clientY]);};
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
  return {show,stream,clear,zoom,reset,dispose(){
    clear();cancelAnimationFrame(request);observer.disconnect();gl.deleteProgram(program);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }};
}
