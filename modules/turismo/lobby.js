import samples from '../../packages/project-model/shared/tour-samples.cjs';

export default {
  id:'turismo', sector:'sector.tourism', title:'Turismo', name:'Turismo 360°', feature:'tour360',
  activities:[
    {id:'galeria', title:'Panoramas', detail:'Galería 360°', room:'panoramastereo', tool:'gallery'},
    {id:'plaza', title:'La plaza', detail:'Exterior e interior', room:'hall', tool:'photos'},
    {id:'interior', title:'El museo', detail:'Visita guiada', room:'hall', tool:'interior'},
    ...samples.tours.map(t=>({id:t.slug,title:t.title,detail:t.subtitle,room:'hall',tool:'cloud',sample:t.slug,screenOnly:true}))
  ]
};
