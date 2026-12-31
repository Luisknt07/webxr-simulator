// Selection groups refer to the actual identifiers of the HRA reference meshes.
// The order matters for names such as "cartilage_of_lobar_bronchus_L".
export const organs=[
  ['heart','Corazón','Cardiología','Localiza las cuatro cavidades. Aísla las válvulas para observar su posición relativa.',[
    ['Aurícula derecha',/right_cardiac_atrium/],['Ventrículo derecho',/right_ventricle/],['Aurícula izquierda',/left_cardiac_atrium/],['Ventrículo izquierdo',/left_ventricle/],
    ['Tabique interventricular',/septum/],['Válvula mitral',/mitral/],['Válvula tricúspide',/tricuspid/],['Válvula aórtica',/aortic/],['Válvula pulmonar',/pulmonary/],['Músculos papilares',/papillary/]]],
  ['lung','Pulmones','Neumología','Distingue ambos pulmones. Separa las piezas para seguir las ramificaciones bronquiales.',[
    ['Cartílago bronquial',/cartilage/],['Hilios',/hilum/],['Bronquios',/bronchus|bronchi$/],['Segmentos izquierdos',/left|lingula/],['Segmentos derechos',/right/]]],
  ['brain','Encéfalo','Neurología','Explora las estructuras agrupadas por lado. Distingue el cerebelo y los ventrículos.',[
    ['Cerebelo y pedúnculos',/cerebell/],['Puente y bulbo',/pons_|medulla_oblongata/],['Ventrículos',/ventricle/],['Quiasma óptico',/optic_chiasm/],
    ['Otras regiones izquierdas',/_L$/],['Otras regiones derechas',/_R$/]]],
  ['kidney','Riñón izquierdo','Nefrología','Compara la superficie con las pirámides internas. Usa Aislar para ver las papilas.',[
    ['Cápsula renal',/capsule/],['Corteza externa',/cortex/],['Hilio renal',/hilum/],['Pirámides renales',/pyramid/],['Papilas renales',/papilla/],['Columna renal',/column/]]],
  ['liver','Hígado','Hepatología','Separa las regiones del hígado y localiza sus ligamentos y las impresiones de otros órganos.',[
    ['Segmentos derechos',/right_/],['Segmentos izquierdos',/left_/],['Lóbulo caudado',/caudate/],['Lóbulo cuadrado',/quadrate/],['Ligamentos',/ligament/],
    ['Impresiones',/impression/],['Porta hepático',/porta_hepatis/],['Cápsula',/capsule/],['Área desnuda',/bare_area/],['Superficie diafragmática',/diaphragmatic/]]],
  ['pancreas','Páncreas','Endocrinología','Recorre la glándula desde la cabeza hasta la cola e identifica el cuello.',[
    ['Cabeza',/head/],['Cuello',/neck/],['Cuerpo',/body/],['Cola',/tail/],['Proceso unciforme',/ucinate|uncinate/]]],
  ['eye','Ojo izquierdo','Oftalmología','Gira el modelo para mirar el globo ocular de perfil. Aísla el cristalino o la retina.',[
    ['Córnea',/cornea_/],['Iris',/iris_/],['Cristalino',/_F_lens_/],['Pupila',/pupil/],['Esclerótica',/_F_sclera_/],['Retina y ora serrata',/retina/],
    ['Mácula y fóvea',/macula|fovea/],['Disco óptico',/optic_disc/],['Coroides',/choroid/],['Cuerpo y aparato ciliar',/ciliary|suspensory/],
    ['Conjuntiva',/conjunctiva/],['Humor vítreo',/vitreous/],['Humor acuoso',/aqueous/],['Ángulo y limbo',/trabecular|schlemm|corneo_scleral/]]],
  ['trachea','Tráquea','Otorrinolaringología','Observa el relieve de los cartílagos y localiza la carina en el extremo inferior.',[
    ['Cartílago traqueal',/cartilage/],['Carina',/carina/],['Tráquea',/trachea/]]],
  ['spleen','Bazo','Hematología','Diferencia el hilio de las superficies que miran hacia órganos vecinos.',[
    ['Hilio esplénico',/hilum/],['Cara diafragmática',/diaphragmatic/],['Cara gástrica',/gastric/],['Cara cólica',/colic/],['Cara renal',/renal/]]],
  ['small-intestine','Intestino delgado','Gastroenterología','Identifica el duodeno y compara las asas del yeyuno y del íleon.',[
    ['Esfínter de la ampolla',/sphincter/],['Duodeno y ampolla',/duoden/],['Yeyuno',/jejenum|jejunum/],['Íleon terminal',/ileum_terminal/],['Íleon',/ileum/]]],
  ['large-intestine','Intestino grueso','Coloproctología','Sigue el marco del colon e identifica los dos cambios de dirección del segmento transverso.',[
    ['Colon ascendente',/ascending/],['Colon transverso',/transverse/],['Colon descendente',/descending/],['Colon sigmoide',/sigmoid/],['Recto',/rectum/],['Ciego',/caecum/],
    ['Apéndice',/appendix/],['Válvula ileocecal',/ileocecal/],['Flexura hepática',/hepatic/],['Flexura esplénica',/splenic/]]]
].map(([id,title,field,prompt,parts])=>({id,title,field,prompt,parts}));
export function groupOf(organ,name){return organ.parts.findIndex(([,re])=>re.test(name));}

