'use strict';

const directory = 'modules/logistica-industrial/assets/wms/';
const descriptions = new Map([
  ['demo-carton-natural', 'Caja cerrada de cartón kraft de recepción'],
  ['demo-carton-blue', 'Caja de cartón azul de clasificación'],
  ['demo-crate', 'Caja plástica verde retornable']
]);

function forSku(sku) {
  const alt = descriptions.get(sku);
  return alt ? {src: directory + sku + '.webp', alt, kind: 'ai-illustration'} : null;
}

module.exports = {forSku, files: Array.from(descriptions.keys(), sku => forSku(sku).src)};
