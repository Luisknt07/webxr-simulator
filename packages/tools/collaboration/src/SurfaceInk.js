import sketch from '../shared/sketch.cjs';
import * as THREE from 'three';
import SculptMesh,{clayPreview,sculptureOf,modelStamp,vertexAt} from './SculptMesh.js';
import {getGeometryTree} from '../../../render-three/src/GeometryAcceleration.js';
import {installMeshRaycast} from '../../../render-three/src/AcceleratedMeshRaycast.js';

const V=THREE.Vector3;
// Read the substrate, not the framebuffer. The scan can be a compressed
// texture with no CPU image. Sample once on press, ignoring paint and lights.
export function substrateColor(renderer,source,uv){
  if(!source)return null;
  const color=source.color||new THREE.Color(0xffffff);
  if(!source.map)return '#'+color.clone().convertLinearToSRGB().toArray().map(x=>
    Math.round(255*THREE.Math.clamp(x,0,1)).toString(16).padStart(2,'0')).join('');
  if(!uv||!renderer||renderer.getContext().isContextLost())return null;
  const image=source.map.image;
  const target=new THREE.WebGLRenderTarget(3,3,{encoding:THREE.sRGBEncoding,depthBuffer:false,
    stencilBuffer:false,minFilter:THREE.LinearFilter,generateMipmaps:false});
  const stage=new THREE.Scene(),camera=new THREE.OrthographicCamera(-1,1,1,-1,0,2);
  camera.position.z=1;
  const g=new THREE.PlaneBufferGeometry(2,2),coords=g.attributes.uv;
  for(let i=0;i<coords.count;i++)coords.setXY(i,
    uv.x+(coords.getX(i)-.5)*3/(image?.width||1024),
    uv.y+(coords.getY(i)-.5)*3/(image?.height||1024));
  const m=new THREE.MeshBasicMaterial({map:source.map,color,toneMapped:false,depthTest:false,depthWrite:false});
  stage.add(new THREE.Mesh(g,m));
  const previous=renderer.getRenderTarget(),xr=renderer.xr.enabled;
  try{
    renderer.xr.enabled=false;renderer.setRenderTarget(target);
    renderer.render(stage,camera);
    const pixels=new Uint8Array(36);
    renderer.readRenderTargetPixels(target,0,0,3,3,pixels);
    if(!pixels[19])return null;
    // The median rejects single-texel highlights and specks.
    return '#'+[0,1,2].map(k=>pixels.filter((_,i)=>i%4===k).sort()[4].toString(16).padStart(2,'0')).join('');
  }finally{
    renderer.setRenderTarget(previous);renderer.xr.enabled=xr;
    target.dispose();m.dispose();g.dispose();
  }
}
const background=/^(bg|background|sky|skybox|skydome|environment|flare|teleport|door|portal|panorama)$/i;
const usable=o=>o.visible && !o.userData.editorHelper && !o.userData.editorRuntimeHelper &&
  !o.userData.editorGeometryReplaced && !o.userData.workshopBillboard && !o.userData.spatialPanelControls;

// Paths survive a scene reload. Prefer the authored object's identity over
// sibling order. Geometry size guards against replay onto a replacement.
function keyFor(mesh,root,scope) {
  let path='';
  for(let o=mesh;o;o=o.parent){
    if(o.userData.editorId){path='id:'+o.userData.editorId+path;break;}
    if(o===root)break;
    let ordinal=0;
    for(const sibling of o.parent.children){
      if(sibling===o)break;
      if(sibling.name===o.name && !sibling.userData.editorRuntimeHelper)ordinal++;
    }
    path='/'+o.name+':'+ordinal+path;
  }
  // Topology on the working copy changes when refining. A scene refresh
  // must still bind earlier paint, edits and history to the original scan.
  const g=sculptureOf(mesh)?.base||mesh.geometry;
  const text=scope+'|'+path+'|'+g.attributes.position.count+'|'+(g.index?.count||0);
  let hash=2166136261;
  for(let i=0;i<text.length;i++)hash=Math.imul(hash^text.charCodeAt(i),16777619);
  return 'ink-'+(hash>>>0).toString(36);
}

// A rub lives on the same triangles as the brush. Work in metric coordinates
// relative to the mesh so mirrored UVs, movement and thin shells stay separate.
export function rubSegments(mesh,stroke,erasers){
  const data=[],g=sculptureOf(mesh)?.base||mesh.geometry,p=g.attributes.position,idx=g.index;
  const linear=new THREE.Matrix3().setFromMatrix4(mesh.matrixWorld);
  const at=pt=>new V().fromArray(pt).applyMatrix3(linear);
  const box=new THREE.Box3().setFromPoints(stroke.points.map(at)).expandByScalar(
    Math.max(stroke.width,...(stroke.widths||[]))*(stroke.brush==='spray' ? .88 : .5));
  const read=i=>new V().fromBufferAttribute(p,idx?idx.getX(i):i).applyMatrix3(linear);
  const near=new THREE.Box3();
  for(const e of erasers){
    if(e.surface!==stroke.surface||(e.paintLayer||1)!==(stroke.paintLayer||1)||e.brush!=='eraser')continue;
    let a=at(e.points[0]);
    for(let i=e.points.length>1?1:0;i<e.points.length;i++){
      const b=at(e.points[i]),f=e.faces[i]*3;
      const r0=sketch.widthAt(e,Math.max(i-1,0))*.5,r1=sketch.widthAt(e,i)*.5;
      const start=a;a=b;
      if(f+2>=(idx||p).count||!near.setFromPoints([start,b]).expandByScalar(Math.max(r0,r1)).intersectsBox(box))continue;
      const face=new THREE.Triangle(read(f),read(f+1),read(f+2));
      if(face.closestPointToPoint(b,new V()).distanceTo(b)>.0002*mesh.matrixWorld.getMaxScaleOnAxis())continue;
      const n=face.getNormal(new V()),v=b.clone().sub(start);
      if(v.lengthSq()>.126**2)continue;
      data.push(start.x,start.y,start.z,r0,v.x,v.y,v.z,r1,n.x,n.y,n.z,e.hardness,e.opacity,0,0,0);
    }
  }
  return data;
}

