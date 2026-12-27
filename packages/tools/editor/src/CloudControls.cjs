'use strict';
const samples=require('../../../project-model/shared/tour-samples.cjs');
const cloud=require('../../../project-model/shared/point-cloud.cjs');
const openGeometry=require('./CloudGeometry.cjs');
const twin=require('./TwinPackage.cjs');
const {openCloudTour}=require('../../../navigation-ui/CloudTour.js');

module.exports=function cloudControls({editor,environment,form,container,assertCurrent,guard,node,button,select},tour){
  const box=node('fieldset',undefined,form);box.className='ed-cloud';
  node('legend','Fotogrametría · Recorrido 3D',box);
  node('p','Crea un gemelo digital con fotos, un modelo 3DGS o una nube de puntos. En Editar nube y recorrido puedes volar, corregir el color y alinear fotos 360° sobre el modelo.',box);
  const builder=require('./PhotoBuilder.cjs')({editor,container,box,assertCurrent,node,button,select,
    async install(files,views,photos,survey,volumes){
      if(loading)throw Error('Espera a que termine la importación.');
      if(config&&!window.confirm('¿Reemplazar la captura y las vistas de este nivel? El modelo anterior seguirá en Recursos.'))return false;
      await importCapture(files,views,photos,survey,volumes);
      return true;
    }});
  const portable=node('details',undefined,box);
  portable.className='ed-twin-transfer';
  node('summary','Reutilizar en otro proyecto',portable);
  node('p','El archivo .stwin incluye la captura y sus recursos, las vistas, la edición y las paradas 360° enlazadas con sus ubicaciones. Los ejemplos del catálogo reutilizan sus archivos integrados.',portable);
  const pending=node('p','',portable);pending.setAttribute('role','status');
  const saveFile=button(portable,'Descargar gemelo',()=>guard(async()=>{
    if(!config||loading)return;
    assertCurrent();loading=true;render();
    try{
      const result=await twin.pack(config,tour.photos(),editor.library,(i,count,name)=>{
        assertCurrent();pending.textContent='Reuniendo '+i+' de '+count+' · '+name;
      });
      assertCurrent();
      const a=document.createElement('a');a.href=URL.createObjectURL(result);a.download=result.name;a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),60000);
      pending.textContent='Gemelo preparado · '+editor.formatSize(result.size);
    }catch(e){pending.textContent=e.message;throw e;}
    finally{loading=false;render();}
  }));saveFile.className='ed-twin-export';
  const incoming=node('input',undefined,portable);
  incoming.type='file';incoming.accept='.stwin';incoming.name='twin-package';incoming.hidden=true;
  button(portable,'Importar gemelo…',()=>incoming.click());
  incoming.onchange=()=>guard(async()=>{
    const f=incoming.files[0];incoming.value='';
    if(!f||loading)return;
    assertCurrent();loading=true;render();pending.textContent='Revisando el paquete…';
    try{
      const p=await twin.open(f);assertCurrent();
      if((config||p.linked&&tour.photos().length)&&!window.confirm('¿Reemplazar el recorrido 3D'+(p.linked?' y la ruta 360°':'')+' de este nivel? Los recursos anteriores se mantienen.')){
        pending.textContent='Importación cancelada.';return;
      }
      pending.textContent='Importando '+p.files.length+' recursos…';
      const records=p.files.length?await editor.importFiles(p.files):[];
      assertCurrent();
      const restored=p.restore(records);
      editor.entries=await editor.library.getCatalog();assertCurrent();
      tour.replace(restored.tour360);config=restored.pointCloud;editor.renderAssets();
      pending.textContent='Gemelo importado · Aplica el entorno y guarda el proyecto.';
    }catch(e){pending.textContent=e.message;throw e;}
    finally{loading=false;render();}
  });
  const choose=select(box,'Captura del proyecto',[]);choose.name='cloud-source';
  let config=environment.pointCloud&&cloud.normalize(environment.pointCloud),active,loading=false;
  tour.bindViews(()=>config?.views||[]);
  const file=node('input',undefined,box);file.type='file';file.name='cloud-file';file.accept=cloud.extensions.map(ext=>'.'+ext).join(',');file.hidden=true;
  const browse=button(box,'Importar SOG, PLY, LAS, LAZ o COPC…',()=>file.click());
  const demos=node('div',undefined,box);demos.className='ed-tour-choices';
  for(const tour of samples.tours){
    const open=button(demos,'',()=>assign(tour.id));
    const preview=node('img',undefined,open);
    preview.alt='';preview.loading='lazy';preview.src=tour.poster;
    node('strong',tour.title,open);node('small',tour.subtitle,open);
  }
  node('p','Cada ejemplo incluye fotos, una vista 360°, vídeo y audioguía. En Editar nube y recorrido, abre Contenido y ambiente y usa Anclar en 3D para colocar cada ficha sobre el modelo.',box);
  const companion=select(box,'Superficie fotográfica opcional',[]);companion.name='cloud-surface';
  const tip=node('p','Usa un GLB texturizado con el mismo origen, unidades y ejes que la nube. Puedes importarlo desde Recursos.',box);
  companion.onchange=()=>{
    if(!config)return;
    if(companion.value)config.surface=companion.value;else delete config.surface;
    config.finish='auto';
    cloud.reviewGeometry(config);
    if(config.survey?.changed)status.textContent='Superficie modificada. Repite el control para validar las medidas.';
  };
  const edit=button(box,'Editar nube y recorrido',()=>guard(()=>{
    assertCurrent();
    active=openCloudTour({config,openGeometry,editObjects:require('./ScanObjects.cjs'),library:editor.library,photos:tour.photos(),onClose:()=>{active=null;},
      mixer:editor.industrialAudio,room:editor.roomId,importFile:async file=>{
        assertCurrent();const [entry]=await editor.importFiles([file]);assertCurrent();
        editor.entries=await editor.library.getCatalog();assertCurrent();editor.renderAssets();return entry;
      },
      installRoute:async(scan,files,signal)=>{
        const rows=await twin.installRoute(editor,scan,files,assertCurrent,signal);
        editor.entries=await editor.library.getCatalog();assertCurrent();
        editor.renderAssets();return rows;
      },
      onSave:(value,rows)=>{
        assertCurrent();
        if(rows)tour.replace(rows);
        config=value;render();
        if(rows)status.textContent=rows.length+' paradas listas en Recorrido 360°. Revisa los enlaces, aplica el entorno y guarda el proyecto.';
      }});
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
    saveFile.hidden=clear.hidden=visible.hidden=edit.hidden=!config;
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
  async function importCapture(files,views,photos,survey,volumes){
    loading=true;render();status.textContent='Importando captura…';
    try{
      const [entry,...pictures]=await editor.importFiles(files);
      photos?.forEach(({index,right,up,sphere,depth},i)=>{
        views[index].photo={asset:pictures[i].id,right,up,...(sphere?{sphere:true}:{}),...(depth?{depth}:{})};
      });
      assertCurrent();
      editor.entries=await editor.library.getCatalog();
      assertCurrent();editor.renderAssets();
      if(views)config=cloud.normalize({asset:entry.id,up:'y',views,volumes,survey:survey?.geometry?{...survey,asset:entry.id}:survey,
        units:survey?.result==='passed'?survey.scale:1});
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
