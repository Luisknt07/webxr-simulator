'use strict';

// Standard Code 39 wide-element patterns. Each character alternates five bars
// and four spaces. A ten-module quiet zone brackets the start/stop symbols.
const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%*';
const patterns = [
  52,289,97,352,49,304,112,37,292,100,265,73,328,25,280,88,13,268,76,28,
  259,67,322,19,274,82,7,262,70,22,385,193,448,145,400,208,133,388,196,168,162,138,42,148
];
function barcode(value) {
  if (!/^[0-9A-Z. $/+%-]{1,96}$/.test(value)) throw Error('Código de carga no válido.');
  let x = 10;
  const bars = [];
  for (const char of '*' + value + '*') {
    const pattern = patterns[alphabet.indexOf(char)];
    for (let element = 0; element < 9; element++) {
      const width = pattern & (1 << (8-element)) ? 3 : 1;
      if (element % 2 === 0) bars.push([x,width]);
      x += width;
    }
    x++;
  }
  return {bars, width:x+9};
}

const handlingLabels = {standard:'Estándar', fragile:'Frágil', 'keep-dry':'Proteger de humedad', 'lot-controlled':'Control por lote'};
function identity(product, manifest) {
  const object = product.object, objectId = product.record && product.record.id || object.userData.editorId;
  const stock = manifest.materialRecipe && manifest.materialRecipe.stock.find(row => row.objectId === objectId);
  const loads = manifest.receiving && manifest.receiving.identities || [];
  const receiving = loads.find(row => row.objectId === objectId);
  // Authored userData is optional after serializing a level. The operating
  // book and stock bindings also contain the durable box identities.
  const receivingIndex = receiving ? loads.indexOf(receiving) : -1;
  const unit = object.userData.cediLoad || stock && stock.cediLoad ||
    (receivingIndex >= 0 && manifest.operatingData && manifest.operatingData.inboundPallets[receivingIndex]) || {};
  const boxes = unit.boxes || [];
  const operation = product.sourceEntry?.spec?.operationState;
  // Previous CEDI practice lots used a unique practice-prefixed handling-unit
  // reference in this field. Preserve those labels on authored loads.
  const legacyCode=stock && /^CEDI-\d\d$/.test(manifest.practiceId) && stock.sku?.startsWith(manifest.practiceId+'-') &&
    manifest.materialRecipe.stock.filter(row=>row.sku===stock.sku).length===1 && stock.sku;
  const code = operation?.boxId || unit.palletId || boxes.length === 1 && boxes[0].boxId ||
    receiving && receiving.palletId || legacyCode || objectId || product.sourceEntry && product.sourceEntry.id || object.uuid;
  const rawCode = String(code);
  // Factory-generated identifiers can contain lower case or symbols. Prefix
  // escaped identifiers so two distinct object IDs never collapse on the label.
  let encoded = rawCode;
  if (!/^[A-Z0-9.-]{1,96}$/.test(rawCode)) {
    const bytes = new TextEncoder().encode(rawCode);
    encoded = bytes.length <= 46 ? 'ID/' + Array.from(bytes, n => n.toString(16).padStart(2,'0')).join('').toUpperCase() : object.uuid.toUpperCase();
  }
  return {code:encoded, unit, boxes, stock, objectId};
}