function setMask(m,data){
  const count=data.length/16,u=m.uniforms;
  const old=u.rubs.value;
  if(!count&&!old)return;
  const rows=Math.ceil(count/32);
  if(count){
    if(!old||old.image.height!==rows){
      old?.dispose();
      u.rubs.value=new THREE.DataTexture(new Float32Array(rows*512),128,rows,THREE.RGBAFormat,THREE.FloatType);
    }
    u.rubs.value.image.data.set(data);
    u.rubs.value.needsUpdate=true;
  }else{old.dispose();u.rubs.value=null;}
  u.rubRows.value=rows;u.rubCount.value=count;
  const capacity=count?Math.max(16,2**Math.ceil(Math.log2(count))):0;
  if(m.defines.RUB_LIMIT!==capacity){m.defines.RUB_LIMIT=capacity;m.needsUpdate=true;}
}

function material(stroke,mesh) {
  const variants={spray:1,oil:2,pencil:3,brush:4,highlight:5};
  const source=mesh.material,finish=sketch.finishes[stroke.finish];
  const uv=!!mesh.geometry.attributes.uv,defines={RUB_LIMIT:0};
  if(sculptureOf(mesh))defines.SCULPTED=1;
  const coating=stroke.coating;
  if(coating){
    defines.COATED=1;
    if(source.isMeshBasicMaterial)defines.UNLIT_BASE=1;
    if(['bronze','stone','repair'].includes(coating.kind))defines['COAT_'+coating.kind.toUpperCase()]=1;
  }
  if(finish&&uv&&source.map)defines.PAINT_BASE=1;
  if(finish&&uv&&source.normalMap)defines.PAINT_NORMAL=1;
  if(finish&&uv&&source.aoMap)defines.PAINT_AO=1;
  const m=new THREE.ShaderMaterial({
    defines,
    uniforms:{pigment:{value:new THREE.Color(stroke.color).convertSRGBToLinear()},
      rubs:{value:null},rubRows:{value:0},rubCount:{value:0},
      metric:{value:new THREE.Matrix3().setFromMatrix4(mesh.matrixWorld)},
      metricNormal:{value:new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld)},
      textureScale:{value:new V().setFromMatrixScale(mesh.matrixWorld)},
      ground:{value:source.color||new THREE.Color(0xffffff)},
      abrasion:{value:coating?.wear??0},depthEffect:{value:coating?.relief??0},
      baseMap:{value:source.map||null},normalDetail:{value:source.normalMap||null},cavity:{value:source.aoMap||null},
      baseSRGB:{value:source.map?.encoding===THREE.sRGBEncoding},relief:{value:source.normalScale||new THREE.Vector2(1,1)},
      detail:{value:stroke.detail??0},finish:{value:Object.keys(sketch.finishes).indexOf(stroke.finish)+1},
      roughness:{value:stroke.roughness??finish?.roughness??.75},metalness:{value:stroke.metalness??finish?.metalness??0},
      strength:{value:stroke.opacity??1},tool:{value:variants[stroke.brush]||0}},
    extensions:{derivatives:true},transparent:true,depthTest:true,depthWrite:false,polygonOffset:true,
    polygonOffsetFactor:-1,polygonOffsetUnits:-1,side:THREE.DoubleSide,
    vertexShader:`
      attribute vec4 nib;
      #ifdef SCULPTED
        attribute vec3 restPosition;
      #endif
      attribute vec3 flow;
      varying vec3 profile;
      varying vec3 facing;
      varying vec3 eye;
      varying vec4 ink;
      varying vec3 localPoint;
      varying vec2 tex;
      #ifdef PAINT_AO
        attribute vec2 occlusionUV;
        varying vec2 cavityUV;
      #endif
      varying vec3 localFacing;
      void main(){
        tex=uv;localFacing=normal;
        #ifdef PAINT_AO
          cavityUV=occlusionUV;
        #endif
        ink=nib;
        profile=flow;
        facing=normalMatrix*normal;
        eye=-(modelViewMatrix*vec4(position,1.)).xyz;
        localPoint=position;
        #ifdef SCULPTED
          localPoint=restPosition;
        #endif
        #ifdef BAKE_INK
          gl_Position=vec4(uv*2.-1.,0.,1.);
        #else
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        #endif
      }`,
    fragmentShader:`
      varying vec3 profile;
      varying vec3 facing;
      varying vec3 eye;
      uniform vec3 pigment;
      uniform float strength;
      uniform int tool;
      varying vec4 ink;
      varying vec3 localPoint;
      varying vec2 tex;
      varying vec3 localFacing;
      uniform sampler2D baseMap,normalDetail,cavity;
      #ifdef PAINT_AO
        varying vec2 cavityUV;
      #endif
      uniform bool baseSRGB;
      uniform vec2 relief;
      uniform int finish;
      uniform float detail,roughness,metalness;
      uniform vec3 textureScale,ground;
      uniform float abrasion,depthEffect;
      uniform mat3 metric,metricNormal;
      #if RUB_LIMIT > 0
        uniform sampler2D rubs;
        uniform float rubRows;
        uniform int rubCount;
        float remaining(){
          vec3 p=metric*localPoint,N=normalize(metricNormal*localFacing);
          float keep=1.;
          for(int i=0;i<RUB_LIMIT;i++){
            if(i>=rubCount||keep<.001)break;
            vec2 q=vec2((mod(float(i),32.)*4.+.5)/128.,(floor(float(i)/32.)+.5)/rubRows);
            vec4 start=texture2D(rubs,q),axis=texture2D(rubs,q+vec2(1./128.,0.));
            vec3 delta=p-start.xyz;
            float l2=dot(axis.xyz,axis.xyz);
            float t=clamp(dot(delta,axis.xyz)/max(l2,1e-12),0.,1.);
            float r=mix(start.w,axis.w,t);
            vec3 d=(delta-t*axis.xyz)/r;
            if(dot(d,d)>=1.)continue;
            vec4 normalHard=texture2D(rubs,q+vec2(2./128.,0.));
            if(dot(N,normalHard.xyz)<.12||abs(dot(d,normalHard.xyz))>.5)continue;
            float force=texture2D(rubs,q+vec2(3./128.,0.)).x;
            float falloff=1.-smoothstep(min(.997,normalHard.w),1.,length(d));
            float dose=1.;
            if(l2>1e-12){
              float s=dot(delta,axis.xyz)/sqrt(l2);
              dose=(clamp(s+r,0.,sqrt(l2))-clamp(s-r,0.,sqrt(l2)))/r*.5;
            }
            keep*=pow(max(.000001,1.-force*falloff),max(.001,dose));
          }
          return keep;
        }
      #endif
      float grain(vec3 p){
        vec3 b=fract(floor(p)*vec3(.1031,.1030,.0973));
        b+=dot(b,b.yxz+33.33);
        return fract((b.x+b.y)*b.z);
      }
      #ifdef COATED
        // Continuous object-space fields. The same pores cross UV islands,
        // strokes and camera changes without following the viewer.
        float field(vec3 p){
          vec3 q=floor(p),t=fract(p);
          t=t*t*(3.-2.*t);
          vec3 x=vec3(1.,0.,0.),y=x.yxz,z=x.yzx;
          return mix(mix(mix(grain(q),grain(q+x),t.x),mix(grain(q+y),grain(q+x+y),t.x),t.y),
            mix(mix(grain(q+z),grain(q+z+x),t.x),mix(grain(q+z+y),grain(q+1.),t.x),t.y),t.z);
        }
      #endif
      #if (defined(COATED) && !defined(BAKE_INK)) || defined(BAKE_NORMAL)
        // Resolve a metric height gradient along the UV tangents. During UV
        // export the camera has no relation to the mesh, so use its world
        // transform instead. Preserve handedness on mirrored islands.
        vec3 depositNormal(vec3 N,float h){
          #ifdef BAKE_NORMAL
            vec3 pos=metric*localPoint;
            N=normalize(metricNormal*localFacing);
          #else
            vec3 pos=-eye;
          #endif
          vec3 px=dFdx(pos),py=dFdy(pos);
          vec2 tx=dFdx(tex),ty=dFdy(tex);
          vec3 crossY=cross(py,N),crossX=cross(N,px);
          float det=dot(px,crossY);
          vec3 slope=(dFdx(h)*crossY+dFdy(h)*crossX)*sign(det)/max(abs(det),1e-14);
          float handed=sign(tx.x*ty.y-tx.y*ty.x);
          vec3 T=(px*ty.y-py*tx.y)*handed;
          T-=N*dot(N,T);
          T*=inversesqrt(max(dot(T,T),1e-26));
          vec3 B=cross(N,T);
          B*=sign(dot(B,py*tx.x-px*ty.x)*handed);
          vec3 tangentNormal=vec3(0.,0.,1.);
          #ifdef PAINT_NORMAL
            tangentNormal=texture2D(normalDetail,tex).xyz*2.-1.;
            tangentNormal.xy*=relief;
          #endif
          slope*=inversesqrt(max(1.,dot(slope,slope)*1.56));
          // Fade subpixel grain before it breaks a highlight into bright
          // pixels. Keep the broader ridges in close-up.
          slope*=1.-smoothstep(.00065,.0045,max(length(px),length(py)));
          #ifdef BAKE_NORMAL
            return normalize(tangentNormal-vec3(dot(slope,T),dot(slope,B),0.));
          #else
            return normalize(N*tangentNormal.z+T*tangentNormal.x+B*tangentNormal.y-slope);
          #endif
        }
      #endif
      void main(){
        vec3 d=ink.xyz;
        float u=ink.w>.0001 ? clamp(d.x/ink.w,0.,1.) : 1.;
        float radius=mix(profile.x,profile.y,u);
        d.x-=u*ink.w;
        d/=max(radius,.001);
        float r=length(d);
        float fibreScale=1.-smoothstep(.025,.16,fwidth(d.y));
        vec3 N=normalize(facing),V=normalize(eye),L=normalize(vec3(-.35,.65,.72));
        #ifdef COATED
          vec3 p=localPoint*textureScale;
          float patchTone=field(p*62.);
          float pores=field(p*265.);
          float surfaceHeight=.00043*(pores-.5)+.00105*(patchTone-.5);
          #ifdef COAT_STONE
            float vein=1.-smoothstep(.025,.15,abs(sin(dot(p,vec3(46.,114.,-64.))+patchTone*2.)));
            surfaceHeight-=.00044*vein;
          #endif
          float ridgeDepth=(tool==2 ? .00019 : tool==4 ? .00007 : 0.)*sin(d.y*19.+pores);
          surfaceHeight+=(.00052+ridgeDepth)*(1.-smoothstep(.4,1.,r));
          #ifndef BAKE_INK
            N=depositNormal(N,surfaceHeight*depthEffect);
            L=mat3(viewMatrix)*L;
          #endif
        #else
          float surfaceHeight=0.;
        #endif
        #ifdef BAKE_NORMAL
          vec3 bakedNormal=depositNormal(N,surfaceHeight*depthEffect);
        #endif
        if(r>1. || abs(d.z)>.5)discard;
        float a=strength*(1.-smoothstep(.84,1.,r));
        float light=.63+.37*max(0.,dot(N,L));
        #ifdef BAKE_INK
          light=1.;
        #endif
        vec3 col=pigment*light;
        // Grain is sampled on the object, never in screen coordinates.
        float n=grain(localPoint*1800.);
        if(tool==1){
          // Integral of a soft nozzle along the segment. Adjacent samples
          // share the dose, so a dense input stream doesn't leave beads.
          float pass=profile.z;
          float dose;
          if(ink.w<.0001){
            dose=(.38+5.2*pass)*exp(-4.4*r*r);
          }else{
            float left=clamp(3.6*ink.x/radius,-12.,12.);
            float right=clamp(3.6*(ink.x-ink.w)/radius,-12.,12.);
            float mass=1./(1.+exp(-left))-1./(1.+exp(-right));
            dose=mass*exp(-4.4*dot(d.yz,d.yz))*(.46+5.*min(.62,pass));
            vec3 tip=(ink.xyz-vec3(ink.w,0.,0.))/profile.y;
            dose+=max(0.,pass-.62)*11.*exp(-4.4*dot(tip,tip));
          }
          a=(1.-exp(-strength*dose*(.96+.08*n)))*(1.-smoothstep(.82,1.,r));
        }else if(tool==2 || tool==4){
          float bristle=sin(d.y*49.+.6*sin(d.y*29.)+.32*n);
          float ridge=(bristle*.56+sin(d.y*91.)*.26)*fibreScale+sin(d.y*19.)*.18;
          if(tool==2){
            col*=.91+.23*ridge;
            float sheen=pow(max(0.,dot(N,normalize(L+V))),20.);
            #ifdef BAKE_INK
              sheen=0.;
            #endif
            col+=vec3(.19,.16,.12)*(pow(max(0.,ridge),3.)+.7*sheen);
            a*=.95+.05*n;
          }else a*=.86+.11*ridge+.03*n;
        }else if(tool==3)a*=.35+.65*n;
        else if(tool==5)a*=.34;
        #if RUB_LIMIT > 0
          a*=remaining();
          if(a<.001)discard;
        #endif
        if(finish>0){
          float tone=1.,occlusion=1.;
          vec3 substrate=ground;
          #ifdef PAINT_BASE
            vec4 sampleColor=texture2D(baseMap,tex);
            if(baseSRGB)sampleColor=sRGBToLinear(sampleColor);
            substrate*=sampleColor.rgb;
            tone=clamp(dot(sampleColor.rgb,vec3(.2126,.7152,.0722))*1.55,.12,1.38);
          #endif
          #ifdef PAINT_AO
            occlusion=texture2D(cavity,cavityUV).r;
          #endif
          // Pigment follows the photographed shading. Only the finish adds
          // specular response. Never bake a camera-dependent highlight.
          col*=mix(1.,tone,detail);
          #ifdef COATED
            float valleys=clamp(.6*(1.-tone)+.6*(1.-occlusion),0.,1.);
            float stress=.60*patchTone+.4*pores;
            float wear=abrasion*smoothstep(.22,.84,stress+valleys);
            float rough=clamp(roughness+wear*.35+depthEffect*(pores-.5)*.18,.06,1.);
            float metal=metalness*(1.-wear);
            #ifdef COAT_BRONZE
              col=mix(col,vec3(.034,.205,.158)*light*tone,wear);
            #elif defined(COAT_REPAIR)
              // Retouch only the albedo. Blend measured colour back in
              // without filtering across seams or changing the base map.
              col=mix(pigment*clamp(.88+.12*tone,.88,1.04),substrate,detail)*light;
              a*=1.-wear;
            #else
              a*=1.-wear;
              #ifdef COAT_STONE
                col*=1.+(pores-.5)*.22-.21*vein;
              #endif
            #endif
          #else
            float wear=finish==5?clamp((1.-tone)*.74+.13*n,0.,.9):0.;
            a*=1.-wear;
            float rough=clamp(roughness+wear*.32+detail*.14*(1.-tone),.06,1.);
            float metal=metalness;
          #endif
          #ifdef BAKE_FINISH
            col=vec3(1.,rough,metalness*(1.-wear));
          #elif defined(BAKE_NORMAL)
            col=bakedNormal*.5+.5;
          #elif !defined(BAKE_INK)
            #if defined(PAINT_NORMAL) && !defined(COATED)
              vec3 dx=dFdx(-eye),dy=dFdy(-eye);
              vec2 ds=dFdx(tex),dt=dFdy(tex);
              vec3 T=cross(dy,N)*ds.x+cross(N,dx)*dt.x;
              vec3 B=cross(dy,N)*ds.y+cross(N,dx)*dt.y;
              vec3 bump=texture2D(normalDetail,tex).xyz*2.-1.;
              bump.xy*=relief;
              N=normalize(N*bump.z+(T*bump.x+B*bump.y)*inversesqrt(max(1e-12,max(dot(T,T),dot(B,B)))));
            #endif
            // The historical gallery is unlit. Use fixed studio softboxes
            // in world space, so highlights travel as the viewer moves.
            vec3 R=(vec4(reflect(-V,N),0.)*viewMatrix).xyz;
            float ceiling=smoothstep(.35-rough*.45,.55+rough*.38,R.y);
            #ifdef COATED
              // Broaden the light as roughness increases and roll off the
              // highlights to retain the metal colour.
              float spread=.25+.56*rough;
              float strip=exp(-pow(abs(R.z-.24)/spread,2.));
              float bounce=pow(max(0.,dot(R,normalize(vec3(.64,.31,-.7)))),mix(38.,3.,rough));
              float radiance=(.21+.59*ceiling+1.12*strip+1.3*bounce)*(1.-rough);
              radiance/=1.+.21*radiance;
            #else
              float strip=1.-smoothstep(.045,.08+rough*.54,abs(R.z-.24));
              float bounce=pow(max(0.,dot(R,normalize(vec3(.64,.31,-.7)))),mix(66.,3.,rough));
              float radiance=(.07+.65*ceiling+1.7*strip+2.*bounce)*(1.-rough);
            #endif
            float rim=pow(1.-abs(clamp(dot(N,V),-1.,1.)),5.);
            vec3 f0=mix(vec3(.042),pigment,metal);
            vec3 fresnel=mix(f0,vec3(1.),rim);
            col*=occlusion*(.74+.26*max(0.,dot(N,L)))/light;
            col=col*(1.-.74*metal)+occlusion*fresnel*radiance;
            #if defined(COAT_REPAIR) && defined(UNLIT_BASE)
              col=mix(col,substrate,detail*detail);
            #endif
          #endif
        }
        gl_FragColor=vec4(col,a);
        #include <tonemapping_fragment>
        #include <encodings_fragment>
      }`
  });
  m.addEventListener('dispose',()=>m.uniforms.rubs.value?.dispose());
  return m;
}

