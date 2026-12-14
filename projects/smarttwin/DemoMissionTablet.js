import {routes,roles,goals,layouts,ruleText,bestResult,comparableResults} from './DemoMissions.js';
import photos from './DemoProductPhotos.cjs';
import {drawDemoStationPlan} from './DemoStationPlan.js';

export const missionPage='Misiones de la demo';
const resultPage='Resultados de la demo';
const mapPage='Plano de la misión';
const resources={
  receiving:'Del camión REC-01 a la estantería A01/R01. Usa el lector y el montacargas.',
  packing:'De la mesa al pallet de piso y a la estantería. Usa el lector, las cajas, la cinta y el montacargas.',
  dispatch:'De la banda de entrada al camión DES-01. Usa el monitor de recepción, el robot y el montacargas.'
};
const roleHelp={
  operator:'Opera los equipos y verifica cada entrega con la tableta.',
  supervisor:'Coordina las tareas en la pizarra y verifica las lecturas y las entregas en la tableta WMS.',
  manager:'Elige una distribución y compara sus resultados con los de otro intento.'
};
const outcome={passed:'Meta cumplida',missed:'Fuera de objetivo',stopped:'Interrumpido'};
const clock=n=>{const s=Math.floor(Math.max(0,n));return Math.floor(s/60)+' min '+String(s%60).padStart(2,'0')+' s';};
const meters=n=>n.toFixed(1)+' m';
const planName=p=>p.route==='receiving'?layouts[p.layout].name+' ('+p.slots.map(i=>i+1).join(' / ')+')':p.route==='dispatch'?p.sku:routes.packing;
const next=(keys,current)=>keys[(keys.indexOf(current)+1)%keys.length];
const pad=(p,x,y,w,h)=>x>=p.x && x<=p.x+w && y>=p.y && y<=p.y+h;

