// Pure activity definitions. The host supplies the shared drawing engine and storage.
export const activities = Object.freeze([
  {id:'retrato', title:'Retrato', detail:'Lienzo · 30 × 40 cm', room:'hall', tool:'canvas', format:'portrait', brush:'pencil', label:'Estudio de retrato'},
  {id:'angel', title:'El Ángel', detail:'Pintura en 3D', room:'photogrammetry', tool:'surface', brush:'oil'},
  {id:'paisaje', title:'Paisaje', detail:'Estudio por capas', room:'hall', tool:'study', brush:'brush', label:'El lago al atardecer'},
  {id:'mural', title:'Pintar el muro', detail:'Aerosol', room:'hall', tool:'wall'}
].map(item=>Object.freeze({...item, feature:'sketch'})));
export const atelierPanel = Object.freeze({kind:'atelier', title:'Sala de Artes', actions:['activity'], activities});