// Clip unusually large faces before rasterization. All new vertices are
// interpolated on the ORIGINAL triangle, including at UV seams.
function clip(poly,axis,sign,limit) {
  const result=[];
  let prev=poly[poly.length-1],a=prev[axis]*sign-limit;
  for(const point of poly) {
    const b=point[axis]*sign-limit;
    if((a>0)!==(b>0)){
      const t=a/(a-b);
      result.push(prev.map((v,i)=>v+(point[i]-v)*t));
    }
    if(b<=0)result.push(point);
    prev=point;a=b;
  }
  return result;
}

// Every clipped decal vertex follows its source triangle. Keep the undeformed
// point for pigment grain and erasers, including paint added after sculpting.
function fitPatch(layer,edit){
  const g=layer.geometry,{position,normal}=g.attributes,source=edit.copy;
  const binding=g.sculptBinding,p=new V(),tmp=new V();
  for(let i=0;i<position.count;i++){
    const k=i*4,face=binding[k]*3;
    for(const attr of [position,normal]){
      const src=attr===position?source.attributes.position:source.attributes.normal;
      p.set(0,0,0);
      for(let j=0;j<3;j++)p.addScaledVector(tmp.fromBufferAttribute(src,vertexAt(source,face+j)),binding[k+1+j]);
      if(attr===normal)p.normalize();
      attr.setXYZ(i,p.x,p.y,p.z);
    }
  }
  position.needsUpdate=normal.needsUpdate=true;
  g.computeBoundingSphere();
}

