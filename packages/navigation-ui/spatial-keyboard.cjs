'use strict';

const {Vector3} = require('three');
const spatial = require('./spatial-style.cjs');
const addressPanel = Object.freeze({width:1024,height:432,worldWidth:.60});

function placeAddressPanel(panel, {camera,renderer,collisionWorld}) {
  if (!camera) return;
  const xr=renderer?.xr, headset=xr?.isPresenting && xr.getCamera?.(camera);
  if (!headset) camera.updateWorldMatrix(true,false);
  const view=(headset || camera).matrixWorld;
  const eye=new Vector3().setFromMatrixPosition(view);
  const forward=new Vector3().setFromMatrixColumn(view,2).negate();
  forward.y=0;
  if (forward.lengthSq()<.01) {
    const right=new Vector3().setFromMatrixColumn(view,0);
    forward.set(right.z,0,-right.x);
  }
  forward.normalize();

  // Place once on opening at index reach, with a closer position near walls.
  const {width,height,worldWidth}=addressPanel;
  const halfWidth=worldWidth/2, halfHeight=halfWidth*height/width;
  const center=new Vector3(), corner=new Vector3();
  for (const reach of [.48,.36,.26]) {
    center.copy(eye).addScaledVector(forward,reach);
    center.y-=reach/2;
    panel.position.copy(center);
    panel.parent?.worldToLocal(panel.position);
    panel.lookAt(eye);
    panel.updateWorldMatrix(true,false);

    if (!collisionWorld?.rayBlocked) return;
    const across=new Vector3().setFromMatrixColumn(panel.matrixWorld,0).normalize();
    const up=new Vector3().setFromMatrixColumn(panel.matrixWorld,1).normalize();
    const samples=[[0,0],[-halfWidth,-halfHeight],[-halfWidth,halfHeight],[halfWidth,-halfHeight],[halfWidth,halfHeight]];
    if (samples.every(([x,y])=>!collisionWorld.rayBlocked(eye,corner.copy(center).addScaledVector(across,x).addScaledVector(up,y)))) return;
  }
}

function key(value, label, weight = 1) { return {value, label, weight}; }

const letters = ['1234567890', 'qwertyuiop', 'asdfghjklñ', 'zxcvbnm.-_/'];
const symbols = ['!@#$%^&*()', '[]{}<>+?=/\\', '.,:;~`|"\'¿¡', 'áéíóúüñ'];

function layout({mode, shift, field, y, done}) {
  const punctuation = mode === 'symbols';
  const rows = (punctuation ? symbols : letters).map((row,index) => Array.from(row, (value,column) => ({
    ...key(value,shift ? value.toUpperCase() : value), id: index+':'+column
  })));
  rows[3].unshift(key('shift','Mayús',1.45));
  const shortcuts = field === 'url' ? [key('https://','https://',1.2),key('.com','.com',.95),key(' ','Espacio',1.35)]
    : [key(' ','Espacio',2.15)];
  rows.push([key('symbols',punctuation?'ABC':'123 / @',1.35),key('left','←',.76),key('right','→',.76),
    ...shortcuts,key('delete','⌫',.85),key('clear','Vaciar',1.12),key('done',done,1.66)]);
  return rows.flatMap((row,index) => {
    const gap=8,unit=(932-gap*(row.length-1))/row.reduce((sum,button)=>sum+button.weight,0);
    const keyWidth=Math.min(unit,90);
    const fullWidth=row.reduce((sum,button)=>sum+button.weight*keyWidth,0)+gap*(row.length-1);
    let x=(1024-fullWidth)/2;
    return row.map(button => {
      const width=button.weight*keyWidth;
      const position={...button,id:'key:'+(button.id || button.value),x,y:y+index*60,width,height:52};
      x+=width+gap;
      return position;
    });
  });
}

function edit(value, cursor, action, maximum) {
  const chars=Array.from(value), position=Math.max(0,Math.min(chars.length,cursor ?? chars.length));
  if (action === 'left') return {value,cursor:Math.max(0,position-1)};
  if (action === 'right') return {value,cursor:Math.min(chars.length,position+1)};
  if (action === 'clear') return {value:'',cursor:0};
  if (action === 'delete') {
    if (!position) return {value,cursor:0};
    chars.splice(position-1,1);
    return {value:chars.join(''),cursor:position-1};
  }
  if (value.length+action.length > maximum) return {value,cursor:position};
  const inserted=Array.from(action);
  chars.splice(position,0,...inserted);
  return {value:chars.join(''),cursor:position+inserted.length};
}

function display(value, cursor, {masked=false,active=false,limit=52}={}) {
  const chars=Array.from(value,character=>masked?'•':character);
  const at=Math.max(0,Math.min(cursor ?? chars.length,chars.length));
  const start=active?Math.max(0,Math.min(at-limit+8,chars.length-limit)):0;
  const end=Math.min(chars.length,start+limit), visible=chars.slice(start,end);
  if(active)visible.splice(at-start,0,'│');
  return (start?'…':'')+visible.join('')+(end<chars.length?'…':'');
}

function paintAddress(d, {note=false,value='',cursor,mode,shift,done='Abrir',busy=false,readOnly=false,error='',hovered=[],pressed=[]}) {
  const {width,height}=addressPanel, colors=spatial.colors;
  if (d.clearRect) d.clearRect(0,0,width,height);
  spatial.round(d,2,2,width-4,height-4,28,colors.bg,colors.border,2);
  spatial.round(d,46,26,854,62,12,'#101925',colors.accent,2);
  d.textAlign='left';
  d.textBaseline='middle';
  d.font='500 28px Arial';
  d.fillStyle=value ? colors.text : colors.dim;
  d.fillText(value ? display(value,cursor,{active:true,limit:56}) : note?'Texto de la nota':'Dirección HTTPS',66,57,814);

  const buttons=[{id:'close',value:'close',label:'×',x:910,y:26,width:68,height:62},
    ...layout({mode,shift,field:note?'text':'url',y:106,done})];
  const regions=buttons.map(button=>{
    const {id,value:action,label,x,y,width,height}=button;
    const accent=action==='done', disabled=id!=='close'&&(busy||readOnly||accent&&!value.trim());
    const over=!disabled&&hovered.includes(id), down=!disabled&&pressed.includes(id);
    const fill=disabled ? colors.disabled : accent ? (down?'#83dbbf':over?'#c1f6e6':colors.accent)
      : down ? '#43576d' : over ? colors.active : colors.card;
    const highlighted=over||action==='shift'&&shift;
    spatial.round(d,x,y,width,height,11,fill,highlighted?colors.accent:colors.border,highlighted?2:1);
    d.textAlign='center';
    d.font=(accent?'700 ':'500 ')+(id==='close'?34:label.length>4?22:28)+'px Arial';
    d.fillStyle=disabled?colors.dim:accent?colors.dark:colors.text;
    d.fillText(label,x+width/2,y+height/2,width-12);
    return {...button,key:id,disabled};
  });
  if (error||busy) {
    d.textAlign='left';
    d.font='500 21px Arial';
    d.fillStyle=error?'#ffd4bd':colors.accent;
    d.fillText(error||'Cargando…',46,416,932);
  }
  d.textBaseline='alphabetic';
  return regions;
}

module.exports={layout,edit,display,addressPanel,placeAddressPanel,paintAddress};
