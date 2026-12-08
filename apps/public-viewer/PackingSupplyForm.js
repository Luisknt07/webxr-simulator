import supplies from '../../modules/logistica-industrial/functions/flujo-materiales/schema/packing-supplies.cjs';

/** Desktop counterpart to the receiving monitor. Both order from the same physical tray. */
export default class PackingSupplyForm {
 constructor({root,el,field,action,operations,notify,refresh}){
  this.operations=operations;
  this.section=el('section',root,null,'demo-reception');
  this.section.dataset.section='packing-supply';
  el('h3',this.section,'Abastecer la mesa de empaque');
  el('p',this.section,'Elige un producto o una caja vacía. Recoge las unidades, una por una, en la bandeja junto a la mesa.');
  const order=el('form',this.section,null,'demo-reception-form');
  this.sku=field(order,'Referencia','select',{name:'sku'});
  this.supplier=field(order,'Proveedor','select',{name:'supplier'});
  this.quantity=field(order,'Unidades','input',{name:'quantity',type:'number',value:1,min:1,max:16,step:1,required:true});
  this.quote=el('p',order);
  for(const input of [this.sku,this.supplier,this.quantity])input.addEventListener('input',()=>this.refresh());
  const send=el('button',order,'Comprar y enviar a la mesa');send.type='submit';
  this.stock=el('p',this.section,null,'demo-load-info');
  this.refill=action(this.section,'Reponer rollo de cinta',()=>operations.packingChallenge.refillTape(this.supplier.value),'packing-refill');
  const submit=(form,apply)=>form.addEventListener('submit',event=>{
   event.preventDefault();
   try{apply();refresh();}catch(error){notify(error.message);}
  });
  submit(order,()=>operations.packingChallenge.orderSupply(this.sku.value,Number(this.quantity.value),this.supplier.value));

  const custom=el('details',this.section);el('summary',custom,'Crear un producto para empacar');
  const form=el('form',custom,null,'demo-reception-form');
  const type=field(form,'Modelo','select',{name:'model'});
  const code=field(form,'Código SKU','input',{name:'sku',type:'text',maxLength:48,required:true});
  const name=field(form,'Nombre','input',{name:'productName',type:'text',maxLength:80,required:true});
  const color=field(form,'Color','input',{name:'color',type:'color'});
  const sizes={};
  for(const [key,label] of [['width','Ancho (m)'],['depth','Fondo (m)'],['height','Alto (m)'],['mass','Masa (kg)']])
   sizes[key]=field(form,label,'input',{name:key,type:'number',min:key==='mass'?.01:.05,step:'any',required:true});
  const setDimensions=()=>{
   const template=operations.packingChallenge?.baseCatalog?.find(row=>row.id===type.value);
   if(!template)return;
   for(const [key,input] of Object.entries(sizes))input.value=template[key];
   color.value=template.color;
  };
  type.addEventListener('change',setDimensions);
  this.loadModels=catalog=>{
   if(this.models===catalog)return;
   this.models=catalog;
   type.replaceChildren();
   for(const row of catalog)if(row.type!=='tote')el('option',type,row.name).value=row.id;
   setDimensions();
  };
  const create=el('button',form,'Registrar referencia');create.type='submit';
  submit(form,()=>{
   const dimensions=Object.fromEntries(Object.entries(sizes).map(([key,input])=>[key,Number(input.value)]));
   const product=operations.packingChallenge.createSupplyProduct({id:code.value.trim(),name:name.value.trim(),templateId:type.value,color:color.value,...dimensions});
   this.refresh();this.sku.value=product.id;this.refresh();custom.open=false;
  });
 }

 refresh(){
  const supply=this.operations.packingChallenge?.supplyStatus();
  this.section.hidden=!supply;
  if(!supply)return;
  this.loadModels(this.operations.packingChallenge.baseCatalog);
  const codes=supply.catalog.map(p=>p.id+' · '+p.name);
  const signature=JSON.stringify(codes);
  if(signature!==this.signature){
   const previous=this.sku.value;
   this.sku.replaceChildren(...supply.catalog.map((p,i)=>{
    const option=this.sku.ownerDocument.createElement('option');option.value=p.id;option.textContent=codes[i];return option;
   }));
   if(supply.catalog.some(p=>p.id===previous))this.sku.value=previous;
   this.signature=signature;
  }
  const challenge=this.operations.packingChallenge,article=challenge.article(this.sku.value);
  if(article){
   const signature=article.offers.map(offer=>offer.supplierId).join('|');
   if(signature!==this.offerSignature){
    const previous=this.supplier.value;
    this.supplier.replaceChildren(...article.offers.map(offer=>{
     const option=this.sku.ownerDocument.createElement('option');option.value=offer.supplierId;option.textContent=offer.supplier;return option;
    }));
    if(article.offers.some(offer=>offer.supplierId===previous))this.supplier.value=previous;
    this.offerSignature=signature;
   }
   const offer=article.offers.find(row=>row.supplierId===this.supplier.value)||article.offers[0];
   this.quote.textContent=[article.category,article.brand,article.origin,supplies.money(offer.unitPriceCents)+' por unidad',
    'Total '+supplies.money(offer.unitPriceCents*Math.max(0,Number(this.quantity.value)||0))].join(' · ');
   const roll=challenge.article('PACK-TAPE').offers.find(row=>row.supplierId===offer.supplierId);
   if(roll)this.refill.textContent='Reponer rollo · '+supplies.money(roll.unitPriceCents);
  }
  const stock=supply.stock[this.sku.value];
  this.stock.textContent=(stock?'Pedido acumulado · '+stock.ordered+' ud. · Disponible · '+stock.available+
   ' ud. · Por colocar · '+stock.pending+' ud. · ':'')+'Bandeja · '+supply.queued+' / '+supply.capacity+
   ' · Cinta disponible para '+supply.tapeRemaining+' cierres.';
  const last=supply.purchases?.at(-1);
  if(last)this.stock.textContent+=' Última compra · '+last.id+' · '+last.lot+' · '+last.supplier+' · '+supplies.money(last.totalCents);
  this.refill.disabled=supply.tapeRemaining>0;
 }
}
