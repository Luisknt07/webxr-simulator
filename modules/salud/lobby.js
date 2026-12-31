export default {
  id:'salud',sector:'sector.health',name:'Salud y medicina',title:'Salud y medicina',heading:'Salud y medicina',
  subtitle:'Anatomía 3D, cirugía y enfermería',accent:'#66e3d2',
  stations:['atlas','cirugia','enfermeria'],
  welcome:'Abre el atlas en la pared posterior o elige una estación para practicar en equipo con casos simulados.',
  guide:{
    board:'Dibuja un esquema anatómico y comenta en equipo dónde se sitúa cada estructura.',
    atlas:'Explora once modelos del Human Reference Atlas. Gira cada órgano, selecciona una región y aísla sus estructuras.',
    cirugia:'Identifica una región del colon y ensaya las pausas de seguridad del equipo quirúrgico.',
    enfermeria:'Explora los pulmones y practica una entrega de turno con el método SBAR.'
  },
  activities:[
    {id:'atlas',room:'hall',tool:'health',title:'Atlas anatómico',detail:'11 modelos interactivos'},
    {id:'cirugia',room:'hall',tool:'health',title:'Cirugía',detail:'Seguridad en quirófano'},
    {id:'enfermeria',room:'hall',tool:'health',title:'Enfermería',detail:'Entrega de turno · SBAR'}
  ]
};
