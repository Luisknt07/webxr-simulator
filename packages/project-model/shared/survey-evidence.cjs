'use strict';
const survey=require('./capture-survey.cjs');
const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const check=(ok,message)=>{if(!ok)throw Error(message);};
const block=4*1024*1024;
async function digest(bytes){
  check(globalThis.crypto?.subtle,'Abre Studio por HTTPS o en localhost para verificar los informes.');
  const hash=await globalThis.crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
}
const fingerprint=data=>digest(new TextEncoder().encode(JSON.stringify(data)));

// Use the same bounded memory on mobile, in Studio and on the server.
// This fingerprint covers the byte length and ordered list of block digests.
async function geometry(file){
  check(file?.size>0,'Falta la geometría de la captura.');
  const parts=[];
  for(let i=0;i<file.size;i+=block)parts.push(await digest(await file.slice(i,i+block).arrayBuffer()));
  return fingerprint(['geometry-v1',file.size,block,parts]);
}
async function checkFile(receipt,file){
  if(receipt?.geometry&&!receipt.changed)
    check(receipt.geometry===await geometry(file),'La geometría difiere del modelo evaluado. Repite el control dimensional.');
}
async function seal(report){
  return {...report,reportSha256:await fingerprint(report)};
}

// Detect changed files, then recompute from the registered observations.
// Digests do not authenticate the operator or certify the reference distances.
async function read(report,current){
  const {reportSha256,...body}=report||{};
  check(body.version===2&&hex(reportSha256)&&await fingerprint(body)===reportSha256,
    'Informe antiguo o modificado. Descarga la revisión original del lote.');
  const {plan,poses,inputSha256,id,revision,geometry}=body;
  check(hex(geometry)&&Array.isArray(inputSha256)&&inputSha256.length>=3&&inputSha256.length<=640&&
    inputSha256.every(hex)&&new Set(inputSha256).size===inputSha256.length&&
    Array.isArray(poses)&&poses.length<=inputSha256.length,'El lote tiene fotografías repetidas o faltantes.');
  if(current)check(id===current.id&&geometry===current.geometry&&
    JSON.stringify(inputSha256)===JSON.stringify(current.inputSha256)&&
    JSON.stringify(poses)===JSON.stringify(current.poses)&&JSON.stringify(plan)===JSON.stringify(current.plan),
    'Las marcas no coinciden con las fotos, cámaras o ficha del lote actual.');
  const evaluation=survey.review(survey.register(plan),poses,body,body.coverage);
  const receipt=survey.receipt({...evaluation.plan,id,revision,geometry,pending:evaluation.pending,
    pairs:evaluation.rows.map(r=>[r.role,r.meters,r.model??null])});
  // Projection on a sphere uses trigonometry. JS engines can differ in
  // the last bits even with identical camera bytes. The file digest above
  // is exact. Replay permits roundoff only, never a changed pass/fail result.
  const original=body.receipt;
  const same=(v,w)=>v===w||Number.isFinite(v)&&Number.isFinite(w)&&
    Math.abs(v-w)<=1e-10*Math.max(1,Math.abs(v),Math.abs(w));
  check(original?.id===id&&original.revision===revision&&original.geometry===geometry&&
    receipt.result===body.result&&receipt.result===original.result&&
    receipt.pairs.length===original.pairs?.length&&receipt.pairs.every(([role,meters,model],i)=>{
      const row=original.pairs[i];
      return row?.[0]===role&&row[1]===meters&&same(row[2],model);
    }),'Los pares dimensionales del informe han cambiado.');
  return {...body,...evaluation,receipt,reportSha256};
}

const key=l=>[l.a,l.b].sort().join('/');
function compare(a,b){
  const first=a.plan,second=b.plan,field=first.source==='field';
  const prior=new Set(a.inputSha256);
  check(a.id!==b.id&&a.geometry!==b.geometry&&!b.inputSha256.some(v=>prior.has(v)),
    'Se detectó el mismo lote, modelo o alguna foto repetida. Usa dos capturas independientes.');
  check(first.site===second.site&&first.source===second.source&&
    (first.field?.place||first.name)===(second.field?.place||second.name),
    'Compara el mismo lugar y origen de los datos.');
  const pairs=new Map(b.rows.map(r=>[key(r),r]));
  check(pairs.size===a.rows.length&&a.rows.every(r=>pairs.get(key(r))?.role===r.role),
    'Los puntos y sus usos deben coincidir en ambos levantamientos.');
  const toleranceMm=Math.min(first.toleranceMm,second.toleranceMm);
  const rows=a.rows.filter(r=>r.role==='check').map(r=>{
    const other=pairs.get(key(r));
    const row={a:r.a,b:r.b,zone:r.zone,first:r.measured,second:other.measured,
      referenceChangeMm:(other.meters-r.meters)*1000};
    if(r.measured==null||other.measured==null)return row;
    row.errorMm=(other.measured-r.measured)*1000;
    row.within=Math.abs(row.errorMm)<=toleranceMm+1e-7;
    return row;
  });
  const validation=survey.statistics(rows);
  const independent=field&&(first.field.operator.toLowerCase()!==second.field.operator.toLowerCase()||
    first.field.device.toLowerCase()!==second.field.device.toLowerCase());
  const status=validation.missing?'incomplete':validation.over||[a,b].some(r=>r.result==='outside')?'outside':
    [a,b].some(r=>r.result==='review')?'review':!field?'trial':!independent?'repeat':'passed';
  const reference=r=>({id:r.id,revision:r.revision,reportSha256:r.reportSha256,toleranceMm:r.plan.toleranceMm,result:r.result});
  return {version:1,first:reference(a),second:reference(b),toleranceMm,independent,status,validation,rows};
}

module.exports={geometry,checkFile,read,seal,compare};
