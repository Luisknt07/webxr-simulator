'use strict';

// A deployment sets the ceiling. Rooms only store explicit overrides, so an
// admin can suspend a service without destroying work in existing projects.
const catalog = Object.freeze([
  {id:'jarvis', label:'Jarvis', detail:'Guía de texto para el recorrido y las prácticas.'},
  {id:'conversation', parent:'jarvis', label:'Voz, micrófono y chat', detail:'Permite consultar a Jarvis. El micrófono se inicia a petición del usuario.'},
  {id:'agent', parent:'conversation', label:'Asistente avanzado', detail:'Herramientas y consultas del asistente en la aplicación con cuenta.'},
  {id:'companion', parent:'jarvis', label:'Jarvis en 3D', detail:'Muestra el acompañante dentro de la escena.'},
  {id:'tour360', label:'Recorrido 360°', detail:'Navegación entre fotos panorámicas con flechas dentro de la escena.'},
  {id:'sketch', label:'Sketch', detail:'Dibujo en pizarra, notas y trazos en 3D. Desactivar conserva el trabajo guardado.'},
  {id:'meter', label:'Metro y cotas', detail:'Distancias, áreas y dimensiones de objetos del escenario. Funciona sin activar Sketch.'},
  {id:'ambience', label:'Fondo sonoro', detail:'Grabaciones y ambientes generados para todo el nivel.'},
  {id:'zones', label:'Zonas de sonido', detail:'Sonido espacial al entrar en un área del escenario.'},
  {id:'machines', label:'Audio de equipos', detail:'Motores, alarmas, controles y emisores de máquinas.'}
].map(Object.freeze));
const modes = Object.freeze([
  {id:'on', label:'Activo por defecto'},
  {id:'optional', label:'Activar desde el editor'},
  {id:'blocked', label:'Bloqueado'}
]);
const ids = new Set(catalog.map(item => item.id));
function validate(value, valid) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      ![Object.prototype,null].includes(Object.getPrototypeOf(value)) ||
      Object.entries(value).some(([id,choice]) => !ids.has(id) || !valid(choice))) {
    throw new Error('Configuración de funciones de escenario inválida.');
  }
  return {...value};
}
const overrides = value => validate(value, choice => typeof choice === 'boolean');
const policy = value => validate(value, choice => modes.some(mode => mode.id === choice));
function allowed(rules = {}) {
  const result = {};
  for (const {id,parent} of catalog) result[id] = rules[id] !== 'blocked' && (!parent || result[parent]);
  return result;
}
function resolve(rules = {}, selected = {}) {
  const result = {};
  for (const {id,parent} of catalog) {
    const requested = Object.hasOwn(selected,id) ? selected[id] === true : rules[id] !== 'optional';
    result[id] = (!parent || result[parent]) && rules[id] !== 'blocked' && requested;
  }
  return result;
}
module.exports = {catalog, modes, resolve, allowed, overrides, policy};
