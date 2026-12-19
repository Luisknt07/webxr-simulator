'use strict';
const cloud=require('../../../project-model/shared/point-cloud.cjs');
const {openCloudTour}=require('../../../navigation-ui/CloudTour.js');

module.exports=function cloudControls({editor,environment,form,container,assertCurrent,guard,node,button,select},photos){
  const box=node('fieldset',undefined,form);box.className='ed-cloud';
  node('legend','Fotogrametría · Recorrido 3D',box);
  node('p','Importa la nube procesada de un dron, cámara o escáner. Para capturas grandes usa COPC. Añade las fotos esféricas en Recorrido 360° para enlazarlas a las vistas.',box);
  const choose=select(box,'Captura del proyecto',[]);choose.name='cloud-source';
  let config=environment.pointCloud&&cloud.normalize(environment.pointCloud),active,loading=false;
  const file=node('input',undefined,box);file.type='file';file.name='cloud-file';file.accept='.ply,.las,.laz';file.hidden=true;
  const browse=button(box,'Importar PLY, LAS, LAZ o COPC…',()=>file.click());
  const examples=button(box,'Probar edificio capturado con dron',()=>assign(cloud.sample));
  const edit=button(box,'Editar nube y recorrido',()=>guard(()=>{
    assertCurrent();
    active=openCloudTour({config,library:editor.library,photos:photos(),onClose:()=>{active=null;},
      onSave:value=>{assertCurrent();config=value;render();}});
  }));edit.className='ed-cloud-edit';
  const visible=button(box,'',()=>{config.show=!config.show;render();});visible.className='ed-cloud-visible';
  const clear=button(box,'Retirar del nivel',()=>assign(''));
  const status=node('p','',box);status.setAttribute('role','status');
  function render(){
    choose.replaceChildren();
    node('option','Sin captura',choose).value='';
    node('option','Ejemplo · Edificio de dron',choose).value=cloud.sample;
    for(const entry of editor.library.imports)if(cloud.supported(entry.path)){
      node('option',entry.name||entry.path,choose).value=entry.id;
    }
    choose.value=config?.asset||'';
    clear.hidden=visible.hidden=edit.hidden=!config;
    visible.textContent=config?.show?'Ocultar en la visita':'Mostrar en la visita';
    status.textContent=config?(config.show?'Visible':'Oculta')+' · '+config.views.length+' vistas. Pulsa Aplicar entorno y guarda el proyecto.':'La biblioteca conserva los archivos al retirar una nube.';
    box.querySelectorAll('button,select').forEach(b=>{b.disabled=loading;});
  }
  function assign(id){
    if(id===config?.asset)return;
    if(config&&!window.confirm('¿Retirar la nube y sus vistas de este nivel? El archivo seguirá en Recursos.')){
      render();return;
    }
    config=id?(id===cloud.sample?cloud.preset():cloud.normalize({asset:id})):null;
    render();
  }
  choose.onchange=()=>assign(choose.value);
  file.onchange=()=>guard(async()=>{
    const origin=file.files[0];file.value='';
    if(!origin||loading)return;
    assertCurrent();
    if(!cloud.supported(origin.name))throw Error('Selecciona PLY, LAS, LAZ o COPC.');
    loading=true;render();status.textContent='Importando captura…';
    try{
      const [entry]=await editor.importFiles([origin]);
      assertCurrent();
      editor.entries=await editor.library.getCatalog();
      assertCurrent();editor.renderAssets();assign(entry.id);
    }finally{loading=false;render();}
  });
  container.addEventListener('studio-workspace-close',()=>active?.close(),{once:true});
  render();
  return {box,apply(target){
    if(loading)throw Error('Espera a que termine la importación.');
    if(config){
      target.pointCloud=cloud.normalize(config);
      cloud.validate(target,new Map(editor.library.imports.map(e=>[e.id,e.path])));
    }else delete target.pointCloud;
  }};
};
