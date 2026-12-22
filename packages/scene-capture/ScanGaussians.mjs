import {indexSurface,packBlock,scanBudget,stride,visibleBlocks,MotionBudget} from './GaussianBlocks.mjs';

// A tangent-plane Gaussian per observed triangle. The two moment axes
// account for a scalene triangle and stay in the scene as the camera turns.
// This is a local display layer, independent of trained SOG/3DGS assets.
const camera=`
uniform mat3 view;
uniform vec3 eye;
uniform vec2 lens;
uniform float unitScale;
vec4 project(vec3 p){
  vec3 v=view*(p-eye)/unitScale;
  return vec4(v.xy*lens,-v.z*1.0002-.024,-v.z);
}`;
const vertex=`#version 300 es
layout(location=0) in vec3 a;
layout(location=1) in vec3 b;
layout(location=2) in vec3 c;
layout(location=3) in vec2 tex;
uniform vec3 origin,span;
uniform sampler2D photo;
uniform float focalPixels;
uniform vec3 transition;
uniform vec3 sourceEye;
uniform mat3 sourceRotation;
uniform vec2 sourceLens;
out vec3 ray;
out vec2 local;
flat out vec4 color;
${camera}
void main(){
  vec3 center=origin+span*(a+b+c)/3.;
  vec3 u=.42*span*(a-b);
  vec3 v=.242487*span*(a+b-2.*c);
  float z=project(center).w*unitScale;
  // Limit near-camera footprints instead of allowing a foreground halo.
  float size=focalPixels*max(length(u),length(v))/max(.000001,z);
  float extent=min(1.,12./max(.00001,size));
  local=(vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.)*2.5;
  vec3 point=center+(u*local.x+v*local.y)*extent;
  gl_Position=project(point);
  ray=sourceRotation*(point-sourceEye);
  if(z<=.012*unitScale)gl_Position=vec4(0.,0.,2.,1.);
  gl_Position.z-=.000001*gl_Position.w;
  vec3 rgb=textureLod(photo,tex,.65).rgb;
  float k=float(gl_InstanceID);
  float fade=mix(step(k+.5,transition.x),step(k+.5,transition.y),transition.z);
  color=vec4(rgb*rgb,fade);
}`;
const accumulate=`#version 300 es
precision highp float;
uniform sampler2D photo;
uniform vec2 sourceLens;
in vec3 ray;
in vec2 local;
flat in vec4 color;
out vec4 result;
void main(){
  float d=dot(local,local);
  vec2 uv=.5+sourceLens*ray.xy/max(.000001,-ray.z);
  vec3 rgb=texture(photo,uv).rgb;
  if(d>6.25||ray.z>=0.||any(greaterThan(abs(uv-.5),vec2(.5))))discard;
  // Preserve high-frequency texture and edges when a footprint covers
  // contrasting colours, without bleeding the centre into another object.
  vec3 linear=rgb*rgb;
  float edge=smoothstep(.025,.24,length(linear-color.rgb));
  result=vec4(mix(color.rgb,linear,.48+.49*edge),1.)*(color.a*exp(-.5*d));
}`;
const screen=`#version 300 es
void main(){
  gl_Position=vec4(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.,0.,1.);
}`;
const resolve=`#version 300 es
precision highp float;
uniform sampler2D layer,base;
uniform float amount;
out vec4 result;
void main(){
  vec4 w=texelFetch(layer,ivec2(gl_FragCoord.xy),0);
  vec3 ref=texelFetch(base,ivec2(gl_FragCoord.xy),0).rgb;
  vec3 rgb=sqrt(max(vec3(0.),w.rgb/max(.0001,w.a)));
  // If a camera observes a conflicting edge, prefer its registered photo.
  float weight=amount*smoothstep(.05,.95,w.a);
  if(amount<1.)weight*=1.-smoothstep(.045,.20,length(ref-rgb));
  result=vec4(mix(ref,rgb,weight),1.);
}`;

