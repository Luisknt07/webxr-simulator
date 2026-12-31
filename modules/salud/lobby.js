export default {
  id:'salud',sector:'sector.health',name:'Salud y medicina',title:'Salud y medicina',heading:'Salud y medicina',
  subtitle:'Anatomía, cardiología y simulación hospitalaria',accent:'#66e3d2',
  stations:['cuerpo','corazon','hospital'],
  welcome:'Explora el cuerpo, entra en el corazón o visita la habitación. En el atlas posterior encontrarás Cirugía y Enfermería.',
  guide:{
    cuerpo:'Explora el cuerpo completo. Alterna sistemas, selecciona una estructura y acércala para verla en detalle.',
    corazon:'Observa el ciclo cardíaco. Abre el corte, sigue el flujo y entra en cada ventrículo.',
    hospital:'Recorre la habitación. Activa la cama articulada, el monitor y el equipo de la cabecera.',
    board:'Dibuja un esquema anatómico y comenta en equipo dónde se sitúa cada estructura.',
    atlas:'Explora once modelos del Human Reference Atlas. Gira cada órgano, selecciona una región y aísla sus estructuras.',
    cirugia:'Identifica una región del colon y ensaya las pausas de seguridad del equipo quirúrgico.',
    enfermeria:'Explora los pulmones y practica una entrega de turno con el método SBAR.'
  },
  activities:[
    {id:'cuerpo',room:'hall',tool:'clinical',title:'Cuerpo por sistemas',detail:'132 estructuras · 5 capas'},
    {id:'corazon',room:'hall',tool:'clinical',title:'Corazón en movimiento',detail:'Ciclo, corte y vista interior'},
    {id:'hospital',room:'hall',tool:'clinical',title:'Habitación de hospital',detail:'Recorrido y equipo interactivo'},
    {id:'atlas',room:'hall',tool:'health',title:'Atlas anatómico',detail:'11 modelos interactivos'},
    {id:'cirugia',room:'hall',tool:'health',title:'Cirugía',detail:'Seguridad en quirófano'},
    {id:'enfermeria',room:'hall',tool:'health',title:'Enfermería',detail:'Entrega de turno · SBAR'}
  ]
};
