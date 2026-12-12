'use strict';

const original = 'original';
const inherited = 'design';
const originalComponent = id => ({id: original, label: id, detail: 'Geometría de origen'});
const useDesign = {id: inherited, label: 'Según diseño'};
const useOriginalTexture = {id: original, label: 'Textura original'};
const components = {
  walls: {label: 'Muros', options: [originalComponent('Muros originales'),
    {id: 'panels', label: 'Paneles modulares', detail: 'Paños prefabricados con juntas en relieve'},
    {id: 'ribbed', label: 'Chapa nervada', detail: 'Pliegues verticales de chapa'},
    {id: 'horizontal-panels', label: 'Panel sándwich horizontal', detail: 'Nervaduras horizontales de perfil bajo'}]},
  roof: {label: 'Cubierta', options: [originalComponent('Cubierta original'),
    {id: 'gable', label: 'Dos aguas', detail: 'Dos faldones unidos por la cumbrera'},
    {id: 'barrel', label: 'Cubierta curva', detail: 'Bóveda de cañón con testeros cerrados'},
    {id: 'shed', label: 'Una pendiente', detail: 'Faldón continuo con cierre en los laterales'}]},
  beams: {label: 'Vigas', options: [originalComponent('Vigas originales'),
    {id: 'i-beam', label: 'Perfil I', detail: 'Alma vertical y alas superior e inferior'},
    {id: 'truss', label: 'Cercha metálica', detail: 'Perfiles abiertos con diagonales'},
    {id: 'box-girder', label: 'Perfil tubular', detail: 'Sección rectangular hueca con reborde visible'}]}
};
const texture = (id, label, preset, color, module, extra) => ({id, label, swatches: [color], finish: {preset, color, module, ...extra}});
const tiles = texture('tile', 'Loseta de hormigón', 'tile-concrete', '#bcc0bb', 3.8);
const concrete = texture('concrete', 'Hormigón visto', 'poured-concrete', '#bbb3a6', 2.6);
const metal = texture('metal-panel', 'Lámina acanalada', 'wall-panel', '#859caa', 3.4);
const brushed = texture('brushed', 'Acero satinado', 'brushed-cladding', '#e0e5e8', 2.8);
const light = texture('light-panel', 'Panel liso marfil', 'custom', '#e7e4d7', 0, {metalness: .05, roughness: .62});
const epoxyBlue = texture('epoxy-blue', 'Epoxi azul petróleo', 'custom', '#29748f', 0,
  {metalness: 0, roughness: .38, clearcoat: .28});
const sealed = texture('sealed-concrete', 'Hormigón sellado', 'poured-concrete', '#b1ada2', 2.6,
  {metalness: 0, roughness: .55, clearcoat: .2, normalStrength: .6});
const whitePanel = texture('white-panel', 'Panel sanitario blanco', 'custom', '#e3edf0', 0,
  {metalness: .04, roughness: .53, clearcoat: .16});
const graphitePanel = texture('graphite-panel', 'Chapa grafito', 'wall-panel', '#71818e', 3.4,
  {metalness: .18, roughness: .63});
const galvanized = texture('galvanized-satin', 'Galvanizado satinado', 'brushed-cladding', '#c4cfd3', 3.1,
  {metalness: .78, roughness: .62});
