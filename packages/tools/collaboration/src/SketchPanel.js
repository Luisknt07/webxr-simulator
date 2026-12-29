import {formats} from './Artwork.js';
import SketchCursor from './SketchCursor.js';
import {paintStroke} from './SketchRender.js';
import sketch from '../shared/sketch.cjs';
import mountGuides from './SketchGuides.js';
import PaintLayer from './PaintLayer.js';
import pigmentPanel from './PigmentPanel.js';
import mountLayers from './LayerPanel.js';

const icons={
 layers:'m2 8 10-5 10 5-10 5zM2 12l10 5 10-5M2 16l10 5 10-5',
 up:'M12 20V4M5 11l7-7 7 7',down:'M12 4v16M5 13l7 7 7-7',
 duplicate:'M8 8h12v13H8zM4 16H3V3h12v1',
 trash:'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
 check:'m4 12 5 5L20 6',eye:'M2 12Q12-2 22 12Q12 26 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
 blind:'m3 3 18 18M9 6q7-2 13 6l-3 3M5 8l-3 4q7 9 14 6',
 locked:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
 unlocked:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0',
 redo:'M15 5l6 6-6 6m6-6H10q-6 0-6 7',
 expand:'M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6M4 4l6 6m4 4 6 6',
 plus:'M5 12h14M12 5v14',move:'M12 2v20M2 12h20M8 6l4-4 4 4M8 18l4 4 4-4M6 8l-4 4 4 4M18 8l4 4-4 4',
 marker:'M4 16 15 5l4 4L8 20H4zm9-9 4 4m-12 5 3 3m8-15 2-2 4 4-2 2M3 22h13',
 pencil:'m3 21 2-6L17 3a2 2 0 0 1 3 3L8 19zm2-6 3 4m6-13 4 4M3 21l3-1',
 brush:'M9 13C12 9 18 2 21 3c1 2-5 10-9 12Zm-1 1c-5-1-3 5-6 6 6 2 10-1 9-4m-6 4 2-2',
 oil:'M4 18l6-6 5 5-6 5H4zm7-8 7-8 4 4-6 8zm-5 9 2-2',
 highlight:'M4 20h15M6 16l3-4 4 4-4 2H6zm3-4 7-9 6 6-9 7',
 spray:'M7 10h11v11H7zM7 10l3-3h5l3 3m-7-4V3h3v3M7 4H6M3 2h.2M3 6h.2M7 16h11',
 free:'M2 16C8-4 16 2 8 14S8 21 14 13s3 9 8 0',
 line:'M4 20 20 4',arrow:'M4 20 19 5M8 5h11v11',rect:'M3 5h18v14H3z',
 ellipse:'M22 12a10 8 0 1 1-20 0 10 8 0 1 1 20 0',triangle:'M12 3 22 20H2Z',
 note:'M4 3h16v12l-6 6H4zM14 21v-6h6M8 8h8m-8 4h4',erase:'m3 14 11-11 7 7-10 10H8zm4-4 7 7m-4 3h11',
 undo:'M9 5 3 11l6 6M3 11h11q6 0 6 7',shrink:'M5 12h14',close:'m6 6 12 12M6 18 18 6',
 logo:'M4 16 16 4l4 4L8 20H4zm9-9 4 4M4 8V2M1 5h6M16 19h6m-3-3v6',
 solid:'M2 12h20',dash:'M2 12h4m4 0h4m4 0h4',dot:'M2 12h.1m5 0h.1m5 0h.1m5 0h.1m4 0h.1',
 dashdot:'M2 12h5m4 0h.1m4 0h6'
};
const svg='http://www.w3.org/2000/svg';
function icon(parent,name) {
  const doc=parent.ownerDocument,node=doc.createElementNS(svg,'svg'),path=doc.createElementNS(svg,'path');
  node.setAttribute('viewBox','0 0 24 24');node.setAttribute('aria-hidden','true');path.setAttribute('d',icons[name]||name);
  node.appendChild(path);parent.appendChild(node);
}
function add(root,tag,cls,label){
  const el=root.ownerDocument.createElement(tag);
  if(cls)el.className=cls;
  if(label)el.textContent=label;
  root.appendChild(el);return el;
}
function button(root,label,run,name,caption=false) {
  const el=add(root,'button');el.type='button';el.title=label;el.setAttribute('aria-label',label);
  if(name)icon(el,name);
  if(!name||caption)add(el,'span','',label);
  el.addEventListener('click',run);return el;
}
function range(root,label,min,max,step,onchange) {
  const row=add(root,'label','sk-range',label);
  const slider=add(row,'input');slider.type='range';slider.dataset.walkKeys='true';slider.min=min;slider.max=max;slider.step=step;
  slider.setAttribute('aria-label',label);
  slider.oninput=()=>onchange(Number(slider.value));
  const value=add(row,'output');
  return (n,suffix,limit=max,name=label,minimum=min)=>{
    if(slider.min!==String(minimum))slider.min=minimum;
    if(slider.max!==String(limit))slider.max=limit;
    if(row.firstChild.nodeValue!==name){row.firstChild.nodeValue=name;slider.setAttribute('aria-label',name);}
    slider.value=n;value.textContent=n+suffix;
  };
}
const pressed=(el,on)=>el.setAttribute('aria-pressed',String(on));
export default class SketchPanel {
  constructor(workshop) {
    this.w=workshop;this.dom=workshop.dom;
    this.cursor=new SketchCursor(this);
    this.wheel=e=>{
      const g=workshop.gesture;
      if(e.ctrlKey||e.metaKey||!g?.dynamics?.wheel(g,e.deltaY*(e.deltaMode?40:1)))return;
      e.preventDefault();e.stopPropagation();
    };
    this.dom.defaultView.addEventListener('wheel',this.wheel,{capture:true,passive:false});
    this.wallWidth=12;this.wallTilt=0;this.wallOpacity=1;
    this.keyDown=e=>{
      if((e.ctrlKey||e.metaKey)&&!e.altKey&&!e.isComposing&&!e.defaultPrevented&&
         ['KeyZ','KeyY'].includes(e.code)&&!this.wall&&this.canAdjust(e.target,true)){
        e.preventDefault();e.stopImmediatePropagation();this.dropKeys();
        const redo=e.shiftKey||e.code==='KeyY';
        if(!workshop.gesture)this.run(()=>redo?workshop.redoInk():workshop.undoInk());
        return;
      }
      if(e.code==='KeyB'&&!this.wall&&this.canAdjust(e.target)&&!e.repeat&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&!e.shiftKey&&
         !e.isComposing&&!e.defaultPrevented&&!workshop.gesture&&(workshop.mode!=='pen3d'||workshop.surfacePainting)){
        e.preventDefault();e.stopImmediatePropagation();this.dropKeys();
        if(workshop.erasing)workshop.setMode(workshop.surfacePainting?'pen3d':'draw');
        else workshop.useEraser();
        return;
      }
      const match=/^(?:Digit|Numpad)([0-5])$/.exec(e.code);
      const digit=match?Number(match[1]):/^[0-5]$/.test(e.key)?Number(e.key):null;
      const key=digit===5?0:digit;
      const paint=workshop.activePaint;
      if(e.shiftKey&&(key===3||key===4)&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.isComposing&&!e.defaultPrevented&&
         !this.wall&&!workshop.gesture&&paint?.angle!=null&&this.canAdjust(e.target)){
        e.preventDefault();e.stopImmediatePropagation();this.dropKeys();
        paint.angle=Math.max(-90,Math.min(90,paint.angle+(key===3?-5:5)));
        this.cursor.feedbackUntil=performance.now()+1350;
        this.sync();return;
      }
      if(key==null||e.ctrlKey||e.altKey||e.metaKey||e.shiftKey||e.isComposing||e.defaultPrevented||
        !this.canAdjust(e.target))return;
      e.preventDefault();e.stopImmediatePropagation();
      if(e.repeat)return;
      this.heldKey=key?{key,code:e.code||e.key,next:performance.now()+245}:null;
      this.adjustTip(key);
    };
    this.keyUp=e=>{
      if((e.code||e.key)===this.heldKey?.code)this.heldKey=null;
    };
    this.dropKeys=()=>{this.heldKey=null;};
    const win=this.dom.defaultView;
    win.addEventListener('keydown',this.keyDown,true);
    win.addEventListener('keyup',this.keyUp,true);
    win.addEventListener('blur',this.dropKeys);
    this.dom.addEventListener('visibilitychange',this.dropKeys);
    this.root=add(this.dom.body,'aside','st-sketch');
    this.root.hidden=true;
    this.root.setAttribute('aria-label','Sketch · Herramientas de dibujo');
    for(const type of ['pointerdown','pointerup','touchstart','touchend','mousedown','mouseup','click','wheel','keydown','keyup']){
      this.root.addEventListener(type,e=>{
        // Key releases must reach the movement controller even if focus
        // changed between pressing and releasing the key.
        if((type==='keydown'||type==='keyup') && /^(Key[WASDQE]|ShiftLeft|ShiftRight|Arrow(Left|Right|Up|Down))$/.test(e.code)){
          if(type==='keyup' || e.target!==this.text && e.target!==this.artName && e.target.type!=='text' && !this.sheet && !e.defaultPrevented)return;
        }
        e.stopPropagation();
        if(type==='keydown' && e.key==='Escape'){this.expanded=false;this.sync();}
      });
    }
    this.launch=button(this.root,'Sketch',()=>this.open(),'logo',true);
    this.launch.className='sk-launch';
    this.chip=add(this.launch,'i');
    this.nav=add(this.root,'div','sk-nav');
    const row=add(this.nav,'div','sk-row sk-tabs');
    this.drawMode=button(row,'Dibujar',()=>this.explore(false),'pencil',true);
    const turn=this.turn=button(row,'Moverme',e=>{
      if(!e.detail||!moved)this.explore(true);
    },'move',true);
    this.navHint=add(this.nav,'div','sk-nav-hint');
    let moved=false;
    turn.className='sk-turn';
    let drag;
    turn.onpointerdown=e=>{
      if(drag||e.button!==0)return;
      moved=false;
      turn.setPointerCapture(e.pointerId);
      drag={id:e.pointerId,x:e.clientX,y:e.clientY};
    };
    turn.onpointermove=e=>{
      if(drag?.id!==e.pointerId)return;
      if(!moved && Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<5)return;
      moved=true;
      workshop.rotateView(e.clientX-drag.x,e.clientY-drag.y,.005);
      drag.x=e.clientX;drag.y=e.clientY;
    };
    turn.onlostpointercapture=()=>{drag=null;};
    turn.onkeydown=e=>{
      const step={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
      if(step){e.preventDefault();workshop.rotateView(...step,.1);}
    };
    this.zoomButton=button(this.root,'Ampliar pizarra',()=>this.enlarge(),'expand');
    this.zoomButton.className='sk-zoom';
    this.panel=add(this.root,'div','sk-panel');
    const header=add(this.panel,'div','sk-head');icon(header,'logo');
    add(header,'strong','','Sketch');
    this.status=add(header,'span');
    button(header,'Minimizar',()=>{this.expanded=false;this.sync();},'shrink');
    this.done=button(header,'Terminar dibujo',()=>{this.expanded=false;workshop.setMode('select');},'close');
    this.modes=add(this.panel,'div','sk-row sk-tabs');
    this.tabs=['draw','pen3d','erase'].map((mode,i)=>button(this.modes,['Pizarra','Lápiz 3D','Borrar'][i],()=>{
      this.showArt(false);
      if(mode==='erase')workshop.useEraser();else workshop.setMode(mode);
      this.sync();
    }));
    this.artTab=button(this.modes,'Obras',()=>this.showArt(this.artBox.hidden));
    this.mountArtwork();
    this.spaces=add(this.panel,'div','sk-row sk-tabs sk-space');
    this.layers=mountLayers(this,{add,button,range,pressed});
    this.surfaceButton=button(this.spaces,'Superficie',()=>workshop.setSurfaceMode(true));
    this.sculptButton=button(this.spaces,'Esculpir',()=>workshop.setSculpt(workshop.sculpt.tool));
    this.airButton=button(this.spaces,'En el aire',()=>workshop.setSurfaceMode(false));
    this.sculptBox=add(this.panel,'section','sk-sculpt');
    const sculptTools=add(this.sculptBox,'div','sk-sculpt-tools');
    const sculptIcons={
      raise:'M2 17h3c3 0 2-10 7-10s4 10 7 10h3M12 1v3m-2-1 2-2 2 2',
      carve:'M2 7h3c3 0 2 10 7 10s4-10 7-10h3M12 3v8m-3-3 3 3 3-3',
      smooth:'M2 7l4-3 4 5 5-6 3 4 4-2M2 16q5-4 10 0t10 0',
      grab:icons.move,restore:icons.undo,refine:'M3 3h18v18H3zM3 12h18M12 3v18M3 3l18 18M21 3 3 21'
    };
    const toolButtons=Object.entries(sketch.sculptTools).map(([key,[label,hint]])=>{
      const b=button(sculptTools,label,()=>workshop.setSculpt(key));
      icon(b,sculptIcons[key]);
      b.prepend(b.lastChild);b.dataset.sculpt=key;b.title=hint;
      return b;
    });
    const help=add(this.sculptBox,'p','sk-hint');
    const size=range(this.sculptBox,'Diámetro',10,400,5,n=>{workshop.sculpt.width=n/1000;this.sync();});
    const power=range(this.sculptBox,'Fuerza',1,100,1,n=>{workshop.sculpt.strength=n/100;this.sync();});
    const powerRow=this.sculptBox.lastChild;
    const sculptKeys=add(this.sculptBox,'div','sk-shortcuts');
    for(const [key,label] of [['1 / 2','Tamaño'],['3 / 4','Fuerza'],['5','Reiniciar']]){
      const line=add(sculptKeys,'span');add(line,'kbd','',key);line.append(label);
    }
    this.sculptActions=add(this.sculptBox,'div','sk-row');
    button(this.sculptActions,'Pintar',()=>workshop.setSurfaceMode(true),'brush',true);
    const clay=button(this.sculptActions,'Arcilla',()=>workshop.toggleClay());
    clay.title='Inspecciona el relieve con luz lateral. La copia conserva sus materiales.';
    this.syncSculpt=()=>{
      const s=workshop.sculpt;
      pressed(clay,!!s.clay);
      this.status.textContent=sketch.sculptTools[s.tool][0];
      for(const b of toolButtons)pressed(b,b.dataset.sculpt===s.tool);
      help.textContent=sketch.sculptTools[s.tool][1];
      powerRow.hidden=s.tool==='refine';
      sculptKeys.children[1].hidden=powerRow.hidden;
      size(Math.round(s.width*1000),' mm');power(Math.round(s.strength*100),' %');
    };
    this.rubber=add(this.panel,'div','sk-rubber');
    const eraseModes=add(this.rubber,'div','sk-row sk-tabs');
    const rubber=workshop.eraser;
    this.rub=button(eraseModes,'Frotar',()=>{rubber.whole=false;this.sync();},'erase',true);
    this.whole=button(eraseModes,'Trazo completo',()=>{rubber.whole=true;this.sync();});
    const rubOptions=this.rubOptions=add(this.rubber,'div');
    const presets=add(rubOptions,'div','sk-row sk-presets');
    for(const [name,width,opacity,hardness] of [['Detalle',.003,1,1],['Suave',.014,.4,.2],['Amplio',.045,.85,.68]]){
      button(presets,name,()=>{Object.assign(rubber,{width,opacity,hardness,angle:0});this.sync();});
    }
    this.rubWidth=range(rubOptions,'Tamaño',.2,120,.2,n=>{rubber.width=n/1000;this.sync();});
    this.strength=range(rubOptions,'Intensidad',10,100,5,n=>{rubber.opacity=n/100;this.sync();});
    this.hardness=range(rubOptions,'Dureza',0,100,5,n=>{rubber.hardness=n/100;this.sync();});
    this.resume=button(this.rubber,'Volver al pincel',()=>workshop.setMode(workshop.surfacePainting?'pen3d':'draw'),'brush',true);
    this.tools=add(this.panel,'div','sk-options');
    const choices=(root,items,key,fn,caption=false)=>{
      const row=add(root,'div','sk-row sk-'+key);
      const nodes=Object.entries(items).map(([id,label])=>{
        const el=button(row,label,()=>{fn(id);this.sync();},id,caption);
        el.dataset.sketch=id;return [el,id];
      });
      return ()=>nodes.forEach(([el,id])=>pressed(el,workshop[key]===id));
    };
    this.brush=choices(this.tools,sketch.brushes,'brush',id=>workshop.setBrush(id),true);
    this.shape=choices(this.tools,sketch.shapes,'shape',id=>workshop.setShape(id));
    this.pigments=pigmentPanel(this,{add,button,range,pressed});
    this.noteBox=add(this.panel,'div','sk-note');
    this.text=add(this.noteBox,'textarea');this.text.rows=2;this.text.maxLength=100;
    this.text.placeholder='Escribe y toca la pizarra';this.text.setAttribute('aria-label','Texto de la nota');
    this.text.oninput=()=>{workshop.noteText=this.text.value;};
    this.text.onfocus=()=>{workshop.ctx.input?.reset?.();if(this.text.value==='Nota')this.text.select();};
    const edits=add(this.noteBox,'div','sk-row');
    button(edits,'Nueva',()=>{workshop.note=null;workshop.noteText='';this.sync();this.text.focus();});
    this.apply=button(edits,'Aplicar',()=>this.run(()=>workshop.editNote(workshop.note)));
    this.remove=button(edits,'Eliminar',()=>this.run(()=>workshop.send('delete',{id:workshop.note.id})));
    this.style=add(this.panel,'div','sk-options');
    this.line=choices(this.style,sketch.lines,'line',id=>{workshop.line=id;});
    this.sample=add(this.style,'canvas','sk-sample');this.sample.width=500;this.sample.height=64;
    const shortcuts=add(this.style,'div','sk-shortcuts');
    for(const [key,label] of [['1','Afinar'],['2','Ampliar'],['3','Inclinar'],['4','Enderezar'],['5','Restablecer']]){
      const item=add(shortcuts,'span');
      add(item,'kbd','',key);item.append(label);
    }
    this.toggleHint=add(shortcuts,'span');
    add(this.toggleHint,'kbd','','B');this.toggleHint.append('Borrador');
    this.rotateHint=add(shortcuts,'span');
    add(this.rotateHint,'kbd','','Mayús + 3 / 4');this.rotateHint.append('Girar canto');
    this.width=range(this.style,'Grosor',.2,40,.2,n=>{if(this.wall)this.wallWidth=n;else workshop.width=n/1000;this.sync();});
    this.opacity=range(this.style,'Opacidad',10,100,5,n=>{if(this.wall)this.wallOpacity=n/100;else workshop.opacity=n/100;this.sync();});
    const options=(root,title,values,key)=>{
      const label=add(root,'label','sk-select',title),select=add(label,'select');
      select.setAttribute('aria-label',title);
      for(const [id,text] of Object.entries(values))add(select,'option','',text.label||text).value=id;
      select.onchange=()=>{
        if(key==='finish')workshop.setFinish(select.value);
        else if(key==='tipMode')workshop.setTip(select.value);
        else workshop[key]=select.value;
        select.blur();this.sync();
      };
      return select;
    };
    this.tipMode=options(this.style,'Punta',{natural:'Natural',fine:'Afinada',uniform:'Uniforme'},'tipMode');
    this.techniques=add(this.panel,'div','sk-techniques');
    const techniques=[
      ['Grafito de detalle','pencil',.8,.85,'multiply','fine'],
      ['Sfumato · difuminar','brush',28,.55,'sfumato','natural'],
      ['Sombra suave','spray',38,.25,'multiply','fine'],
      ['Luz difusa','spray',24,.25,'screen','fine'],
      ['Veladura de color','brush',22,.3,'soft-light','natural'],
      ['Óleo de fondo','oil',38,.85,'normal','uniform'],
      ['Pincel de detalle','brush',1.6,.9,'normal','fine']
    ];
    const preset=add(add(this.techniques,'label','sk-select','Técnica'),'select');
    preset.setAttribute('aria-label','Técnica de pintura');
    add(preset,'option','','Aplicar ajuste…');
    for(const [title] of techniques)add(preset,'option','',title);
    preset.onchange=()=>{
      if(!preset.selectedIndex)return;
      const [,brush,mm,opacity,blend,tipMode]=techniques[preset.selectedIndex-1];
      preset.selectedIndex=0;preset.blur();
      workshop.setBrush(brush);
      Object.assign(workshop,{shape:'free',line:'solid',width:mm/1000,opacity,blend,tipMode});
      this.sync();
    };
    this.tones=add(this.panel,'div','sk-tones');
    this.blend=options(this.tones,'Mezcla',sketch.blends,'blend');
    this.picker=button(this.tones,'Cuentagotas',()=>{workshop.pickingColor=!workshop.pickingColor;this.sync();});
    this.surfaceLayers=add(this.panel,'div','sk-row');
    this.panel.insertBefore(this.surfaceLayers,this.style);
    this.surfaceSelect=add(this.surfaceLayers,'select');
    this.surfaceSelect.setAttribute('aria-label','Capa de pintura de la escultura');
    for(let i=1;i<=8;i++)add(this.surfaceSelect,'option','','Capa 3D '+i+(i===1?' · Base':'')).value=i;
    this.surfaceSelect.onchange=()=>{workshop.setPaintLayer(Number(this.surfaceSelect.value));this.surfaceSelect.blur();};
    this.isolate=button(this.surfaceLayers,'Aislar capa',()=>{workshop.soloPaint=!workshop.soloPaint;this.sync();});
    this.isolate.title='Solo en tu vista. El GLB incluye las ocho capas.';
    this.material=add(this.panel,'div','sk-material');
    this.panel.insertBefore(this.material,this.style);
    const finishes=add(this.material,'div','sk-coatings');
    this.coats=Object.entries(sketch.coatings).map(([kind,p])=>{
      const b=button(finishes,p.label,()=>workshop.setCoating(kind));
      b.dataset.coat=kind;b.title=p.hint;
      if(p.color)b.style.setProperty('--pigment',p.color);
      return b;
    });
    this.coatHint=add(this.material,'div','sk-hint');
    const controls=add(this.material,'div','sk-row');
    const adjust=button(controls,'Material',()=>{this.coatOptions.hidden=!this.coatOptions.hidden;this.sync();});
    this.sampleCoat=button(controls,'Tomar tono',()=>{
      workshop.pickingColor=!workshop.pickingColor;
      if(workshop.pickingColor&&win.matchMedia?.('(pointer: coarse), (max-width: 750px)').matches)this.expanded=false;
      this.sync();
    });
    this.sampleCoat.title='Toca una zona para tomar su color de base sin pintura ni reflejos.';
    const original=this.original=button(controls,'Ver original',()=>{});
    this.paintActions=controls;
    original.title='Mantén pulsado para ver la forma y el color originales';
    const compare=on=>{
      workshop.view.ink.comparing=on;pressed(original,on);
      this.root.classList.toggle('sk-comparing',on);
      original.querySelector('span').textContent=on?'Original':'Ver original';
    };
    original.onpointerdown=e=>{if(!e.button){original.setPointerCapture(e.pointerId);compare(true);}};
    original.onkeydown=e=>{if(e.key===' '||e.key==='Enter')compare(true);};
    original.onblur=original.onkeyup=original.onpointercancel=original.onlostpointercapture=
      original.onpointerup=this.endCompare=()=>compare(false);
    win.addEventListener('blur',this.endCompare);
    this.coatOptions=add(this.material,'div','sk-coat-options');this.coatOptions.hidden=true;
    this.finish=options(this.coatOptions,'Acabado',sketch.finishes,'finish');
    this.finish.title='Cambiar el acabado vuelve al modo libre y conserva tu color.';
    const scales=Object.entries(sketch.coatingFields).map(([key,label])=>
      [key,range(this.coatOptions,label,0,100,1,n=>workshop.adjustCoating(key,n/100))]);
    this.syncCoat=()=>{
      const kind=workshop.coating?.kind||'plain';
      for(const el of this.coats)pressed(el,el.dataset.coat===kind);
      pressed(this.sampleCoat,!!workshop.pickingColor);
      this.coatHint.textContent=workshop.pickingColor?'Toca la escultura para copiar el color de base.':sketch.coatings[kind].hint;
      adjust.setAttribute('aria-expanded',String(!this.coatOptions.hidden));
      this.finish.value=workshop.finish;
      for(const [key,show] of scales)show(Math.round(workshop.coatingValue(key)*100),' %');
    };
    this.depthRow=add(this.panel,'div');
    this.depth=range(this.depthRow,'Distancia',.25,5,.05,n=>{workshop.depth=n;this.sync();});
    this.palette=add(this.panel,'div','sk-colors');
    this.swatches=[...sketch.colors,...sketch.papers].map(hex=>{
      const el=button(this.palette,hex,()=>this.setColor(hex));
      el.textContent='';el.style.background=hex;return el;
    });
    const footer=add(this.panel,'div','sk-row sk-foot');
    this.panel.insertBefore(footer,this.spaces);
    const custom=add(this.panel,'label','sk-custom');
    this.color=add(custom,'input');this.color.type='color';this.color.dataset.walkKeys='true';this.color.setAttribute('aria-label','Color personalizado');
    this.hex=add(custom,'span');
    this.color.oninput=()=>this.setColor(this.color.value);
    this.undo=button(footer,'Deshacer',()=>this.run(()=>workshop.undoInk()),'undo',true);
    this.redo=button(footer,'Rehacer',()=>this.run(()=>workshop.redoInk()),'redo',true);
    this.undo.title='Deshacer · Ctrl + Z';this.redo.title='Rehacer · Ctrl + Y o Ctrl + Mayús + Z';
    this.assist=button(footer,'Guías',()=>{
      this.expanded=!!this.dom.defaultView?.matchMedia?.('(min-width: 1030px)')?.matches;
      this.enlarge();this.sync();
    },'expand',true);
    this.assist.className='sk-assist';this.assist.title='Guías, espejo y foto de referencia';
    this.tip=add(this.panel,'div','sk-hint');
    this.drawButton=button(this.panel,'Volver a dibujar',()=>{this.expanded=false;this.sync();},'pencil',true);
    this.drawButton.className='sk-return';
    this.sync();
  }
  mountArtwork(){
    const w=this.w,art=w.art;
    const section=this.artBox=add(this.panel,'section','sk-art');
    section.hidden=true;
    const label=(text,tag='select')=>{
      const row=add(section,'label','',text),input=add(row,tag);
      input.setAttribute('aria-label',text);
      return input;
    };
    add(section,'div','sk-title','Tamaño del lienzo en cm');
    const sizes=add(section,'div','sk-sizes');
    let format='landscape';
    for(const [key,size] of formats){
      const choose=button(sizes,size,()=>{
        format=key;
        for(const child of sizes.children)pressed(child,child===choose);
      });
      const symbol=add(choose,'i'),[x,y]=size.split(' × ').map(parseFloat);
      symbol.style.width=Math.round(26*x/Math.max(x,y))+'px';
      symbol.style.height=Math.round(26*y/Math.max(x,y))+'px';
      choose.dataset.format=key;
      choose.firstElementChild.textContent=x+'×'+y;
      choose.firstElementChild.before(symbol);
      pressed(choose,key===format);
    }
    const name=this.artName=label('Nombre de la obra','input');
    name.maxLength=70;name.placeholder='Sin título';
    const go=async fn=>{
      if(this.working)return;
      this.working=true;message.textContent='Preparando la obra…';
      try{message.textContent=await fn()||'';}
      catch(error){message.textContent=error.message;}
      finally{this.working=false;}
    };
    const create=button(section,'Crear lienzo',()=>go(async()=>{
      await art.create(format,name.value);this.showArt(false);
    }));
    create.className='sk-create';
    const study=button(section,'Practicar con paisaje · 10 capas',()=>go(async()=>{
      await art.openStudy();
      this.showArt(false);
      this.layers(false,true);
    }),'layers',true);
    const targets=label('Obra en esta sala');
    const actions=add(section,'div','sk-row');
    const use=button(actions,'Editar',()=>go(()=>{
      if(w.items.some(i=>i.canvasFormat&&i.id===targets.value))art.focus(targets.value);
      else{art.target=targets.value;w.setMode('pen3d');w.setSurfaceMode(true);}
      this.showArt(false);
    }));
    const save=button(actions,'Guardar copia',()=>go(async()=>{
      await art.save(targets.value,name.value);await list();
      return 'Copia editable guardada en este navegador.';
    }));
    const quality=label('Lado mayor del PNG');
    for(const px of [2048,4096,8192])add(quality,'option','',px+' px'+(px===8192?' · alta memoria':'')).value=px;
    quality.value='4096';
    quality.onchange=()=>{targets.onchange();message.textContent=quality.value==='8192'?'8K requiere memoria adicional. Usa 4096 px en móviles y visores.':'';};
    const download=button(section,'Descargar',()=>go(async()=>{
      await art.download(targets.value,name.value,Number(quality.value));
      return 'Descarga preparada.';
    }));
    const files=add(section,'div','sk-row');
    const backup=button(files,'Descargar editable',()=>go(async()=>{
      await art.backup(targets.value,name.value);
      return 'Copia .sketch.json preparada. Para esculturas conserva también la malla original.';
    }));
    const picker=add(section,'input');picker.type='file';picker.accept='.json,application/json';picker.hidden=true;
    const loadFile=button(files,'Importar obra',()=>picker.click());
    picker.onchange=()=>go(async()=>{
      const file=picker.files[0];picker.value='';
      if(!file)return;
      await art.importFile(file);this.showArt(false);
    });
    const clear=button(section,'Guardar y volver al original',()=>go(async()=>{
      await art.original(targets.value);
      this.showArt(false);
      w.studio.message('Pintura guardada en Mis copias. La escultura vuelve a su estado original.');
    }));
    const copies=label('Mis copias en este navegador');
    const restore=button(section,'Abrir como copia',()=>go(async()=>{
      await art.reopen(keys[copies.selectedIndex]);this.showArt(false);
    }));
    const message=add(section,'div','sk-hint');
    message.setAttribute('role','status');
    let keys=[];
    const list=async()=>{
      const next=await art.list();
      keys=next;copies.replaceChildren();
      for(const key of keys)add(copies,'option','',key[3]+' · '+new Date(key[1]).toLocaleString('es'));
      if(!keys.length)add(copies,'option','','Aún no hay copias');
      restore.disabled=!keys.length||!art.canImport;
      restore.textContent=w.roomId?(art.canImport?'Compartir copia en la sala':'El anfitrión puede importar'):'Abrir como copia';
    };
    targets.onchange=()=>{
      const board=w.items.find(i=>i.canvasFormat&&i.id===targets.value);
      name.value='';
      name.placeholder='Título para el lienzo o la copia';
      backup.disabled=use.disabled=save.disabled=download.disabled=!targets.value;
      quality.parentElement.hidden=!board;loadFile.hidden=!art.canImport;loadFile.textContent=w.roomId?'Importar y compartir':'Importar obra';
      clear.hidden=!!board||!targets.value||!!w.roomId;
      download.hidden=!targets.value;
      download.textContent=board?'Descargar PNG · '+quality.value+' px':'Descargar escultura · GLB';
    };
    this.refreshArt=async()=>{
      study.hidden=!art.canImport;study.textContent=w.roomId?'Compartir paisaje · 10 capas':'Practicar con paisaje · 10 capas';
      targets.replaceChildren();
      for(const [id,title] of art.targets())add(targets,'option','',title).value=id;
      if(!targets.length)add(targets,'option','','Crea un lienzo o modifica una escultura').value='';
      const current=art.current();
      if(current&&[...targets.options].some(o=>o.value===current))targets.value=current;
      targets.onchange();restore.disabled=true;
      message.textContent='El PNG conserva la proporción. El GLB incluye la forma esculpida y la pintura.';
      try{await list();}catch(_){message.textContent='No se pudo abrir la biblioteca local. Puedes descargar la obra.';}
    };
  }
  showArt(open=true){
    if(open){this.closeSheet();this.open();this.refreshArt();}
    this.artBox.hidden=!open;
    this.panel.classList.toggle('sk-library',open);
    pressed(this.artTab,open);
    this.panel.scrollTop=0;
    this.sync();
  }
  async run(fn){
    try{await fn();}catch(error){this.w.studio.message(error.message);}
    this.sync();
  }
  setColor(hex){
    if(!this.wall&&this.w.shape==='note')this.w.paper=hex;
    else this.w.color=hex;
    this.sync();
  }
  showWall(area) {
    if(this.wall===area)return;
    this.wall=area;this.exploring=false;this.expanded=false;this.sync();
  }
  explore(on){
    const w=this.w;
    if(this.sheet||this.wall||w.inputBlocked||w.gesture||w.panelGesture)return;
    w.ctx.desktopLook?.unlock?.();
    this.exploring=on;
    if(on&&this.dom.defaultView?.matchMedia?.('(pointer: coarse), (max-width: 750px)')?.matches)this.expanded=false;
    this.sync();
  }
  open(){
    this.exploring=false;
    this.w.ctx.desktopLook?.unlock?.();
    this.w.ctx.input?.reset?.();
    this.expanded=true;this.sync();
  }
  canAdjust(target,history=false){
    const w=this.w;
    if(this.dom.hidden||w.ctx.vrMode||w.inputBlocked||!w.editable||this.exploring||this.sheet?.pan||
       w.panelGesture||w.meter.active||w.ctx.assistantPanelOpen||w.ctx.externalDevicePanelOpen||
       target?.isContentEditable||target?.closest?.('textarea,select,input:not([type=range]),[role=textbox]'))return false;
    return !!this.wall||this.artBox.hidden&&(w.erasing||w.mode==='pen3d'||w.mode==='draw'&&(history||w.shape!=='note'));
  }
  adjustTip(key){
    if(this.wall){
      const t=sketch.adjustedTip('wall',this.wallWidth/1000,this.wallTilt,key);
      this.wallWidth=Math.round(t.width*1000);this.wallTilt=t.angle;
    }else this.w.adjustTip(key);
    this.cursor.feedbackUntil=performance.now()+1350;
    this.sync();
  }
  tick(){
    const w=this.w;
    if(this.heldKey){
      if(!this.canAdjust(this.dom.activeElement))this.dropKeys();
      else if(performance.now()>=this.heldKey.next){
        this.heldKey.next=performance.now()+105;
        this.adjustTip(this.heldKey.key);
        return;
      }
    }
    const show=!w.ctx.vrMode && !w.inputBlocked && w.editable && !w.ctx.voicePanelOpen &&
      (this.wall?this.expanded:['draw','pen3d','erase'].includes(w.mode));
    if(this.root.hidden===show)this.root.hidden=!show;
    if(this.sheet && (!show || w.mode==='pen3d'|| this.sheet.entry!==w.view.nodes.get(this.sheet.id) ||
       !w.canDrawBoard(this.sheet.id)))this.closeSheet();
    const zoomHidden=this.exploring||this.expanded||this.wall||this.sheet||w.mode==='pen3d'||!w.canDrawBoard(w.selectedId);
    if(this.zoomButton.hidden!==!!zoomHidden)this.zoomButton.hidden=!!zoomHidden;
    this.cursor.tick();
    const draw=show&&!this.wall&&!this.sheet;
    if(this.dom.body.classList.contains('sketch-active')!==draw)this.dom.body.classList.toggle('sketch-active',draw);
  }
  sync(){
    const w=this.w,wall=!!this.wall,erasing=!wall&&w.erasing,note=!wall&&!erasing&&w.shape==='note';
    if(w.note&&!w.items.some(row=>row.id===w.note.id))w.note=null;
    if(!wall&&w.mode==='select')this.expanded=false;
    if(wall||!this.expanded){this.artBox.hidden=true;this.panel.classList.remove('sk-library');pressed(this.artTab,false);}
    this.tick();
    this.nav.hidden=wall||!!this.sheet;
    if(this.expanded && this.nav.parentNode!==this.panel)this.panel.insertBefore(this.nav,this.modes);
    if(!this.expanded && this.nav.parentNode!==this.root)this.root.insertBefore(this.nav,this.zoomButton);
    pressed(this.drawMode,!this.exploring);pressed(this.turn,!!this.exploring);
    const sampling=w.surfacePainting&&w.pickingColor&&!this.expanded;
    this.navHint.hidden=!this.exploring&&!sampling;
    this.navHint.textContent=sampling?'Toca la escultura para tomar el tono.':this.dom.defaultView?.matchMedia?.('(pointer: coarse)')?.matches ?
      'Arrastra para girar · Usa Caminar' : 'Arrastra para girar · WASD para caminar';
    this.launch.hidden=!!this.expanded;this.panel.hidden=!this.expanded;
    this.launch.setAttribute('aria-expanded',String(!!this.expanded));
    this.chip.style.background=note?w.paper:w.color;
    if (wall) {
      const rgb=parseInt(w.color.slice(1),16);
      this.wall.setColor({r:rgb>>16,g:rgb>>8&255,b:rgb&255});
      this.wall.sketch={size:sketch.leanedWidth(this.wallWidth/1000,this.wallTilt)*50,opacity:this.wallOpacity};
    }
    if(!this.expanded)return;
    this.tools.querySelector('[data-sketch=note]').hidden=w.mode==='pen3d';
    this.drawButton.hidden=wall;
    this.status.textContent=wall?'Aerosol · Muro':erasing?(w.surfacePainting?'Borrador 3D':'Borrador'):note?'Nota':sketch.brushes[w.brush];
    const sculpt=!wall&&w.sculpting;
    this.modes.hidden=wall;this.tools.hidden=wall||erasing||sculpt;this.done.hidden=wall;
    this.sculptBox.hidden=!sculpt;
    this.tabs[0].querySelector('span').textContent=w.selected()?.canvasFormat?'Lienzo':'Pizarra';
    this.tabs.forEach((el,i)=>pressed(el,this.artBox.hidden&&['draw','pen3d','erase'][i]===(erasing?'erase':w.mode)));
    if(!this.artBox.hidden){this.status.textContent='Lienzos y esculturas';return;}
    this.layers(wall||w.mode==='pen3d');
    this.brush();this.shape();this.line();
    this.noteBox.hidden=!note;this.style.hidden=erasing||note||sculpt;
    this.spaces.hidden=wall||erasing||w.mode!=='pen3d';
    this.toggleHint.hidden=wall||w.mode==='pen3d'&&!w.surfacePainting;
    this.rotateHint.hidden=wall||w.activePaint?.angle==null;
    this.rubber.hidden=!erasing;
    this.rubber.firstChild.hidden=!!w.maskTool;
    const e=w.eraser;
    this.rubOptions.hidden=e.whole;
    this.rub.title='Aclarar por zonas sin eliminar el trazo';
    this.whole.title='Quitar el trazo o la nota completa';
    pressed(this.rub,!e.whole);pressed(this.whole,e.whole);
    this.rubWidth(Math.round(e.width*10000)/10,' mm');this.strength(Math.round(e.opacity*100),' %');this.hardness(Math.round(e.hardness*100),' %');
    this.resume.querySelector('span').textContent='Volver a '+sketch.brushes[w.brush].toLowerCase();
    if(w.maskTool)this.status.textContent=w.maskTool.mode==='hide'?'Máscara · Ocultar':'Máscara · Recuperar';
    this.tones.hidden=wall||erasing||note||w.mode!=='draw';
    this.pigments(this.tones.hidden);
    if(!wall&&w.activePaint)this.status.textContent=sketch.pigments.media[w.activePaint.kind].name;
    this.techniques.hidden=this.tones.hidden;
    this.tipMode.parentElement.hidden=wall||(!w.surfacePainting&&w.shape!=='free');
    this.tipMode.value=w.tipMode;
    this.assist.hidden=!!(wall||this.sheet||this.exploring||w.mode==='pen3d'||!w.canDrawBoard(w.selectedId));
    this.blend.value=w.blend;pressed(this.picker,!!w.pickingColor);
    this.surfaceLayers.hidden=wall||!w.surfacePainting||sculpt;
    this.surfaceSelect.value=String(w.paintLayer);pressed(this.isolate,w.soloPaint);
    this.material.hidden=wall||erasing||!w.surfacePainting||sculpt;
    const actions=sculpt?this.sculptActions:this.paintActions;
    if(this.original.parentElement!==actions)actions.append(this.original);
    if(!this.material.hidden)this.syncCoat();
    pressed(this.surfaceButton,w.surfacePainting&&!sculpt);pressed(this.airButton,!w.surfacePainting);
    pressed(this.sculptButton,sculpt);
    this.tools.querySelector('.sk-shape').hidden=w.surfacePainting;
    this.style.firstChild.hidden=wall||w.surfacePainting;
    this.depthRow.hidden=wall||w.mode!=='pen3d'||w.surfacePainting;
    this.depth(w.depth,' m');
    this.palette.hidden=erasing||sculpt;this.color.parentElement.hidden=erasing||sculpt;
    this.undo.hidden=this.redo.hidden=wall;this.apply.disabled=this.remove.disabled=!w.note;
    this.undo.parentElement.hidden=wall&&!w.roomId;
    if(sculpt){
      this.syncSculpt();
      this.tip.textContent='Arrastra sobre la figura. Gira con el botón derecho o usa Moverme. Guarda una copia desde Obras.';
      return;
    }
    if(this.text.value!==w.noteText)this.text.value=w.noteText;
    const color=note?w.paper:w.color;
    this.color.value=color;this.hex.textContent=color.toUpperCase();
    this.swatches.forEach(el=>{el.hidden=note?!sketch.papers.includes(el.title):sketch.papers.includes(el.title);pressed(el,el.title===color);});
    const width=wall?this.wallWidth:Math.round(w.width*10000)/10,opacity=wall?this.wallOpacity:w.opacity;
    this.width(width,wall?'':' mm',wall?40:1000*sketch.maxWidth(w.brush),!wall&&w.brush==='spray'?'Abanico':'Grosor',wall?1:1000*sketch.minWidth(w.brush));this.opacity(Math.round(opacity*100),' %');
    const angle=wall?this.wallTilt:w.brushTilt;
    if(!note&&!erasing&&angle)this.status.textContent+=' · '+angle+'°';
    this.drawSample(wall?'spray':w.brush,wall||w.surfacePainting?'solid':w.line,color,1000*sketch.leanedWidth(width/1000,angle),opacity);
    this.tip.textContent=w.maskTool?'La máscara conserva los trazos. Pulsa Pintar para volver al color.':
      erasing?(e.whole?'Toca una línea o nota para quitarla. Deshacer la recupera.':'Frota varias veces para aclarar. Con Detalle recuperas el fondo en una pasada.'):
      w.pickingColor?'Toca la obra para tomar ese color.':note?'Toca para colocar. Arrastra para mover.':
      wall?'Arrastra para pintar el muro.':w.surfacePainting?'Pinta sobre el objeto. Si sales del contorno, se corta el trazo.':
      w.mode==='pen3d'?'Ajusta la distancia y dibuja en el aire.':w.shape==='free'?'Escribe con el ratón, el dedo o un lápiz.':'Arrastra para colocar la forma.';
    if(!wall&&!note&&!erasing&&!w.pickingColor&&(w.surfacePainting||w.shape==='free')){
      const mouse=!this.dom.defaultView?.matchMedia?.('(pointer: coarse)')?.matches;
      if(w.brush==='spray'&&(w.surfacePainting||w.mode==='draw')){
        this.tip.textContent='Mantén para cargar color. Pasa rápido para difuminar.'+(mouse?' Gira la rueda al pintar para abrir o cerrar el abanico.':'');
      }else if(w.tipMode==='uniform'){
        this.tip.textContent='El grosor se mantiene constante. Usa 1 y 2 para cambiarlo al dibujar.';
      }else if(sketch.flexible(w.brush)){
        this.tip.textContent='Despacio engrosa, rápido afina. El lápiz digital responde a presión e inclinación.'+(mouse?' Gira la rueda al pintar para regular la presión.':'');
      }
    }
    if(!this.tones.hidden&&w.blend==='sfumato'){
      this.status.textContent='Difumino';
      this.tip.textContent='Frota sobre un borde pintado para suavizarlo. Opacidad controla la mezcla. Elige Normal para volver al color.';
    }
    if(w.maskTool)this.tip.textContent='La máscara modifica la visibilidad de la capa. Ajusta la intensidad para trabajar por pasadas.';
    if(this.exploring){
      this.tip.textContent='Puedes cambiar de ángulo sin dejar trazos. Elige Dibujar para volver a usar la herramienta.';
    }else if(this.dom.defaultView?.matchMedia?.('(pointer: coarse)')?.matches){
      if(!wall&&!this.sheet)this.tip.textContent+=' Elige Moverme para girar y caminar.';
    }else if(erasing)this.tip.textContent+=' B vuelve al pincel.'+(e.whole?'':' 1 y 2 ajustan el tamaño.');
    else this.tip.textContent+=' Gira con el botón derecho o Alt + arrastrar. Muévete con WASD.';
  }
  drawSample(brush,line,color,width,opacity) {
    const sample=this.sample.hidden?this.pigmentSample:this.sample;
    const d=sample.getContext('2d');
    d.clearRect(0,0,500,64);
    if(!this.wall&&this.w.activePaint){
      const points=Array.from({length:48},(_,i)=>[(i/47-.5)*.32,Math.sin(i/5)*.004,0]);
      const pressure=this.w.tipMode==='uniform'?undefined:points.map((_,i)=>Math.sin(Math.PI*i/47)**(this.w.tipMode==='fine'?2:1.1));
      this.swatch ||= new PaintLayer(this.dom);
      if(this.swatch.draw(d,{brush,width:width/1000,color,opacity,points,pressure,
        controller:true,paint:{...this.w.activePaint,time:0}},[.38,.04864]))return;
    }
    const points=Array.from({length:44},(_,i)=>[i*.05-1.075,Math.sin(i/6)*.036,0]);
    const h=500*1.4/2.4;
    d.save();d.translate(0,32-h/2);
    const pressure=sketch.flexible(brush)&&this.w.tipMode!=='uniform'?points.map((_,i)=>Math.sin(Math.PI*i/(points.length-1))**(this.w.tipMode==='fine'?2:1.1)):undefined;
    const spread=brush==='spray'&&this.w.tipMode==='fine'&&!this.wall?
      points.map((_,i)=>.12+.88*Math.sin(Math.PI*i/(points.length-1))):undefined;
    paintStroke(d,{brush,line,color,width:brush==='spray'?Math.min(.3,width*(this.wall ? .006:.00145)):width*.003,opacity,points,pressure,spread,shape:'free'},500,h);
    d.restore();
  }
  closeSheet() {
    if(!this.sheet)return;
    this.sheet.end(true);
    this.sheet.disposeGuides();
    this.sheet.stage.remove();
    this.sheet=null;
    this.root.classList.remove('sk-focused');
    this.dom.body.classList.remove('sketch-sheet-active');
  }
  enlarge(){
    const w=this.w,id=w.selectedId,entry=w.view.nodes.get(id);
    if(!entry||!w.canDrawBoard(id)||this.sheet)return;
    const canvas=entry.node.userData.boardCanvas,face=entry.planes.find(o=>o.userData.workshopBoard);
    if(!canvas||!face)return;
    w.ctx.input?.reset?.();w.ctx.desktopLook?.unlock?.();
    const stage=add(this.dom.body,'section','sk-sheet');
    stage.setAttribute('aria-label','Pizarra ampliada');
    const bar=add(stage,'div','sk-sheet-actions');
    const view=add(stage,'div','sk-paper');
    const [width,height]=entry.item.canvasFormat?entry.item.size:[2.4,1.4];
    canvas.style.aspectRatio=String(width/height);
    const frame=add(view,'div','sk-page');
    frame.appendChild(canvas);
    const guide=add(frame,'div','sk-guide');
    guide.setAttribute('aria-hidden','true');
    canvas.style.width='100%';
    canvas.setAttribute('aria-label','Área de dibujo');
    let zoom=1,pan=false,active=null;
    const fit=next=>{
      const x=(view.scrollLeft+view.clientWidth/2)/view.scrollWidth;
      const y=(view.scrollTop+view.clientHeight/2)/view.scrollHeight;
      zoom=Math.max(1,Math.min(8,next));
      frame.style.width=Math.round(Math.min(view.clientWidth-4,(view.clientHeight-4)*width/height)*zoom)+'px';
      view.scrollLeft=x*view.scrollWidth-view.clientWidth/2;
      view.scrollTop=y*view.scrollHeight-view.clientHeight/2;
      factor.textContent=Math.round(zoom*100)+' %';
      pressed(move,pan);
    };
    button(bar,'Alejar',()=>fit(zoom-.5),'shrink');
    const factor=button(bar,'Ajustar a pantalla',()=>fit(1));
    button(bar,'Acercar',()=>fit(zoom+.5),'plus');
    const move=button(bar,'Desplazar papel',()=>{pan=!pan;pressed(move,pan);canvas.style.cursor=pan?'grab':'';},'move');
    const disposeGuides=mountGuides({w,bar,frame,guide,stage,add,button,pressed,range});
    button(bar,'Deshacer',()=>this.run(()=>w.undoInk()),'undo');
    button(bar,'Rehacer',()=>this.run(()=>w.redoInk()),'redo');
    button(bar,'Cerrar vista ampliada',()=>this.closeSheet(),'close');
    const hit=e=>{
      const r=canvas.getBoundingClientRect(),x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height;
      if(x<0||x>1||y<0||y>1)return null;
      const point=entry.frame.position.clone().set((x-.5)*width,(.5-y)*height,.037);
      return {object:face,point:entry.frame.localToWorld(point),distance:0};
    };
    const end=cancelled=>{
      if(!active)return;
      const input=active;active=null;
      input.stroke?.end(cancelled);
      if(canvas.hasPointerCapture(input.id))canvas.releasePointerCapture(input.id);
    };
    this.sheet={stage,entry,id,end,canvas,disposeGuides,get pan(){return pan;}};
    this.root.classList.add('sk-focused');
    this.dom.body.classList.add('sketch-sheet-active');
    canvas.onpointerdown=e=>{
      if(active||e.button!==0||w.inputBlocked)return;
      e.preventDefault();canvas.setPointerCapture(e.pointerId);
      active={id:e.pointerId,x:e.clientX,y:e.clientY,left:view.scrollLeft,top:view.scrollTop};
      if(!pan)active.stroke=w.pointerStroke(null,hit(e),e,false);
    };
    canvas.onpointermove=e=>{
      if(e.pointerId!==active?.id)return;
      if(!active.stroke){view.scrollLeft=active.left+active.x-e.clientX;view.scrollTop=active.top+active.y-e.clientY;return;}
      const samples=e.getCoalescedEvents?.();
      for(const ev of samples?.length?samples.slice(-64):[e])active.stroke.move(hit(ev),ev);
    };
    canvas.onpointerup=e=>{if(e.pointerId===active?.id){active.stroke?.move(hit(e),e);end(false);}};
    canvas.onlostpointercapture=canvas.onpointercancel=e=>{if(e.pointerId===active?.id)end(true);};
    let docked=this.dom.defaultView?.matchMedia?.('(min-width: 1030px)')?.matches;
    const observer=new ResizeObserver(()=>{
      const wide=this.dom.defaultView?.matchMedia?.('(min-width: 1030px)')?.matches;
      if(docked&&!wide&&this.expanded){this.expanded=false;this.sync();}
      docked=wide;fit(zoom);
    });observer.observe(view);
    this.sheet.end=cancelled=>{
      end(cancelled);observer.disconnect();
      canvas.onpointerdown=canvas.onpointermove=canvas.onpointerup=canvas.onlostpointercapture=canvas.onpointercancel=null;
      canvas.removeAttribute('style');canvas.remove();
    };
    fit(1);this.sync();
  }
  dispose(){
    const win=this.dom.defaultView;
    win.removeEventListener('blur',this.endCompare);
    win.removeEventListener('wheel',this.wheel,true);
    win.removeEventListener('keydown',this.keyDown,true);
    win.removeEventListener('keyup',this.keyUp,true);
    win.removeEventListener('blur',this.dropKeys);
    this.dom.removeEventListener('visibilitychange',this.dropKeys);
    this.closeSheet();this.cursor.dispose();this.dom.body.classList.remove('sketch-active');this.root.remove();
  }
}
