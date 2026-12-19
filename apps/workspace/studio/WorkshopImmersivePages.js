const tools=[['draw','Marcador de pizarra'],['pen3d','Marcador 3D'],['distance','Medir distancia'],['area','Medir área'],['move','Mover / rotar'],['erase','Borrador']];
export default class WorkshopImmersivePages{
 constructor(menu){this.menu=menu;}
 async addBrowser() {
  const m=this.menu,generation=m.generation;
  await m.studio.workshop.createBrowser(m.fields.url);
  if (m.generation===generation) m.navigate('workshopItems');
 }

 paint(){const m=this.menu,w=m.studio.workshop;if(!['workshop','workshopItems','workshopMove'].includes(m.page))return false;if(!w){m.text('El taller aún no está disponible.',46,220);return true;}w.syncContext();const b=(key,label,x,y,width,fn,extra={})=>m.button(key,label,x,y,width,54,()=>m.run(fn),{size:25,...extra});
  if(m.page==='workshop'){m.text(m.studio.room?'Taller compartido · elementos guardados en la sala':'Taller personal · guardado en este navegador',46,183,25);tools.filter(([mode])=>w.allowsMode?.(mode)!==false).forEach(([mode,title],i)=>b('tool-'+mode,title,46+(i%2)*468,220+Math.floor(i/2)*70,445,()=>{w.setMode(mode);m.close();},{disabled:!w.editable,accent:w.mode===mode}));if(w.sketchEnabled!==false)b('new-board','Crear pizarra',46,440,445,()=>w.create('board'),{disabled:!w.editable});b('workshop-items','Objetos y módulos',514,440,464,()=>m.navigate('workshopItems'));if(w.meterEnabled!==false)b('area-finish','Cerrar contorno · '+w.points.length+' puntos',46,515,932,()=>w.finishMeasure(),{disabled:!w.editable||w.points.length<3});const colors=['#1268b5','#e14343','#239866','#222222','#bd63c5','#e4a329'];if(w.sketchEnabled!==false)b('pen-color','Color del marcador: '+w.color,46,590,445,()=>{w.color=colors[(colors.indexOf(w.color)+1)%colors.length];});b('grid',w.grid?'Rejilla '+Math.round(w.grid*100)+' cm / giro 15°':'Movimiento libre',514,590,464,()=>{w.grid=w.grid===.1 ? .25 : w.grid===.25?0:.1;});b('workshop-web','Añadir monitor web',46,665,445,()=>m.navigate('workshopWeb'),{disabled:!w.editable});if(w.toolsLabel)b('sketch-settings',w.toolsLabel,514,665,464,()=>{m.close();w.xrTools.open();},{disabled:!w.editable});b('undo','Deshacer mi último elemento',46,740,445,()=>w.undo(),{disabled:!w.editable});b('end-tool','Terminar herramienta',514,740,464,()=>{w.setMode('select');m.close();});b('presentation','Monitor de la sala',46,825,932,()=>m.navigate('roomScreen'));return true;}
  if(m.page==='workshopItems'){const types=[['block','Bloque'],['wall','Pared'],['floor','Suelo'],['column','Columna'],['beam','Viga']];types.forEach(([type,title],i)=>b('module-'+type,'+ '+title,46+i%3*312,175+Math.floor(i/3)*65,294,()=>w.create('module',{module:type}),{disabled:!w.editable}));const items=w.items.filter(v=>v.kind!=='stroke'),pages=Math.max(1,Math.ceil(items.length/6));m.listPage=Math.min(m.listPage,pages-1);items.slice(m.listPage*6,m.listPage*6+6).forEach((item,i)=>b('select-'+item.id,(item.label||item.module||item.kind)+' · '+item.id.slice(0,6),46,335+i*66,932,()=>{w.selectedId=item.id;m.navigate('workshopMove');}));b('prev','Anterior',46,755,294,()=>{m.listPage=Math.max(0,m.listPage-1);});b('next','Siguiente',358,755,294,()=>{m.listPage=Math.min(pages-1,m.listPage+1);});b('back','Herramientas',670,755,308,()=>m.navigate('workshop'));return true;}
  if(m.page==='workshopMove'){
   const item=w.selected();
   if(!item){m.navigate('workshopItems');return true;}
   const authored=w.projectSurfaces?.has(item.id), movable=w.editable&&!authored;
   const title=item.label||item.module||item.kind;
   m.text(authored?title:title+' · '+item.position.map(value=>value.toFixed(2)).join(', ')+' m',46,195,27);
   if(authored) m.text('Ajusta su posición y orientación en el editor del escenario.',46,257,25);
   else {
    [['X',0],['Y',1],['Z',2]].forEach(([name,axis],i)=>{
     b('minus-'+axis,name+' − '+(w.grid||.1)+' m',46,235+i*70,445,()=>w.nudge(axis,-(w.grid||.1)),{disabled:!movable});
     b('plus-'+axis,name+' + '+(w.grid||.1)+' m',514,235+i*70,464,()=>w.nudge(axis,w.grid||.1),{disabled:!movable});
    });
    b('rotate-left','Girar −15°',46,460,445,()=>w.nudge('yaw',-Math.PI/12),{disabled:!movable});
    b('rotate-right','Girar +15°',514,460,464,()=>w.nudge('yaw',Math.PI/12),{disabled:!movable});
    b('grab','Mover con el mando',46,535,932,()=>{w.setMode('move');m.close();},{disabled:!movable});
    b('remove','Borrar elemento',46,685,445,()=>w.send('delete',{id:item.id}).then(()=>m.navigate('workshopItems')),{disabled:!movable,danger:true});
   }
   if(item.kind==='browser'){
    b('open',item.type==='video'?'Reproducir / pausar video':'Abrir web',46,610,445,()=>{m.close();return w.openBrowser(item);});
    b('stop-video','Detener video',514,610,464,()=>w.stopPlayback(item),{disabled:item.type!=='video'||!w.canControlVideo(item)});
    if(w.canSetAddress(item))b('edit-address','Editar dirección',46,755,932,()=>{m.close();w.openAddress(item);});
   }
   if(item.kind==='board')b('clear','Limpiar pizarra',514,685,464,()=>w.clearBoard(item.id),{disabled:!w.canClearBoard(item.id)});
   b('back','Objetos del taller',46,825,932,()=>m.navigate('workshopItems'));return true;
  }
  return false;
 }
}
