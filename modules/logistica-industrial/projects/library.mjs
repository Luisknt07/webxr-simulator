// A study is a playable level. Group the existing snapshots without duplicating
// documents or granting access to scenes absent from the current installation.
export const industrialProjects = [
  ['industrial-lab-complete', 'Laboratorio industrial', 'Simulación', ['industrial-lab-complete']],
  ['industrial-study-fundamentals', 'Fundamentos', 'Transporte y clasificación', [
    'l-transfer','inspection-sorting','lab-merge','lab-elevator','lab-pallets',
    'lab-assembly','lab-rectangle','lab-gravity','lab-manual-l'
  ]],
  ['industrial-study-advanced', 'Automatización avanzada', 'Procesos y trazabilidad', [
    'advanced-rework','advanced-packing','advanced-pallets','manual-station'
  ]],
  ['industrial-cedi-complete', 'Centros de distribución', 'CEDI', ['cedi-sorting','cedi-packing']],
  ['cedi-robotics', 'CEDI robotizados', 'Robótica', ['cedi-sorting-robotics','cedi-packing-robotics']],
  ['industrial-robotics','Robótica industrial','Robótica',['robot-handling-line','robot-scara-sorting']],
  ['forklift-training','Montacargas','Logística',['forklift-training']],
  ['industrial-vr','Prácticas de realidad virtual','Logística',[
    'vr-warehouse-missions','vr-robot-transfer','vr-robot-turn'
  ]]
];
