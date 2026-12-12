'use strict';

// Kind numbers are stored in projects. Append new designs at the end.
const basic = [
  ['Obligación · azul', 'mandatory'], ['Advertencia · amarillo', 'warning'],
  ['Prohibición · rojo', 'prohibition'], ['Evacuación · verde', 'escape'],
  ['Incendios · rojo', 'fire'], ['Información · blanco', 'information']
];
const groups = [
  ['traffic', 'Circulación', [
    ['Alto', 'stop'], ['Ceda el paso', 'yield'], ['Siga recto', 'straight'],
    ['Giro a la izquierda', 'left'], ['Giro a la derecha', 'right'], ['Doble sentido', 'both'],
    ['Cruce peatonal', 'crossing'], ['Vía de montacargas', 'forklift'], ['Estacionamiento accesible', 'accessible'],
    ['Velocidad máxima 5 km/h', 'speed5'], ['Velocidad máxima 10 km/h', 'speed10'], ['Velocidad máxima 20 km/h', 'speed20']
  ]],
  ['mandatory', 'Obligación y EPP', [
    ['Uso de casco', 'helmet'], ['Uso de gafas', 'goggles'], ['Uso de guantes', 'gloves'],
    ['Calzado de seguridad', 'boot'], ['Protección auditiva', 'earmuffs'], ['Chaleco reflectante', 'vest'],
    ['Protección respiratoria', 'mask'], ['Lavarse las manos', 'wash'], ['Uso de cinturón', 'belt'], ['Ruta peatonal', 'pedestrian']
  ]],
  ['warning', 'Advertencias', [
    ['Precaución general', 'general'], ['Montacargas en operación', 'forklift'], ['Riesgo eléctrico', 'electric'],
    ['Piso resbaladizo', 'slip'], ['Superficie caliente', 'heat'], ['Carga suspendida', 'load'],
    ['Riesgo de atrapamiento', 'pinch'], ['Borde con desnivel', 'fall'], ['Material inflamable', 'flame'],
    ['Sustancia corrosiva', 'corrosion'], ['Radio de giro del robot', 'robot'], ['Ruido elevado', 'sound']
  ]],
  ['prohibition', 'Prohibiciones', [
    ['Prohibido el paso', 'pedestrian'], ['Prohibido fumar', 'smoking'], ['Prohibido estacionar', 'parking'],
    ['No ingresar con montacargas', 'forklift'], ['No usar el celular', 'phone'], ['No tocar', 'gloves'],
    ['No encender llamas', 'flame'], ['No comer ni beber', 'food'], ['No obstruir', 'obstruction']
  ]],
  ['escape', 'Evacuación y auxilio', [
    ['Salida de emergencia', 'exit'], ['Evacuación a la izquierda', 'left'],
    ['Evacuación a la derecha', 'right'], ['Punto de reunión', 'assembly'],
    ['Primeros auxilios', 'aid'], ['Lavaojos', 'eyewash'], ['Ducha de emergencia', 'shower'],
    ['Desfibrilador', 'aed'], ['Teléfono de emergencia', 'phone'], ['Camilla', 'stretcher']
  ]],
  ['fire', 'Contra incendios', [
    ['Extintor', 'extinguisher'], ['Manguera contra incendios', 'hose'], ['Pulsador de alarma', 'alarm'],
    ['Hidrante', 'hydrant'], ['Teléfono de incendios', 'phone'], ['Manta ignífuga', 'blanket']
  ]],
  ['information', 'Logística y servicios', [
    ['Recepción', 'receive'], ['Despacho', 'ship'], ['Almacenamiento', 'rack'], ['Preparación de pedidos', 'pallet'],
    ['Muelle de carga', 'dock'], ['Control de calidad', 'quality'], ['Cuarentena', 'obstruction'],
    ['Devoluciones', 'return'], ['Carga de baterías', 'battery'], ['Reciclaje', 'recycle'],
    ['Estación de residuos', 'bin'], ['Puesto de control', 'monitor']
  ]]
];

const catalog = basic.map(([label, category], kind) => ({kind, label, category, family: 'generic'}));
for (const [category, , rows] of groups) {
  for (const [label, symbol] of rows) catalog.push({kind: catalog.length, label, category, family: category, symbol, text: label.toUpperCase()});
}
const families = [['generic', 'Carteles personalizables'], ...groups.map(([id, label]) => [id, label])];
module.exports = {catalog, families};