export function surfacePatch(mesh,stroke,bake=false,erasers=[]) {
  if(stroke.brush==='eraser'||stroke.sculpt)return null;
  const edit=sculptureOf(mesh),g=edit?.rest||mesh.geometry,index=g.index,pos=g.attributes.position,tree=getGeometryTree(g);
  const binding=[],weights=new V();
  const vertices=[],nibs=[],normals=[],flow=[],normalMatrix=new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
  const inv=new THREE.Matrix4().getInverse(mesh.matrixWorld);
  const linear=new THREE.Matrix3().setFromMatrix4(mesh.matrixWorld);
  const frame=new THREE.Triangle(),box=new THREE.Box3(),normal=new V(),side=new V(),along=new V(),tmp=new V();
  const scale=inv.getMaxScaleOnAxis();
  const spray=stroke.brush==='spray';
  const sizeAt=i=>sketch.widthAt(stroke,i)*.5*(spray ? stroke.spread?.[i]??1 : sketch.footprint(stroke.brush,stroke.pressure?.[i]));
  const points=stroke.points,faces=stroke.faces,uvs=[],layers=[];
  const uv=g.attributes.uv;
  const uv2=mesh.material.aoMap&&uv&&(g.attributes.uv2||uv),cavityUVs=[];
  const masks=erasers.length?rubSegments(mesh,stroke,erasers):[];
  if(bake&&!uv)return null;
  const read=(v,i)=>v.fromBufferAttribute(pos,index?index.getX(i):i);
  let r0,r1,dose;
  function record(p,triangle,offset){
    if(edit){
      triangle.getBarycoord(tmp.fromArray(p),weights);
      binding.push(offset/3,weights.x,weights.y,weights.z);
    }
    vertices.push(p[0],p[1],p[2]);nibs.push(p[3],p[4],p[5],p[6]);
    normals.push(p[7],p[8],p[9]);flow.push(r0,r1,dose);
    if(uv)uvs.push(p[10],p[11]);
    if(uv2)cavityUVs.push(p[12],p[13]);
  }
  const faceNormal=new V(),smooth=new V();
  let prev=null;
  for(let i=0;i<points.length;i++){
    const from=sizeAt(Math.max(0,i-1)),to=sizeAt(i);
    const radius=Math.max(from,to),localPad=radius*scale;
    r0=from/radius;r1=to/radius;dose=stroke.pressure?.[i]??0;
    const tip=new V().fromArray(points[i]);
    const face=(edit?edit.localFace(faces[i],tip):faces[i])*3;
    if(face<0||face+2>=(index?index.count:pos.count))return null;
    read(frame.a,face);read(frame.b,face+1);read(frame.c,face+2);
    if(frame.closestPointToPoint(tip,tmp).distanceTo(tip)>.00015)return null;
    // The first segment includes its start cap. Only a deliberate stationary
    // spray needs another impression there.
    if(!i&&points.length>1&&(!spray||!dose)){prev=tip;continue;}
    frame.getNormal(normal).applyMatrix3(normalMatrix).normalize();
    let start=prev||tip;
    along.subVectors(tip,start).applyMatrix3(linear);
    if(along.lengthSq()>.126**2){start=tip;along.set(0,0,0);}
    const length=along.length()/radius;
    if(length<.0001)along.set(Math.abs(normal.x)<.85?1:0,Math.abs(normal.x)<.85?0:1,0).projectOnPlane(normal);
    along.normalize();
    side.crossVectors(normal,along).normalize();
    if(side.lengthSq()<.5)continue;
    normal.crossVectors(along,side).normalize();
    // Cut neighbouring brush segments on their common bisector. Overlapping
    // round ends otherwise darken and widen the paint at every pointer event.
    const limits=[[3,1,length+1],[3,-1,1],[4,1,1],[4,-1,1],[5,1,.5],[5,-1,.5]];
    const joins=[];
    if(length>.0001&&sketch.flexible(stroke.brush)){
      for(const sign of [-1,1]){
        const neighbour=points[sign<0?i-2:i+1];
        if(!neighbour)continue;
        const axis=new V().fromArray(neighbour).sub(sign<0?start:tip).applyMatrix3(linear).multiplyScalar(sign);
        if(axis.lengthSq()>.126**2||axis.normalize().dot(along)<.25)continue;
        axis.add(along);
        limits.push([(uv2?14:uv?12:10)+joins.length,sign,0]);
        joins.push([axis,sign<0?0:length*axis.dot(along)]);
      }
    }
    function vertex(v,j) {
      if(g.attributes.normal)smooth.fromBufferAttribute(g.attributes.normal,index?index.getX(j):j);
      if(!g.attributes.normal||smooth.lengthSq()<.01)smooth.copy(faceNormal);
      tmp.subVectors(v,start).applyMatrix3(linear).multiplyScalar(1/radius);
      const out=[v.x,v.y,v.z,tmp.dot(along),tmp.dot(side),tmp.dot(normal),length,smooth.x,smooth.y,smooth.z];
      if(uv){const k=index?index.getX(j):j;out.push(uv.getX(k),uv.getY(k));}
      if(uv2){const k=index?index.getX(j):j;out.push(uv2.getX(k),uv2.getY(k));}
      for(const [axis,d] of joins)out.push(tmp.dot(axis)-d);
      return out;
    }
    box.setFromPoints([start,tip]).expandByScalar(localPad);
    tree.query(box,(triangle,offset)=>{
      triangle.getNormal(faceNormal);
      if(offset!==face && tmp.copy(faceNormal).applyMatrix3(normalMatrix).normalize().dot(normal)<.18)return;
      let poly=[vertex(triangle.a,offset),vertex(triangle.b,offset+1),vertex(triangle.c,offset+2)];
      for(const [axis,sign,limit] of limits){
        if(poly.some(p=>p[axis]*sign>limit))poly=clip(poly,axis,sign,limit);
        if(poly.length<3)return;
      }
      for(let j=2;j<poly.length;j++){record(poly[0],triangle,offset);record(poly[j-1],triangle,offset);record(poly[j],triangle,offset);}
      if(vertices.length>=180000)flush();
    });
    prev=tip;
  }
  flush();
  if(!layers.length)return null;
  if(layers.length===1)return layers[0];
  const group=new THREE.Group();
  for(const layer of layers)group.add(layer);
  return group;

  function flush(){
    if(!vertices.length)return;
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
    geometry.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
    geometry.setAttribute('flow',new THREE.Float32BufferAttribute(flow,3));
    geometry.setAttribute('nib',new THREE.Float32BufferAttribute(nibs,4));
    if(uv)geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
    if(uv2)geometry.setAttribute('occlusionUV',new THREE.Float32BufferAttribute(cavityUVs,2));
    const layer=new THREE.Mesh(geometry,material(stroke,mesh));
    if(edit){
      geometry.setAttribute('restPosition',geometry.attributes.position.clone());
      geometry.sculptBinding=new Float32Array(binding);binding.length=0;
      fitPatch(layer,edit);
    }
    setMask(layer.material,masks);
    if(bake){
      layer.material.defines.BAKE_INK=1;
      if(bake==='finish')layer.material.defines.BAKE_FINISH=1;
      if(bake==='normalMap')layer.material.defines.BAKE_NORMAL=1;
      layer.material.depthTest=false;
      layer.material.toneMapped=false;
      layer.frustumCulled=false;
    }
    vertices.length=normals.length=nibs.length=flow.length=uvs.length=cavityUVs.length=0;
    layer.name='Pintura sobre superficie';
    layer.userData.editorRuntimeHelper=true;
    layer.raycast=()=>{};
    layers.push(layer);
  }
}

