'use strict';

const mountPanoramaControls = require('./PanoramaControls.cjs');
const registry = require('../../../project-model/shared/scene-features.cjs');
const {AUDIO} = require('../../../render-three/schema/asset-limits.js');
const presets = [
  {value:'off',label:'Silencio'}, {value:'warehouse',label:'Bodega'},
  {value:'factory',label:'Fábrica'}, {value:'ventilation',label:'Ventilación'}
];
const names = {'ogg/forest.ogg':'Bosque', 'ogg/birds.ogg':'Aves', 'ogg/wind.ogg':'Viento', 'ogg/chopin.ogg':'Piano del ángel'};

// The host owns the form, transaction and undo history. An upload adds a
// reusable library reference. Removing a track never deletes a shared file.
module.exports = function mountSceneFeatures({editor,environment,form,container,assertCurrent,guard,node,button,field,select}) {
  const room = editor.roomId, mixer = editor.industrialAudio;
  const policy = () => editor.ctx.studio?.client?.capabilities?.sceneFeatures || {};
  const settings = new Map(), rows = [];
  const stop = () => mixer?.stopPreview();
  container.addEventListener('studio-workspace-close',()=>{
    stop();
    if (editor.refreshFeatureControls === sync) delete editor.refreshFeatureControls;
  },{once:true});
  node('h3','Funciones del escenario',form);
  node('p','Elige qué se activa en este nivel o hereda los valores del administrador. Puedes desactivar Sketch y el metro por separado sin borrar dibujos ni medidas.',form);
  for (const {id,label,detail} of registry.catalog) {
    const options = [
      {value:'inherit',label:'Heredar'},
      {value:'on',label:'Activar'}, {value:'off',label:'Desactivar'}
    ];
    const value = environment.features?.[id];
    const control = select(form,label,options,value === undefined ? 'inherit' : value ? 'on' : 'off');
    control.name = 'feature-' + id;
    control.title = detail;
    settings.set(id,control);
  }
  const tour = mountPanoramaControls({editor,environment,form,container,assertCurrent,guard,node,button,field,select});
  const scans = require('./CloudControls.cjs')({editor,environment,form,container,assertCurrent,guard,node,button,select},tour.photos);
  const message = field(form,'Mensaje de Jarvis en el recorrido',environment.jarvisMessage || '');
  message.name = 'jarvisMessage';
  message.maxLength = 360;
  message.placeholder = 'Usar la guía automática de la sala';
  node('p','Para usar solo la guía de texto, desactiva la conversación y Jarvis en 3D. Las instrucciones de práctica tienen prioridad.',form);

  const machines = node('fieldset',undefined,form);
  node('legend','Equipos y zonas',machines);
  const automatic = field(machines,'Generar sonidos para equipos sin audio propio','','checkbox');
  automatic.name = 'machineSounds';
  automatic.checked = environment.machineSounds === true;
  function numeric(parent,name,label,value,min,max,step) {
    const control = field(parent,label,value,'number');
    Object.assign(control,{name,min,max,step,required:true});
    return control;
  }
  const machineVolume = numeric(machines,'machineVolume','Volumen de equipos · 0 a 1',environment.machineVolume ?? .25,0,1,.01);
  const zone = typeof editor.createAudioZone === 'function' && button(machines,'+ Zona de sonido',()=>guard(()=>editor.createAudioZone()));

  const background = node('fieldset',undefined,form);
  node('legend','Fondo sonoro',background);
  node('p','Mezcla hasta ' + AUDIO.maxTracks + ' pistas. Usa una zona si el audio debe escucharse solo en un lugar.',background);
  const list = node('div',undefined,background);
  const add = button(background,'+ Añadir pista',()=>append({ambientPreset:'off',ambientVolume:.12}));
  node('p',AUDIO.extensions.join(', ').toUpperCase() + ' · Hasta 24 MiB, 3 minutos y 64 MiB decodificados por clip. La compatibilidad depende del navegador y del códec.',background);
  node('p','Quitar una pista conserva el archivo en Recursos. Puedes eliminarlo allí cuando ya no se use.',background);
  const status = node('p','',background);
  status.setAttribute?.('role','status');
  const entries = () => (editor.entries || []).filter(entry=>entry.kind === 'audio');
  const key = entry => entry.importId || entry.id || entry.path;
  const format = entry => (entry.importId || entry.id ? 'Proyecto · ' : '') + (names[key(entry)] || entry.name || entry.path);
  function fileOptions(current) {
    const files = entries().map(entry => ({value:key(entry),label:format(entry)}));
    if (current && !files.some(item => item.value === current)) files.unshift({value:current,label:'Referencia guardada · ' + current});
    return [{value:'',label:'Usar el ambiente seleccionado'},...files];
  }
  function refresh() {
    rows.forEach((row,i)=>{
      row.title.textContent = 'Pista ' + (i+1);
      for (const [key,control] of Object.entries(row.fields)) control.name = key + (i ? '-' + i : '');
    });
    add.disabled = rows.length >= AUDIO.maxTracks;
  }
  function append(track) {
    if (rows.length >= AUDIO.maxTracks) return;
    const box = node('div',undefined,list);
    box.className = 'ed-audio-track';
    const title = node('strong','',box);
    const defaults = mixer?.resolveTrack({machineSounds:automatic.checked},room) || {};
    const inherited = names[defaults.ambientSound] || presets.find(item=>item.value===defaults.ambientPreset)?.label || 'Automático';
    const options = rows.length ? [...presets] : [{value:'inherit',label:'Original · ' + inherited},...presets];
    options.push({value:'file',label:'Archivo de la biblioteca'});
    const preset = select(box,'Ambiente',options,track.ambientSound ? 'file' : track.ambientPreset || (rows.length ? 'off' : 'inherit'));
    const file = select(box,'Archivo de audio',fileOptions(track.ambientSound),track.ambientSound || '');
    const upload = node('input',undefined,box);
    upload.type = 'file';
    upload.accept = AUDIO.extensions.map(value=>'.'+value).join(',');
    upload.hidden = true;
    upload.setAttribute?.('aria-label','Importar audio de la pista');
    const browse = button(box,'Importar audio…',()=>upload.click());
    const level = numeric(box,'ambientVolume','Volumen · 0 a 1',track.ambientVolume ?? (preset.value === 'inherit' ? defaults.ambientVolume : undefined) ?? .12,0,1,.01);
    const rate = numeric(box,'ambientRate','Velocidad · 0,5 a 2',track.ambientRate ?? 1,.5,2,.05);
    const loop = field(box,'Repetir','','checkbox');
    loop.checked = track.ambientLoop !== false;
    const row = {box,title,file,browse,fields:{ambientSound:file,ambientPreset:preset,ambientVolume:level,ambientRate:rate,ambientLoop:loop}};
    row.read = () => {
      const result = {ambientVolume:Number(level.value),ambientRate:Number(rate.value),ambientLoop:loop.checked};
      if (preset.value === 'file' && !file.value) throw new Error('Selecciona un archivo o importa un audio.');
      if (preset.value !== 'inherit') result.ambientPreset = preset.value === 'file' ? 'off' : preset.value;
      if (file.value.trim()) result.ambientSound = file.value.trim();
      return result;
    };
    rows.push(row);
    refresh();
    const preview = button(box,'Escuchar',()=>guard(async()=>{
      assertCurrent();
      if (row.previewing) { stop(); return; }
      stop();
      row.previewing = true;
      preview.textContent = 'Detener';
      const done = () => { row.previewing = false; preview.textContent = 'Escuchar'; };
      try { await mixer.previewTrack(row.read(),room,done); }
      catch (error) { done(); throw error; }
    }));
    button(box,'Quitar pista',()=>{
      stop();
      if (rows.length === 1) {
        preset.value = 'off'; file.value = ''; rate.value = 1; loop.checked = true;
      } else {
        rows.splice(rows.indexOf(row),1);
        box.remove();
        // If the first row was removed, its successor can also inherit.
        if (!rows[0].fields.ambientPreset.querySelector('option[value="inherit"]')) {
          rows[0].fields.ambientPreset.add(new Option('Original · '+inherited,'inherit'),0);
        }
      }
      refresh();
      status.textContent = 'Pista retirada. Pulsa Aplicar entorno para confirmar.';
    });
    preset.addEventListener('change',()=>{
      stop(); if (preset.value !== 'file') file.value = '';
      if (preset.value === 'inherit') { level.value = defaults.ambientVolume ?? .12; rate.value = 1; loop.checked = true; }
    });
    file.addEventListener('change',()=>{ stop(); preset.value = file.value ? 'file' : 'off'; });
    for (const input of [level,rate,loop]) input.addEventListener('input',stop);
    upload.addEventListener('change',()=>guard(async()=>{
      const clip = upload.files?.[0]; upload.value = '';
      if (!clip) return;
      assertCurrent();
      stop();
      if (!AUDIO.extensions.includes(clip.name.split('.').pop().toLowerCase())) throw new Error('Formato de archivo no admitido.');
      if (!clip.size || clip.size > AUDIO.maxBytes) throw new Error('Selecciona un audio de hasta 24 MiB.');
      browse.disabled = true;
      status.textContent = 'Comprobando audio…';
      try {
        const decoded = await mixer.decodeClip(await clip.arrayBuffer());
        assertCurrent();
        if (!rows.includes(row)) return;
        const [entry] = await editor.importFiles([clip]);
        assertCurrent();
        editor.entries = await editor.library.getCatalog();
        assertCurrent();
        editor.renderAssets();
        for (const current of rows) {
          const selected = current === row ? key(entry) : current.file.value;
          current.file.textContent = '';
          for (const option of fileOptions(selected)) node('option',option.label,current.file).value = option.value;
          current.file.value = selected;
        }
        preset.value = 'file';
        status.textContent = clip.name + ' · ' + decoded.duration.toFixed(1) + ' s. Pulsa Aplicar entorno.';
      } catch (error) { status.textContent = error.message; throw error; }
      finally { browse.disabled = false; }
    }));
  }
  append(environment);
  for (const track of environment.ambientTracks || []) append(track);
  function readFeatures() {
    const values = {...environment.features};
    for (const [id,control] of settings) {
      if (policy()[id] === 'blocked') continue;
      if (control.value === 'inherit') delete values[id];
      else values[id] = control.value === 'on';
    }
    return values;
  }
  function sync() {
    const enabled = registry.resolve(policy(),readFeatures());
    for (const {id,parent} of registry.catalog) {
      const control = settings.get(id), blocked = policy()[id] === 'blocked';
      control.disabled = blocked || Boolean(parent && !enabled[parent]);
      if (control.options) {
        const option = control.options[0];
        option.textContent = blocked ? 'Bloqueado por administración' : policy()[id] === 'optional' ? 'Heredar · inactivo' : 'Heredar · activo';
        if (blocked) {
          if (!control.wasBlocked) control.previousValue = control.value;
          control.value = 'inherit';
        } else if (control.wasBlocked) control.value = control.previousValue;
        control.wasBlocked = blocked;
      }
    }
    scans.box.disabled = tour.box.disabled = !enabled.tour360;
    tour.box.dataset.ambience=String(enabled.ambience);
    message.disabled = !enabled.jarvis;
    automatic.disabled = machineVolume.disabled = !enabled.machines;
    if (zone) zone.disabled = !enabled.zones;
    background.disabled = !enabled.ambience;
    if (!enabled.ambience) stop();
  }
  editor.refreshFeatureControls = sync;
  for (const control of settings.values()) control.addEventListener('change',sync);
  sync();
  return {apply(config) {
    if (rows.some(row=>row.browse.disabled)) throw new Error('Espera a que termine la importación.');
    if (rows.some(row=>Object.values(row.fields).some(control=>control.reportValidity && !control.reportValidity()))) throw new Error('Revisa los valores del entorno.');
    stop();
    tour.apply(config);
    scans.apply(config);
    const features = readFeatures();
    if (Object.keys(features).length) config.features = features;
    else delete config.features;
    if (message.value.trim()) config.jarvisMessage = message.value.trim();
    else delete config.jarvisMessage;
    config.machineSounds = automatic.checked;
    config.machineVolume = Number(machineVolume.value);
    const [first,...extra] = rows.map(row=>row.read());
    delete config.ambientSound;
    delete config.ambientPreset;
    delete config.ambientTracks;
    Object.assign(config,first);
    if (extra.length) config.ambientTracks = extra;
  }};
};
