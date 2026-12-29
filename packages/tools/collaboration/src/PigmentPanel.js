import sketch from '../shared/sketch.cjs';

const {media,grades,profiles,controls,presets,mix}=sketch.pigments;

export default function pigmentPanel(panel,{add,button,range,pressed}){
  const w=panel.w,swatches=w.paletteMix;
  const root=add(panel.panel,'div','sk-paint');
  const bar=add(root,'div','sk-row');
  const label=add(bar,'label','sk-select','Medio');
  const tools=add(label,'select');
  tools.setAttribute('aria-label','Medio de pintura');
  add(tools,'option','','Trazo clásico').value='';
  for(const [id,def] of Object.entries(media))add(tools,'option','',def.name).value=id;
  add(tools,'option','','Aerosol').value='spray';
  tools.onchange=()=>{w.setMedium(tools.value);panel.sync();};
  const quick=add(root,'div','sk-row sk-technique');
  const styles=[0,1].map(i=>button(quick,'',()=>{w.setMedium(w.activePaint.kind,i);panel.sync();}));
  const toggle=button(bar,'Paleta',()=>{
    box.hidden=!box.hidden;panel.sync();
    if(!box.hidden)root.scrollIntoView?.({block:'nearest'});
  });
  const box=add(root,'div','sk-pigments');
  toggle.className='sk-open-palette';box.hidden=true;
  const settings=add(box,'div');
  const preview=panel.pigmentSample=add(settings,'canvas','sk-sample');
  preview.width=500;preview.height=64;
  preview.setAttribute('aria-label','Muestra de la técnica');
  const gradesRow=add(settings,'div','sk-row sk-grades');
  const hardness=Object.keys(grades).map(name=>[name,button(gradesRow,name,()=>{
    w.gradePencil(name);panel.sync();
  })]);
  const sliders=[];
  const contact=Object.entries(controls).map(([key,[title,min,max,unit]])=>{
    const row=add(settings,'div');
    const slider=range(row,title,min,max,1,n=>{w.pigment[key]=n;panel.sync();});
    return {row,key,unit,slider};
  });
  for(const [key,title] of [['load','Carga'],['wet','Humedad'],['body','Cuerpo'],['drag','Fricción']]){
    const row=add(settings,'div');
    const slider=range(row,title,key==='load'?5:0,100,1,n=>{
      w.pigment[key]=n/100;panel.sync();
    });
    sliders.push([row,key,slider]);
  }
  const actions=add(settings,'div','sk-row');
  const pickup=button(actions,'Mezclar en húmedo',()=>{
    w.pigment.overDry=!w.pigment.overDry;panel.sync();
  });
  button(actions,'Recargar',()=>{w.pigment.load=1;panel.sync();});
  button(actions,'Reiniciar',()=>{w.setMedium(w.pigment.kind);panel.sync();});
  const caption=add(settings,'p');
  const wells=add(box,'div','sk-row sk-wells');
  const inputs=['a','b'].map(key=>{
    const name=key.toUpperCase(),input=add(wells,'input');
    input.type='color';input.setAttribute('aria-label','Pigmento '+name);
    input.oninput=()=>{swatches[key]=input.value;panel.sync();};
    button(wells,'Actual → '+name,()=>{swatches[key]=w.color;panel.sync();});
    return [key,input];
  });
  const ratio=range(box,'Mezcla B',0,100,1,n=>{swatches.ratio=n/100;panel.sync();});
  const ramp=add(box,'div','sk-row sk-mix-ramp');
  const steps=Array.from({length:7},(_,i)=>button(ramp,'Usar mezcla al '+Math.round(i*100/6)+' % de B',()=>{
    swatches.ratio=Math.round(i*100/6)/100;
    panel.setColor(w.mixedColor);
  }));
  const result=add(box,'div','sk-row sk-mixed');
  const use=button(result,'Usar mezcla',()=>panel.setColor(w.mixedColor));
  const chip=add(use,'i');
  button(result,'Limpiar paleta',()=>{
    Object.assign(swatches,{a:'#ffffff',b:'#ffffff',ratio:.5});panel.sync();
  });
  return hidden=>{
    root.hidden=hidden;
    if(hidden){panel.sample.hidden=false;return;}
    const p=w.activePaint;
    panel.sample.hidden=!!p&&!box.hidden;
    const choices=presets[p?.kind];
    quick.hidden=!choices;
    if(choices)styles.forEach((el,i)=>{
      const [name,spec]=choices[i];
      el.title=name;el.setAttribute('aria-label',name);el.querySelector('span').textContent=name;
      const {mm,...params}=spec,settings={...sketch.pigments.recipe(p.kind),...params};
      pressed(el,Math.round(w.width*10000)===mm*10&&Object.keys(settings).every(key=>settings[key]===p[key]));
    });
    tools.value=p?.kind||(w.brush==='spray'?'spray':'');
    toggle.setAttribute('aria-expanded',String(!box.hidden));
    pressed(toggle,!box.hidden);
    if(box.hidden)return;
    settings.hidden=!p;
    if(p){
      const seconds=media[p.kind].seconds;
      for(const {row,key,slider,unit} of contact){
        row.hidden=!Object.hasOwn(profiles[p.kind]||{},key);
        if(!row.hidden)slider(p[key],unit);
      }
      gradesRow.hidden=p.kind!=='graphite';
      if(!gradesRow.hidden)for(const [name,el] of hardness)pressed(el,grades[name].load===p.load&&grades[name].drag===p.drag);
      for(const [row,key,update] of sliders){
        row.hidden=key==='wet'&&!seconds||key==='drag'&&p.kind==='ink';
        if(!row.hidden)update(Math.round(p[key]*100),' %');
      }
      pickup.hidden=!seconds;pickup.disabled=!p.wet;pressed(pickup,!!p.wet&&!p.overDry);
      caption.textContent=!seconds&&p.grain!==undefined?'El canto estrecho da líneas finas. El arrastre mezcla pigmentos secos de esta capa.':
        !seconds?'La fricción acentúa el grano del papel.':
        p.overDry||!p.wet?'Cada pasada se aplica sin recoger el color anterior.':
        'Puede recoger color húmedo. Secado aproximado de hasta '+Math.ceil(seconds*p.wet)+' s.';
    }
    for(const [key,input] of inputs)input.value=swatches[key];
    ratio(Math.round(swatches.ratio*100),' %');
    steps.forEach((el,i)=>{
      const value=Math.round(i*100/6)/100;
      el.style.backgroundColor=mix(swatches.a,swatches.b,value);
      pressed(el,value===swatches.ratio);
    });
    chip.style.background=w.mixedColor;
    use.title='Usar '+w.mixedColor.toUpperCase();
  };
}