export default class SurfaceInk {
  constructor(view) {
    this.view=view;
    this.raycaster=new THREE.Raycaster();
    this.raycaster.far=8;
    this.targets=new Map();
    this.keys=new WeakMap();
    this.layers=new Map();this.paintOrder=0;
    this.edits=new Map();
    this.inverse=new THREE.Matrix4();
  }

  get comparing(){return !!this.showBase||!!this.view.workshop.studio.editor.active;}
  set comparing(value){
    this.showBase=value;
    this.showGeometry();
  }
  showGeometry(){
    const value=this.baseVisible=this.comparing;
    for(const edit of this.edits.values()){
      if(edit.mesh.geometry===(value?edit.copy:edit.base))edit.mesh.geometry=value?edit.base:edit.copy;
    }
  }
  inspect(mesh){
    if(!mesh||!this.visible(mesh)||!mesh.geometry.attributes.normal){
      if(this.clay)this.clay.visible=false;
      this.inspected=null;return;
    }
    if(!this.clay){
      this.clay=clayPreview(mesh.geometry);
      this.view.group.add(this.clay);
    }
    mesh.updateWorldMatrix(true,false);
    this.clay.visible=true;this.inspected=mesh;
    this.clay.geometry=mesh.geometry;
    this.clay.matrix.multiplyMatrices(this.inverse.getInverse(this.view.group.matrixWorld),mesh.matrixWorld);
    this.clay.matrixWorldNeedsUpdate=true;
  }
  syncSculpt(items){
    const grouped=new Map();
    for(const s of items)if(s.sculpt){
      if(!grouped.has(s.surface))grouped.set(s.surface,[]);
      grouped.get(s.surface).push(s);
    }
    this.hasSculpt=grouped.size>0;
    this.retryAt=0;
    if(!grouped.size&&!this.edits.size)return;
    if(!this.collected)this.collect();
    for(const [id,edit] of this.edits){
      if(edit.mesh!==this.targets.get(id)||![edit.copy,edit.base].includes(edit.mesh.geometry)||
        !grouped.has(id)&&!edit.preview){
        edit.dispose();this.edits.delete(id);
      }
    }
    for(const [id,commands] of grouped){
      const mesh=this.targets.get(id);
      if(!mesh){this.retryAt=performance.now()+750;continue;}
      const stamp=modelStamp(this.edits.get(id)?.base||mesh.geometry);
      const matched=commands.filter(s=>s.sculpt.model===stamp);
      if(!matched.length){
        if(this.edits.has(id)){this.edits.get(id).dispose();this.edits.delete(id);}
        continue;
      }
      if(!this.edits.has(id))this.edits.set(id,new SculptMesh(mesh));
      this.edits.get(id).sync(matched);
    }
    this.showGeometry();
  }
  beginSculpt(id){
    const mesh=this.targets.get(id);
    if(!mesh||this.comparing)return;
    let edit=this.edits.get(id);
    if(!edit){edit=new SculptMesh(mesh);this.edits.set(id,edit);}
    edit.preview=new Map();
    return edit;
  }
  collect(){
    const w=this.view.workshop,ctx=w.ctx;
    const scene=ctx.editorRoots?.[ctx.roomId] || w.studio.editor.root || ctx.scene;
    this.targets.clear();
    const register=(root,scope)=>{
      const visit=o=>{
        if(!o || o===ctx.cameraRig || o===ctx.camera || o===this.view.group ||
           o!==root && !usable(o) || background.test(o.name))return;
        if(o.isMesh && o.geometry?.attributes?.position && !o.isInstancedMesh && !o.isSkinnedMesh &&
           !o.geometry.morphAttributes?.position?.length && !o.material?.isShaderMaterial &&
           !o.userData.workshopAction && !o.userData.workshopBoard && !o.userData.workshopBrowserScreen){
          const id=keyFor(o,root,scope);
          this.targets.set(id,o);this.keys.set(o,id);
          if(o.geometry.attributes.position.count>1500)installMeshRaycast(o,getGeometryTree);
        }
        for(const child of o.children)visit(child);
      };
      visit(root);
    };
    register(scene,ctx.roomId||'room');
    for(const [id,entry] of this.view.nodes)if(entry.item.kind==='module')register(entry.node,'module:'+id);
    this.collected=true;
  }