function describe(runtime, manifest, product) {
  const {code, unit, boxes, stock, objectId} = identity(product, manifest);
  const meta = runtime.productMetadata(product), entry = product.sourceEntry;
  const ownerId = product.vehicleOwnerId || product.robotOwnerId || entry && entry.ownerId || '';
  const owner = runtime.records.get(ownerId), first = boxes[0] || {};
  const spec = entry?.spec || {}, operation = spec.operationState || {};
  const sku = operation.productSku || unit.sku || first.sku || meta.sku || stock && stock.sku || code;
  const profile = (manifest.operatingData && manifest.operatingData.products || []).find(row => row.sku === sku);
  const place = product.packedInto ? 'Dentro de ' + identity(product.packedInto,manifest).code :
    product.heldBy ? 'En mano' : owner ? owner.object.name || ownerId : 'En el escenario';
  const lots = [...new Set(boxes.map(box => box.lotId).filter(Boolean))];
  const orderIds = [...new Set(boxes.flatMap(box => [box.inboundOrderId,box.outboundOrderId]).filter(Boolean))];
  const contents = new Set(boxes.length ? boxes.map(box=>box.boxId) : stock?.unitIds || []);
  const history = new Set();
  const visited = new Set();
  function collect(member) {
    if (!member || visited.has(member)) return;
    visited.add(member);
    const memberSpec = member.spec || {}, state = memberSpec.operationState || {};
    if(state.boxId)contents.add(state.boxId);
    if(state.lotId)lots.push(state.lotId);
    for(const id of member.materialUnitIds || [])contents.add(id);
    for(const child of member.members || [])collect(child);
    if(member !== entry && !member.materialUnitIds?.length && !member.members?.length){
      const childStock=manifest.materialRecipe?.stock.find(row=>row.sku===memberSpec.id);
      if(childStock?.quantity===member.units)for(const id of childStock.unitIds || [])contents.add(id);
    }
    for(const event of memberSpec.operationHistory || [])if(event.recipe)history.add(event.recipe);
  }
  collect(entry);
  // Count only the units present now. Genealogy may describe many component
  // units consumed to make a single finished product.
  const units=Number(meta.units)||0,physicalItems=new Map();
  const addUnits=(id,count)=>physicalItems.set(id,(physicalItems.get(id)||0)+count);
  if(entry?.members?.length && (product.packing || meta.loadMode==='pallet') &&
    entry.members.reduce((sum,child)=>sum+child.units,0)===units) {
    for(const child of entry.members)addUnits(child.spec?.operationState?.productSku || child.spec?.id || sku,child.units);
  }else if(boxes.length && boxes.length===units && boxes.every(box=>box.sku)){
    for(const box of boxes)addUnits(box.sku,1);
  }else if(stock?.materials && Object.values(stock.materials).reduce((a,b)=>a+b,0)===units){
    for(const [id,count] of Object.entries(stock.materials))addUnits(id,count);
  }else addUnits(sku,units);
  return {code,objectId,sku,name:profile && profile.name || first.name || spec.name || sku,
    units,massKg:Number(meta.mass)||0,ownerId,place,physicalItems:[...physicalItems],
    quality:meta.quality || 'pending',defect:meta.defect || 'none',type:meta.productType || 'carga',
    abc:unit.abc || profile && profile.abc || '',handling:handlingLabels[unit.handling || profile && profile.handling] || '',
    lot:[...new Set(lots)].join(', ') || unit.lotId || stock && stock.lotId || manifest.receiving && manifest.receiving.lotId || '',
    orders:orderIds.join(', ') || unit.orderId || manifest.materialRecipe && manifest.materialRecipe.orderId || '',
    contents:[...contents],history:[...history]};
}

