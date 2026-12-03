import catalog from '../schema/equipmentDesign.cjs';
import {equipmentFinding,processFinding} from './EquipmentMonitoringAgents.js';

const normalize=catalog.normalizeText;
const aliases={
  articulated:['articulado','seis ejes'], 'four-axis-palletizer':['paletizador','cuatro ejes'],scara:['scara'],delta:['delta'],collaborative:['cobot','colaborativo'],
  selective:['selectivo','selectiva'],'double-deep':['doble profundidad'],'drive-in':['drive-in','drive in','compacta'],
  counterbalance:['contrabalanceado','contrapesado'],'reach-truck':['retractil'],stacker:['apilador'],
  'pallet-truck-manual':['transpaleta manual','transpaletas manual'],'pallet-truck-electric':['transpaleta electrica','transpaletas electrica'],
  'parallel-gripper':['pinza'],'vacuum-single':['ventosa simple','una ventosa'],'vacuum-area':['multiventosa','area de vacio'],forks:['horquillas roboticas','horquilla robotica']
};
const matches=(list,words)=>list.find(m=>(aliases[m.id.split('.').pop()]||[]).some(a=>words.includes(a)));
const kindHint=words=>/robot|cobot|scara|paletizador/.test(words)?'robot':/estanteria|rack/.test(words)?'palletQueue':/montacargas|transpaleta|apilador|vehiculo/.test(words)?'vehicle':null;
function resolve(tablet,kind,words){
  const targets=tablet.units().map(r=>tablet.target(r.id)).concat(tablet.draft.edits.filter(e=>e.add&&!tablet.runtime.records.has(e.id)).map(e=>tablet.target(e.id)));
  const eligible=targets.filter(t=>t?.kind&&(!kind||kind===t.kind));
  const named=eligible.find(t=>words.includes(normalize(t.id))||t.name&&words.includes(normalize(t.name)));
  const target=named||eligible.find(t=>t.id===tablet.focus)||(eligible.length===1&&eligible[0]);
  if(!target)throw new Error(eligible.length?'Hay varios equipos posibles. Acércate a uno o fíjalo en la tableta.':'Ese equipo no está en este escenario.');
  return target;
}
export default function interpret(tablet,raw,pages){
  const words=normalize(String(raw||'')).replace(/[¿?¡!]/g,'').replace(/^jarvis[, ]*/,'').replace(/^por favor[, ]+/,'').trim();
  // Resolve the installed equipment independently of the requested destination.
  const pair=/\b(?:cambia\w*|sustitu\w*|reemplaz\w*)\s+(.+?)\s+(?:por|a)\s+(.+)/.exec(words);
  const subject=pair?.[1]||words,destination=pair?.[2]||words;
  const hint=kindHint(subject),model=matches(catalog.allModels,destination),tool=matches(catalog.tools,destination);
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
  if(!start.test(words)||!(model||tool||hint||design||/equipo cercano/.test(words)))return null;
  try{
    tablet.assertEditable();
    if(/^guarda/.test(words)&&design){
      const name=String(raw).split(/\s+(?:como|con (?:el )?nombre)\s+/i)[1]?.trim();
      tablet.save(name||tablet.draft.name);tablet.open(pages.DESIGN);return tablet.notice;
    }
    if(/^aplica/.test(words)&&design){tablet.choose('apply');tablet.open(pages.DESIGN);return 'Confirma «Iniciar turno» en la tableta para aplicar el diseño y restablecer el inventario inicial.';}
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
    const edit={id:target.id,kind};
    const spec=catalog.specialists[kind],fields=spec.fields;
    const position=/\bx\s*[:=]?\s*(-?\d+(?:[.,]\d+)?)\s*[,; ]+\s*z\s*[:=]?\s*(-?\d+(?:[.,]\d+)?)/.exec(words);
    if(position)edit.at=position.slice(1).map(v=>Number(v.replace(',','.')));
    else if(tool)edit.tool=tool.id;
    else if(model){
      if(!spec.models.includes(model))return 'Reemplazo incompatible. El modelo pertenece a otra tipología de equipo.';
      edit.model=model.id;
    }
    else{
      const f=fields.find(f=>words.includes(normalize(f.label))||words.includes(normalize(f.key))||f.key==='rackMaxLoadKg'&&words.includes('carga')||f.key==='speed'&&words.includes('velocidad'));
      const v=/(-?\d+(?:[.,]\d+)?)\s*(?:m\/s|m|kg|s|niveles|modulos)?[ .]*$/.exec(words);
      if(!f||!v){
        const names=tablet.alternatives(target).map(m=>m.title);
        return (names.length?'Alternativas compatibles para '+target.name+' · '+names.join(', ')+'. ':'La biblioteca no tiene otro modelo compatible para este puesto. ')+
          'Propiedades editables · '+fields.map(f=>f.label.toLowerCase()).join(', ')+'.';
      }
      edit.values={[f.key]:Number(v[1].replace(',','.'))};
    }
    tablet.stage(edit);tablet.selectTarget(target.id);tablet.open(pages.DESIGN);
    return 'Propuesta para '+target.name+' preparada. '+(model?.title||tool?.title||'Los valores están en la tableta')+'.';
  }catch(error){return error.message;}
}
