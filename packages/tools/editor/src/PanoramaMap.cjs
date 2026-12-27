'use strict';

const {TourPreviews,access}=require('../../../navigation-ui/TourPreviews.cjs');
const viewport=require('../../../navigation-ui/PanoramaViewport.cjs');
const movies=require('../../../navigation-ui/LocalVideo.cjs');
const tour=require('../../../project-model/shared/panorama-tour.cjs');
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
const round=v=>Math.round(v*10)/10;

module.exports=function editPoints({editor,stops,index,node,button,field,select,assertCurrent,save,container,importMedia,allowAmbience}){
  const rows=tour.editable(stops),previews=new TourPreviews(editor.library);
  const dialog=node('dialog',undefined,document.body);dialog.className='ed-tour-dialog';
  const add=(parent,text,fn,cls)=>{
    const b=button(parent,text,fn);
    if(cls)b.className=cls;return b;
  };
  const layout=node('div',undefined,dialog);
  const header=node('header',undefined,layout);
  node('strong','Recorrido 360°',header);
  const places=select(header,'Vista',rows.map((s,i)=>({value:s.id,label:(i+1)+' · '+s.title})),rows[index].id);
  places.name='tour-place';
  add(header,'Cancelar',()=>dialog.close());
  const apply=add(header,'Guardar puntos',()=>{
    try{
      assertCurrent();
      const result=tour.normalize(rows);
      tour.validateFiles(result,new Map(editor.library.imports.map(e=>[e.id,e.path])));
      save(result,index);dialog.close();
    }catch(e){error.textContent=e.message;}
  },'primary');
  const main=node('main',undefined,layout);
  const host=node('div',undefined,main);host.className='ed-tour-sphere';
  const overlay=node('div',undefined,host);overlay.className='ed-tour-pins';
  const cross=node('div','+',host);cross.className='ed-tour-cross';
  const angle=node('output','',host);
  const hint=node('div','',host);hint.className='ed-tour-hint';
  const film=node('div',undefined,main);film.className='ed-tour-film';film.hidden=true;
  function videoControls(video){
    if(!video)return;
    film.hidden=false;
    const play=add(film,'Reproducir',()=>{
      if(video.paused)video.play().catch(()=>{if(play.isConnected)showError(Error('No se pudo reproducir el vídeo.'));});
      else video.pause();
    });
    const seek=node('input',undefined,film);
    Object.assign(seek,{type:'range',min:0,max:video.duration,step:.01,value:0});
    seek.setAttribute('aria-label','Posición del vídeo en segundos');
    seek.disabled=!Number.isFinite(video.duration);
    seek.oninput=()=>{video.currentTime=seek.valueAsNumber;};
    video.ontimeupdate=()=>{if(!video.seeking)seek.value=video.currentTime;};
    video.onplay=()=>{play.textContent='Pausa';};
    video.onpause=()=>{play.textContent='Reproducir';};
    node('span',movies.resolution(video),film);
  }
  const tools=node('div',undefined,main);tools.className='ed-tour-bar';
  const home=add(tools,'Fijar vista inicial',()=>{
    const {yaw,pitch}=viewer.view;source().heading=yaw;source().tilt=pitch;
    if(!current()&&!settings)render();
    hint.textContent='Vista inicial guardada para '+source().title;
  });
  const here=add(tools,'Colocar en el centro',()=>pick(viewer.view),'primary');
  add(tools,'−',()=>viewer.zoom(.8));add(tools,'+',()=>viewer.zoom(1.25));
  const options=add(tools,'Ambiente y RV',()=>{
    settings=!settings;selected=-1;error.textContent='';render();sidebar.scrollTop=0;
  });
  const mixer=editor.industrialAudio;
  let settings=false;
  const sidebar=node('aside',undefined,layout);
  const error=node('p','',sidebar);error.className='ed-tour-error';error.setAttribute('role','alert');
  const form=node('section',undefined,sidebar);
  let selected=-1,arriving=false,loading=false,viewer;
  const source=()=>rows[index],current=()=>source().points[selected];
  const destination=()=>rows.find(s=>s.id===current()?.to);
  const initial=s=>({yaw:s.heading||0,pitch:s.tilt||0});
  const showError=e=>{error.textContent=e.message;};
  function dismiss(){dialog.close();}
  try{
    viewer=viewport(host,pick,p=>{angle.textContent=round(p.yaw)+'°  /  '+round(p.pitch)+'°';});
  }catch(e){dialog.remove();throw e;}
  dialog.onclose=()=>{
    container.removeEventListener('studio-workspace-close',dismiss);
    mixer?.stopPreview();previews.reset(true);viewer.dispose();dialog.remove();
  };
  container.addEventListener('studio-workspace-close',dismiss);
  dialog.showModal();
  dialog.onkeydown=e=>e.stopPropagation();
  places.onchange=()=>{index=places.selectedIndex;selected=-1;openPhoto(false);};
  function openPhoto(arrival,focus){
    arriving=arrival;
    const stop=arrival?destination():source();
    error.textContent='';
    const pose=focus||arrival&&current().arrival||initial(stop);
    const item=stop.gallery&&tour.catalog.find(value=>value.id===stop.gallery);
    const entry=stop.asset&&editor.library.getEntry(stop.asset);
    if(!item&&!entry){showError(Error('Falta la imagen de '+stop.title));return;}
    places.disabled=apply.disabled=arrival;
    home.hidden=arrival;
    const native=item?.native!==undefined?{ctx:editor.ctx,item}:null;
    film.hidden=true;film.replaceChildren();
    viewer.load(item?item.url:editor.library.getURL(entry),pose,stop.movie,native).then(videoControls).catch(showError);
    render();
  }
  function pins(){
    previews.reset();
    overlay.replaceChildren();
    const style=tour.appearance(source().appearance);
    previews.style(overlay,style);
    const targets=[];
    if(settings && source().ambience?.origin && allowAmbience() && !here.hidden){
      const p=source().ambience.origin,b=add(overlay,'♫',()=>viewer.center(p));
      b.title='Origen del sonido';b.dataset.kind='audio';targets.push({p,b});
    }
    if(!settings&&!arriving)source().points.forEach((p,i)=>{
      const caption=p.title||rows.find(s=>s.id===p.to)?.title||tour.types[p.kind];
      const b=add(overlay,String(i+1),()=>choose(i));
      b.title=caption;b.dataset.kind=p.kind;
      const dest=rows.find(item=>item.id===p.to);
      b.dataset.access=access(p,dest,style,source());
      if(b.dataset.access==='portal')previews.bind(b,dest,p.arrival);
      if(b.dataset.access==='step'){
        b.dataset.arrow='true';b.style.setProperty('--turn',(p.turn||0)+'deg');
      }
      if(i===selected)b.classList.add('selected');
      node('span',caption,b);
      targets.push({p,b});
    });
    viewer.pins(targets);
  }
  function choose(i){
    if(loading)return;
    settings=false;selected=i;error.textContent='';render();
    if(current())viewer.center(current());
  }
  function pick(pos){
    if(loading)return;
    if(settings){
      if(!here.hidden){source().ambience.origin=pos;render();}
      return;
    }
    if(arriving){
      current().arrival=pos;
      openPhoto(false,current());
      return;
    }
    if(!current()){
      if(source().points.length>=tour.maxPoints)return showError(Error('Esta vista ya tiene '+tour.maxPoints+' puntos.'));
      if(rows.length===1)source().points.push({kind:'info',title:'Información',...pos});
      else source().points.push({kind:'link',title:'',to:rows[(index+1)%rows.length].id,...pos});
      selected=source().points.length-1;
    }else Object.assign(current(),pos);
    render();
  }
  function fields(parent,p,key,label,limit,value){
    const input=field(parent,label,value??p[key]??'');
    input.name='point-'+key;input.maxLength=limit;
    input.oninput=()=>{p[key]=input.value;if(key==='title')pins();};
    return input;
  }
  function number(parent,p,key,label,min,max){
    const control=field(parent,label,p[key]||0,'number');
    Object.assign(control,{min,max,step:.1,name:'point-'+key});
    control.onchange=()=>{
      if(!Number.isFinite(control.valueAsNumber))control.value=p[key]||0;
      p[key]=clamp(control.valueAsNumber,min,max);
      control.value=p[key];viewer.center(p);pins();
    };
  }
  function media(type,p,caption,key=type){
    const line=node('div',undefined,form);line.className='ed-tour-media';
    const entries=[{value:'',label:key==='cover'?'Automática':'Sin archivo'}];
    for(const e of editor.library.imports)if(tour.media[type](e.name))entries.push({value:e.id,label:e.name});
    const cover=key==='image'&&p.poster;
    if(cover)entries.push({value:':hall',label:'Sala principal · imagen incluida'});
    const file=select(line,caption,entries,cover?':hall':p[key]||'');
    file.name='point-'+(key==='cover'?key:type);
    file.onchange=()=>{
      mixer?.stopPreview();
      if(cover && file.value===':hall'){delete p.image;p.poster=cover;pins();return;}
      if(key==='image')delete p.poster;
      if(file.value)p[key]=file.value;else delete p[key];
      if(key==='cover'||cover)render();else if(key==='image'||key==='video')pins();
    };
    const upload=node('input',undefined,line);
    upload.type='file';upload.hidden=true;upload.name='import-'+(key==='cover'?key:type);
    upload.accept={image:'.jpg,.jpeg,.png,.webp',video:'.mp4,.webm',audio:'.mp3,.ogg,.wav,.aac,.m4a,.flac'}[type];
    add(line,'Subir',()=>upload.click());
    upload.onchange=()=>{if(upload.files[0])saveAsset(()=>upload.files[0]);};
    if(key==='cover')add(form,'Usar encuadre actual como portada',()=>saveAsset(()=>viewer.cover()),'ed-tour-shoot');
    async function saveAsset(read){
      if(loading)return;
      try{
        loading=apply.disabled=places.disabled=options.disabled=form.inert=true;
        error.textContent='Importando…';
        const asset=await read();
        if(!dialog.open)return;
        if(!tour.media[type](asset.name))throw Error('Formato no admitido. Usa '+upload.accept);
        if(key==='asset'&&mixer){
          if(asset.size>24*1024*1024)throw Error('Selecciona un audio de hasta 24 MiB.');
          await mixer.decodeClip(await asset.arrayBuffer());
          if(!dialog.open)return;
        }
        const entry=await importMedia(asset);
        if(!dialog.open)return;
        if(key==='image')delete p.poster;
        p[key]=entry.id;error.textContent='';render();
        if(key==='cover')hint.textContent='Portada guardada en la biblioteca · '+p.title;
      }catch(e){showError(e);}
      finally{loading=apply.disabled=places.disabled=options.disabled=form.inert=false;}
    }
  }
  function designPanel(){
    const stop=source(),style=tour.appearance(stop.appearance);
    node('strong','Diseño de esta vista',form);
    function change(key,value){
      style[key]=value;stop.appearance={...style};
      if(key==='marker')render();
      else previews.style(overlay,style);
      status.textContent='';
    }
    function choice(key,label,values){
      const input=select(form,label,Object.entries(values).map(([value,label])=>({value,label})),String(style[key]??0));
      input.name='tour-'+key;
      input.onchange=()=>change(key,['size','rotation'].includes(key)?Number(input.value):input.value);
    }
    choice('marker','Accesos entre vistas',{auto:'Automático por zona',photo:'Portal con foto',arrow:'Paso interior'});
    node('small','Usa el mismo nombre de zona para unir puntos de una habitación. Cambia la zona para mostrar un portal con foto.',form);
    choice('rotation','Autorrotación al entrar',{0:'Desactivada',3:'Derecha · lenta',6:'Derecha · media',12:'Derecha · rápida','-3':'Izquierda · lenta','-6':'Izquierda · media','-12':'Izquierda · rápida'});
    choice('captions','Nombres de los puntos',{auto:'Destinos y etiquetas',focus:'Solo al señalar',always:'Siempre visibles'});
    choice('size','Tamaño de los portales',{48:'Pequeño',60:'Mediano',76:'Grande'});
    choice('tray','Miniaturas del carrusel',{tiles:'Tarjetas panorámicas',round:'Círculos'});
    const palette=node('div',undefined,form);palette.className='ed-tour-palette';
    const tint=field(palette,'Color de realce',style.accent,'color');
    tint.name='tour-accent';
    tint.oninput=()=>change('accent',tint.value);
    for(const [name,color] of [['Menta','#8bf5d2'],['Cielo','#6ecaff'],['Cobre','#fcac61'],['Granate','#992e29'],['Blanco','#ffffff']]){
      const swatch=add(palette,'',()=>{tint.value=color;tint.oninput();});
      swatch.title=name;swatch.setAttribute('aria-label',name);swatch.style.backgroundColor=color;
    }
    const bar=node('div',undefined,form);bar.className='ed-tour-actions';
    const copy=add(bar,'Aplicar a todas',()=>{
      for(const row of rows)row.appearance={...style};
      status.textContent='Diseño aplicado a '+rows.length+' paradas. Se conservan las portadas y los accesos individuales.';
    });
    copy.disabled=rows.length===1;
    add(bar,'Restablecer',()=>{delete stop.appearance;render();});
    const status=node('small','',form);status.setAttribute('role','status');
    media('image',stop,'Portada de esta parada','cover');
    const sample=node('div',undefined,form);sample.className='ed-tour-cover';
    sample.setAttribute('aria-label','Miniatura de '+stop.title);
    node('span',stop.title,sample);
    previews.bind(sample,stop);
    node('small','Aparece en el carrusel y en los accesos que llevan aquí. Elige Automática para usar la foto o el vídeo del recorrido.',form);
  }
  function settingsPanel(){
    const stop=source();
    const xr=stop.xr=tour.immersive(stop.xr);
    const mix=stop.ambience={volume:.24,rate:1,loop:true,source:'inherit',...stop.ambience};
    const spatial=allowAmbience()&&!['off','inherit'].includes(mix.source);
    here.hidden=!spatial;
    here.textContent='Situar sonido al centro';
    hint.textContent=spatial?'Pulsa la foto para situar el sonido · Arrastra para mirar':'Ambiente y RV · '+stop.title;
    function choices(obj,key,label,values,name=key){
      const options=Object.entries(values);
      if(typeof obj[key]==='number')options.sort(([a],[b])=>Number(a)-Number(b));
      const input=select(form,label,options.map(([value,label])=>({value,label})),String(obj[key]));
      input.name='tour-'+name;
      input.onchange=()=>{
        obj[key]=typeof obj[key]==='number'?Number(input.value):typeof obj[key]==='boolean'?input.value==='true':input.value;
        render();
      };
    }
    function slider(obj,key,label,min,max,step,unit=' %'){
      const input=field(form,label,Math.round(obj[key]*100),'range');
      Object.assign(input,{min,max,step,name:'tour-'+key});
      input.value=Math.round(obj[key]*100);
      const output=node('output',input.value+unit,input.parentNode);
      input.oninput=()=>{
        mixer?.stopPreview();
        obj[key]=Number(input.value)/100;
        output.textContent=input.value+unit;
      };
    }
    const bar=node('div',undefined,form);bar.className='ed-tour-actions';
    node('strong','Sonido ambiental',bar);
    add(bar,'Ver puntos',()=>choose(-1));
    if(allowAmbience())choices(mix,'source','Fondo de esta parada',tour.backgrounds,'ambience');
    else node('p','El sonido ambiental está desactivado en las funciones del escenario.',form);
    if(spatial){
      if(mix.source==='file')media('audio',mix,'Pista de ambiente','asset');
      slider(mix,'volume','Volumen',0,100,1);
      slider(mix,'rate','Velocidad',50,200,5);
      choices(mix,'loop','Reproducción',{true:'Repetir',false:'Una vez al llegar'});
      const line=node('div',undefined,form);line.className='ed-tour-actions';
      const listen=add(line,'Escuchar',async()=>{
        if(mixer.preview){mixer.stopPreview();return;}
        try{
          error.textContent='';
          listen.textContent='Detener';
          await mixer.previewTrack(tour.audioTrack(mix),editor.roomId,()=>{listen.textContent='Escuchar';});
        }catch(e){listen.textContent='Escuchar';showError(e);}
      });
      listen.disabled=!mixer;
      if(mix.origin){
        add(line,'Ver origen',()=>viewer.center(mix.origin));
        add(line,'Quitar origen',()=>{delete mix.origin;render();});
        node('small','Sonido espacial · '+mix.origin.yaw+'° / '+mix.origin.pitch+'°',form);
      }else node('small','Fondo uniforme. Para oírlo desde una dirección, pulsa esa zona de la foto.',form);
    }
    node('strong','Realidad virtual',form);
    slider(xr,'distance','Distancia del panel',45,150,5,' cm');
    slider(xr,'size','Tamaño de los puntos',75,150,5);
    choices(xr,'labels','Etiquetas',{always:'Siempre visibles',focus:'Al señalar',hidden:'Solo iconos'});
    choices(xr,'keepHeading','Orientación al entrar',{false:'Mirar hacia la llegada',true:'Conservar el rumbo'});
    choices(xr,'gaze','Selección con la mirada',{0:'Desactivada',1.5:'Tras 1,5 s',2:'Tras 2 s',3:'Tras 3 s',4:'Tras 4 s'});
    node('small','Para tocar con la mano prueba 50 cm. También puedes apuntar con el mando o hacer pinza. La mirada se guía con el centro del visor.',form);
  }
  function render(){
    const p=current();
    mixer?.stopPreview();form.replaceChildren();
    options.hidden=arriving;
    options.classList.toggle('primary',settings);
    options.setAttribute('aria-pressed',String(settings));
    if(settings){settingsPanel();pins();return;}
    here.hidden=false;here.textContent=arriving?'Usar esta llegada':'Colocar en el centro';
    pins();
    if(arriving){
      hint.textContent='Gira hasta encuadrar la llegada o pulsa el punto que quieres ver al entrar.';
      node('small','VISTA DE LLEGADA',form);
      node('h3',destination().title,form);
      node('p','Este encuadre solo se usará al llegar desde «'+source().title+'». El centro de la cruz quedará delante del visitante.',form);
      add(form,'Volver sin cambiar',()=>openPhoto(false));
      return;
    }
    hint.textContent=p?'Arrastra para mirar · Pulsa la foto para mover el punto':'Arrastra para mirar · Pulsa una puerta u objeto para añadir un punto';
    const actions=node('div',undefined,form);actions.className='ed-tour-actions';
    node('strong','Puntos · '+source().points.length,actions);
    if(p)add(actions,'Diseño',()=>{choose(-1);sidebar.scrollTop=0;});
    add(actions,'+ Nuevo',()=>choose(-1),'primary');
    if(source().points.length){
      const list=select(form,'Punto activo',[{value:'-1',label:'Nuevo punto'},...source().points.map((item,i)=>({
        value:String(i),label:(i+1)+' · '+(item.title||rows.find(s=>s.id===item.to)?.title||tour.types[item.kind])
      }))],String(selected));
      list.name='tour-hotspot';list.onchange=()=>choose(Number(list.value));
    }
    if(!p){
      node('p','Marca la posición en la foto y elige si quieres llevar al visitante a otra vista o abrir una ficha.',form);
      const zone=fields(form,source(),'zone','Planta o zona',48);
      zone.placeholder='Ej. Planta 2 · Apartamento B';
      zone.addEventListener('input',()=>{
        pins();
        const preview=form.querySelector('.ed-tour-cover:not([data-photo])');
        if(preview)previews.bind(preview,source());
      });
      add(form,'Mostrar vista inicial',()=>viewer.center(initial(source())));
      designPanel();
      return;
    }
    const kind=select(form,'Tipo de punto',Object.entries(tour.types).filter(([k])=>k!=='link'||rows.length>1).map(([value,label])=>({value,label})),p.kind);
    kind.name='point-kind';
    kind.onchange=()=>{
      const {yaw,pitch,title}=p;
      source().points[selected]=kind.value==='link'
        ?{yaw,pitch,title,kind:'link',to:rows[(index+1)%rows.length].id}
        :{yaw,pitch,title,kind:kind.value,body:p.body||''};
      if(kind.value!=='link'){
        const keep={info:['url','audio','image','video'],label:[],image:['image','audio'],web:['image','url'],audio:['audio'],video:['video']};
        for(const key of keep[kind.value])if(p[key])current()[key]=p[key];
      }
      render();
    };
    const title=fields(form,p,'title',p.kind==='link'?'Rótulo opcional':'Título',60);
    if(p.kind==='link'){
      const target=select(form,'Destino',rows.filter(s=>s!==source()).map(s=>({value:s.id,label:s.title})),p.to);
      target.name='point-to';target.onchange=()=>{p.to=target.value;delete p.arrival;render();};
      title.placeholder=destination().title;
      const marker=select(form,'Diseño del acceso',[{value:'',label:'Usar diseño de la vista'},{value:'photo',label:'Portal con foto'},{value:'arrow',label:'Paso interior'}],p.marker||'');
      marker.name='point-marker';
      marker.onchange=()=>{if(marker.value)p.marker=marker.value;else delete p.marker;render();};
      add(form,'Elegir vista de llegada',()=>openPhoto(true),'arrival');
      if(p.arrival){
        node('small','Llegada a '+p.arrival.yaw+'° / '+p.arrival.pitch+'°',form);
        add(form,'Restablecer llegada',()=>{delete p.arrival;render();});
      }
      const dest=destination();
      if(!dest.points.some(x=>x.to===source().id)&&dest.points.length<tour.maxPoints){
        add(form,'Crear punto de regreso',()=>{
          const from=source(),arrival=p.arrival||initial(dest);
          dest.points.push({kind:'link',title:'',to:from.id,yaw:round(tour.offset(arrival.yaw+180)),pitch:-22,
            arrival:{yaw:round(tour.offset(p.yaw+180)),pitch:0}});
          index=rows.indexOf(dest);places.value=dest.id;selected=dest.points.length-1;
          openPhoto(false,current());hint.textContent='Ajusta el punto de regreso a «'+from.title+'» sobre la foto.';
        },'reverse');
      }
    }else{
      const caption=node('label',p.kind==='audio'?'Guion o transcripción':'Descripción',form);
      const body=node('textarea',undefined,caption);
      body.rows=3;body.maxLength=1400;body.name='point-body';body.value=p.body||'';
      body.oninput=()=>p.body=body.value;
      if(p.kind==='audio')node('small','Puedes subir una grabación o dejar que el navegador lea el guion.',form);
      if(p.kind==='web'||p.kind==='info')fields(form,p,'url','Enlace HTTPS',2048).placeholder='https://…';
      if(['info','image','web'].includes(p.kind))media('image',p,'Foto · JPG, PNG o WebP');
      if(['info','audio','image'].includes(p.kind))media('audio',p,'Audio de la guía');
      if(['info','video'].includes(p.kind))media('video',p,'Vídeo · MP4 o WebM');
    }
    const angles=node('div',undefined,form);angles.className='ed-tour-angles';
    number(angles,p,'yaw','Dirección °',-180,180);
    number(angles,p,'pitch','Altura °',-85,85);
    if(p.kind==='link'&&access(p,destination(),tour.appearance(source().appearance),source())==='step')number(angles,p,'turn','Flecha °',-180,180);
    add(form,'Eliminar punto',()=>{source().points.splice(selected,1);choose(-1);},'danger');
  }
  openPhoto(false);
};
