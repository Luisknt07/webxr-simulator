// The river settlement and all objects made for it are interpretive models.
// No dates, provenance or attributions are inferred from the imported meshes.
export const museumTitle='Museo Virtual';
export const eras=[
  {title:'Asentamiento',text:'Tres viviendas rodean la orilla. El espacio abierto comunica las casas con el agua.'},
  {title:'Plaza',text:'Una escalinata y una columnata delimitan la plaza. Observa cómo cambió el camino hacia el río.'},
  {title:'Vestigios',text:'Quedan bases y columnas rotas. ¿Qué partes de la plaza reconstruirías con seguridad?'}
];

function stop(slug,title,object,medium,text,en,pt,question,answers,correct){
  return {id:slug==='recepcion'?'lobby':'museo-'+slug,slug,title,object,medium,text,
    narration:{es:text,en,pt},question,answers,correct};
}
export const stops=[
  stop('recepcion','Lobby y recepción','El museo de los sentidos','Colección interactiva · Hello WebXR',
    'Escucha el xilófono y busca la lupa en las pinturas. Las puertas azules cambian de sala. Sigue las flechas de la guía para recorrer la colección.',
    'Play the xylophone and look for the magnifier on the paintings. Blue doors lead to other rooms. Follow the guide arrows to tour the collection.',
    'Toque o xilofone e procure a lupa nas pinturas. As portas azuis levam a outras salas. Siga as setas para visitar a coleção.',
    '¿Qué pieza puedes escuchar al tocarla?',['La vitrina','El xilófono','La pintura'],1),
  stop('historia','Sala de historia','Ciudad del Río','Maqueta digital · Ciudad ficticia',
    'Compara las tres etapas en la línea de tiempo. Las columnas que ves en la plaza son una hipótesis. Vuelve a los vestigios para distinguir lo conservado de lo imaginado.',
    'Compare three stages on the timeline. The columns in this fictional town square are a hypothesis. Return to the ruins to see what survives.',
    'Compare três etapas na linha do tempo. As colunas da praça são uma hipótese. Volte às ruínas desta cidade fictícia para ver o que restou.',
    '¿Qué etapa permite comprobar qué partes se conservaron?',['Vestigios','Plaza','Asentamiento'],0),
  stop('arqueologia','Sala de arqueología','Vasija de bandas','Cerámica simulada · Modelo didáctico',
    'Gira la vasija dentro de la vitrina. Sigue la franja de rombos desde un asa hasta la otra. Su forma es una pista sobre su uso, pero faltan datos del lugar del hallazgo.',
    'Turn the vessel in its case. Follow the band of diamonds from one handle to the other. Shape offers a clue to its use, but the find context is missing.',
    'Gire o vaso na vitrine. Siga a faixa de losangos de uma alça até a outra. A forma sugere um uso, mas falta o contexto do achado.',
    '¿Qué motivo se repite en la banda central?',['Flores','Espirales','Rombos'],2),
  stop('pinturas','Galería de pinturas','Miradas de cerca','Reproducciones digitales · Colección de la sala',
    'Acércate al tríptico y mantén pulsado sobre la obra para ampliar un detalle. Recorre los tres paneles de izquierda a derecha. ¿Cómo cambia la luz en el último?',
    'Approach the triptych and hold on a detail to magnify it. Scan the three panels from left to right. How does the light change in the last panel?',
    'Aproxime-se do tríptico e mantenha pressionado para ampliar um detalhe. Percorra os três painéis da esquerda para a direita. Como muda a luz no último?',
    '¿En qué panel del tríptico predominan los tonos oscuros?',['Izquierdo','Derecho','Central'],1),
  stop('esculturas','Sala de esculturas','Órbita','Bronce y piedra simulados · Escultura digital',
    'Gira la escultura para separar visualmente los dos arcos de bronce. Observa la esfera a través del espacio vacío. Cambia la luz para comparar los reflejos.',
    'Rotate the sculpture to separate the two bronze arcs visually. Look through the empty space at the sphere. Change the light to compare reflections.',
    'Gire a escultura para separar os dois arcos de bronze. Observe a esfera pelo espaço vazio. Mude a luz para comparar os reflexos.',
    '¿Qué volumen queda entre los arcos?',['Una esfera','Un cubo','Una pirámide'],0),
  stop('temporal','Exposición temporal','Ritmo y materia','Serie de relieves · Edición digital 01',
    'Una misma forma se repite con pequeñas variaciones. Compara las alturas desde un lado y desde el frente. Cambia la luz para seguir el ritmo de los relieves.',
    'One shape repeats with small variations. Compare heights from the side and the front. Change the lighting to follow the rhythm of the reliefs.',
    'Uma forma se repete com pequenas variações. Compare as alturas de lado e de frente. Mude a luz para acompanhar o ritmo dos relevos.',
    '¿Qué cambia entre las piezas del relieve?',['El número de salas','La altura','El material del piso'],1),
  stop('panorama','Recorrido virtual 360°','Una mirada envolvente','Fotografía panorámica · Visita virtual',
    'Abre la vista de 360 grados. Busca un punto de referencia, gira despacio y vuelve a encontrarlo. Sal del panorama para continuar la visita.',
    'Open the panoramic view. Find a landmark, turn slowly and find it again. Exit the panorama to continue the tour.',
    'Abra a vista panorâmica. Escolha um ponto de referência, gire devagar e encontre-o de novo. Saia do panorama para continuar.',
    '¿Qué movimiento permite explorar toda la panorámica?',['Ampliar el texto','Cambiar de luz','Girar la vista'],2),
  stop('auditorio','Auditorio interactivo','Tu exposición','Mediación · Conversación y evaluación',
    'Revisa tus respuestas y elige una pieza para exponerla al grupo. Describe primero lo que observaste y después lo que interpretas. ¿Qué detalle apoya tu idea?',
    'Review your answers and choose a work to discuss. Describe what you observed before sharing an interpretation. Which detail supports it?',
    'Confira suas respostas e escolha uma obra para apresentar. Descreva o que observou antes de interpretar. Qual detalhe sustenta sua ideia?',
    '¿Cuál es una observación directa de la vasija?',['Fue un regalo','Tiene dos asas','Perteneció a un rey'],1)
];