const textures = {
  slab: {label: 'Piso', options: [useDesign, useOriginalTexture, tiles, concrete,
    texture('jointed-concrete', 'Hormigón con juntas', 'poured-concrete', '#aeb3af', 2.6),
    texture('grip', 'Caucho antideslizante', 'grip-floor', '#a3b0ac', 2.4),
    texture('epoxy', 'Epoxi verde satinado', 'custom', '#658477', 0, {metalness: 0, roughness: .42, clearcoat: .18}),
    epoxyBlue, sealed]},
  walls: {label: 'Paredes', options: [useDesign, useOriginalTexture, metal, concrete, light, brushed, graphitePanel, whitePanel]},
  roof: {label: 'Techo', options: [useDesign, useOriginalTexture, metal, concrete, light, brushed, galvanized, whitePanel]}
};
const finishFields = [
  {key: 'metalness', label: 'Metalizado', min: 0, max: 1, step: .05, base: 0},
  {key: 'roughness', label: 'Rugosidad', min: .05, max: 1, step: .05, base: .8},
  {key: 'clearcoat', label: 'Brillo del barniz', min: 0, max: 1, step: .05, base: 0},
  {key: 'normalStrength', label: 'Relieve', min: 0, max: 2, step: .05, base: 1},
  {key: 'reflections', label: 'Reflejos', min: 0, max: 2, step: .05, base: 1},
  {key: 'translucency', label: 'Translucidez', min: 0, max: .8, step: .05, base: 0}
];
const lights = [
  {id: original, label: 'Luz original', detail: 'Iluminación guardada en la nave'},
  {id: 'neutral', label: 'Luz neutra', detail: 'Rebote suave y colores equilibrados', key: '#fff7ee', fill: '#edf5ff', direct: 1.05, ambient: 1.22, exposure: 1.02},
  {id: 'inspection', label: 'Luz de inspección', detail: 'Contraste para ver relieve y reflejos', key: '#fff7ef', fill: '#e6eeff', direct: 1.37, ambient: .82, exposure: 1.03},
  {id: 'warm', label: 'Luz cálida', detail: 'Luz directa y rebote cálidos', key: '#ffdbb3', fill: '#fff0db', direct: 1.09, ambient: 1.13, exposure: 1.03}
];
const designs = [
  {id: original, label: 'Original', detail: 'Geometría y acabados de origen',
    swatches: ['#8f9185', '#b3a380', '#50585e']},
  {id: 'metal-logistics', label: 'Centro logístico', detail: 'Dos aguas y perfiles de acero',
    components: {walls: 'ribbed', roof: 'gable', beams: 'i-beam'}, surfaces: {
    slab: {preset: 'tile-concrete', color: '#c1ced8', module: 4},
    walls: {preset: 'wall-panel', color: '#819da9', module: 3.2},
    roof: {preset: 'wall-panel', color: '#b2c7d2', module: 4},
    beams: {preset: 'paintedMetal', color: '#284e6c', roughness: .72}
  }},
  {id: 'concrete-workshop', label: 'Taller de hormigón', detail: 'Muros prefabricados y cubierta plana',
    components: {walls: 'panels'}, surfaces: {
    slab: {preset: 'poured-concrete', color: '#97928b', module: 2.4},
    walls: {preset: 'poured-concrete', color: '#c1b5a4', module: 2.8},
    roof: {preset: 'poured-concrete', color: '#aba69c', module: 3.5},
    beams: {preset: 'paintedMetal', color: '#3d4148', roughness: .83}
  }},
  {id: 'production-hall', label: 'Nave de producción', detail: 'Cubierta curva, cerchas y piso satinado',
    components: {walls: 'panels', roof: 'barrel', beams: 'truss'}, surfaces: {
    slab: {preset: 'custom', color: '#678a7c', roughness: .43, metalness: 0, clearcoat: .15},
    walls: {preset: 'wall-panel', color: '#ede7d5', module: 5},
    roof: {preset: 'wall-panel', color: '#ced6d1', module: 5},
    beams: {preset: 'paintedMetal', color: '#a36531', roughness: .63}
  }},
  {id: 'insulated-warehouse', label: 'Almacén de ambiente controlado', detail: 'Paneles horizontales blancos y piso epoxi azul',
    components: {walls: 'horizontal-panels', roof: 'shed', beams: 'box-girder'}, surfaces: {
    slab: epoxyBlue.finish, walls: whitePanel.finish, roof: whitePanel.finish,
    beams: {preset: 'paintedMetal', color: '#526c7b', metalness: .16, roughness: .62}
  }},
  {id: 'maintenance-bay', label: 'Nave de mantenimiento', detail: 'Hormigón sellado, chapa grafito y estructura tubular',
    components: {walls: 'ribbed', roof: 'shed', beams: 'box-girder'}, surfaces: {
    slab: sealed.finish, walls: graphitePanel.finish, roof: galvanized.finish,
    beams: {preset: 'paintedMetal', color: '#d1a24d', metalness: .17, roughness: .58}
  }}
];

for (const design of designs) {
  if (design.surfaces) design.swatches = ['slab', 'walls', 'beams'].map(role => design.surfaces[role].color);
}
const ids = designs.map(design => design.id);
const defaults = Object.freeze({id: original});

function overrides(value, groups, defaultId) {
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !Object.hasOwn(groups, key))) {
    throw new Error('Personalización de instalación inválida.');
  }
  const entries = [];
  for (const [key, group] of Object.entries(groups)) {
    if (!Object.hasOwn(value, key)) continue;
    if (!group.options.some(option => option.id === value[key])) throw new Error('Opción de instalación no compatible.');
    if (value[key] !== defaultId) entries.push([key, value[key]]);
  }
  return entries.length ? Object.fromEntries(entries) : undefined;
}

function normalizeFinishes(value) {
  if (value === undefined) return undefined;
  const fields = new Map(finishFields.map(field => [field.key, field]));
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !Object.hasOwn(textures, key))) {
    throw new Error('Acabado de instalación inválido.');
  }
  const result = {};
  for (const slot of Object.keys(textures)) {
    if (!Object.hasOwn(value, slot)) continue;
    const input = value[slot];
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => key !== 'color' && !fields.has(key))) {
      throw new Error('Propiedad de acabado inválida.');
    }
    const finish = {};
    if (Object.hasOwn(input, 'color')) {
      if (typeof input.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(input.color)) throw new Error('Indica un color en formato #RRGGBB.');
      finish.color = input.color.toLowerCase();
    }
    for (const {key, min, max} of finishFields) {
      if (!Object.hasOwn(input, key)) continue;
      if (typeof input[key] !== 'number' || !Number.isFinite(input[key]) || input[key] < min || input[key] > max) {
        throw new Error('Valor de acabado fuera de rango.');
      }
      finish[key] = input[key];
    }
    if (Object.keys(finish).length) result[slot] = finish;
  }
  return Object.keys(result).length ? result : undefined;
}

function normalize(value) {
  const input = typeof value === 'string' ? {id: value} : value;
  if (!input || !ids.includes(input.id) || Object.keys(input).some(key => !['id', 'components', 'textures', 'finishes', 'lighting'].includes(key))) {
    throw new Error('Elige un diseño compatible para la instalación.');
  }
  const models = overrides(input.components, components, original), finishes = overrides(input.textures, textures, inherited);
  const properties = normalizeFinishes(input.finishes), lighting = input.lighting;
  if (lighting !== undefined && !lights.some(light => light.id === lighting)) throw new Error('Iluminación de instalación inválida.');
  return {id: input.id, ...(models ? {components: models} : {}), ...(finishes ? {textures: finishes} : {}),
    ...(properties ? {finishes: properties} : {}), ...(lighting && lighting !== original ? {lighting} : {})};
}

const signature = value => JSON.stringify([value.id, value.components, value.textures, value.finishes, value.lighting]);
const isOriginal = value => value.id === original && !value.components && !value.textures && !value.finishes && !value.lighting;
const preset = id => normalize({id, components: designs.find(design => design.id === id)?.components});
module.exports = {original, inherited, designs, ids, components, textures, finishFields, lights, defaults, normalize, signature, isOriginal, preset};
