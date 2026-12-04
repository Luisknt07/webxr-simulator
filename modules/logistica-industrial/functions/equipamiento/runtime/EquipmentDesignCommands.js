import catalog from '../schema/equipmentDesign.cjs';
import {assistantRequestText} from '../../../../../packages/contracts/assistant-request.js';
import {equipmentFinding,processFinding} from './EquipmentMonitoringAgents.js';

const normalize=catalog.normalizeText;
const aliases={
  articulated:['articulado','seis ejes'], 'four-axis-palletizer':['paletizador','cuatro ejes'],scara:['scara'],delta:['delta'],collaborative:['cobot','colaborativo'],
  selective:['selectivo','selectiva'],'double-deep':['doble profundidad'],'drive-in':['drive-in','drive in','compacta'],
  counterbalance:['contrabalanceado','contrapesado','contrapeso','cuatro ruedas'],'reach-truck':['retractil'],stacker:['apilador'],
  'pallet-truck-manual':['transpaleta manual','transpaletas manual','patin manual'],'pallet-truck-electric':['transpaleta electrica','transpaleta electrico','transpaletas electrica'],
  'parallel-gripper':['pinza'],'vacuum-single':['ventosa simple','una ventosa'],'vacuum-area':['multiventosa','area de vacio'],forks:['horquillas roboticas','horquilla robotica']
};
const matches=(list,words)=>list.filter(m=>words.includes(normalize(m.title))||(aliases[m.id.split('.').pop()]||[]).some(a=>words.includes(a)));
const kindHint=words=>/robot|cobot|scara|paletizador/.test(words)?'robot':/estanteria|rack/.test(words)?'palletQueue':/montacarg|montacarril|transpaleta|apilador|vehiculo|carretilla/.test(words)?'vehicle':null;
function resolve(tablet,kind,words){
  const targets=tablet.units().map(r=>tablet.target(r.id)).concat(tablet.draft.edits.filter(e=>e.add&&!tablet.runtime.records.has(e.id)).map(e=>tablet.target(e.id)));
  const eligible=targets.filter(t=>t?.kind&&(!kind||kind===t.kind));
  const named=eligible.filter(t=>t.name&&words.includes(normalize(t.name)));
  const candidates=named.length?named:eligible;
  const target=eligible.find(t=>words.includes(normalize(t.id)))||
    candidates.find(t=>t.id===tablet.focus)||(candidates.length===1&&candidates[0]);
  if(!target)throw new Error(eligible.length?'Hay varios equipos posibles. Acércate a uno o fíjalo en la tableta.':'Ese equipo no está en este escenario.');
  return target;
}
export default function interpret(tablet,raw,pages){
  const words=assistantRequestText(raw);
  if(/^(?:si[, ]+)?(?:confirma(?:r)?|confirmo|aplica)\s+(?:el |este )?cambio$/.test(words)){
    if(tablet.mode!=='apply'||JSON.stringify(tablet.draft.edits)===JSON.stringify(tablet.session.active.edits))
      return 'No hay un cambio pendiente de confirmación. Indica el equipo y el modelo que quieres instalar.';
    return tablet.apply().catch(error=>error.message);
  }
  if(tablet.mode==='models'&&!tablet.follow){
    const selection=words.replace(/^(?:el|la|un|una)\s+/,'');
    const target=tablet.target();
    const chosen=catalog.specialists[target?.kind]&&tablet.alternatives(target).find(m=>
      [m.title,...(aliases[m.id.split('.').pop()]||[])].some(name=>normalize(name)===selection));
    if(chosen){
      try{return tablet.prepareReplacement(target,chosen);}catch(error){return error.message;}
    }
  }
  // Resolve the installed equipment independently of the requested destination.
  const replacement=/^(?:cambi(?:ar?|alo|ala|ame|es)|sustitu(?:ir|y[ea]s?)|reemplaz(?:ar?)|reemplace[s]?)\s+/;
  const pair=/\b(?:cambi\w*|sustitu\w*|reempla\w*)\s+(.*?)\bpor\s+(.+)/.exec(words)||
    /\b(?:cambi\w*|sustitu\w*|reempla\w*)\s+(.*?)\ba\s+(.+)/.exec(words);
  const subject=pair?.[1]||words,destination=pair?.[2]||words;
  const hint=kindHint(subject),models=matches(catalog.allModels,destination),model=models.length===1?models[0]:null,tool=matches(catalog.tools,destination)[0];
  const modelKind=model&&Object.keys(catalog.specialists).find(k=>catalog.specialists[k].models.includes(model));
  const design=/\b(layout|diseno|escenarios?|distribucion)\b/.test(words);
  const start=/^(?:por favor[, ]+)?(disena|crea|construye|prop[oó]n|genera|agrega|anade|incluye|coloca|cambia|sustituye|reemplaza|configura|pon|edita|modifica|ajusta|mueve|guarda|aplica)\b/;
  const help= /^(que|cual|como|recomienda|recomiendame|sugiere|ayudame)/.test(words);
  const report=/^(abre|muestra|muestrame|consulta|compara|comparar|ver|dime|como va)\b/.test(words);
  if((help||report)&&/atencion|bloquead|problemas/.test(words)&&/planta|proceso/.test(words)){
    const target=tablet.target(),ids=words.includes('proceso')&&target?tablet.runtime.lineLookup?.get(target.id)?.memberIds||[target.id]:tablet.units().map(r=>r.id);
    const finding=processFinding(tablet.runtime,ids);
    return finding?finding.name+' · '+finding.text:'Los equipos de ese ámbito están sin incidencias de flujo registradas.';
  }
  if((report||help)&&hint&&/estado|telemetria|como va/.test(words)){
    try{
      const target=resolve(tablet,hint,words);
      tablet.open(pages.NEAR);tablet.selectTarget(target.id);tablet.terminal.refresh();
      return tablet.pages().find(p=>p.name===pages.NEAR).lines.join('. ');
    }catch(error){return error.message;}
  }
  if(report && /compar|rendimiento de los disenos/.test(words)&&design){tablet.open(pages.COMPARE);return 'La tableta compara las salidas por minuto y la utilización de los diseños medidos.';}
  if((report||help) && /telemetria|estado de la planta|estado del proceso|produccion de la planta/.test(words)){
    tablet.process=words.includes('proceso');tablet.open(pages.PLANT);
    return tablet.pages().find(p=>p.name===pages.PLANT).lines.join('. ');
  }
  const alternatives=/compatib|alternativ|equivalent|recom|conviene|opcion|mejor|sugier|reemplazo/.test(words);
  if(((help||report||/^(hay|existe|puedo|podria|es posible|seria posible|se puede)\b/.test(words)) && (alternatives||pair)) &&
      (hint||modelKind||/equipo|modelo/.test(words))){
    try{
      const target=resolve(tablet,hint||tablet.target()?.kind||modelKind,subject);
      const base=tablet.baseline(target),installed=tablet.installed(target)||tablet.config(target);
      const config=base.type?base:installed;
      const finding=equipmentFinding(target.record,tablet.runtime.productionAnalytics.entries.get(target.id)?.row);
      const reason=model&&catalog.replacementReason(target.kind,config,model);
      tablet.selectTarget(target.id);tablet.choose('models');tablet.open(pages.DESIGN);
      return [reason&&('Reemplazo incompatible. '+reason),finding?.text,catalog.recommend(target.kind,config,installed)].filter(Boolean).join(' ');
    }catch(error){return error.message;}
  }
  if(!(start.test(words)||replacement.test(words))||!(models.length||tool||hint||design||/equipo|modelo/.test(words)))return null;
  try{
    tablet.assertEditable();
    if(tablet.mode==='apply')tablet.choose('overview');
    if(/^guarda/.test(words)&&design){
      const name=String(raw).split(/\s+(?:como|con (?:el )?nombre)\s+/i)[1]?.trim();
      tablet.save(name||tablet.draft.name);tablet.open(pages.DESIGN);return tablet.notice;
    }
    if(/^aplica/.test(words)&&design){tablet.choose('apply');tablet.open(pages.DESIGN);return 'Di «Confirmar cambio» o pulsa ese botón en la tableta para iniciar un turno con el diseño propuesto.';}
    if(design&&/disena|construye|crea|genera|propon/.test(words)){
      const storage=/almacen|estanteria|rack/.test(words),cell=/paletiz|robot/.test(words);
      if(!storage&&!cell)return 'Puedo preparar un layout de almacenamiento o una celda de paletizado. Indica la operación.';
      const original={draft:tablet.draft,focus:tablet.focus,follow:tablet.follow};
      try{
        const center=tablet.origin();
        if(cell){
          const records=tablet.runtime.records;
          const robot=tablet.units().find(r=>{
            const config=r.components.robot?.config;
            return config && records.has(config.sourceId) && records.get(config.outputId)?.components.palletQueue?.config.palletize;
          });
          if(!robot)throw new Error('Esta instalación necesita una entrada y un puesto de formación de pallets conectados al robot. Elige los puntos en Conexiones.');
          const {sourceId,outputId}=robot.components.robot.config;
          tablet.stage({id:robot.id,kind:'robot',model:'equipment.robot.four-axis-palletizer',tool:'equipment.tool.vacuum-area',links:{sourceId,outputId}});
          tablet.add(catalog.byId.get('equipment.storage.selective'),center);
          tablet.selectTarget(robot.id);
        }else{
          tablet.add(catalog.byId.get('equipment.storage.selective'),center);
          tablet.add(catalog.byId.get('equipment.vehicle.reach-truck'),center);
        }
      }catch(e){Object.assign(tablet,original);throw e;}
      tablet.choose('overview');tablet.open(pages.DESIGN);
      return 'Propuesta preparada con '+(cell?'un robot paletizador, una multiventosa y un rack':'una estantería selectiva y un montacargas retráctil')+'. Revisa las posiciones y conexiones en la tableta.';
    }
    if(/^(agrega|anade|incluye|coloca|crea)\b/.test(words)&&model){
      tablet.add(model);tablet.open(pages.DESIGN);return model.title+' añadido a la propuesta.';
    }
    const target=resolve(tablet,hint||tablet.target()?.kind||modelKind||(tool?'robot':null),subject),kind=target.kind;
    if(models.length>1)return 'Indica un solo modelo para '+target.name+'.';
    if(pair&&!tool&&kindHint(destination)&&kindHint(destination)!==kind)
      return 'Reemplazo incompatible. El modelo pertenece a otra tipología de equipo.';
    const edit={id:target.id,kind};
    const spec=catalog.specialists[kind],fields=spec.fields;
    const position=/\bx\s*[:=]?\s*(-?\d+(?:[.,]\d+)?)\s*[,; ]+\s*z\s*[:=]?\s*(-?\d+(?:[.,]\d+)?)/.exec(words);
    if(position)edit.at=position.slice(1).map(v=>Number(v.replace(',','.')));
    else if(tool)edit.tool=tool.id;
    else if(model){
      if(!spec.models.includes(model))return 'Reemplazo incompatible. El modelo pertenece a otra tipología de equipo.';
      return tablet.prepareReplacement(target,model);
    }
    else{
      const f=fields.find(f=>words.includes(normalize(f.label))||words.includes(normalize(f.key))||f.key==='rackMaxLoadKg'&&words.includes('carga')||f.key==='speed'&&words.includes('velocidad'));
      const v=/(-?\d+(?:[.,]\d+)?)\s*(?:m\/s|m|kg|s|niveles|modulos)?[ .]*$/.exec(words);
      if(!f||!v){
        const names=tablet.alternatives(target).map(m=>m.title);
        if(replacement.test(words)&&(pair||/\botr[oa]\b/.test(words))){
          tablet.selectTarget(target.id);tablet.choose('models');tablet.open(pages.DESIGN);
          return names.length?'Para '+target.name+' puedes elegir '+names.join(', ')+'. Indica el modelo o selecciónalo en la tableta.':'La biblioteca no tiene otro modelo compatible para este puesto.';
        }
        return (names.length?'Alternativas compatibles para '+target.name+' · '+names.join(', ')+'. ':'La biblioteca no tiene otro modelo compatible para este puesto. ')+
          'Propiedades editables · '+fields.map(f=>f.label.toLowerCase()).join(', ')+'.';
      }
      edit.values={[f.key]:Number(v[1].replace(',','.'))};
    }
    tablet.stage(edit);tablet.selectTarget(target.id);tablet.open(pages.DESIGN);
    return 'Propuesta para '+target.name+' preparada. '+(model?.title||tool?.title||'Los valores están en la tableta')+'.';
  }catch(error){return error.message;}
}