export default class DemoMissionTablet {
  constructor(terminal,scope) {
    this.terminal=terminal;this.plan=this.missions.initialPlan();this.stage='brief';this.which=0;this.resultIndex=0;
    this.scope=scope;this.cacheKey='smarttwin.demo.missions.v1.'+scope;
    this.room=!!terminal.ctx.studio?.room;
    // Shared rooms restore plans and scores from the host's execution checkpoint.
    if(!this.room){
      try{
        this.storage=terminal.dom.defaultView?.localStorage;
        const saved=JSON.parse(this.storage?.getItem(this.cacheKey)||'null');
        if(saved){this.missions.mergeHistory(saved.results);for(const p of saved.plans||[])this.missions.savePlan(p);}
      }catch{/* Practice still works without browser storage. */}
    }
    this.lastResult=this.missions.results.at(-1)?.id;
  }
  get missions(){return this.terminal.operations.missions;}
  get authority(){const room=this.terminal.ctx.studio?.room;return !room || room.role==='host';}
  get reading(){return this.terminal.pages?.[this.terminal.page]?.name;}
  remember() {
    if(!this.storage)return;
    try{this.storage.setItem(this.cacheKey,JSON.stringify({results:this.missions.results,plans:this.missions.plans}));}
    catch{this.terminal.message='Los resultados están disponibles durante esta sesión.';}
  }
  open(name=missionPage){
    const t=this.terminal;
    if(!t.opened && !t.toggle(false))return;
    const index=t.pages?.findIndex(p=>p.name===name);
    if(index>=0){if(t.equipment)t.equipment.follow=false;t.page=index;t.lastSignature='';t.refresh();}
  }
  selectedResult(){
    const results=this.missions.results;
    return results[Math.max(0,results.length-1-this.resultIndex)];
  }
  resultTable(panel){
    const reference=this.selectedResult();
    if(!reference)return;
    const dom=this.terminal.dom, wrap=dom.createElement('div'),table=dom.createElement('table');
    wrap.className='st-demo-results';table.createCaption().textContent='Intentos con el mismo objetivo y las mismas reglas';
    const header=table.createTHead().insertRow();
    for(const label of ['Plan','Entregas','Tiempo','Montacargas','Resultado']){
      const cell=dom.createElement('th');cell.scope='col';cell.textContent=label;header.appendChild(cell);
    }
    const body=table.createTBody();
    for(const result of comparableResults(this.missions.results,reference).reverse()){
      const row=body.insertRow();
      for(const value of [planName(result.plan),result.quantity+' / '+result.target,clock(result.elapsed),meters(result.distance),outcome[result.outcome]])
        row.insertCell().textContent=value;
    }
    wrap.appendChild(table);panel.appendChild(wrap);
  }
  pages(){
    const m=this.missions,a=m.active,p=a?.plan||this.plan;
    let lines;
    if(a){
      lines=[routes[p.route]+' · '+roles[p.role],m.instruction(),ruleText(p.route,p.goal,a),
        m.quantity()+'/'+a.target+' '+(p.route==='receiving'?'pallets ubicados':'cajas')+
        (p.route==='receiving'?' · '+a.scanned.length+'/2 lecturas':'')];
    }else if(this.stage==='brief'){
      lines=[resources[p.route],roleHelp[p.role],ruleText(p.route,p.goal,m.limits(p.route))];
    }else{
      lines=[resources[p.route],ruleText(p.route,p.goal,m.limits(p.route)),
        p.route==='receiving'?'Elige dónde dejar cada pallet. Las celdas ocupadas están bloqueadas.':
        p.route==='dispatch'?'El monitor recibirá un pedido de cuatro cajas de la referencia elegida.':'Escanea tres unidades por caja. Escanea la caja para cerrar sus solapas y aplicar cinta. Entrega el pallet de cuatro cajas a la estantería.'];
      if(p.route==='receiving'){
        const preview=m.receiptPreview(p.slots);
        if(preview)lines.push('Por centros en planta: '+meters(preview.distance)+' · Apoyo más alto: '+meters(preview.height)+'.');
      }
    }
    if(!this.authority && !a)lines.push('El creador de la sala elige e inicia la misión.');
    const r=this.selectedResult();
    const comparison=r && bestResult(m.results,r);
    const report=r ? [outcome[r.outcome]+' · '+routes[r.plan.route],roles[r.plan.role]+' · '+planName(r.plan),
      ruleText(r.plan.route,r.plan.goal,r), 'Entrega: '+r.quantity+' / '+r.target+' · '+clock(r.elapsed)+' · '+meters(r.distance),
      comparison?'Mejor con estas reglas: '+planName(comparison.plan)+' · '+clock(comparison.elapsed)+' · '+meters(comparison.distance):'Aún no hay un intento que cumpla esta meta.']
      : ['Completa una misión para comparar cantidad entregada, tiempo y distancia.'];
    if(this.confirmTurn)report.push(this.room?'El nuevo turno repone el inventario inicial para todos los participantes.':'El nuevo turno repone el inventario inicial de la demostración.');
    return [{name:missionPage,lines},{name:resultPage,lines:report},{name:mapPage,lines:[resources[p.route]]}];
  }
  activate(action){
    const t=this.terminal,m=this.missions;
    try{
      switch(action.key){
        case 'map': this.open(mapPage);return;
        case 'report': this.resultIndex=0;this.open(resultPage);return;
        case 'missions': this.confirmTurn=false;this.open();return;
        case 'previous': this.resultIndex=Math.min(this.resultIndex+1,m.results.length-1);break;
        case 'recent': this.resultIndex=Math.max(0,this.resultIndex-1);break;
        case 'reader': t.setScanner(!t.scannerEquipped);break;
        case 'packing': this.open('Reto de empaque');return;
        default:
          if(!this.authority)return;
          if(action.key==='stop'){this.confirmStop=true;break;}
          if(action.key==='continue'){this.confirmStop=false;break;}
          if(action.key==='finish' && this.confirmStop){m.finish(true);this.confirmStop=false;this.remember();this.open(resultPage);return;}
          if(m.active)return;
          if(action.key==='new-turn'){this.confirmTurn=true;break;}
          if(action.key==='keep-turn'){this.confirmTurn=false;break;}
          if(action.key==='restart' && this.confirmTurn && t.controller.options.onRestartTurn){
            this.confirmTurn=false;this.remember();
            Promise.resolve(t.controller.options.onRestartTurn()).catch(error=>{
              if(t.controller.current()){t.message=error.message;t.refresh();}
            });
            return;
          }
          if(action.key==='start'){
            m.start(this.plan);this.confirmStop=false;this.stage='brief';t.message='Misión en curso.';break;
          }
          if(action.key==='plan'){this.stage='plan';break;}
          if(action.key==='back'){this.stage='brief';break;}
          if(action.key==='save'){m.savePlan(this.plan);this.remember();t.message='Plan guardado para otro intento.';break;}
          if(action.key==='recall'){
            this.savedIndex=(this.savedIndex===undefined?m.plans.length-1:(this.savedIndex+1)%m.plans.length);
            this.plan={...m.plans[this.savedIndex],slots:m.plans[this.savedIndex].slots.slice()};t.message='Plan recuperado.';break;
          }
          if(action.key==='which'){this.which=1-this.which;break;}
          if(action.key.startsWith('cell-')){
            const slot=Number(action.key.slice(5));
            if(m.cells().find(c=>c.index===slot)?.status!=='free')return;
            const other=1-this.which,previous=this.plan.slots[this.which];
            if(this.plan.slots[other]===slot)this.plan.slots[other]=previous;
            this.plan.slots[this.which]=slot;this.which=other;this.plan.layout='custom';break;
          }
          const field=action.key;
          if(action.choices){
            this.plan[field]=action.value??next(Object.keys(action.choices),this.plan[field]);
            if(field==='layout')this.plan.slots=m.layoutSlots(this.plan.layout) || this.plan.slots;
          }
      }
    }catch(error){t.message=error.message;}
    this.drawKey='';t.refresh();
  }
  actions(){
    const t=this.terminal,m=this.missions,a=m.active,p=this.plan;
    const button=(key,label)=>({key,label});
    const choice=(key,label,choices)=>({key,label:label+' · '+choices[p[key]],name:label,choices});
    const map=button('map','Ver plano');
    if(this.reading===mapPage)return [button('missions','Volver a misiones')];
    if(this.reading===resultPage){
      if(this.confirmTurn && !a && this.authority)return [button('keep-turn','Conservar turno'),button('restart','Reponer inventario')];
      const list=[button('missions','Volver a misiones')];
      if(!a && m.results.length && this.authority && t.controller.options.onRestartTurn)list.push(button('new-turn','Nuevo turno'));
      if(m.results.length-1>this.resultIndex)list.push(button('previous','Intento anterior'));
      if(this.resultIndex>0)list.push(button('recent','Intento más reciente'));
      return list;
    }
    if(a){
      if(this.confirmStop && this.authority)return [button('continue','Continuar misión'),button('finish','Confirmar interrupción')];
      const list=[button('report','Resultados'),map];
      if(t.canOperate())list.push(button('reader',t.scannerEquipped?'Guardar lector':'Activar lector'));
      if(a.plan.route==='packing')list.push(button('packing','Puesto de empaque'));
      if(this.authority)list.push(button('stop','Interrumpir intento'));
      return list;
    }
    if(!this.authority)return [button('report','Resultados'),map];
    if(this.stage==='brief'){
      const list=[choice('route','Operación',m.availableRoutes()),choice('role','Tu papel',roles),choice('goal','Objetivo',goals),button('plan','Preparar operación'),map,button('report','Resultados')];
      if(m.plans.length)list.push(button('recall','Recuperar plan ('+m.plans.length+')'));
      return list;
    }
    const list=[];
    if(p.route==='receiving'){
      list.push(choice('layout','Distribución',Object.fromEntries(Object.entries(layouts).map(([k,l])=>[k,l.name]))));
      if(this.terminal.ctx.vrMode && p.layout==='custom'){
        const cells=m.cells().filter(cell=>cell.status==='free');
        for(let i=0;i<2;i++){
          const options=cells.filter(cell=>cell.index!==p.slots[1-i]), target=next(options.map(c=>c.index),p.slots[i]);
          if(target!==undefined)list.push({key:'cell-'+target,label:'P0'+(i+1)+' · celda '+(p.slots[i]+1),which:i});
        }
      }
    }else if(p.route==='dispatch')list.push(choice('sku','Referencia',Object.fromEntries(t.operations.catalog.map(s=>[s.id,s.name]))));
    list.push(button('start','Iniciar misión'),button('save','Guardar plan'),map,button('back','Volver'));
    return list;
  }
  rackMap(container){
    const t=this.terminal,dom=t.dom,grid=dom.createElement('div');grid.className='st-demo-rack';grid.setAttribute('aria-label','Distribución de la estantería');
    const selector=dom.createElement('button');selector.type='button';selector.textContent='Asignar celda a '+this.missions.incomingLabel(this.which);
    selector.onclick=()=>this.activate({key:'which'});container.append(selector,grid);
    const cells=this.missions.cells().sort((a,b)=>b.level-a.level || a.bay-b.bay || a.column-b.column);
    for(const cell of cells){
      const button=dom.createElement('button'),i=this.plan.slots.indexOf(cell.index);
      button.type='button';button.disabled=cell.status!=='free';button.dataset.demoSlot=String(cell.index);
      button.title=cell.code;button.setAttribute('aria-label',cell.code+' · '+(button.disabled?'No disponible':i>=0?this.missions.incomingLabel(i):'Libre'));
      button.textContent=(i>=0?'P0'+(i+1):button.disabled?'Ocupada':'Libre')+' · '+(cell.index+1);
      button.setAttribute('aria-pressed',String(i>=0));button.onclick=()=>this.activate({key:'cell-'+cell.index});
      grid.appendChild(button);
    }
    const table=dom.createElement('table'),wrap=dom.createElement('div');wrap.className='st-demo-results';
    table.createCaption().textContent='Recorrido entre centros y altura del apoyo. El recorrido real incluye las maniobras.';
    const header=table.createTHead().insertRow();
    for(const label of ['Distribución','Distancia en planta','Altura máxima']){
      const cell=dom.createElement('th');cell.scope='col';cell.textContent=label;header.appendChild(cell);
    }
    const body=table.createTBody();
    for(const [id,layout] of Object.entries(layouts)){
      if(id==='custom' && this.plan.layout!=='custom')continue;
      const preview=this.missions.receiptPreview(this.missions.layoutSlots(id)||this.plan.slots);if(!preview)continue;
      const row=body.insertRow();
      for(const value of [layout.name,meters(preview.distance),meters(preview.height)])row.insertCell().textContent=value;
    }
    if(body.rows.length){wrap.appendChild(table);container.appendChild(wrap);}
  }
  render(){
    const t=this.terminal,name=this.reading;
    if(![missionPage,resultPage,mapPage].includes(name)){this.drawKey='';this.mapCanvas=null;return;}
    const actions=this.actions(),page=t.pages[t.page],plan=this.missions.active?.plan||this.plan;
    const editRack=!this.missions.active && name===missionPage && this.stage==='plan' && plan.route==='receiving' && this.authority;
    const key=JSON.stringify([t.lastSignature,actions,plan,this.stage,this.which,this.resultIndex,
      name===resultPage && this.missions.results.map(r=>r.id),editRack && this.missions.cells().map(c=>c.status)]);
    if(key===this.drawKey){
      if(name===mapPage)this.drawMap(plan.route);
      return;
    }
    this.drawKey=key;
    this.mapCanvas=null;
    if(!t.ctx.vrMode && t.list){
      t.list.querySelector('[data-demo-mission-controls]')?.remove();
      const panel=t.dom.createElement('li');panel.dataset.demoMissionControls='';panel.className='st-demo-mission-controls';
      const controls=t.dom.createElement('div');controls.className='st-demo-mission-actions';
      for(const action of actions){
        if(action.choices){
          const label=t.dom.createElement('label');label.textContent=action.name;
          const select=t.dom.createElement('select');select.dataset.demoChoice=action.key;
          for(const [value,caption] of Object.entries(action.choices)){const option=t.dom.createElement('option');option.value=value;option.textContent=caption;select.appendChild(option);}
          select.value=plan[action.key];select.onchange=()=>this.activate({...action,value:select.value});label.appendChild(select);controls.appendChild(label);
        }else{
          const button=t.dom.createElement('button');button.type='button';button.dataset.demoAction=action.key;button.textContent=action.label;
          button.onclick=()=>this.activate(action);controls.appendChild(button);
        }
      }
      panel.appendChild(controls);
      if(name===mapPage){
        this.mapCanvas=t.dom.createElement('canvas');
        this.mapCanvas.width=900;this.mapCanvas.height=345;
        this.mapCanvas.setAttribute('role','img');panel.prepend(this.mapCanvas);
      }
      if(editRack)this.rackMap(panel);
      if(name===resultPage)this.resultTable(panel);
      if(name===missionPage && this.stage==='plan' && plan.route==='dispatch'){
        const photo=photos.forSku(plan.sku);if(photo){const img=t.dom.createElement('img');img.src=photo.src;img.alt=plan.sku;panel.appendChild(img);}
      }
      t.list.prepend(panel);
    }else if(t.ctx.vrMode && t.screenSurface){
      const {ctx,texture}=t.screenSurface;
      ctx.fillStyle='#10282f';ctx.fillRect(0,65,900,381);
      ctx.fillStyle='#edf6f5';ctx.font='25px sans-serif';
      if(name!==mapPage)page.lines.forEach((line,i)=>ctx.fillText(line,24,95+i*32,850));
      const top=name===mapPage?382:actions.length>6?239:268, rowHeight=actions.length>6?52:58;
      this.xrActions=actions.map((action,i)=>({action,x:24+(i%2)*432,y:top+Math.floor(i/2)*rowHeight}));
      for(const box of this.xrActions){
        ctx.fillStyle=box.action.key==='start'?'#286853':'#29494f';ctx.fillRect(box.x,box.y,418,50);
        ctx.fillStyle='#fff';ctx.font='bold 25px sans-serif';ctx.fillText(box.action.label,box.x+10,box.y+33,398);
      }
      texture.needsUpdate=true;
    }
    if(name===mapPage)this.drawMap(plan.route,true);
  }
  drawMap(route,force=false){
    const t=this.terminal,now=Date.now();
    if(!force && now<this.nextMapUpdate)return;
    this.nextMapUpdate=now+500;
    if(t.ctx.vrMode && t.screenSurface){
      drawDemoStationPlan(t.screenSurface.ctx,t,route,{x:24,y:72,width:852,height:295});
      t.screenSurface.texture.needsUpdate=true;
    }else if(this.mapCanvas){
      const c=this.mapCanvas,ctx=c.getContext('2d');
      if(ctx)c.setAttribute('aria-label',drawDemoStationPlan(ctx,t,route,{width:c.width,height:c.height}));
    }
  }
  press(uv){
    if(!uv || ![missionPage,resultPage,mapPage].includes(this.reading))return false;
    const box=this.xrActions?.find(b=>pad(b,uv.x*900,(1-uv.y)*580,418,50));
    if(!box)return false;
    if(box.action.which!==undefined)this.which=box.action.which;
    this.activate(box.action);return true;
  }
  tick(){
    const m=this.missions,t=this.terminal;
    if(!m)return;
    this.guideInstruction=m.active?m.instruction():'';
    const last=m.results.at(-1);
    if(last && last.id!==this.lastResult){
      this.resultIndex=0;
      this.lastResult=last.id;this.resultUntil=Date.now()+15000;
      this.remember();
      t.runtime.notify?.(outcome[last.outcome]+'. Consulta Resultados en Misiones.');
      if(!m.active && this.reading===missionPage && t.opened)this.open(resultPage);
    }
    const showResult=!m.active && Date.now()<this.resultUntil;
    if((!m.active && !showResult) || t.ctx.vrMode || t.opened || t.desktopBlocked() || t.ctx.drivingVehicle || t.handTask){
      if(this.hint)this.hint.hidden=true;return;
    }
    if(!this.hint){
      this.hint=t.dom.createElement('button');this.hint.type='button';this.hint.className='st-demo-mission-hint';
      this.hint.onclick=()=>this.open(m.active?missionPage:resultPage);t.dom.body.appendChild(this.hint);
    }
    const hint=showResult?outcome[last.outcome]+' · Ver resultados':this.guideInstruction;
    if(this.hint.textContent!==hint)this.hint.textContent=hint;
    this.hint.hidden=false;
  }
  dispose(){this.hint?.remove();}
}
