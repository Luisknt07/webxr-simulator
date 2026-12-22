# Plan de reconstrucción 3D por siete puntos críticos

**Orden vigente.** Trabajar del punto 1 al 7, uno por vez. Las cuatro fases agrupan especialidades y conservan los identificadores de las tareas anteriores. El orden de ejecución sigue la tabla de los siete puntos.

**Punto 1 en validación.** El motor 6 incorpora la [inspección angular de la malla](photogrammetry.md#comprobar-la-cobertura-360-de-la-malla), las máscaras de evidencia en la fusión, la protección de ángulos poco representados y las revisitas con controles reservados. La revisión abarca 1.01 a 1.05 y 1.12 a 1.15. Los ensayos sintéticos comprueban huecos, oclusiones, un retorno y la recuperación de originales. Falta contrastar una captura física de vuelta completa con geometría conocida y documentar los casos ambiguos en campo. Las casillas siguen reservadas a la revisión de evidencia.

**Punto 2 en validación.** La [guía de captura](photogrammetry.md#guía-inteligente-de-captura) distingue visitas, vistas distintas y referencias con profundidad. Se puede reforzar una dirección desde el mapa 360°, insertar fotografías y reanudar el trabajo por ruta. La revisión abarca 1.06 a 1.11. En el ensayo sintético de la pared posterior, las imágenes repetidas no produjeron una superficie. Con tres perspectivas adicionales, el mapa posterior pasó de 3.072 a 294 muestras sin malla sobre 3.072. El ensayo usa un giro y un desplazamiento conocidos. Falta comprobar la recuperación automática durante una vuelta física, el seguimiento en móviles reales y los cambios ópticos en vídeos que carecen de metadatos. Los perfiles de objeto orientan la captura, sin segmentación automática del fondo.

**Punto 3 en validación.** El motor 7 añade [fusión geométrica por zonas](photogrammetry.md#fusión-geométrica-por-zonas), control de visibilidad entre cámaras, separación de capas contradictorias y refinado local reversible. La revisión abarca 2.01 a 2.07. Con geometría sintética se verifica una abertura de 0,80 unidades desde cuatro posiciones reservadas, con un margen de 0,02 unidades, y se distinguen dos patas de 0,04 delante de la pared. Quedan pendientes los controles físicos de escala y materiales, las vistas completas reservadas de una captura real y el coste en dispositivos de gama baja.

**Punto 4 en validación.** El escáner permite [comparar malla, gaussianas locales e híbrido](photogrammetry.md#gaussianas-e-híbrido-en-el-escáner) en la misma posición. La capa visual se calcula sobre triángulos observados, con profundidad compartida, bloques limitados por dispositivo y recuperación de la malla. Los campos 3DGS importados seleccionan un conjunto común para ambos ojos y ordenan por ojo cuando los ejes difieren. Quedan la comprobación en visores y teléfonos físicos, la revisión de contornos con vistas reservadas y la evaluación de carga y renderizado a tamaño final. Los ensayos de escritorio y los ojos simulados son evidencia parcial.

**Punto 5 en validación.** El motor 8 incorpora la [revisión de materiales difíciles](photogrammetry.md#materiales-difíciles) para las tareas 2.08 a 2.15. En las series sintéticas reservadas de vidrio y espejo, con las dos iluminaciones, el detector señaló las 768 celdas del paño por serie. La profundidad falsa permaneció hasta aplicar la máscara prevista en las cuatro vistas. Tras la corrección quedaron cero vértices de la capa falsa y el error máximo del borde fue de 4 píxeles sobre un margen de 4,1. En la pared lisa se retiraron 1.604 de 1.700 muestras de relleno y se conservaron las 13.676 observadas. Estas cifras evalúan el filtro con errores introducidos deliberadamente. Quedan pendientes la segmentación con anotaciones reales, las tomas de control con ambas iluminaciones y la comprobación de pasos y reflejos durante un recorrido físico.

**Punto 6 en validación.** El [control dimensional por captura](photogrammetry.md#control-dimensional-por-captura) incorpora la ficha de campo, el marcado con controles ocultos, un historial de revisiones y la comparación de dos barridos. Las tareas 4.01 a 4.05 se ensayan con dos recorridos de una sala 360° y dos de un patio aéreo. Se comprueban por separado las distancias entre marcas, la presencia de vértices cercanos y el error de la nube respecto a la geometría de referencia. La diferencia máxima entre pasadas en los 20 controles sintéticos fue 2,19 mm en la sala y 3,04 mm en el patio. En la sala, el P95 de distancia a las superficies fue de 22,31 y 24,87 mm, con un máximo de 194,41 mm. El mayor desplazamiento vertical al plano más cercano del patio alcanzó 51,88 mm. La evaluación física sigue abierta hasta disponer de capturas reales, tolerancias elegidas por lugar, un instrumento de referencia, otra persona o equipo y un control independiente de la superficie.

**Punto 7 en validación.** El [registro de cámara y navegación](photogrammetry.md#medir-la-cámara-y-el-recorrido) separa la captura del dibujo y la pantalla de WebXR. Studio incorpora el [reloj de la visita y la recuperación de escrituras](autonomous-multiuser.md#recorridos-compartidos-y-recuperación-de-la-sesión). Se ensayaron las tareas 4.06 a 4.10 y 4.13 a 4.15 con Chrome en Windows, datos sintéticos y [reversión local](public-publication.md#ensayo-de-reversión-del-visor). Quedan abiertas las mediciones en equipos reales, el piloto con cinco personas y la comparación con dos productos comerciales. Los ensayos de escritorio no certifican precisión física ni rendimiento en teléfonos o visores.

**Objetivo.** Convertir un barrido de cámara en una escena navegable, editable y verificable. La primera prueba será recuperar la pared que falta en una habitación sin repetir la captura completa.

Esta es la ruta vigente del [motor 3D](photogrammetry.md#ruta-de-desarrollo-del-motor-3d). Parte de la revisión `b018b56`. Las 42 tareas previas se mantienen y se incorporan 18 nuevas. Cada fase reúne 15 tareas. Marcar una casilla requiere evidencia. El número de casillas revisadas indica avance del plan, no el porcentaje de calidad del escáner.

## Los siete puntos críticos

| Punto | Riesgo que queda por resolver | Fase responsable | Prueba decisiva |
| --- | --- | --- | --- |
| 1 · Cobertura 360° | La vista frontal puede ocultar la falta de geometría lateral y posterior. | 1 | Girar y volver al origen sin duplicar paredes ni unir dos lugares distintos. |
| 2 · Guía inteligente | Una toma repetida puede parecer progreso y un aviso insistente puede bloquear el barrido. | 1 | Indicar un movimiento útil y recuperar una pared omitida desde otra posición. |
| 3 · Fusión geométrica | Aumentar la densidad puede deformar bordes, escala y zonas nuevas. | 2 | Verificar aberturas y objetos delgados en vistas reservadas, con y sin relleno. |
| 4 · Gaussian Splatting | La carga, los cambios de detalle y la transparencia pueden generar saltos o fallos entre ojos. | 3 | Comparar las tres representaciones en la misma ruta, con memoria limitada y visor real. |
| 5 · Materiales difíciles | Los reflejos pueden crear superficies falsas. El vidrio y las paredes lisas dejan regiones ambiguas. | 2 | Evaluar cada material por separado, con dos iluminaciones y una toma de control. |
| 6 · Precisión física | Una escala relativa puede parecer una medida real. | 4 | Por lugar, al menos 3 distancias de ajuste y 20 de control independientes. Tolerancia elegida antes de procesar. |
| 7 · Plataformas | La emulación no reproduce la cámara, la temperatura ni el rendimiento del equipo físico. | 4 | Repetir el recorrido en Android, iPhone, PC y visor WebXR. Registrar fallos y límites por equipo. |

**Preparación.** Reservar los dispositivos y preparar los controles de campo desde el punto 1. Ensayar el rendimiento durante el punto 4 y repetirlo con la versión candidata en el punto 7.

**Regla de avance.** Si una prueba falla, conservar la revisión estable y repetir el caso tras corregirlo. Se puede seguir trabajando en tareas independientes. Habilitar cada capacidad solo con su evidencia, distinguiendo una visita guiada, una exploración libre y una medición validada. Los umbrales de visualización y rendimiento son propuestas para el piloto. La tolerancia física pertenece a cada lote.

## Fase 1 · Captura guiada y cierre de recorridos 360°

**Puntos 1 y 2.** En un móvil, omitir una pared, reconocer el hueco, volver desde otra posición y completar el tramo sin empezar de nuevo. Después pasar a una habitación contigua, regresar y comprobar que hay una sola puerta.

### Cobertura por posición y dirección

- [ ] 1.01 Congelar una revisión de referencia. Registrar versión del motor, parámetros, equipo, lente, resolución, huella del lote y orden de vistas. Separar material de desarrollo y escenas nuevas de evaluación. Mantener fotos, datos de ubicación e informes personales fuera del paquete público.
- [ ] 1.02 Incorporar a las pruebas una sala con paredes y puerta, un objeto con cara posterior y una fachada de escala conocida. Simular tomas repetidas, una pared ausente, retorno al origen y un giro sin traslación. Usar material sintético para las pruebas compartidas.
- [ ] 1.03 Proyectar la malla sin fondo desde las cámaras y los pasos intermedios. Repetir a 0°, ±30°, ±60°, ±90° y 180°, además de las inclinaciones verticales de ±30°. Registrar por separado ambos sentidos, mínimo, media y peor posición. Añadir giros cada 15° en las paradas de inspección libre.
- [ ] 1.04 Contabilizar por píxel la superficie visible más próxima. Distinguir triángulos con tres vértices respaldados por varias fotos, triángulos con alguna estimación y píxeles sin malla. Registrar también regiones ocultas por un objeto cercano. Mantener las fotos de fondo fuera del cálculo.
- [ ] 1.05 Comparar versiones en los mismos puntos y en las zonas nuevas por separado. Registrar cantidades válidas y ausentes, mediana, percentil 90 y peor tramo. Reservar puntos completos con todas sus observaciones fuera del ajuste de escala. Guardar informe JSON y vistas reproducibles. En el informe, P90 es el valor por debajo del cual se encuentra el 90 % de las diferencias medidas.

### Guía y recuperación del barrido

- [ ] 1.06 Reutilizar los 12 sectores y las tres alturas de la habitación. Para cada zona separar dirección visitada, referencia útil, profundidad corroborada y sector pendiente. Dos imágenes casi idénticas nunca completan por sí solas un sector.
- [ ] 1.07 Mostrar una flecha, una miniatura opcional y una acción breve. Por ejemplo, «Da un paso a la izquierda para ver detrás del sofá». Si falta orientación del dispositivo, usar coincidencias visuales o selección manual. Evitar avisos repetidos cuando no cambia el diagnóstico.
- [ ] 1.08 Elegir fotogramas por nitidez, exposición, solape, desplazamiento útil y superficie nueva. Procesar una copia reducida en segundo plano. Conservar los originales aceptados. Dar prioridad a vistas que conectan zonas y a detalles que solo aparecen una vez.
- [ ] 1.09 En interiores, recorrer el perímetro y hacer otra pasada con vistas cruzadas de esquinas, suelo, techo y puertas. En objetos, recorrer dos órbitas a distinta altura, revisar la cara posterior y separar fondo y sujeto. En fachadas, combinar pasadas frontal y oblicuas. Al importar vídeo o dron, detectar cambios de lente y mantener la orientación.
- [ ] 1.10 Si se pierde el seguimiento, abrir un tramo provisional, continuar guardando y buscar la unión en segundo plano. Al volver, mostrar el último enlace fiable. Probar pausa, recarga, cierre de pestaña, permiso denegado, cámara interrumpida y espacio insuficiente.
- [ ] 1.11 Mostrar la cobertura desde paradas concretas. Si solo hay fotos hacia delante, pedir una vuelta desde otra posición. Comprobar entrada, pared posterior, esquinas y salida al cambiar de habitación. Las observaciones deben quedar asociadas al lugar donde se hicieron, sin completar automáticamente otra zona.

### Unión de pasadas y regreso al origen

- [ ] 1.12 Extender la detección de revisitas existente a distintas pasadas y alturas. Buscar candidatos por rasgos visuales y comprobarlos con puntos repartidos, cambio de perspectiva y profundidad positiva. Usar la orientación disponible como ayuda.
- [ ] 1.13 Registrar las relaciones entre cámaras, rutas y zonas. Aceptar una unión solo si conserva puntos de comprobación fuera del ajuste. Probar pasillos repetitivos, puertas gemelas, cristal, objetos en movimiento y regreso con iluminación distinta.
- [ ] 1.14 Corregir primero el tramo nuevo y después optimizar conjuntamente las cámaras y la geometría. Guardar la solución anterior. Revertir una unión que duplique muros, desconecte una ruta o empeore los controles reservados.
- [ ] 1.15 Probar un circuito cerrado, dos habitaciones enlazadas por una puerta y dos rutas incompatibles. Medir desplazamiento y giro residual al regresar. En escala relativa expresar la deriva respecto al tamaño del trayecto. Conservar grupos separados cuando la coincidencia sea ambigua.

**Criterio de cierre.** La pared ausente aparece como pendiente. Repetir una foto o usar un fondo fotográfico produce cero aumento de cobertura observada. Las tres categorías visibles suman 100 % antes de redondear. Se reconocen todos los cierres previstos y se producen cero uniones falsas en los casos de control. La captura se reanuda sin perder originales tras interrumpirla y al pasar por 159, 160, 161 y 320 fotos. Revisar cantidad, identificadores y bytes al recuperar el ZIP.

**Evidencia.** Informe angular sin fondo, mapa de zonas pendientes, registro de uniones aceptadas y rechazadas, comparación del ZIP y vídeo de la recuperación en móvil.

**Dónde trabajar.** `packages/scene-capture/SceneWalk.mjs`, `PhotoSurface.mjs`, `ScanPanorama.mjs`, `apps/public-viewer/ScanRebuild.js` y `tests/framework/scan-quality.test.mjs`. Conservar las etiquetas al fusionar, antes de exportar o simplificar. `RoomCapture.cjs`, `CaptureQuality.cjs`, `CapturePlan.cjs`, `ScanRoutes.mjs`, `ScanStore.mjs`, `ScanArchive.cjs` y `apps/public-viewer/Scanner.js`. Reutilizar las pruebas de cámara, captura de sala y planificación. `SweepAlignment.mjs` ya incluye detección de revisitas y ajuste conjunto. Extenderlo junto a `ScanStructure.mjs`, `ScanRoutes.mjs` y `SceneWalk.mjs`. Mantener un único sistema de coordenadas por componente registrado.

## Fase 2 · Fidelidad geométrica y materiales difíciles

**Puntos 3 y 5.** Reconstruir una puerta con vidrio, una pared blanca y un espejo. Al recorrer la escena, la puerta conserva su abertura y el reflejo no genera otro pasillo. Al desactivar el relleno se distinguen las superficies que todavía requieren evidencia.

### Fusión, bordes y escala

- [ ] 2.01 Establecer la escala una vez por componente. Comparar la misma puerta en la nube, la malla observada, la fusión y el refinado. Si las capas exigen escalas distintas, localizar el origen de la diferencia antes de aceptar el cambio.
- [ ] 2.02 Combinar únicamente superficies compatibles en posición, orientación y visibilidad. Proteger marcos, patas, cables y esquinas. En recorridos largos comparar la fusión por zonas solapadas con la actual. Evitar que un único centro de proyección oculte el fondo de otra habitación.
- [ ] 2.03 Mantener separados los puntos triangulados, las lecturas de sensor y las propuestas de IA. Contrastar la IA con otras cámaras y puntos reservados. Marcar como pendiente el vidrio, los reflejos, la falta de textura o cualquier propuesta contradictoria.
- [ ] 2.04 Comparar ajuste rápido, alta calidad y Studio sobre entradas idénticas. Medir por separado zonas comunes y zonas recuperadas. Informar error mediano, P90, máximo, cantidad de controles y distribución por zona. Conservar la versión anterior si el refinado perjudica áreas críticas.
- [ ] 2.05 Reparar solo la región elegida y sus enlaces afectados. Probar cancelar, deshacer, volver a abrir y exportar. La revisión debe conservar las fotos que respaldan la reparación.
- [ ] 2.06 En una habitación de geometría conocida, comprobar la posición y el ancho de una puerta desde ambos lados. Ensayar también una silla delante de una pared y un objeto delgado. La fusión debe mantener separados el primer plano y el fondo, con el hueco de paso abierto.
- [ ] 2.07 Reservar cámaras completas para examinar el resultado desde ángulos que no se usaron al reconstruir. Registrar por separado las diferencias del 10 % de casos más difíciles y las superficies que solo aparecen con el relleno. Si sube la cobertura pero se deforma una zona crítica, conservar la versión anterior de esa zona.

### Vidrio, reflejos y superficies lisas

- [ ] 2.08 Preparar un banco de pruebas con vidrio, espejo, metal brillante, pared blanca, acabado mate y textura repetitiva. Repetir cada caso desde dos posiciones y con dos iluminaciones. Reservar una secuencia completa por material para evaluación sin ajuste. Fotografiar también el marco y los objetos detrás del vidrio.
- [ ] 2.09 Marcar a mano muestras de cada material para evaluar la detección y la segmentación. Medir áreas omitidas y falsos positivos. Conservar la categoría «incierto» y permitir que el autor corrija la máscara. Revisar los bordes y las zonas pequeñas además de la media global.
- [ ] 2.10 Para vidrio y ventanas, distinguir marco, posible superficie y fondo. Contrastar con vistas oblicuas. Si solo está confirmado el marco, conservarlo y marcar el paño como pendiente. Una escena visible a través del cristal no establece la distancia al cristal.
- [ ] 2.11 Para espejos y metal brillante, separar reflejos que se desplazan con la cámara de rasgos estables. Comprobar que una puerta reflejada no crea una segunda habitación, una unión de rutas ni una superficie transitable.
- [ ] 2.12 Para paredes lisas, usar bordes, intersecciones de planos y vistas con desplazamiento. Exigir apoyo en lados opuestos antes de proponer una extensión. Conservar huecos, enchufes y esquinas. Si falta apoyo, pedir una toma lateral o una referencia temporal permitida.
- [ ] 2.13 Separar el color base de los cambios de brillo y de la posición de las luces. Comparar dos pasadas con exposición distinta. Mantener el relieve estable al cambiar el aspecto y comprobar que una sombra nueva no introduce una protuberancia.
- [ ] 2.14 Conservar para cada región su procedencia, confianza y observaciones asociadas. Una reparación visual se puede ocultar y deshacer. Las inferencias no habilitan cotas físicas, cierres de ruta ni colisiones automáticamente. Revisar por separado las barreras de paso del autor.
- [ ] 2.15 Comparar, por material, el método anterior, la propuesta y la captura de control. Registrar error de borde, superficies duplicadas, zonas inciertas y huecos. Probar la reapertura de las correcciones. Si un material no se puede reconstruir con respaldo suficiente, declararlo limitado e indicar qué toma o sensor falta.

**Criterio de cierre.** Cero pasos ficticios creados por reflejos en los casos de control. Las aberturas conservan la forma dentro del margen definido antes del ensayo sintético. El relleno nunca se convierte en observación ni en medida. Desactivar la IA antes del refinado conserva la geometría observada. Para sustituir la versión estable, exigir mejoras reproducibles sin empeorar los controles comunes ni sus casos extremos fuera de la variación de repetición. Si falta evidencia, informar la limitación por material y conservar la versión anterior de la zona.

**Evidencia.** Comparativa por material y región, con la misma escala, vistas reservadas, error mediano, P90, máximo, huellas de los originales y resultado de deshacer la reparación.

**Dónde trabajar.** `DenseDepth.mjs`, `GuidedDepth.mjs`, `PlaneSupport.mjs`, `RefineSweep.mjs`, `ScanPanorama.mjs`, `ScanRepair.mjs` y `apps/api/server/neural_scan.py`.

## Fase 3 · Gaussian Splatting, navegación y edición

**Punto 4 y preparación del 7.** Abrir un recorrido en móvil y visor, comparar malla y gaussianas desde la misma cámara, desplazarse sin saltos y volver a abrir la visita editada en otro equipo. Cada modo debe indicar si muestra datos provisionales o estimados.

### Carga progresiva y visión estereoscópica

- [ ] 3.01 Preparar niveles de detalle para Gaussian Splatting por zona y tamaño proyectado. Conservar siluetas y rasgos finos. Fijar por dispositivo presupuestos de memoria, gaussianas visibles y tiempo por cuadro tras medir el consumo inicial. Evitar cambios repetidos de nivel en el mismo borde.
- [ ] 3.02 Comprimir y dividir los datos en bloques con índice espacial. Mostrar primero una versión ligera y cargar después el campo visible y la siguiente parada. Cancelar solicitudes obsoletas, recuperar bloques interrumpidos y liberar recursos al salir. Verificar que la caché no mezcla revisiones.
- [ ] 3.03 Detectar gaussianas aisladas, manchas en suspensión y halos al recorrer la misma ruta en ambos sentidos. Proteger objetos delgados con evidencia multivista. Ajustar opacidad, orden y transiciones entre bloques. Evaluar el antes y el después desde vistas reservadas y con movimiento.
- [ ] 3.04 En WebXR comprobar proyección, orden de transparencia y oclusión en cada ojo. Probar desplazamiento de cabeza, giros rápidos, pérdida de seguimiento y retorno a pantalla. Exigir consistencia de profundidad, sin dobles contornos ni elementos visibles solo en un ojo por un error de renderizado.
- [ ] 3.05 Combinar malla y gaussianas con profundidad compatible. Mantener mediciones y colisiones sobre geometría respaldada o barreras revisadas. Comparar una vía WebGPU opcional con la vía WebGL existente en la misma ruta. Conservar WebGL o malla ligera cuando falte soporte o se exceda el presupuesto.

### Fluidez, movimiento y dispositivos

- [ ] 3.06 Mostrar cuanto antes la geometría disponible. Priorizar las texturas del campo de visión y reemplazarlas gradualmente. Conservar puntos y malla simple como alternativas si falla la IA, falta memoria o se pierde WebGL. Probar con caché vacía y caliente.
- [ ] 3.07 Alternar textura guiada, geometría observada, malla fusionada y gaussianas donde estén disponibles. Al cambiar de modo, mantener la posición de cámara. Evitar saltos de exposición, texturas que se deslizan y cambios bruscos de lente. Revisar el mismo trayecto grabado en ida y vuelta.
- [ ] 3.08 Para la visita libre, comprobar el espacio transitable y los contactos por separado de la apariencia. Ensayar caminar, volar, doble toque, ratón, mandos y recentrado. Probar puertas, escalones, paredes y pérdida de seguimiento. Dejar el modo guiado si faltan vistas.
- [ ] 3.09 Adaptar resolución y distancia de detalle al dispositivo. Medir tiempo de primera respuesta, primera malla, finalización, intervalos entre cuadros, memoria y temperatura cuando estén disponibles. Registrar la primera descarga de IA por separado. El refinado pesado debe poder cancelarse sin perder el avance.
- [ ] 3.10 Probar en un Android de gama media, un iPhone, un PC con gráficos integrados y un visor WebXR reales. Repetir cinco aperturas en frío y una sesión de diez minutos por equipo. Ejecutar una sesión con red lenta, interrupción y reanudación. Anotar navegador, versión, modelo y condiciones. Contrastar los resultados con el P95, el tiempo que no supera el 95 % de los intervalos entre cuadros.

### Integración con el editor y los módulos

- [ ] 3.11 Extender las herramientas actuales de edición y limpieza. Versionar identificadores, coordenadas, unidad, origen de cada capa, referencias a recursos y estado de validación. Probar migración de proyectos anteriores, guardado automático, duplicación, bloqueo, visibilidad, eliminación y recuperación. Distinguir visibilidad de permiso de acceso.
- [ ] 3.12 Anclar imágenes, vídeo, tarjetas, audioguías y sonido ambiental a una superficie o una parada. Mantener el anclaje después de cambiar de nivel de detalle. Marcar para revisión los anclajes que pierdan su superficie al recalcular.
- [ ] 3.13 Configurar por escenario el asistente, Sketch, metro, dron, navegación y medios compatibles. Compartir el registro de capacidades entre módulos. Probar que una función desactivada deja de recibir entradas y libera sus recursos.
- [ ] 3.14 Verificar las funciones de cada formato. ZIP conserva las fuentes de captura, PLY la nube seleccionada y GLB la superficie elegida. Para la escena de Studio, comprobar qué recursos incluye realmente la versión de `.stwin`. Versionar cualquier ampliación y comprobar importación antigua antes de prometer equivalencia.
- [ ] 3.15 Crear la [práctica de inspección](configurable-practices.md) con tres anomalías, pistas y medios. Registrar un intento con dos aciertos y una omisión. Desactivar la práctica y comprobar que la visita normal conserva sus contenidos.

**Criterio de cierre.** Sin pérdidas de proyecto, bloqueos, dobles contornos por fallo estéreo ni movimientos involuntarios en los ensayos. En cada parada ofrecida como libre, proponer al menos 95 % de cobertura geométrica en cada dirección ensayada, sin huecos críticos de paso y con respaldo multivista en puertas y obstáculos. Informar el porcentaje observado aparte. Si falla, mantener el tramo guiado o parcial. Comprobar que el proyecto conserva cámara, medios, escala, permisos y estado al volver a abrirlo.

**Evidencia.** Comparación de malla, gaussianas y modo híbrido sobre la misma trayectoria. Medir la primera carga y el tiempo por cuadro. Con escena cargada, los objetivos propuestos de P95 son 33,3 ms en móvil y 16,7 ms en escritorio. En RV informar el intervalo objetivo del visor, cuadros perdidos y consistencia entre ojos. Incluir el proyecto reimportado y la prueba de alternativa ligera.

**Dónde trabajar.** `PhotoSurface.mjs`, `ScanWorker.mjs`, `apps/public-viewer/ScanWalk.js` y los componentes `CloudMotion.mjs`, `CloudContacts.mjs`, `CloudXR.js` y `GaussianSurface.js` en `packages/render-three/src`. Usar el [protocolo de navegación existente](photogrammetry.md#navegación-y-realidad-virtual). `ScanScene.mjs`, `TwinWriter.cjs`, `apps/public-viewer/ScanProject.js`, `ScanTwin.js`, `packages/tools/editor/src/PhotoBuilder.cjs` y `ScanInspector.cjs`.

## Fase 4 · Validación física, plataformas y publicación

**Puntos 6 y 7.** Repetir la captura de un interior y un exterior con controles independientes. Abrir una práctica compartida en Studio y comprobar la visita individual en la web. Documentar las capacidades aprobadas y los límites de cada equipo.

### Control dimensional en campo

- [ ] 4.01 Preparar un interior y un exterior reales. Abrir una ficha por lugar, definir la tolerancia máxima en milímetros antes de procesar y registrar instrumento, fecha, operador, resolución y condiciones. Si todavía no hay medidas, continuar en modo ensayo. Sin tolerancia previa, mantener la escala orientativa.
- [ ] 4.02 En cada lugar separar al menos tres distancias de ajuste y veinte de control. Los dos grupos usan puntos distintos. Distribuir las marcas por varias orientaciones, alturas y distancias. Identificar cada punto en tres o más fotografías tomadas desde posiciones diferentes.
- [ ] 4.03 Ajustar la escala solo con las referencias de ajuste. Calcular por control la desviación con signo y su valor absoluto. Presentar mediana, P95, máximo, controles ausentes y zonas estimadas. Hacer una segunda captura independiente para comprobar la repetibilidad.
- [ ] 4.04 Probar los rechazos con un control fuera de tolerancia, un punto duplicado, un lote modificado y una zona pendiente. Invalidar la verificación al alterar la geometría relevante. Conservar el informe de cada revisión.
- [ ] 4.05 Repetir el levantamiento con otra persona o equipo y con las referencias de control ocultas durante el ajuste. Comparar la exportación y la reimportación con la revisión aprobada. Cualquier cambio de escala, unidad o geometría obliga a comprobar de nuevo las distancias afectadas.

### Prueba en hardware y colaboración

- [ ] 4.06 Consolidar una tabla por Android, iPhone, PC y visor real. Registrar cámara, navegador, modo de renderizado, intervalos entre cuadros, memoria disponible, reinicios, consumo y sesiones interrumpidas. Probar permisos revocados, red lenta, batería baja y paso a segundo plano. Registrar como pendiente cualquier combinación no probada.
- [ ] 4.07 Definir en el servidor la revisión de escena, roles, permisos, propiedad de objetos y orden de cambios. Separar movimientos transitorios de acciones persistentes. Repetir un mensaje no puede duplicar una edición ni una calificación.
- [ ] 4.08 Compartir la ruta, el reloj del dron, pausa, marcas, dibujos y medios habilitados. Verificar que los controles personales de volumen y comodidad permanezcan locales. Probar voz y chat con micrófono permitido, denegado y desconectado.
- [ ] 4.09 Incorporar un participante tarde, interrumpir la red, reconectar y comparar el estado final. Probar ediciones simultáneas, retirada de permisos, cambio de escenario y salida del anfitrión.
- [ ] 4.10 Completar la inspección en PC, móvil y visor. Registrar retrasos de sincronización, acciones rechazadas y pérdidas de conexión. Verificar el resultado por intento y liberar cámara, micrófono y sesión al salir.

### Piloto y publicación reversible

- [ ] 4.11 Probar con cinco personas nuevas. Cada una captura un objeto o una habitación, reconoce una zona pendiente, la corrige, guarda y vuelve a entrar. Después completa una visita con tres anomalías. Registrar tiempo, ayuda necesaria, errores y abandonos.
- [ ] 4.12 Comparar con al menos dos aplicaciones comerciales adecuadas al caso usando escenas autorizadas para ese fin. Separar la importación del mismo lote de la captura nativa de cada producto. Registrar versión, dispositivo, resolución, red, tiempo total, pasos manuales, cobertura angular, controles físicos y estabilidad de navegación.
- [ ] 4.13 Ejecutar la matriz de pruebas y revisar los informes por dispositivo. Corregir el defecto, añadir una prueba que lo reproduzca y repetir el caso completo. Mantener una lista de limitaciones verificadas.
- [ ] 4.14 Construir el paquete público desde una revisión identificada. Verificar que se excluyen originales, modelos privados, rutas, coordenadas, claves y proyectos guardados. Probar la portada sin sesión, los dos escenarios, el acceso al escáner sin activar la cámara, la recuperación tras fallo de IA y el contenido en caché.
- [ ] 4.15 Ensayar la vuelta a la última versión estable con una copia de proyecto. Tras un despliegue autorizado, comprobar la revisión servida, los recursos y una captura sintética en la URL real. Registrar el resultado y conservar el paquete anterior.

**Criterio de cierre.** Para validar dimensiones se requiere cumplir la tolerancia de esa captura en todos los ajustes y controles, con revisión de cobertura y sin incidencias abiertas. Si faltan controles, se permite una visita visual con la medición pendiente. Para el piloto se propone que al menos cuatro de cinco personas completen el circuito sin ayuda. Cero defectos críticos o bloqueantes abiertos, cambios sin permiso o resultados duplicados después de reconectar.

**Evidencia.** Ficha por lote, informe físico y prueba repetida, matriz de dispositivos físicos con limitaciones, registro de sincronización, resultado del piloto, inventario del paquete público y comprobación de reversión. Una prueba omitida permanece pendiente.

**Dónde trabajar.** [Protocolo de control dimensional](photogrammetry.md#control-dimensional-por-captura), `packages/tools/editor/src/CaptureSurvey.cjs`, `apps/api/server/photo-jobs.js` y `align-photos.py`. [Salas de Studio](autonomous-multiuser.md), `apps/api/server/room-workshop.cjs`, `room-media.cjs`, `room-voice.cjs` y las pruebas de presencia, taller y audio en `tests/framework`. [Procedimiento de publicación](public-publication.md), `tooling/deploy/verify-public.cjs` y `.github/workflows/pages.yml`.

## Primera iteración de la fase 1

| Orden | Cambio pequeño y comprobable | Evidencia para cerrar |
| --- | --- | --- |
| 1 | Fijar el contrato del informe por cámara con revisión, zona, pose, ángulo, capa, píxeles, error y motivo de descarte. Distinguir sin datos de un cero válido. | Un lote sintético completo y otro al que falta la pared trasera. |
| 2 | Crear primero la prueba que detecta una falsa sensación de cobertura y después conectar la proyección de malla. | Al mirar atrás en el segundo lote aparece un hueco aunque la vista frontal esté completa. |
| 3 | Hacer que el informe conserve la contribución de cada clase de vértice antes y después de fusionar. | Cambiar la IA solo altera el relleno. Los puntos de control se mantienen fuera del ajuste. |
| 4 | Usar el resultado en la guía móvil. Permitir que el usuario decida seguir y volver a la región. | Una toma útil mejora el sector, una repetida no lo completa y la app no bloquea el barrido. |
| 5 | Persistir el avance por ruta y probar la reapertura. | Al reiniciar se conservan identificadores, originales, zonas pendientes y acceso al último modelo estable. |

**Primer hito visible.** Demostrar en el teléfono que se puede detener el barrido, identificar la pared faltante, continuar desde otra posición y ver cómo se incorpora sin repetir todo el trabajo. Probarlo también sin brújula, con una imagen desenfocada y con la red desconectada después de cargar la aplicación.

## Responsables y alcance

- **Visita guiada.** La ruta autorizada se reproduce de principio a fin, se puede pausar y reanudar, y señala sus zonas incompletas. Puede publicarse como visita parcial si se identifica su alcance.
- **Exploración libre.** Desde cada parada habilitada se ensayan giros, cambios de altura y desplazamientos entre cámaras. Una pared sin capturar sigue pendiente aunque una foto o la IA cubra la pantalla.
- **Control dimensional.** Solo se informa precisión física para controles de campo aprobados en la revisión correspondiente. Una etiqueta de precisión nunca se hereda de otra captura.
- **Uso profesional.** El proyecto puede recuperarse, editarse, exportarse y abrirse en otro dispositivo. Se conocen sus límites de cobertura, rendimiento, compatibilidad, escala y privacidad.

| Responsable | Decisión que debe documentar |
| --- | --- |
| Producto y captura | Uso previsto, escenas piloto, recorrido esperado, zonas críticas y tolerancia por lote cuando se necesite medir. |
| Visión y geometría | Cámaras aceptadas, puntos reservados, estimaciones, errores de cierre y comparación con la revisión estable. |
| Web, móvil y XR | Interacción, memoria, tiempos, recuperación y degradación de calidad en hardware identificado. |
| Studio y colaboración | Versión del proyecto, cambios reversibles, permisos, exportación y sincronización. |
| Pruebas y publicación | Evidencia reproducible, defectos pendientes, privacidad y procedimiento de reversión. |

Una persona puede cubrir varias funciones. Para el piloto, reservar al menos una revisión de las evidencias por alguien que no haya ajustado los parámetros del lote.

## Control de calidad en cada fase

**Bloquea la publicación afectada.** Pérdida de capturas, exposición de datos, omisión de permisos, una medición presentada como válida sin controles, un cierre falso que cambia la distribución, fallo de apertura o imposibilidad de recuperar el trabajo. Conservar la versión estable, adjuntar el caso mínimo y repetir las pruebas antes de reintentar.

**Registro mínimo.** Guardar identificador de entrega y revisión, lote, equipo, navegador, condición de red, pasos, resultado previsto y real, defectos, evidencia y responsable. Clasificar cada prueba como aprobada, fallida o pendiente. Una prueba omitida sigue pendiente en la plataforma correspondiente.

**Pruebas existentes.** Desde la raíz en PowerShell, empezar por el subconjunto afectado. Estas órdenes comprueban funciones disponibles. Añadir las pruebas de cada entrega a medida que se implemente.

```powershell
node --test --test-concurrency=1 tests/framework/scan-coverage.test.mjs tests/framework/room-capture.test.mjs tests/framework/capture-plan.test.mjs tests/framework/camera-scanner.test.mjs
node --test --test-concurrency=1 tests/framework/scan-quality.test.mjs tests/framework/scan-guidance.test.mjs tests/framework/capture-survey.test.mjs
node --test --test-concurrency=1 tests/framework/point-cloud.test.mjs tests/framework/panorama-tour.test.mjs tests/framework/photo-jobs.test.mjs
node --test --test-concurrency=1 tests/framework/room-presence.test.mjs tests/framework/room-workshop.test.mjs tests/framework/room-audio.test.mjs
npm.cmd run audit:architecture
```

Con el motor fotográfico local instalado, `npm.cmd run test:capture-survey` comprueba la cadena de ensayo. Para cambios del visor, ejecutar en orden `npm.cmd run build:public`, `npm.cmd run pages:verify`, `npm.cmd run test:public-static` y `npm.cmd run test:web-loading`. Revisar cada resultado antes del siguiente paso. Las pruebas automáticas se complementan con las de campo y las sesiones en dispositivos físicos.
