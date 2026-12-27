import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {matchSpheres} from '../../packages/render-three/workers/PanoramaStereo.mjs';
import {PhotoStops} from '../../packages/render-three/src/PhotoStops.js';

// Two cameras a known distance apart inside a textured unit sphere.
// Generate independent equirectangular observations by ray intersection.
// The second camera turns 90 degrees, putting a seam inside the overlap.
function station(z,turned=false){
  const width=640,pixels=new Uint8Array(width*width/2);
  for(let y=0;y<width/2;y++)for(let x=0;x<width;x++){
    const phi=((x+.5)/width-.5)*2*Math.PI+(turned?Math.PI/2:0);
    const elevation=(.5-(y+.5)*2/width)*Math.PI;
    const dz=-Math.cos(phi)*Math.cos(elevation);
    const t=Math.sqrt(1-z*z*(1-dz*dz))-z*dz;
    const a=t*Math.sin(phi)*Math.cos(elevation),b=t*Math.sin(elevation),c=z+t*dz;
    pixels[y*width+x]=128+46*Math.sin(79*a+31*b+34*c)+46*Math.cos(97*c-49*a+25*b)+28*Math.sin(73*b-66*c);
  }
  return {right:turned?[0,0,1]:[1,0,0],up:[0,1,0],grid:new Uint8Array(2048).fill(128),scale:.2,pixels,width};
}

test('Polar stereo recovers held-out radii across a camera rotation and around the longitude seam',()=>{
  const a=station(.1),b=station(-.1,true);
  const {data,w,h,axes}=matchSpheres({a,b,axis:[0,0,-1],compact:true});
  assert.deepEqual(axes[2],[0,0,-1]);
  let count=0,good=0,seam=0;
  for(let y=0;y<h;y++)for(let x=w/4;x<3*w/4;x++){
    const i=(y*w+x)*4;
    if(!data[i+3])continue;
    count++;
    // B/R = 0.2 at mid-travel. The two adjacent layers are at most
    // 0.05 units away from the sphere centre.
    if(Math.abs(data[i+1]-60)<=4&&Math.abs(data[i]-60)<=7&&Math.abs(data[i+2]-60)<=7){
      good++;
      if(y===0||y===h-1)seam++;
    }
  }
  assert(count>w*h*.38);
  assert(good>count*.9);
  assert(seam>w*.65);
});

test('Unrelated views, unobservable baselines and excessive separation do not produce a stereo map',()=>{
  const a=station(.1),b=station(-.1),run=()=>matchSpheres({a,b,axis:[0,0,-1],compact:true});
  b.pixels.fill(0);
  assert(!run());
  a.pixels.fill(0);
  assert(!run());
  b.scale=0;
  assert(!run());
  b.scale=.9;
  assert(!run());
});

function setup(){
  const depth={radius:4,grid:Buffer.alloc(2048,128).toString('base64')};
  const view=x=>({lens:[1.5,.9],pos:[x,0,0],photo:{right:[1,0,0],up:[0,1,0],sphere:true,depth}});
  const a=view(0),b=view(1);
  const engine={scene:new THREE.Scene(),camera:new THREE.PerspectiveCamera(),settings:{
    views:[a,b],up:'y',finish:'auto',style:'rgb',clip:[0,0,0,1,1,1],cuts:[]}};
  const stops=new PhotoStops(engine);
  stops.view=a;stops.connect(a,new THREE.Texture());stops.update(.5);
  stops.load=()=>{stops.uniforms.arrival.value=new THREE.Texture();};
  const go=dest=>stops.beginPassage(dest,engine.motion=()=>{});
  const result={data:new Uint8Array(4*32),w:4,h:8,axes:[[0,0,-1],[0,1,0],[1,0,0]]};
  return {a,b,engine,stops,go,pair:{from:a,to:b,result},u:stops.uniforms};
}

test('A late match stays out of the active move and can be reused in reverse without retaining GPU textures',()=>{
  const {a,b,engine,stops,go,pair,u}=setup();
  const trip=go(b);
  trip.progress=.3;stops.update(.1);
  stops.pairs.push(pair);stops.usePair();
  assert(!u.hasStereo.value);
  engine.motion=null;engine.camera.position.x=1;stops.update(.1);
  assert.equal(stops.view,b);
  const back=go(a);
  assert(u.hasStereo.value&&u.reverseStereo.value);
  assert.equal(u.stereoDepth.value.wrapT,THREE.RepeatWrapping);
  let releases=0;
  u.stereoDepth.value.addEventListener('dispose',()=>releases++);
  back.progress=.63;stops.update(.04);
  assert.equal(u.progress.value,.63);
  engine.camera.position.x=0;engine.motion=null;stops.update(.1);
  assert.equal(releases,1);
  assert(!u.hasStereo.value);
  assert.equal(u.stereoDepth.value,null);
  go(b);
  assert(u.hasStereo.value&&!u.reverseStereo.value);
  engine.xr={};stops.update(.1);
  assert(!u.hasStereo.value&&!stops.coversViewport);
  stops.dispose();
  assert.equal(stops.pairs.length,0);
});

test('Disposal cancels pending matches, closes image handles and ignores stale worker replies',async t=>{
  const {a,b,stops,pair}=setup();
  const original={};
  let worker,closed=0,cancelled=0;
  const mock={
    document:{baseURI:'https://localhost/workspace/'},
    Worker:class {
      constructor(){worker=this;}
      postMessage(data,images){
        assert.equal(data.type,'panorama');
        assert.equal(images.length,2);
        this.message=data;
      }
      terminate(){this.stopped=true;}
    },
    OffscreenCanvas:class {},
    createImageBitmap:async()=>({close:()=>closed++})
  };
  for(const [key,value] of Object.entries(mock)){original[key]=globalThis[key];globalThis[key]=value;}
  t.after(()=>{for(const [key,v] of Object.entries(original))if(v===undefined)delete globalThis[key];else globalThis[key]=v;});
  stops.engine.renderer={capabilities:{isWebGL2:true}};
  assert(stops.canMatch(a,b));
  assert(!stops.canMatch(a,{...b,pos:[0,0,0]}));
  assert(!stops.canMatch(a,{...b,pos:[20,0,0]}));
  const load=stops.match(a,b,{},{});
  stops.invalidate();await load;
  assert.equal(closed,1);assert(!worker);
  await stops.match(a,b,{},{});
  assert.deepEqual(worker.message.axis,[1,0,0]);
  stops.next={controller:{abort:()=>cancelled++}};
  stops.dispose();
  assert.equal(cancelled,1);
  assert(worker.stopped);
  worker.onmessage({data:pair.result});
  assert.equal(stops.pairs.length,0);
});
