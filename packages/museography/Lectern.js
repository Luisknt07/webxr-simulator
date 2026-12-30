import * as THREE from 'three';
import bindDesktopPanelPointer from '../render-three/src/DesktopPanelPointer.cjs';

// In-world twin of the visitor controls. Hit testing and painting use the
// same rectangles, including when an XR controller is used at an angle.
export function lectern(ctx,root,work,inspect){
  const canvas=document.createElement('canvas');
  const W=canvas.width=1200,H=canvas.height=890,g=canvas.getContext('2d');
  const map=new THREE.CanvasTexture(canvas);map.encoding=THREE.sRGBEncoding;map.anisotropy=4;
  const panel=new THREE.Mesh(new THREE.PlaneBufferGeometry(1.32,.979),new THREE.MeshBasicMaterial({map,toneMapped:false}));
  panel.position.set(-1.09,1.4,1.87);panel.rotation.set(-.13,.42,0,'YXZ');
  panel.name='Guía del museo';root.add(panel);
  const stand=new THREE.Mesh(new THREE.BoxBufferGeometry(.11,.96,.12),new THREE.MeshPhongMaterial({color:0x182828}));
  stand.name='Soporte · Guía del museo';
  stand.position.set(-1.09,.48,1.87);root.add(stand);
  let areas=[],enabled=false;
  const ray=ctx.raycontrol,key='museum-guide',active=()=>enabled&&root.visible;
  const at=uv=>uv && areas.find(r=>uv.x*W>=r.x && uv.x*W<=r.x+r.w && (1-uv.y)*H>=r.y && (1-uv.y)*H<=r.y+r.h);
  const select=hit=>{
    if(!active()||!hit)return;
    if(hit.object===panel)at(hit.uv)?.run();else inspect();
  };
  const planes=[panel,...work.children];
  const unbind=bindDesktopPanelPointer(ctx,[{planes,get active(){return active();}}],active,{
    whenLocked:true,at:(_,uv,hit)=>hit.object===panel?at(uv):'inspect',activate:(_,hit)=>select(hit)
  });
  ray.addState(key,{colliderMesh:planes,controller:'both',handTouchable:true,isSelectable:active,onSelectEnd:select});
  function paint({label,title,text,rows}){
    areas=[];
    g.fillStyle='#11252d';g.fillRect(0,0,W,H);
    g.fillStyle='#e7bc85';g.fillRect(0,0,W,11);g.textAlign='left';
    g.font='bold 34px sans-serif';g.fillText(label,50,78,1090);
    g.fillStyle='#fff5dd';g.font='bold 64px Georgia,serif';g.fillText(title,48,164,1090);
    g.font=(rows.length>=4?'36':'40')+'px sans-serif';g.fillStyle='#dcf1ed';
    let line='',y=236;
    for(const word of text.split(' ')){
      if(g.measureText(line+word).width>1092){g.fillText(line,50,y);y+=rows.length>=4?43:50;line='';}
      line+=word+' ';
    }
    g.fillText(line,50,y);
    rows.forEach((buttons,i)=>{
      const w=(1114/buttons.length)-14,y=H-24-(rows.length-i)*104;
      buttons.forEach(({text,run,on},j)=>{
        const x=50+j*(w+14);
        g.fillStyle=on?'#ffd49e':'#29505a';g.fillRect(x,y,w,90);
        g.fillStyle=on?'#11252d':'#fff';g.font='bold 38px sans-serif';g.textAlign='center';
        g.fillText(text,x+w/2,y+58,w-32);
        areas.push({x,y,w,h:90,run});
      });
    });
    map.needsUpdate=true;
  }
  function show(on,visible=true){
    panel.visible=stand.visible=visible;
    enabled=!!on&&panel.visible;
    if(enabled!==ray.currentStates.includes(ray.states[key]))enabled?ray.activateState(key):ray.deactivateState(key);
  }
  return {paint,show,dispose(){
    show(false);delete ray.states[key];unbind?.();map.dispose();
    for(const o of [panel,stand]){root.remove(o);o.geometry.dispose();o.material.dispose();}
  }};
}