function inventory(book) {
  if (!book) return [];
  return book.products.map(profile=>{
    const sum = lines => lines.filter(row => row.sku === profile.sku).reduce((n,row)=>n+row.quantity,0);
    const initial = sum(book.inventoryLocations), demand = sum(book.orders.flatMap(order=>order.lines));
    return {sku:profile.sku,name:profile.name,initial,demand,inbound:sum(book.inboundPallets),projected:initial-demand};
  });
}
function physicalInventory(rows) {
  const balances=new Map();
  for(const row of rows)for(const [sku,quantity] of row.physicalItems || [[row.sku,row.units]]){
    const key=JSON.stringify([sku,row.ownerId,row.place]);
    if(!balances.has(key))balances.set(key,{sku,place:row.place,quantity:0});
    balances.get(key).quantity+=quantity;
  }
  return [...balances.values()].sort((a,b)=>a.sku.localeCompare(b.sku)||a.place.localeCompare(b.place));
}
function describeBox(runtime,manifest,product,box) {
  const parent=describe(runtime,manifest,product);
  const assigned=manifest.operatingData?.orders.find(order=>order.boxIds?.includes(box.boxId));
  return {...parent,code:box.boxId,sku:box.sku,name:box.name,units:1,type:'Caja',
    massKg:box.unitMassKg,lot:box.lotId,abc:box.abc,handling:handlingLabels[box.handling] || '',
    orders:[box.inboundOrderId,box.outboundOrderId || assigned?.id].filter(Boolean).join(', '),
    place:parent.code+' · '+parent.place,contents:[]};
}
function terminalPages(manifest, rows, selected, scans, state = {}, previous = []) {
  const book=manifest.operatingData, quantities=inventory(book), fmt = n => Number(n.toFixed(2));
  const pages = [];
  if (selected) {
    const quality = {good:'Conforme',defective:'Defectuosa',mixed:'Mixta',pending:'Pendiente'}[selected.quality]||selected.quality;
    const disposition = state.dispositions && state.dispositions[selected.objectId];
    const details=[selected.code,selected.name+' · '+selected.sku,selected.type+' · '+selected.units+' ud · '+fmt(selected.massKg)+' kg',
      'Condición física · '+quality+(selected.defect!=='none'?' · '+selected.defect:''),
      'Clasificación · '+([selected.abc && 'ABC '+selected.abc,selected.handling].filter(Boolean).join(' · ')||'Sin clasificación declarada'),
      'Lote · '+(selected.lot||'Sin lote declarado'),'Custodia · '+selected.place,'Documentos · '+(selected.orders||'Sin documento'),
      'Inspección · '+(state.inspections && state.inspections[selected.objectId]?'Registrada':disposition?disposition.decision:'Verificar en el puesto')];
    pages.push({name:'Lectura',lines:details});
    if(selected.contents.length)pages.push({name:'Contenido',lines:selected.contents});
    if(selected.history.length)pages.push({name:'Transformaciones',lines:selected.history});
  } else pages.push({name:'Lectura',lines:['Apunta a la etiqueta de una carga e inicia la lectura.','La condición observada se contrasta en el puesto de calidad.']});
  pages.push({name:'Existencias físicas',lines:physicalInventory(rows).map(row=>row.sku+' · '+row.quantity+' ud · '+row.place)});
  pages.push({name:'Custodia física',lines:rows.map(row=>row.code+' · '+row.units+' ud · '+row.place)});
  if(book){
    pages.push({name:'Inventario del plan',lines:book.inventoryLocations.map(row=>row.sku+' · '+row.quantity+' cajas · '+row.locationCode)});
    pages.push({name:'Compras',lines:book.data.inboundOrders.flatMap(order=>[order.id+' · '+order.supplierId+' · '+order.lotId,...order.lines.map(line=>line.sku+' · '+line.quantity+' cajas')])});
    pages.push({name:'Pedidos',lines:book.orders.flatMap(order=>[order.id+' · '+order.customer,...order.lines.map(line=>line.sku+' · '+line.quantity+' cajas')])});
    pages.push({name:'Demanda y proyección',lines:['Saldo previsto = inventario inicial − pedidos configurados.',...quantities.map(row=>row.sku+' · '+row.initial+' − '+row.demand+' = '+row.projected+' cajas')]});
  }
  pages.push({name:'Trazabilidad',lines:['Cada lectura registra la carga, ubicación, condición y hora de simulación. Tu cuenta conserva las últimas 128 de este intento.',...scans.slice().reverse().map(row=>row.code+' · '+row.place+' · '+Math.floor(row.time)+' s')]});
  if(previous.length)pages.push({name:'Mis lecturas anteriores',lines:previous.map(row=>new Date(row.savedAt).toLocaleDateString('es')+' · '+row.code+' · '+row.place)});
  return pages;
}
module.exports={barcode,identity,describe,describeBox,inventory,physicalInventory,terminalPages};
