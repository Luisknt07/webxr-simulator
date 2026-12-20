'use strict';
const samples=require('../../../project-model/shared/tour-samples.cjs');
const cloud=require('../../../project-model/shared/point-cloud.cjs');
const {openCloudTour}=require('../../../navigation-ui/CloudTour.js');

module.exports=function cloudControls({editor,environment,form,container,assertCurrent,guard,node,button,select},photos){
  const box=node('fieldset',undefined,form);box.className='ed-cloud';
  node('legend','Fotogrametría · Recorrido 3D',box);
  node('p','Para recorridos fotográficos importa un SOG o PLY con gaussianas 3D. Para nubes topográficas grandes usa COPC. Añade las fotos esféricas en Recorrido 360° para enlazarlas a las vistas.',box);
  const builder=require('./PhotoBuilder.cjs')({editor,container,box,assertCurrent,node,button,select,
    async install(files,views,photos){
      if(loading)throw Error('Espera a que termine la importación.');
      if(config&&!window.confirm('¿Reemplazar la captura y las vistas de este nivel? El modelo anterior seguirá en Recursos.'))return false;
      await importCapture(files,views,photos);
      return true;
    }});
  const choose=select(box,'Captura del proyecto',[]);choose.name='cloud-source';
  let config=environment.pointCloud&&cloud.normalize(environment.pointCloud),active,loading=false;
  const file=node('input',undefined,box);file.type='file';file.name='cloud-file';file.accept=cloud.extensions.map(ext=>'.'+ext).join(',');file.hidden=true;
  const browse=button(box,'Importar SOG, PLY, LAS, LAZ o COPC…',()=>file.click());
  const demos=node('div',undefined,box);demos.className='ed-tour-choices';
  for(const tour of samples.tours){
    const open=button(demos,'',()=>assign(tour.id));
    const preview=node('img',undefined,open);
    preview.alt='';preview.loading='lazy';preview.src=tour.poster;
    node('strong',tour.title,open);node('small',tour.subtitle,open);
  }
  node('p','Cada ejemplo incluye fotos, una vista 360°, vídeo y audioguía. Abre Editar nube y recorrido y elige Contenido y ambiente para personalizarlos.',box);
  const companion=select(box,'Superficie fotográfica opcional',[]);companion.name='cloud-surface';
  const tip=node('p','Usa un GLB texturizado con el mismo origen, unidades y ejes que la nube. Puedes importarlo desde Recursos.',box);
  companion.onchange=()=>{
    if(!config)return;
    if(companion.value)config.surface=companion.value;else delete config.surface;
    config.finish='auto';
  };
  const edit=button(box,'Editar nube y recorrido',()=>guard(()=>{
    assertCurrent();
    active=openCloudTour({config,library:editor.library,photos:photos(),onClose:()=>{active=null;},
      mixer:editor.industrialAudio,room:editor.roomId,importFile:async file=>{
        assertCurrent();const [entry]=await editor.importFiles([file]);assertCurrent();
        editor.entries=await editor.library.getCatalog();assertCurrent();editor.renderAssets();return entry;
      },
      onSave:value=>{assertCurrent();config=value;render();}});
  }));edit.className='ed-cloud-edit';
  const visible=button(box,'',()=>{config.show=!config.show;render();});visible.className='ed-cloud-visible';
  const clear=button(box,'Retirar del nivel',()=>assign(''));
  const status=node('p','',box);status.setAttribute('role','status');
  function render(){
    choose.replaceChildren();
    node('option','Sin captura',choose).value='';
    for(const tour of samples.tours)node('option',tour.title+' · '+tour.subtitle,choose).value=tour.id;
    for(const entry of editor.library.imports)if(cloud.supported(entry.path)){
      node('option',entry.name||entry.path,choose).value=entry.id;
    }
    choose.value=config?.asset||'';
    companion.replaceChildren();
    node('option',cloud.example(config?.asset)?.surface?'Superficie · '+cloud.example(config.asset).name:'Visualización nativa',companion).value='';
    for(const entry of editor.library.imports)if(/\.glb$/i.test(entry.path)){
      node('option',entry.name||entry.path,companion).value=entry.id;
    }
    companion.value=config?.surface||'';
    companion.parentElement.hidden=tip.hidden=!config;
    clear.hidden=visible.hidden=edit.hidden=!config;
    visible.textContent=config?.show?'Ocultar en la visita':'Mostrar en la visita';
    status.textContent=config?(config.show?'Visible':'Oculta')+' · '+config.views.length+' vistas. Pulsa Aplicar entorno y guarda el proyecto.':'La biblioteca conserva los archivos al retirar una nube.';
    box.querySelectorAll('button,select').forEach(b=>{b.disabled=loading;});
    builder.render();
  }
  function assign(id){
    if(id===config?.asset)return;
    if(config&&!window.confirm('¿Retirar la nube y sus vistas de este nivel? El archivo seguirá en Recursos.')){
      render();return;
    }
    const path=editor.library.imports.find(e=>e.id===id)?.path||'';
    const preset=id===cloud.sample?cloud.preset:id===cloud.apartment?cloud.apartmentTour:id===cloud.atelier?cloud.atelierTour:null;
    config=id?(preset?preset():cloud.normalize({asset:id,up:/\.sog$/i.test(path)?'y':'z'})):null;
    render();
  }
  choose.onchange=()=>assign(choose.value);
  file.onchange=()=>guard(async()=>{
    const origin=file.files[0];file.value='';
    if(!origin||loading)return;
    assertCurrent();
    if(!cloud.supported(origin.name))throw Error('Selecciona SOG, PLY, LAS, LAZ o COPC.');
    return importCapture([origin]);
  });
  async function importCapture(files,views,photos){
    loading=true;render();status.textContent='Importando captura…';
    try{
      const [entry,...pictures]=await editor.importFiles(files);
      photos?.forEach(({index,right,up,sphere,depth},i)=>{
        views[index].photo={asset:pictures[i].id,right,up,...(sphere?{sphere:true}:{}),...(depth?{depth}:{})};
      });
      assertCurrent();
      editor.entries=await editor.library.getCatalog();
      assertCurrent();editor.renderAssets();
      if(views)config=cloud.normalize({asset:entry.id,up:'y',views});
      else assign(entry.id);
    }finally{loading=false;render();}
  }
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