  visible(mesh) {
    const {ctx,studio}=this.view.workshop;
    for(let o=mesh;o;o=o.parent){
      if(!o.visible || o.userData.editorGeometryReplaced)return false;
      if(o===ctx.scene || o===studio.editor.root && !ctx.scene)return true;
    }
    return false;
  }

  pick(ray,refresh=false){
    if(!ray)return;
    if(refresh || !this.collected)this.collect();
    const rc=this.raycaster;
    rc.ray.copy(ray);
    let best;
    for(const mesh of this.targets.values()){
      if(!this.visible(mesh)||mesh.material.visible===false||mesh.material.opacity===0)continue;
      mesh.updateWorldMatrix(true,false);
      const hit=rc.intersectObject(mesh,false)[0];
      if(!hit || hit.distance<.005 || !Number.isInteger(hit.faceIndex) || best && hit.distance>=best.distance)continue;
      best=hit;
    }
    if(!best)return;
    return this.contact(best);
  }

  contact(best){
    const object=best.actualObject?.isMesh?best.actualObject:best.object;
    if(!object?.isMesh||!best.point||!best.face||!Number.isInteger(best.faceIndex))return;
    if(!this.collected||!this.keys.has(object))this.collect();
    if(this.targets.get(this.keys.get(object))!==object||!this.visible(object))return;
    const local=object.worldToLocal(best.point.clone());
    if(Math.max(Math.abs(local.x),Math.abs(local.y),Math.abs(local.z))>1000)return;
    const edit=sculptureOf(object),rest=edit?.restPoint(best.faceIndex,local)||local;
    return {id:this.keys.get(object),local:rest.toArray(),world:best.point,face:edit?.originalFace(best.faceIndex)??best.faceIndex,
      uv:best.uv,materialIndex:best.face.materialIndex,
      normal:best.face.normal.clone().applyMatrix3(new THREE.Matrix3().getNormalMatrix(object.matrixWorld)).normalize()};
  }