export function scanGaussians(gl,compile,parts,mode,report){
  const config=scanBudget(navigator.deviceMemory,matchMedia('(pointer:coarse)').matches);
  const motion=new MotionBudget(config);
  const programs=[],blocks=[],pending=new Set(parts.map((m,i)=>i));
  const cache=new Map();
  let bytes=0,capacity=0,indexBytes=0,lastTime=0,lastAt=0;
  let draw,compose,color,base,fbo,mask,vao,screenVAO,shape,disposed=false;
  const started=performance.now();
  let first,checked=false;
  function program(v,f,names){
    const id=compile(v,f);
    programs.push(id);
    const locations={id};
    for(const key of names.split(' '))locations[key]=gl.getUniformLocation(id,key);
    return locations;
  }
  function dispose(){
    if(disposed)return;
    disposed=true;
    for(const id of programs)gl.deleteProgram(id);
    for(const buffer of cache.values())gl.deleteBuffer(buffer);
    cache.clear();pending.clear();blocks.length=0;
    if(vao)gl.deleteVertexArray(vao);
    if(screenVAO)gl.deleteVertexArray(screenVAO);
    if(fbo)gl.deleteFramebuffer(fbo);
    if(color)gl.deleteTexture(color);
    if(base)gl.deleteTexture(base);
    if(mask)gl.deleteRenderbuffer(mask);
  }
  try{
    if(!gl.getExtension('EXT_color_buffer_float'))throw Error('Falta acumulación de color en WebGL 2.');
    draw=program(vertex,accumulate,'view eye lens unitScale origin span photo transition focalPixels sourceEye sourceRotation sourceLens');
    compose=program(screen,resolve,'layer base amount');
    base=gl.createTexture();
    color=gl.createTexture();fbo=gl.createFramebuffer();mask=gl.createRenderbuffer();vao=gl.createVertexArray();
    screenVAO=gl.createVertexArray();
    if(!base||!color||!mask||!vao||!screenVAO||!fbo)throw Error('Memoria gráfica insuficiente.');
  }catch(error){dispose();throw error;}

  // Accumulate into a second colour attachment, reusing the actual depth
  // and coverage stencil of the texture pass. No second mesh submission.
  function begin(w,h){
    gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);
    if(shape!==w+'x'+h){
      gl.bindRenderbuffer(gl.RENDERBUFFER,mask);
      gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH24_STENCIL8,w,h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_STENCIL_ATTACHMENT,gl.RENDERBUFFER,mask);
      gl.bindRenderbuffer(gl.RENDERBUFFER,null);
      for(const texture of [color,base]){
        gl.bindTexture(gl.TEXTURE_2D,texture);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
        gl.texImage2D(gl.TEXTURE_2D,0,texture===color?gl.RGBA16F:gl.RGBA8,w,h,0,gl.RGBA,
          texture===color?gl.HALF_FLOAT:gl.UNSIGNED_BYTE,null);
        gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0);
        gl.bindTexture(gl.TEXTURE_2D,null);
        if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE){
          gl.bindFramebuffer(gl.FRAMEBUFFER,null);
          throw Error('No hay memoria para la capa de gaussianas.');
        }
      }
      shape=w+'x'+h;
    }else gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,base,0);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT|gl.STENCIL_BUFFER_BIT);
  }

  function mark(){
    gl.enable(gl.STENCIL_TEST);gl.stencilFunc(gl.ALWAYS,1,255);
    gl.stencilOp(gl.KEEP,gl.KEEP,gl.REPLACE);
  }

  function plan(pose,height,now,next){
    const limit=motion.sample(now,pose.moving);
    const start=performance.now();
    // Replan from the latest camera every frame. No stale queue, and no
    // block identifiers or GL handles shared across models or revisions.
    if(pending.size){
      const slot=Array.from(pending).find(k=>pose.pair?.some(s=>s.index===parts[k].camera.index))??pending.values().next().value;
      pending.delete(slot);
      for(const block of indexSurface(parts[slot].camera,slot)){
        blocks.push(block);indexBytes+=block.ids.byteLength;
      }
    }
    const {visible,prefetch}=visibleBlocks(blocks,pose,height,limit,next);
    const required=new Set();
    let wanted=0;
    for(const b of [...visible,...prefetch]){
      if(wanted+b.bytes>config.blocks)continue;
      required.add(b);wanted+=b.bytes;
    }
    let uploaded=0,more=!!pending.size;
    for(const b of required){
      if(cache.has(b)){
        const buffer=cache.get(b);
        cache.delete(b);cache.set(b,buffer);
        continue;
      }
      if(uploaded&&performance.now()-start>=config.slice){more=true;break;}
      if(bytes+b.bytes>config.blocks){
        for(const [old,buffer] of cache){
          if(required.has(old))continue;
          gl.deleteBuffer(buffer);cache.delete(old);bytes-=old.bytes;old.drawn=0;old.transition=null;
          if(bytes+b.bytes<=config.blocks)break;
        }
      }
      const packed=packBlock(b,parts[b.slot].camera);
      const buffer=gl.createBuffer();
      if(!buffer)throw Error('Falta memoria para otra zona.');
      cache.set(b,buffer);bytes+=b.bytes;uploaded++;
      gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
      gl.bufferData(gl.ARRAY_BUFFER,packed,gl.STATIC_DRAW);
      // Do not block the graphics queue with a synchronous readback per
      // block. Check the batch as a whole on the first settled frame.
      capacity=Math.max(bytes,capacity);
    }
    const layers=[];
    let count=0;
    for(const b of visible){
      if(!required.has(b)||!cache.has(b))continue;
      if(!b.transition&&b.target!==b.drawn)b.transition={start:now,end:b.target};
      const tr=b.transition;
      const t=tr?Math.min(1,(now-tr.start)/165):1;
      const end=tr?.end??b.drawn;
      if(t===1){b.drawn=end;b.transition=null;}
      if(b.transition||b.target!==b.drawn)more=true;
      const size=Math.min(Math.max(b.drawn,end),limit-count);
      if(size>0){
        layers.push({b,size,start:b.drawn,end,t});
        count+=size;
      }
    }
    return {layers,more,limit,count};
  }

  function camera(program,pose){
    gl.useProgram(program.id);
    gl.uniformMatrix3fv(program.view,false,pose.view);
    gl.uniform3fv(program.eye,pose.eye);
    gl.uniform1f(program.unitScale,pose.scale);
    gl.uniform2fv(program.lens,pose.projection);
  }

  function render(pose,w,h,stations){
    if(disposed)return;
    const now=performance.now();
    const following=Math.round(pose.at)+(pose.at<lastAt?-1:1);
    lastAt=pose.at;
    let layers,more,limit,count;
    try{
      ({layers,more,limit,count}=plan(pose,h,now,stations[following]?.index));
      if(!layers.length&&!more&&!blocks.length)throw Error('Sin triángulos observados aptos.');
      gl.bindVertexArray(vao);
      gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,color,0);
      gl.clearBufferfv(gl.COLOR,0,[0,0,0,0]);
      gl.depthMask(false);gl.depthFunc(gl.LEQUAL);
      gl.stencilFunc(gl.EQUAL,1,255);gl.stencilOp(gl.KEEP,gl.KEEP,gl.KEEP);
      // Add in approximately linear light and normalize once. This is
      // independent of block upload order, even when turning around.
      gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE);
      camera(draw,pose);
      gl.uniform1i(draw.photo,0);gl.uniform1f(draw.focalPixels,h*pose.projection[1]*.5);
      for(let i=0;i<4;i++){gl.enableVertexAttribArray(i);gl.vertexAttribDivisor(i,1);}
      let bound;
      for(const {b,size,start,end,t} of layers){
        if(bound!==b.slot){
          bound=b.slot;
          const {texture,camera:m}=parts[bound];
          gl.bindTexture(gl.TEXTURE_2D,texture);
          gl.uniform3fv(draw.sourceEye,m.transform.offset);
          gl.uniformMatrix3fv(draw.sourceRotation,false,m.transform.basis.flat());
          gl.uniform2f(draw.sourceLens,m.focal/m.width,-m.focal/m.height);
        }
        gl.uniform3fv(draw.origin,b.low);gl.uniform3fv(draw.span,b.span);
        gl.uniform3f(draw.transition,start,end,t);
        gl.bindBuffer(gl.ARRAY_BUFFER,cache.get(b));
        for(let i=0;i<4;i++)gl.vertexAttribPointer(i,i===3?2:3,gl.UNSIGNED_SHORT,true,stride,i*6);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,size);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.disable(gl.STENCIL_TEST);gl.disable(gl.DEPTH_TEST);
      // The fullscreen triangle is generated from gl_VertexID. A recycled or
      // one-instance block must never supply its attributes to this pass.
      gl.bindVertexArray(screenVAO);
      gl.disable(gl.BLEND);gl.useProgram(compose.id);
      gl.uniform1i(compose.layer,0);gl.uniform1f(compose.amount,mode==='hybrid'?.4:1);
      gl.bindTexture(gl.TEXTURE_2D,color);gl.uniform1i(compose.base,1);
      gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,base);
      gl.drawArrays(gl.TRIANGLES,0,3);
      gl.bindTexture(gl.TEXTURE_2D,null);gl.activeTexture(gl.TEXTURE0);
    }finally{
      gl.bindVertexArray(null);gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      gl.colorMask(true,true,true,true);gl.disable(gl.STENCIL_TEST);gl.disable(gl.BLEND);
      gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LESS);gl.depthMask(true);gl.bindTexture(gl.TEXTURE_2D,null);
    }
    if(!more&&!checked){
      checked=true;
      if(gl.isContextLost()||gl.getError()!==gl.NO_ERROR)throw Error('Se interrumpió la carga gráfica.');
    }
    if(layers.some(l=>l.start||l.t>0))first??=performance.now()-started;
    if(!more||now-lastTime>200){
      report({mode,ready:!more,count,limit,indexBytes,blocks:cache.size,bytes,peak:capacity,
        targetBytes:w*h*16,p95:motion.p95,first});
      lastTime=now;
    }
    return more;
  }
  return {begin,mark,render,dispose,pixels:config.pixels,select(layer){
    mode=layer.mode;report=layer.report;lastTime=0;
  }};
}