export const museumStop=id=>stops.find(s=>s.id===id);
export function museumProject(panorama=true){
  const levels=stops.filter(s=>panorama || s.slug!=='panorama').map(s=>({
    id:s.id,title:s.title,detail:s.object,src:'covers/museo-'+s.slug+'.webp',
    ...(s.id==='lobby'?{}:{activity:{id:s.id,tool:'museum',title:s.title,detail:s.object,guide:s.text}})
  }));
  return {id:'museo',title:museumTitle,detail:'Arte, historia y patrimonio',src:levels[0].src,levels};
}

// In room sessions the host chooses the stop and historical stage. A visitor's
// zoom, language, quiz and camera always stay private.
export function groupRooms(view,panorama=true){
  const project=view?view.find(p=>p.id==='museo'):museumProject(panorama);
  // A room may not reveal a hidden level or bypass another member's mission.
  return (project?.levels||[]).filter(l=>!l.hidden && !l.task && !l.min &&
    (panorama||l.id!=='museo-panorama')).map(l=>museumStop(l.id)).filter(Boolean);
}
export function validTour(value,allowed){
  return !!value && !!museumStop(value.id) && allowed.includes(value.id) &&
    Number.isInteger(value.era) && value.era>=0 && value.era<eras.length;
}
export function museumDoors(rooms,current){
  const others=rooms.filter(r=>r.id!==current);
  const start=rooms.findIndex(r=>r.id===current)%Math.max(1,others.length);
  const ordered=[...others.slice(start),...others.slice(0,start)];
  return Array.from({length:3},(_,i)=>{
    const s=ordered[i];
    if(s)return {id:s.id,tool:'museum',title:s.object,guide:s.text};
  });
}
