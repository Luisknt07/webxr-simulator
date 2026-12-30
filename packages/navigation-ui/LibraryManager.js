import {validateProjects} from '../project-model/shared/library-rules.mjs';

const copy=value=>JSON.parse(JSON.stringify(value));
const modes=[['open','Acceso libre'],['lobby','Entrada por el lobby'],['missions','Misiones y XP']];
const hints={
  open:'Se puede iniciar en cualquier nivel visible.',
  lobby:'Solo el lobby se abre desde la biblioteca. Los demás niveles se eligen dentro de la sala.',
  missions:'Para abrir un nivel puedes exigir experiencia, una respuesta o ambas. Cada misión da XP una sola vez por participante.'
};

export function mountLibraryManager(host,data,save){
  let rows=copy(data.projects),selected=rows[0]?.id,revision=data.revision;
  const pool=new Map(data.inventory.map(item=>[item.id,item.title]));
  const make=(parent,tag,text,cls)=>{
    const element=document.createElement(tag);
    if(text!==undefined)element.textContent=text;
    if(cls)element.className=cls;
    parent.append(element);
    return element;
  };
  const button=(parent,text,click,cls)=>{
    const el=make(parent,'button',text,cls);
    el.type='button';el.onclick=click;
    return el;
  };
  const choose=(parent,label,items,value,change)=>{
    const select=make(make(parent,'label',label),'select');
    for(const [id,title] of items)select.add(new Option(title,id));
    select.value=value;select.onchange=()=>change(select.value);
    return select;
  };
  const input=(parent,label,row,prop,type='text',max=100)=>{
    const el=make(make(parent,'label',label),'input');
    el.type=type;
    if(type==='checkbox')el.checked=row[prop];
    else{
      el.value=row[prop];
      if(type==='number'){el.min=prop==='min'?0:1;el.max=max;}
      else el.maxLength=max;
    }
    el.oninput=()=>{
      row[prop]=type==='checkbox'?el.checked:type==='number'?el.valueAsNumber:el.value;
      if(prop==='title')selector.selectedOptions[0].textContent=row.title || 'Sin nombre';
    };
    return el;
  };
  host.replaceChildren();
  const root=make(host,'div',undefined,'library-manager');
  const panel=make(root,'fieldset');
  const status=make(root,'p','');
  status.setAttribute('role','status');
  let selector;
  const newLevel=id=>({id,hidden:false,task:'',answer:'',min:0,points:10});
  const redraw=(id=selected)=>{
    status.textContent='';
    selected=id;
    panel.replaceChildren();
    const bar=make(panel,'div',undefined,'lm-row');
    selector=choose(bar,'Proyecto',rows.map(r=>[r.id,(r.title || 'Sin nombre')+(r.hidden?' · Oculto':'')]),selected,redraw);
    selector.disabled=!rows.length;
    button(bar,'+ Nuevo proyecto',()=>{
      const id='p-'+crypto.randomUUID();
      rows.push({id,title:'',mode:'open',hidden:false,levels:[newLevel('lobby')]});
      redraw(id);
      panel.querySelector('input').focus();
    });
    const row=rows.find(r=>r.id===selected);
    if(row){
      const head=make(panel,'div',undefined,'lm-row');
      input(head,'Nombre',row,'title');
      choose(head,'Acceso',modes,row.mode,mode=>{
        row.mode=mode;
        if(mode!=='open'){
          const lobby=row.levels.find(l=>l.id==='lobby');
          if(lobby)lobby.hidden=false;
          else row.levels.unshift(newLevel('lobby'));
        }
        redraw();
      });
      input(head,'Ocultar proyecto',row,'hidden','checkbox').onchange=()=>redraw();
      make(panel,'p',hints[row.mode]);
      const heading=make(panel,'div',undefined,'lm-row');
      make(heading,'strong','Niveles · '+row.levels.length);
      const remaining=[...pool].filter(([id])=>!row.levels.some(l=>l.id===id));
      if(remaining.length)choose(heading,'Asociar nivel',[['','Seleccionar…'],...remaining],'',id=>{
        if(!id)return;
        if(id==='lobby')row.levels.unshift(newLevel(id));
        else row.levels.push(newLevel(id));
        redraw();
      });
      for(const level of row.levels){
        const box=make(panel,'section',undefined,'lm-level');
        const line=make(box,'div',undefined,'lm-row');
        make(line,'strong',pool.get(level.id)||level.id);
        const fixed=level.id==='lobby' && row.mode!=='open';
        if(fixed)make(line,'span','Entrada inicial');
        else{
          input(line,'Ocultar',level,'hidden','checkbox').onchange=()=>redraw();
          button(line,'Quitar',()=>{
            row.levels=row.levels.filter(l=>l!==level);
            redraw();
          }).setAttribute('aria-label','Quitar '+pool.get(level.id));
        }
        if(row.mode==='missions' && level.id!=='lobby' && !level.hidden){
          input(box,'Misión o pregunta (opcional)',level,'task','text',250);
          const rules=make(box,'div',undefined,'lm-row');
          input(rules,'Respuesta o código',level,'answer');
          input(rules,'XP mínimos',level,'min','number',1000000);
          input(rules,'XP por resolver',level,'points','number',10000);
        }
      }
      make(panel,'p','Quitar un nivel o eliminar el proyecto conserva las escenas originales y las copias personales.');
      button(panel,'Eliminar proyecto',()=>{
        if(confirm('¿Eliminar «'+row.title+'» de esta biblioteca al guardar?')){
          rows=rows.filter(p=>p!==row);
          redraw(rows[0]?.id);
        }
      },'lm-delete');
    }else make(panel,'p','Esta biblioteca está vacía. Crea un proyecto o restaura el catálogo inicial.');
    const actions=make(panel,'div',undefined,'lm-row lm-actions');
    const museum=data.defaults.find(p=>p.id==='museo');
    if(museum && !rows.some(p=>p.id===museum.id)){
      button(actions,'Añadir Museo Virtual',()=>{
        rows.push(copy(museum));redraw(museum.id);
      });
    }
    button(actions,'Restaurar catálogo',()=>{
      if(confirm('¿Reemplazar la lista del módulo por el catálogo inicial? Pulsa Guardar cambios para aplicar.')){
        rows=copy(data.defaults);redraw(rows[0]?.id);
      }
    });
    button(actions,'Guardar cambios',async()=>{
      try{
        const projects=validateProjects(rows,data.inventory);
        panel.disabled=true;status.textContent='Guardando…';
        const result=await save({projects,revision});
        revision=result.revision;
        rows=copy(result.projects);
        redraw();
        status.textContent=data.local?'Cambios guardados en este navegador.':'Biblioteca actualizada. Recarga la portada para ver los cambios.';
      }catch(error){status.textContent=error.message;}
      finally{panel.disabled=false;status.scrollIntoView?.({block:'nearest'});}
    },'lm-save');
  };
  redraw();
}
