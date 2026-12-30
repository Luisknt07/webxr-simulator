import * as THREE from 'three';
import spatial from '../render-three/src/SpatialPanel.cjs';
import card from '../render-three/src/InfoMessageCard.cjs';

export const reception={id:'reception',position:[-1.79,1.22,.91],yaw:.64};

// The same 480-unit type scale, welcome badge and line fitting as Hello.
// The controls use the workshop monitor's rounded surface and full UV range.
export function lobbyConsole(root,profile,slots){
  const w=960,h=672;
  const image=document.createElement('canvas'),body=document.createElement('canvas');
  image.width=body.width=w;image.height=h;body.height=500;
  const g=image.getContext('2d');
  const map=new THREE.CanvasTexture(image);
  map.encoding=THREE.sRGBEncoding;map.anisotropy=4;
  const face=new THREE.Mesh(spatial.geometry(1.22,.854,.045),spatial.material(map,{depthWrite:true,alphaTest:.1}));
  face.name='Guía · '+profile.heading;
  face.position.fromArray(reception.position);
  face.rotation.set(-.22,reception.yaw,0,'YXZ');
  root.add(face);
  const tabs=[null,...slots.filter(Boolean)];
  let page=-1;
  const regions=[];
  function render(index){
    page=index;
    const item=tabs[index],accent=item?'#92ead9':'#c3b1ff';
    face.userData.lobbyPage=item?.id||'welcome';
    regions.length=0;
    spatial.paint(g,w,h,{radius:34,fill:item?'#142437':'#242341',stroke:accent});
    card.draw(body,{messageType:item?'guide':'welcome',title:item?.title||'Guía de la sala',
      text:item?(item.guide||profile.guide[item.id]):'Elige una pestaña para consultar las instrucciones. Usa Sala grupal para reunirte con tu equipo.',fontSize:.06,backgroundOpacity:1,
      ...(item?{accentColor:accent,backgroundColor:'#142437'}:{})});
    g.drawImage(body,0,0);
    function button(x,y,width,height,text,key,selected){
      const fill=selected?accent:'#ffffff16';
      spatial.round(g,x,y,width,height,17,fill,selected?null:'#ffffff45');
      g.font='650 31px "Segoe UI",Arial,sans-serif';g.fillStyle=selected?'#112437':'white';
      g.textAlign='center';g.textBaseline='middle';
      g.fillText(text,x+width/2,y+height/2,width-20);
      regions.push({x,y,width,height,key});
    }
    const pitch=(w-68)/tabs.length;
    tabs.forEach((row,i)=>button(40+i*pitch,534,pitch-12,99,row?.title||'Inicio','page-'+i,i===index));
    // A single explicit launch target. Reading a page never opens a portal.
    if(['measure','web','board'].includes(item?.tool)){
      g.fillStyle=accent;g.font='600 32px "Segoe UI",Arial,sans-serif';g.textAlign='right';g.fillText('En esta sala',885,78);
    }else button(491,36,420,80,item?'Entrar  →':'Sala grupal  →',item?.id||'meet',true);
    map.needsUpdate=true;
  }
  render(0);
  return {
    face,
    button(uv){
      if(!uv)return;
      const x=uv.x*w,y=(1-uv.y)*h;
      return regions.find(r=>x>=r.x&&x<=r.x+r.width&&y>=r.y&&y<=r.y+r.height)?.key;
    },
    select(key){
      const next=Number(key.slice(5));
      if(next!==page && next>=0 && next<tabs.length)render(next);
    }
  };
}