  sample(hit){
    const material=this.targets.get(hit.id)?.material;
    return substrateColor(this.view.workshop.ctx.renderer,Array.isArray(material)?material[hit.materialIndex]:material,hit.uv);
  }

  eraseWhole(g,hit){
    if(g.erasing||!hit||hit.id!==g.surface)return;
    const w=this.view.workshop,mesh=this.targets.get(hit.id),room=w.studio.room,user=w.studio.client.user?.id;
    if(!mesh)return;
    const closest=new V(),segment=new THREE.Line3(),point=new V();
    const geometry=mesh.geometry,index=geometry.index,normals=geometry.attributes.normal;
    const cursor=mesh.localToWorld(new V().fromArray(hit.local));
    const normalMatrix=new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
    for(let i=w.items.length-1;i>=0;i--){
      const s=w.items[i];
      if(s.surface!==hit.id||(s.paintLayer||1)!==(g.paintLayer||1)||s.sculpt||s.brush==='eraser'||room&&room.hostId!==user&&s.ownerId!==user)continue;
      for(let j=0;j<s.points.length;j++){
        const edit=sculptureOf(mesh);
        const vertex=(edit?edit.localFace(s.faces[j],point.fromArray(s.points[j])):s.faces[j])*3;
        if(vertex<0)continue;
        if(normals&&point.fromBufferAttribute(normals,index?index.getX(vertex):vertex).applyMatrix3(normalMatrix).dot(hit.normal)<=0)continue;
        segment.start.fromArray(s.points[Math.max(0,j-1)]).applyMatrix4(mesh.matrixWorld);
        segment.end.fromArray(s.points[j]).applyMatrix4(mesh.matrixWorld);
        if(j)segment.closestPointToPoint(cursor,true,closest);else closest.copy(segment.end);
        const r=sketch.widthAt(s,j)*.5*(s.spread?.[j]??sketch.footprint(s.brush,s.pressure?.[j]));
        if(closest.distanceTo(cursor)>r+.002)continue;
        g.erasing=w.send('delete',{id:s.id}).catch(err=>w.studio.message(err.message)).finally(()=>{g.erasing=null;});
        return;
      }
    }
  }
  bind(node,stroke){
    node.matrixAutoUpdate=false;
    node.visible=false;
    this.layers.set(node,{stroke});
    if(stroke.brush==='eraser')this.dirty=true;
    this.update(node,this.layers.get(node));
  }
  update(node,entry){
    if(!this.collected)this.collect();
    const object=this.targets.get(entry.stroke.surface);
    const w=this.view.workshop;
    node.visible=!(w.soloPaint&&w.surfacePainting&&!w.sculpting&&(entry.stroke.paintLayer||1)!==w.paintLayer)&&!this.comparing && !!object && this.visible(object) && object!==this.inspected && object.material.visible!==false && object.material.opacity!==0;
    if(!node.visible)return;
    object.updateWorldMatrix(true,false);
    if(entry.geometry!==object.geometry || entry.object!==object){
      if(entry.mesh)this.view.disposeNode(entry.mesh);
      entry.geometry=object.geometry;entry.object=object;
      entry.mesh=surfacePatch(object,entry.stroke);
      entry.version=sculptureOf(object)?.version;
      // A new paint preview is always above prior masks. Re-evaluate masks
      // only for replaced geometry or actual eraser changes.
      if(entry.stroke.id)this.dirty=true;
      if(entry.mesh){
        // Transparent paint follows deposition order, independently of the eye.
        entry.mesh.traverse(o=>{if(o.isMesh)o.renderOrder=++this.paintOrder;});
        node.add(entry.mesh);
      }
    }
    const edit=sculptureOf(object);
    if(edit&&entry.mesh&&entry.version!==edit.version){
      entry.mesh.traverse(o=>{if(o.isMesh)fitPatch(o,edit);});
      entry.version=edit.version;
    }
    node.matrix.multiplyMatrices(this.inverse.getInverse(this.view.group.matrixWorld),object.matrixWorld);
    node.matrixWorldNeedsUpdate=true;
  }
  tick(){
    const w=this.view.workshop;
    const clay=w.sculpting&&w.sculpt.clay&&!this.comparing;
    if(!this.layers.size&&!this.edits.size&&!this.hasSculpt&&!clay&&!this.inspected)return;
    if(this.version!==w.studio.editor.changeVersion||!this.collected||this.retryAt&&performance.now()>=this.retryAt){
      this.version=w.studio.editor.changeVersion;
      this.collected=false;
      this.syncSculpt(w.items);
    }
    if(this.baseVisible!==this.comparing)this.showGeometry();
    for(const edit of this.edits.values())edit.flush();
    this.view.group.updateWorldMatrix(true,false);
    if(clay||this.inspected)this.inspect(clay&&this.targets.get(w.art.target));
    let maskCount=0;
    for(const [node,entry] of this.layers){
      if(!node.parent)this.layers.delete(node);
      else{
        this.update(node,entry);
        if(entry.stroke.brush==='eraser')maskCount++;
      }
    }
    if(!this.dirty&&this.maskCount===maskCount)return;
    this.maskCount=maskCount;this.dirty=false;
    // Only marks below a rub are affected. Repainting is always possible,
    // and undoing a rub simply drops its mask (including the live preview).
    const rubs=new Map(),room=w.studio.room;
    // Undo can reinsert a stroke below an existing mask. Bind order then
    // differs from the persisted order, which must also match GLB export.
    const order=new Map(w.items.map((s,i)=>[s.id,i]));
    const layers=[...this.layers.values()].sort((a,b)=>(a.stroke.paintLayer||1)-(b.stroke.paintLayer||1)||
      (order.get(a.stroke.id)??Infinity)-(order.get(b.stroke.id)??Infinity));
    this.paintOrder=0;
    for(const layer of layers)layer.mesh?.traverse(o=>{if(o.isMesh)o.renderOrder=++this.paintOrder;});
    for(const entry of layers.reverse()){
      const s=entry.stroke;
      if(s.brush==='eraser'){
        if(!rubs.has(s.surface))rubs.set(s.surface,[]);
        rubs.get(s.surface).push(s);
      }else if(entry.mesh){
        const masks=rubs.get(s.surface);
        if(!masks&&!entry.masked)continue;
        const data=rubSegments(entry.object,s,(masks||[]).filter(e=>e.inkAuthor?e.inkAuthor===s.inkAuthor:!room||e.ownerId===room.hostId||e.ownerId===s.ownerId));
        entry.masked=!!data.length;
        entry.mesh.traverse(o=>{if(o.isMesh)setMask(o.material,data);});
      }
    }
  }
  clear(){
    this.comparing=false;
    if(this.clay){
      this.view.group.remove(this.clay);this.clay.material.dispose();
      this.clay=this.inspected=null;
    }
    this.hasSculpt=false;this.retryAt=0;
    for(const edit of this.edits.values())edit.dispose();
    this.edits.clear();
    this.layers.clear();
    this.targets.clear();
    this.collected=false;
  }
}
