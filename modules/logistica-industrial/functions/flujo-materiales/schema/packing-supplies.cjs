'use strict';

// These are the same native product models used by the manual workbench.
const catalog = [
  {id:'PACK-BOTTLE', name:'Botella de agua', type:'bottle', variant:'bottle', width:.075, depth:.075, height:.18, mass:.35, color:'#75a7b7'},
  {id:'PACK-PART', name:'Pieza cilíndrica', type:'cylinder', variant:'cylinder', width:.06, depth:.06, height:.06, mass:.15, color:'#d6b34a'},
  {id:'PACK-SENSOR', name:'Sensor en estuche', type:'box', variant:'box-small', width:.105, depth:.065, height:.06, mass:.12, color:'#637eab'},
  {id:'PACK-BOX', name:'Caja de empaque vacía', type:'tote', variant:'tote', width:.4, depth:.3, height:.24, mass:.7, color:'#b4976b'},
  {id:'PACK-COFFEE', name:'Bolsa de café', type:'sack', variant:'sack', width:.11, depth:.068, height:.145, mass:.25, color:'#936440'},
  {id:'PACK-WIRE', name:'Bobina de cable', type:'reel', variant:'reel', width:.085, depth:.085, height:.07, mass:.19, color:'#d88040'},
  {id:'PACK-JAR', name:'Frasco de crema', type:'cylinder', variant:'cylinder', width:.072, depth:.072, height:.075, mass:.11, color:'#ac8299'}
];

// Training catalogue. Prices are expressed in integer USD cents.
const articles = {
  'PACK-BOTTLE':['Bebidas','Agua Sierra','Pichincha, Ecuador',45],
  'PACK-PART':['Repuestos','EjeSur','Azuay, Ecuador',185],
  'PACK-SENSOR':['Electrónica','AndeSense','Jalisco, México',820],
  'PACK-BOX':['Material de empaque','Cartón Costa','Guayas, Ecuador',75],
  'PACK-COFFEE':['Alimentos','Café Loma','Loja, Ecuador',285],
  'PACK-WIRE':['Material eléctrico','Cobre Norte','Antioquia, Colombia',340],
  'PACK-JAR':['Cuidado personal','Botánica','Manabí, Ecuador',225],
  'PACK-TAPE':['Consumible de empaque','FijaPack','Guayas, Ecuador',235]
};
const suppliers = [
  {id:'PR-01',name:'Suministros Regionales'},
  {id:'PR-02',name:'Distribuidora del Pacífico'}
];

function articleFor(id, templateId) {
  const item = Object.hasOwn(articles,id) ? articles[id] : articles[templateId];
  if (!Array.isArray(item)) return null;
  const [category, brand, origin, cents] = item;
  return {category, brand, origin, offers:suppliers.map((supplier,index) => ({
    supplierId:supplier.id, supplier:supplier.name, currency:'USD', unitPriceCents:index ? Math.round(cents * 1.08) : cents
  }))};
}

function money(cents) { return 'USD ' + (cents / 100).toFixed(2); }

function matches(sku, family) {
  return sku === family || (typeof sku === 'string' && sku.startsWith(family+'-'));
}

module.exports = {catalog, matches, articleFor, money};