// Short educational exercises, not a protocol or checklist for actual patients.
export const practice={
  cirugia:{
    title:'Seguridad en quirófano',source:'OMS · Seguridad de la cirugía',organ:'large-intestine',target:'Colon transverso',hint:'Busca el tramo que une ambas flexuras del colon.',
    intro:'Caso simulado de cirugía de colon. Ubica la región y repasa las tres pausas en equipo.',
    steps:[
      ['Antes de la anestesia','¿Qué comprobación corresponde a esta pausa?',['Verificar identidad, sitio y consentimiento','Anunciar que terminó el recuento','Dar por hecho el sitio por la imagen'],0,'El equipo verifica con el paciente su identidad, el sitio, el procedimiento y el consentimiento.'],
      ['Antes de la incisión','Ya se presentó el equipo. ¿Cómo se confirma la intervención?',['Solo se comprueba el horario','Se confirma en voz alta con el equipo','Se espera hasta el cierre'],1,'El equipo confirma verbalmente el paciente, el procedimiento y el sitio.'],
      ['Antes de salir de quirófano','¿Qué debe revisar el equipo en esta fase?',['Solo el siguiente turno','La ocupación de otras salas','Recuento, muestras y recuperación'],2,'Se revisan recuentos, identificación de muestras y aspectos clave de la recuperación.']
    ]},
  enfermeria:{
    title:'Entrega de turno',source:'AHRQ · TeamSTEPPS · SBAR',organ:'lung',target:'Bronquios',hint:'Separa los segmentos para buscar las ramas en el interior.',
    intro:'Practica un relevo de enfermería en una sala ficticia. Clasifica cada frase del informe SBAR.',
    steps:[
      ['Informe 1','«Llamo por un cambio en la respiración de la persona a mi cargo».',['Antecedentes','Situación','Recomendación'],1,'La situación resume el motivo actual de la comunicación.'],
      ['Informe 2','«Ingresó ayer en la unidad de neumología».',['Antecedentes','Valoración','Situación'],0,'Los antecedentes dan contexto al motivo de la comunicación.'],
      ['Informe 3','«Al comparar mis observaciones con las de esta mañana, me preocupa el cambio».',['Situación','Recomendación','Valoración'],2,'La valoración comunica la interpretación de las observaciones.'],
      ['Informe 4','«Solicito una revisión conjunta. ¿Podemos confirmar quién la hará?».',['Recomendación o solicitud','Valoración','Antecedentes'],0,'Una solicitud explícita ayuda a aclarar la acción pendiente y su responsable.']
    ]}
};
