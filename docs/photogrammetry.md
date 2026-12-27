# De una captura a un recorrido 3D

Para planificar la siguiente entrega, consulta la [ruta de desarrollo del motor 3D](#ruta-de-desarrollo-del-motor-3d).

## Crear recorridos y unir escenarios en Studio

Entra en el editor de Studio con permisos de edición. Abre **Biblioteca → Recorridos y portales** o usa el menú **Escenario**.

1. Escribe el nombre y elige fotos o vídeos 360°, fotos convencionales, vídeo o ZIP del escáner, cámara o nube 3D. También puedes importar un gemelo `.stwin` desde **Nube 3D**.
2. Usa **Crear proyecto** para iniciar un proyecto independiente. Para conectar dos espacios, usa **Añadir nivel** dentro del mismo proyecto. Cada proyecto admite hasta diez niveles.
3. Importa el contenido, pulsa **Aplicar entorno** y guarda. Para modificarlo después, vuelve a **Niveles del proyecto** y elige **Editar 360°**, **Fotos y vídeo** o **Nube 3D**. La captura con cámara necesita el servicio de fotografía de Studio.
4. Abre el nivel de origen con **Abrir nivel**. En **Esferas y portales**, elige una esfera, una puerta nueva o un acceso visible y desbloqueado de la sala. Elige el destino. Puedes pedir una esfera de regreso. El editor reutiliza un regreso activo si existe y permite deshacer la creación del par en un solo paso.
5. Mueve el acceso en la escena y guarda. Con **Probar**, pulsa el objeto para entrar. También puedes seguir los puntos **Ir a** dentro del panorama o usar **Más opciones → Ir a** en la nube 3D. Si hay panorama y nube visibles en el mismo destino se abre el panorama primero. Cierra la visita para volver a los objetos del nivel.

Para modificar una puerta o esfera de la sala principal, elige **Sala principal con portales** en **Contenido inicial** y pulsa **Crear proyecto**. Se crea una copia editable. Elige el acceso existente en el selector de origen y pulsa **Cambiar destino**. El resto de los accesos conserva sus destinos. Si quieres eliminar un nivel, retira o cambia antes los enlaces que apuntan a él.

Los enlaces respetan los permisos del proyecto y los módulos activos. Las sesiones grupales permanecen en el nivel compartido. Para reutilizar una captura en un proyecto diferente, consulta [Reutilizar en otro escenario o módulo](#reutilizar-en-otro-escenario-o-módulo).

### Editar las panorámicas anteriores

Para reutilizar las seis vistas de la sala principal, elige **Galería 360° · 6 panorámicas originales** al crear el proyecto o añadir un nivel. Studio crea una ruta editable y utiliza las texturas incluidas. La vista estéreo usa el ojo izquierdo durante la edición y conserva ambos ojos en la visita. Las coordenadas de la galería son referencias geográficas aproximadas.

Para cambiar un recorrido guardado, selecciona la parada bajo el nombre del nivel y pulsa **Editar 360°**.

- **Añadir o reemplazar panorámicas** permite importar archivos, añadir una vista de la galería, elegir imágenes de Edificio, Kirkland y Casa Atelier o copiar la ruta de otro nivel del proyecto. Las copias conservan sus enlaces internos y tienen identificadores independientes.
- **Reemplazar desde archivo** o **Reemplazar imagen actual** conserva el nombre, la orientación, las fichas, el audio, la ubicación y los enlaces. Revisa la alineación si la nueva foto se tomó desde otro punto.
- **Duplicar**, **Subir** y **Bajar** permiten preparar y ordenar las paradas. Usa **Editar puntos y vistas 360°** para ajustar las flechas y la vista inicial. Pulsa **Guardar puntos**.
- **Eliminar** pide confirmación y retira los enlaces entrantes de otras paradas y vistas de la nube. Si eliminas la última, el nivel conserva la nube y los demás objetos. Los archivos importados siguen en la biblioteca y la galería original se mantiene intacta.

Para llegar a una imagen concreta desde una esfera o puerta, elige el nivel y su **Parada 360° de llegada** en **Esferas y portales**. Puedes modificarla también en el Inspector. Si reordenas las paradas se mantiene el destino. Si la eliminas, el acceso abre la primera disponible.

Termina con **Aplicar entorno** y **Guardar**. Usa **Probar** para verificar la visita.

### Vídeo 360° en una parada

En **Biblioteca → Recorridos y portales**, elige **Fotos o vídeos 360°**. Importa un MP4 o WebM equirectangular 2:1 que ya tenga las imágenes de ambas lentes unidas. Ejemplos de 4K son 3840 × 1920 y 4096 × 2048. Para 8K puedes usar 7680 × 3840 u 8192 × 4096. El límite por archivo se indica al importar. El navegador debe poder decodificar el vídeo y la GPU debe admitir su ancho.

La portada es una miniatura. **Editar puntos y vistas 360°** permite reproducir el vídeo sin sonido, pausar, buscar un instante y ajustar el encuadre. Los puntos se mantienen en la misma dirección durante todo el clip. **Probar** reproduce el archivo con su resolución original y permite activar su audio. La resolución corresponde a toda la esfera. Al mirar en una dirección ves solo una parte de ella.

### Personalizar el recorrido desde cada vista

En **Biblioteca → Recorridos y portales**, selecciona un nivel, pulsa **Editar 360°** y abre **Editar puntos y vistas 360°**.

1. En **Punto activo** elige **Nuevo punto** o pulsa **Diseño** si estás editando un acceso. Escribe la **Planta o zona**. Los nombres repetidos agrupan las paradas en el mismo filtro del carrusel.
2. En **Diseño de esta vista**, elige **Automático por zona**. Los puntos de una habitación usan pasos con flechas. Los cambios entre zonas y los portales de nivel muestran la portada disponible. En fotos propias sin zonas se usan pasos interiores. **Aplicar a todas** copia las opciones visuales y el giro, respetando las portadas y los accesos individuales.
3. Para tratar un acceso concreto de otra manera, elige **Portal con foto** o **Paso interior** en **Diseño del acceso**. Puedes girar la flecha de un paso. **Elegir vista de llegada** determina hacia dónde mirará el visitante.
4. Para una portada personalizada, gira y amplía la vista y pulsa **Usar encuadre actual como portada**. Se guarda un recorte central en JPEG en la biblioteca, sin botones ni marcadores. También puedes subir una imagen o elegir una existente. Si vuelves a **Automática**, las escenas incluidas usan su miniatura y las fotos o vídeos 360° propios usan una proyección de la vista inicial o de llegada. En vídeo se usa el primer fotograma disponible.
5. Pulsa **Guardar puntos → Aplicar entorno → Guardar**. En **Probar**, abre el nombre de la vista en la barra inferior. Desliza las miniaturas o filtra por zona. **En esta vista** también permite abrir fichas y destinos fuera del campo visual.

En **Autorrotación al entrar** puedes elegir derecha o izquierda y 3, 6 o 12 grados por segundo. Por defecto el giro empieza detenido. El visitante puede usar **Activar autorrotación** o detenerla. El giro se pausa al abrir el mapa, la lista o una ficha y espera cuatro segundos después de arrastrar o acercar la imagen. En RV y al seguir a un guía se mantiene detenido. Si el visitante prefiere movimiento reducido, el giro solo comienza cuando lo activa.

Usa la flecha superior en escritorio para desplegar las paradas o toca el nombre de la vista en la barra inferior. Un toque sobre el portal abre el destino. Las fotos, fichas y vídeos aparecen con su icono. En RV se usan la distancia, el tamaño y las etiquetas de **Ambiente y RV**. Si la imagen de un acceso aún no está lista, el icono sigue disponible. Las miniaturas se calculan bajo demanda en el dispositivo. Las portadas elegidas se incluyen al exportar una ruta vinculada a un gemelo `.stwin`.

## Identificar y personalizar las tres visitas

En **Inicio → Recorridos 3D** o **Ver galería** elige una miniatura. Cada una abre un lugar distinto.

| Recorrido | Cómo reconocerlo | Paradas | Vista 360° |
| --- | --- | --- | --- |
| [Edificio](https://luisknt07.github.io/webxr-simulator/?recorrido=edificio#demostracion) | Exterior de dron con estacionamiento, columnas de ladrillo y cubierta técnica. Nube COPC y superficie texturizada. | 5 | Acceso |
| [Kirkland](https://luisknt07.github.io/webxr-simulator/?recorrido=apartamento#demostracion) | Apartamento con cocina blanca, estudio de madera y pasillo. Nube LAZ y superficie texturizada. | 6 | Comedor |
| [Atelier](https://luisknt07.github.io/webxr-simulator/?recorrido=atelier#demostracion) | Casa con lámparas de fibras y patio acristalado. Gaussianas 3D en un archivo SOG. | 7 | Comedor |

En cada parada toca los puntos sobre el modelo o abre **Multimedia** para ver la lista. La primera ficha muestra una imagen de esa vista, su explicación y la fuente del modelo. Las otras tres ofrecen el panorama, el vídeo y la audioguía con transcripción del lugar. Cada recorrido reutiliza estos tres archivos en todas sus paradas. **Ver 360°** abre directamente el panorama indicado en la tabla. Ciérralo para volver a la posición anterior. El botón de ambiente controla el fondo por separado.

Las imágenes, las esferas 4096 × 2048 y los vídeos sin sonido se renderizaron desde los modelos. La narración es sintética y los ambientes son ilustrativos. Los archivos de presentación tienen encuadres separados y cortes. Para reconstruir un lugar utiliza las tomas originales que se solapan. Consulta los [créditos de las capturas](../modules/turismo/assets/clouds/NOTICE.txt).

En **Studio → Entorno → Fotogrametría · Recorrido 3D**, elige la miniatura y abre **Editar nube y recorrido**. Selecciona una parada y despliega **Contenido y ambiente**. Puedes cambiar o eliminar fichas, subir archivos propios, probar el sonido y reemplazar el material de una sola parada. Pulsa **Guardar recorrido 3D**, **Aplicar entorno** y guarda el proyecto. Se conserva la referencia al recurso compartido mientras lo reutilices.

## Laboratorio de gemelos digitales

Abre **Studio → Entorno → Fotogrametría · Recorrido 3D** en el nivel de destino. Elige un ejemplo, una captura de Recursos o **Crear recorrido desde fotos o vídeo**. Pulsa **Editar nube y recorrido**. Para publicar cambios en tu proyecto, guarda el recorrido, aplica el entorno y guarda el proyecto.

### Elegir el modo de visita

En el visor, el color verde identifica el modo activo. El botón de casa vuelve al encuadre inicial. Toca el nombre de la parada en la barra inferior para elegir otra o usa las flechas a ambos lados. El botón de reproducción inicia el recorrido automático. **Plano** abre la planta en los interiores. Para cerrarla sin caminar pulsa × o Esc.

El menú **Más opciones** (☰) reúne **Orbitar**, **Vista y controles**, **Cine** y **Ayuda**. En Studio las herramientas de edición y la lista de paradas siguen visibles. En pantallas pequeñas el altavoz permite activar o silenciar el ambiente.

| Objetivo | Control | Resultado |
| --- | --- | --- |
| Examinar un objeto | **Orbitar** | Gira alrededor del objetivo. Haz doble clic sobre una superficie para acercarte. |
| Visitar una vivienda | **Caminar** | La palanca o W, A, S y D mueven la cámara. En un interior se usa la planta para conservar la altura y rodear obstáculos. |
| Inspeccionar una cubierta o un techo | **Volar** | Avanza hacia donde miras. Usa + y − en pantalla o E y Q en el teclado. Se conserva la detección de colisiones configurada. |
| Visitar desde un dispositivo con pocos recursos | **Ruta ligera** | Cambia de posición entre esferas 360° enlazadas. El modelo 3D se carga solo cuando se abre su visor. |

El vuelo libre usa las medidas de la captura. Comprueba las unidades y añade barreras donde falten superficies. En un interior, vuelve a **Caminar** sobre una zona transitable. En RV el mando derecho cambia la altura durante el vuelo y el menú permite volver a caminar. Las transiciones automáticas de cine están separadas del control del visor.

### Moverse y abrir contenido dentro del modelo

En **Caminar** o **Volar**, apunta con el ratón y espera un instante, o toca una vez la escena si usas una pantalla táctil. El anillo indica la dirección y muestra la distancia aproximada del siguiente avance. **Sin paso** indica que falta espacio. La primera pulsación deja la cámara en su sitio. Los puntos de fotos, vídeos, panoramas y audio se siguen abriendo con un solo toque.

- Haz **doble clic o doble toque** en el mismo lugar para avanzar. En interiores puedes señalar el suelo. La cámara conserva su altura al caminar y puede rodear un borde cercano si hay suelo continuo. Para recorrer otra habitación elige el destino en **Plano**.
- En **Volar**, apunta también hacia arriba o abajo. Ante una superficie, el primer avance largo deja espacio para observarla. Repite el gesto para acercarte más. Arrastra para mirar sin avanzar.
- Para frenar pulsa **Esc**, toca la escena o retoma el movimiento manual. El mando de dirección y el gesto de arrastre se pueden usar al mismo tiempo sin confirmar un destino.
- En **Vista y controles → Movimiento y controles** elige desplazamiento suave, teletransporte inmediato o desactiva el gesto. Ajusta el alcance de 1 a 8 m por avance, con 4 m de inicio. Con movimiento reducido se usa la opción inmediata. Los ajustes son personales para esta visita. En Studio abre **Ajustes**.

En el teléfono, apoya el pulgar en cualquier parte de la palanca izquierda. El punto de apoyo queda en reposo. Desliza desde ahí para avanzar, retroceder o moverte de lado. Usa el pulgar derecho sobre la escena para mirar sin soltar la palanca. En vuelo, los botones **+** y **−** del lado derecho cambian la altura. En escritorio prueba W, A, S y D, arrastra para mirar y usa la rueda para avanzar o retroceder. En **Vista y controles → Movimiento y controles** puedes ajustar velocidad y sensibilidad y ocultar los puntos durante la visita. En Studio el panel se llama **Ajustes**.

Cada una de las 18 vistas de ejemplo tiene cuatro puntos anclados al modelo. Toca la foto para verla en el espacio, el triángulo para reproducir el vídeo o los auriculares para escuchar la audioguía y leer el guion. Puedes seguir caminando con el reproductor abierto. Usa **Detalles** para ampliar la información, leer el texto completo o consultar un enlace. El punto **360°** abre una vista envolvente. Arrastra para mirar y pulsa **×** o Escape para regresar a tu posición.

En RV, apunta a un punto y usa el gatillo o la pinza. Sin un mando activo, mantén la mirada sobre el punto durante 1,4 segundos. El desplazamiento virtual tiene aceleración y frenado. La posición real de la cabeza se sigue directamente. En el modo **Cine** se ocultan los indicadores.

### Simulación 3D y reproducción

Abre el modelo 3D y pulsa **En vivo** o **En pausa** junto al título. Con **Enfocar** sigues el movimiento desde donde estás. Los muebles y las paredes pueden ocultar el elemento. **Volver** recupera el encuadre anterior. Arrastra la barra para detener el tiempo en un punto o pulsa la velocidad para cambiarla de 0,25× a 2×. El tiempo mostrado corresponde al ciclo a velocidad normal.

| Recorrido | Prueba en la primera vista |
| --- | --- |
| Edificio | Pulsa **Ver ruta**. El dron inclina el cuerpo en las curvas y barre la cubierta y la fachada con una cámara móvil. Los puntos dorados señalan retornos simulados. La lectura corresponde al haz central. |
| Apartamento Kirkland | Junto al comedor, sigue al robot de limpieza. Frena, gira y cede el paso cuando te acercas. **Ver ruta** muestra su circuito y el espacio libre estimado en la cuadrícula. |
| Casa Atelier | Sigue a las dos mariposas sobre el comedor. Prueba 0,25× para distinguir los ciclos de aleteo y planeo. |

En **Vista y controles → Simulación 3D** puedes ocultar o recuperar el elemento durante la visita. La reproducción es local a cada visitante. Al abrir una ficha se interrumpe la simulación. Con la preferencia de movimiento reducido empieza en pausa. En RV usa **Pausar** y **Animar** en el panel. La orientación depende siempre del visor.

Para crear una trayectoria en Studio, entra en **Editar recorrido → Ajustes → Simulación 3D**.

1. Elige un elemento, su velocidad y si debe comenzar en movimiento. **Ninguno** quita la simulación del proyecto. Cada modelo admite una simulación activa.
2. Pulsa **Trazar nueva ruta**. Desplázate hasta cada punto y usa **Añadir posición actual**. Para el dron o las mariposas usa **Volar** y comprueba la altura. Para el robot activa antes la planta interior y elige suelo libre.
3. Guarda entre 2 y 16 posiciones sin repetir el primer punto al final. Con dos se recorre el tramo de ida y vuelta. Con más posiciones el circuito se cierra automáticamente. **Aplicar ruta** comprueba el recorrido. Si el robot no encuentra paso entre dos puntos, corrige el trazado.
4. Revisa el ciclo con **Ver ruta**, pulsa **Guardar recorrido 3D**, aplica el entorno y guarda el proyecto. Los archivos `.stwin` conservan esos ajustes. Las panorámicas y la ruta ligera 360° son estáticas.

El barrido del dron busca muestras del escaneo cargadas en memoria a lo largo de 21 haces, con un radio de 14 cm y un alcance de 70 m. Los recortes, la escala, los huecos y la densidad de la nube afectan a la lectura. Solo se dibujan haces con retorno. Esta visualización sirve para explorar la captura. El vuelo sigue la trayectoria que configures sin calcular evasión de obstáculos. Evita usar estos valores para metrología o para pilotar un equipo real.

### Fijar multimedia a una superficie

1. Abre **Editar nube y recorrido**, selecciona la vista y despliega **Contenido y ambiente**.
2. Elige una ficha o añade una con tus archivos. Pulsa **Anclar en 3D** o **Mover punto 3D** y toca un lugar visible del modelo. Si hace falta, arrastra para ajustar la cámara antes de tocar.
3. Aléjate un poco para comprobar el punto. **Automático** vuelve a colocar la ficha en función de la cámara guardada. **Cancelar** conserva la última ubicación. Los proyectos antiguos sin posiciones usan la colocación automática.
4. Pulsa **Guardar recorrido 3D**, **Aplicar entorno** y guarda el proyecto. Las posiciones se conservan en los archivos `.stwin`. Al generar una ruta ligera, Studio calcula la dirección de las fichas ancladas desde cada cámara. Los iconos se mantienen separados de la fotografía exportada.

Cuando caminas cerca de otra parada, sus contenidos y ambiente pasan a estar activos sin girar la cámara. Dentro de una planta se comprueba que haya visibilidad hasta la nueva parada. Al cambiar de vista o cerrar la visita, se detienen los reproductores de la vista anterior.

### Corregir el aspecto

En **Luz y color · Tiempo real** elige Natural, Interior, Exterior o Cálido. Ajusta exposición, sombras, luces, contraste, saturación y temperatura. Compara con **Ver original** y usa **Deshacer** para recuperar cambios recientes. Si hay manchas de gaussianas muy cercanas a la cámara, aumenta poco a poco la distancia de atenuación. Un valor excesivo desvanece también objetos reales cercanos. El ajuste se calcula en el mismo programa de sombreado de cada representación. Guarda los parámetros junto a la escena y conserva los originales.

### Añadir una foto al modelo

1. Lleva la cámara al centro óptico de la captura y guarda una vista. Si ya existe una calibración de fotogrametría, crea otra vista para ajustarla por separado.
2. En **Alinear una foto 360°**, elige una imagen de Recursos o pulsa **Subir 360°**. Debe cubrir la esfera completa en formato equirectangular 2∶1. Una foto convencional entra por fotogrametría o como ficha.
3. Pulsa **Superponer** y compara dos referencias lejanas y una cercana. Ajusta la dirección, la inclinación y el horizonte. Si solo coinciden los objetos lejanos, revisa la posición de la cámara. Los giros por sí solos no corrigen el paralaje.
4. Usa **Solo foto** para comprobar el resultado. La mezcla es una herramienta de alineación. Al alejarte del centro se recupera la geometría. La proyección de apoyo se desactiva al recortar o entrar en estéreo. La opción **Detalle fotográfico en las paradas** se puede guardar por nivel.
5. También puedes usar **Crear parada 360° o exportar → Guardar parada 360°** para generar una vista 4K u 8K desde el propio modelo. La panorámica se importa como recurso y queda orientada en el punto de captura. La corrección de color se aplica al mostrarla.

### Crear una versión ligera

Ordena las vistas siguiendo el recorrido real, con una parada a cada lado de los pasos difíciles. En **Crear parada 360° o exportar** elige **Ruta ligera** en 2K o 4K. Pulsa **Crear y guardar ruta 360°**. El proceso genera las esferas una a una, con la orientación y el color de cada encuadre. Calcula las flechas de ida y vuelta y conserva las fichas planas, vídeos, voces y ambiente. Las fichas panorámicas se mantienen en la visita 3D.

Revisa el resultado en **Recorrido 360° → Editar puntos y vistas 360°**. Las flechas apuntan hacia el siguiente centro de cámara en línea recta. Reubícalas en la puerta cuando la trayectoria tenga esquinas. Aplica el entorno, guarda el proyecto y pulsa **Probar**. Desde la ruta ligera puedes abrir **Recorrido 3D** para desplazarte libremente. El conjunto de esferas admite hasta 256 MiB. Regenera la ruta después de editar el modelo si deseas trasladar los cambios.

### Reutilizar en otro escenario o módulo

En **Reutilizar en otro proyecto** elige **Descargar gemelo**. En el proyecto de destino abre el mismo panel y usa **Importar gemelo**. Revisa el nivel, aplica el entorno y guarda. El módulo debe tener habilitada la función de recorridos. El paquete `.stwin` contiene la configuración, la captura propia, la superficie asociada, las vistas, los medios utilizados y la ruta 360° si está enlazada. Las demostraciones referencian los modelos incluidos en el catálogo de Studio. Para compartir un paquete revisa los derechos de los contenidos, las ubicaciones y los metadatos originales de los archivos.

El límite del paquete es de 256 recursos y 1,5 GiB. También se aplican las cuotas del proyecto de destino. Los recursos anteriores permanecen en la biblioteca si sustituyes una visita. El archivo de intercambio es específico de Studio.

## Reconstrucción local desde fotos en Studio

El servidor privado usa [PyCOLMAP 4.2.1](https://pypi.org/project/pycolmap/4.2.1/) para encontrar correspondencias, estimar cámaras y corregir la lente. [Brush 0.3.0](https://github.com/ArthurBrussee/brush/releases/tag/v0.3.0) entrena las gaussianas en la GPU del servidor. El visor de GitHub Pages reproduce y exporta imágenes de recorridos publicados. La preparación del modelo requiere Studio y su API.

### Preparar la estación de trabajo

En Windows x64 con Node 24, Python 3.13, pip y un controlador de GPU actualizado, ejecuta `npm run setup:photos` una vez en la raíz. El instalador descarga las dependencias en `data/photo-engine`, verifica el SHA-256 del paquete de Brush y deja su licencia junto al ejecutable. Para seleccionar otro intérprete, configura `SMARTTWIN_PYTHON` con su ruta tanto en la instalación como al iniciar el servidor. Usa `npm run build:apps` y `npm run serve:local` al actualizar la aplicación.

Desde otro dispositivo, las fotografías viajan al servidor de Studio donde iniciaste sesión. Con el servidor local de este equipo, el cálculo y los archivos permanecen aquí. El motor es opcional y los recursos privados se excluyen del paquete web público.

### Capturar con el teléfono y procesar en el PC

La cámara privada está en `/captura`. Utiliza el mismo escáner que la demostración, con almacenamiento separado por cuenta en el navegador. GitHub Pages sigue trabajando localmente. Para usar allí un barrido ya realizado, exporta **Proyecto → Guardar proyecto ZIP** e importa el ZIP en **Fotogrametría** de Studio. Los navegadores separan las capturas de cada sitio.

1. Con los motores instalados, usa `npm run build:apps` tras actualizar el código. Inicia `npm run serve:capture` en el PC. Si ya estás ejecutando la versión actual de Studio por HTTPS con `npm run serve:lan`, basta con abrir la ruta `/captura` de ese servidor. La modalidad de captura independiente necesita una IPv4 privada del PC y el puerto 8443 disponible. Se pueden cambiar con `SMARTTWIN_LAN_HOST` y `SMARTTWIN_LAN_PORT`.
2. Conecta ambos dispositivos a la misma red. Abre las direcciones HTTPS que imprime la terminal y usa la misma cuenta con permiso de edición. El navegador del móvil debe confiar en el certificado del equipo. El certificado público de la instalación está en `data/local-native-rooms/lan/smarttwin-lan-ca.crt`. Comprueba su procedencia antes de confiar en él. No compartas las claves privadas. El comando no modifica la confianza del dispositivo, no abre el cortafuegos y no crea ningún túnel.
3. Para capturar caminando pulsa **Escanear**. Para trabajar por posiciones elige **Guía 360° → Iniciar 360°**. En cada posición gira alrededor de la lente. Para obtener profundidad, desplázate lateralmente, abre **Mapa** y pulsa **Ya me desplacé · Otra posición**. Repite detalles de la misma zona desde al menos tres posiciones. Usa otra zona para una habitación distinta. Un barrido desde un único centro óptico puede cubrir el panorama sin aportar paralaje.
4. Apaga la cámara y pulsa **Studio**. Comprueba la ruta y el número de fotos antes de pulsar **Enviar y procesar**. Solo se envía ese lote a la estación de trabajo, sin empaquetarlo en ZIP. Se requieren al menos cinco fotos. Si hay más de 640 se seleccionan vistas distribuidas. El límite es de 48 MiB por imagen y 1,5 GiB en total. La captura privada solicita profundidad neuronal si está disponible. En su ausencia usa la reconstrucción de puntos por CPU.
5. Durante el envío mantén abierta la página. Una vez recibidas las fotos puedes volver a la cámara. Las nuevas tomas quedan en el móvil para el siguiente lote. Consulta **Studio** para seguir el trabajo. El avance se actualiza por etapas con referencias trianguladas y después con una muestra interactiva de hasta 40.000 puntos. Solo el propietario puede consultarla. El modelo completo permanece en el servidor.
6. En el PC, abre la URL de **Studio** del mismo servidor, entra en **Entorno → Fotogrametría → Crear recorrido desde fotos o vídeo** y pulsa **Consultar estado** si el panel ya estaba abierto. Revisa y guarda el modelo antes de descartar el lote. Cada servidor mantiene sus propios trabajos temporales. Los lotes inactivos caducan al cabo de una hora y la cola se pierde al reiniciar el servidor.

#### Cómo se usan las orientaciones

Cada foto con guía conserva su zona, posición de captura, giro, inclinación, rotación y ángulos de visión. El móvil y el lector de ZIP utilizan el mismo índice al seleccionar imágenes. Los orígenes angulares de rutas distintas se mantienen separados. Las orientaciones proponen parejas de fotos. Python comprueba los detalles visuales y la geometría antes de admitir puntos. Una posición de la guía es un identificador, sin coordenadas físicas.

En lotes de 12 a 32 fotos de una zona con varias posiciones, el motor puede omitir comparaciones si todas las cámaras quedan conectadas y hay respaldo entre posiciones. Si faltan cámaras o los enlaces son débiles se recupera la búsqueda completa. En rutas largas se añaden coincidencias entre pasadas a la búsqueda secuencial. Las fotos sin orientación siguen funcionando. El informe muestra los pares verificados, los hilos utilizados y el tiempo de alineación.

PyCOLMAP usa hasta 12 hilos automáticamente. `SMARTTWIN_PHOTO_THREADS` permite ajustar la concurrencia. La extracción y la búsqueda de correspondencias pueden usar CUDA con una distribución compatible de PyCOLMAP y un controlador operativo. Para forzar la CPU usa `SMARTTWIN_PHOTO_DEVICE=cpu`. PyTorch y el entrenamiento de gaussianas gestionan la GPU por separado. El error de reproyección en píxeles mide coherencia interna. Para verificar medidas físicas hacen falta referencias independientes y la tolerancia predefinida de la captura.

### Comparar DA3 y Pi3X en Studio

El perfil **Comparar DA3 y Pi3X** se activa por lote. Sirve para investigar la profundidad en fotografías de perspectiva, fotogramas y vuelos de dron. El modo automático conserva los motores habituales. Las panorámicas equirectangulares y las fichas de control dimensional usan sus perfiles convencionales. El visor público de GitHub Pages sigue funcionando sin estos modelos.

1. Prepara el PC con `npm run setup:photos` y `npm run setup:depth`. En Windows x64, ejecuta `npm run setup:pi3x`. El instalador verifica el código de [Pi3](https://github.com/yyfz/Pi3/tree/a65e87ee9fb84ee4fd7a15ff8d8a26d16119da99) y el SHA-256 de los [pesos Pi3X](https://huggingface.co/yyfz233/Pi3X) de 5,44 GB. Las dependencias adicionales se instalan en `data/photo-engine/pi3-lib`. El repositorio de origen publica el código bajo BSD-3-Clause y los pesos bajo [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/). Reserva esos pesos para investigación y educación sin fines comerciales.
2. Con el equipo sin otros trabajos de GPU, ejecuta `npm run setup:pi3x -- --check` para verificar la instalación y probar tres vistas en CUDA. Tras actualizar la aplicación ejecuta `npm run build:apps` y luego `npm run serve:capture`. La resolución, el número de cámaras simultáneas y la memoria disponible influyen en el tiempo de cálculo.
3. En la cámara privada entra en **Studio**, activa **Comparar DA3 y Pi3X** y pulsa **Enviar y procesar**. En el editor del PC puedes elegir el mismo perfil en **Entorno → Fotogrametría → Crear recorrido desde fotos o vídeo → Calidad de reconstrucción**. Si ya enviaste las fotos desde el móvil, abre **Consultar estado** con la misma cuenta y el mismo servidor.
4. Revisa la tabla y abre **Comparar las mismas vistas**. Cada fila de la imagen muestra una cámara común, con DA3 a la izquierda y Pi3X a la derecha. Se proyectan los centros de las gaussianas con la misma huella y sin foto de fondo para ver huecos. Para inspeccionar la apariencia completa usa el visor de gaussianas. Puedes descargar el PLY elegido, la alternativa y la nube triangulada original antes de que caduque el trabajo. Los modelos y sus proyecciones solo están disponibles para el propietario del lote.

**Qué se compara.** Se calibra una vez en COLMAP y se usan hasta 64 vistas clave a 504 px de lado mayor, en bloques con solape. Ambas pasadas comparten las imágenes rectificadas, la escala, las cámaras, el ajuste local de profundidad y los filtros de consistencia multivista. Pi3X recibe también la profundidad de referencias trianguladas en las coordenadas de cada cámara. Los píxeles desconocidos quedan sin referencia. La posición y orientación calculadas por COLMAP se mantienen en ambas reconstrucciones.

**Regla de selección.** Se reserva uno de cada cinco identificadores de punto mediante el resto de la división por cinco. Todas sus observaciones quedan fuera del ajuste de profundidad y de las entradas de profundidad de Pi3X. La calibración común sí usa las imágenes completas. Cada observación se compara por cámara e identificador de punto. Se exigen al menos 40 observaciones comunes, 12 puntos distintos y 3 cámaras. Pi3X debe reducir la mediana del error relativo más del 2 %, mantener o reducir el percentil 90 y conservar las vistas y al menos el 95 % de las celdas respaldadas de DA3. Se cuentan celdas de una cuadrícula de 16 × 12 con al menos tres muestras apoyadas por otra cámara antes de reducir la nube. Esta cobertura describe las zonas previamente observadas.

Los tiempos de la tabla incluyen la preparación del modelo y la fusión de cada pasada. La transferencia, el arranque del proceso, la calibración y la hoja comparativa se contabilizan aparte. Si Pi3X falla se mantiene el modelo base. Si la primera pasada falla se conserva la nube de puntos. El desacuerdo con la triangulación solo mide consistencia interna. Para validar dimensiones, realiza el [control dimensional por captura](#control-dimensional-por-captura).

**Pruebas locales.** Ejecuta `data\photo-engine\da3\Scripts\python.exe -I -B tests/framework/pi3x-depth.py` y `node --test tests/framework/photo-jobs.test.mjs`. Para una prueba completa con GPU crea un directorio privado nuevo con `python -I -B tests/framework/capture-stations.py --fixture data/qa-studio/ensayo-pi3x` y selecciona las 24 imágenes de su carpeta `input` en Studio. El ensayo incluye tres planos a diferentes profundidades y cuatro posiciones de cámara. Revisa también las zonas cercanas, incluso si la mediana global parece buena.

### Separar objetos del escaneo en Studio

La opción **Separar objetos en 3D** añade una etapa de GPU al lote de fotografías de perspectiva o fotogramas de vídeo. Funciona en la estación privada. El visor estático de GitHub Pages queda fuera de este procesamiento. El servidor solo ofrece la casilla si encuentra la instalación local. El lote conserva el mismo propietario y plazo de borrado que las fotografías.

1. En Windows con GPU NVIDIA prepara las dependencias con `npm run setup:photos` y `npm run setup:depth`. Revisa la [licencia de Boxer](https://github.com/facebookresearch/boxer/blob/main/LICENSE) y los [avisos de terceros](https://github.com/facebookresearch/boxer/blob/main/NOTICE) antes de usar los modelos. Ejecuta `npm run setup:objects`. El instalador fija la revisión del código y descarga unos 1,2 GB de [pesos de Boxer, DINOv3 y OWLv2](https://huggingface.co/facebook/boxer) en `data/photo-engine`. Verifica los pesos y ensaya la inferencia con `npm run setup:objects -- --check`.
2. Para usar [SAM 3](https://huggingface.co/facebook/sam3) solicita acceso con tu cuenta. Cuando se apruebe, inicia sesión desde el PC con `hf auth login` y ejecuta `npm run setup:objects -- --sam3`. Esta descarga adicional ronda 3,44 GB. Los pesos y las credenciales se mantienen fuera del repositorio. La inferencia funciona sin conexión. La instalación se puede volver a comprobar con `npm run setup:objects -- --sam3 --check`.
3. Desde **Captura privada → Studio** o **Entorno → Fotogrametría → Crear recorrido desde fotos o vídeo**, marca **Separar objetos en 3D** antes de procesar. Deja solape, incluye desplazamiento lateral y fotografía también los lados de los objetos. Espera a que termine la verificación de las vistas. Para un lote móvil abre Studio en el PC con la misma cuenta.
4. En **Revisar objetos y fichas 3D**, desmarca propuestas dudosas antes de incorporar el resultado. Las fichas de información y las selecciones de puntos se pueden conservar por separado. Abre **Editar nube y recorrido → Objetos del escaneo**. Usa **Centrar** y **Aislar** para revisar una selección. Ajusta el centro, ancho, alto, fondo y giro. Las coordenadas se expresan en porcentajes del lado mayor de la nube. Puedes ocultar el contorno, bloquear los cambios de forma y nombre, quitar una selección y deshacer.
5. Cuando haya máscaras compatibles, **Aislar** aplica la silueta de varias vistas. Pulsa **Ver caja completa** para comparar y **Aplicar silueta** para recuperarla. El ajuste queda guardado por objeto. Cambiar el tamaño de la caja recorta la selección y mantiene la silueta en sus coordenadas de origen. Desactiva la silueta si quieres incluir detalles exteriores a ella.
6. **Descargar objeto PLY** copia los registros originales dentro del volumen orientado, respetando la silueta activa, el recorte y las zonas ocultas. Conserva los atributos de las gaussianas y las coordenadas del escaneo. Comprueba los bordes, ya que puede incluir parte del fondo. Para conservar el trabajo, usa **Guardar recorrido 3D → Aplicar entorno → Guardar proyecto**. El formato `.stwin` guarda las selecciones junto con la nube. Se puede reabrir desde **Reutilizar en otro proyecto → Importar gemelo**.

**Cómo se verifican las propuestas.** Hasta 24 vistas clave se reparten por desplazamiento y giro. OWLv2 propone regiones. SAM 3 puede afinar sus máscaras y, en la instalación habitual sin SAM 3, se aprovecha Mask R-CNN para las categorías disponibles. Boxer estima orientación y proporciones en el marco de cada cámara calibrada. Se ajusta la escala con las intersecciones de los rayos y las referencias trianguladas. Se requieren al menos dos cámaras y seis puntos compartidos, observados en tres fotos o más con error de reproyección de hasta 0,8 px. El motor comprueba el solapamiento de volúmenes de la misma clase para descartar propuestas repetidas. Las posibles paredes se estiman por ajuste robusto de planos verticales con apoyo distribuido.

**Filtro de silueta.** Se proyectan los centros de una cuadrícula de 24 × 24 × 24 celdas sobre las máscaras de las vistas de apoyo. Se conserva cada celda con al menos dos votos positivos y un mínimo del 60 % de los encuadres que la ven. Si el filtro elimina más del 35 % de las referencias interiores comprobadas o la intersección resulta casi vacía o completa, queda disponible la caja sin filtro. Se conserva un bit por celda. La cuadrícula restringe la visualización y exportación de muestras existentes sin añadir geometría. Revisa bordes finos, partes ocluidas y objetos que compartan la misma línea de visión.

**Alcance.** Las etiquetas y cajas son hipótesis editables. Una selección contiene muestras de las superficies observadas y puede estar incompleta. No se infieren caras ocultas ni se certifican dimensiones. El control físico sigue requiriendo una tolerancia definida antes del cálculo y distancias independientes. El procesamiento de objetos comienza después de reconstruir la captura. La vista previa móvil sigue mostrando la nube mientras trabaja la GPU. Si falla esta etapa opcional se preserva el modelo base.

**Pruebas.** Ejecuta `data\photo-engine\da3\Scripts\python.exe -I -B tests/framework/scan-objects.py` y `node --test tests/framework/photo-jobs.test.mjs tests/framework/point-cloud.test.mjs`. Con las bibliotecas de SAM 3 instaladas, el argumento adicional `--sam3-synthetic` del ensayo Python comprueba la interfaz de imagen, texto y cajas con pesos aleatorios en GPU. La precisión semántica requiere los pesos autorizados y un lote etiquetado.

### Malla editable de un objeto

En **Entorno → Editar nube y recorrido → Objetos del escaneo**, elige una selección y pulsa **Crear malla 3D**. Studio trabaja sobre el PLY binario de puntos de la captura, con la caja, la silueta y los recortes vigentes. La visita completa conserva su representación original. Puedes cancelar el cálculo. Al cambiar de selección, de eje o de límites se descarta la vista previa anterior.

1. Compara **Ver puntos** y **Ver malla** desde el mismo ángulo. Activa **Triángulos** y gira para revisar el reverso. Si muchas muestras llegan a un solo borde, Studio puede ofrecer **Ampliar borde**. La propuesta extiende únicamente esa cara un 32 %. Comprueba el fondo y usa **Deshacer** si hace falta. Con la silueta activa revisa primero la caja completa.
2. **Detalle** regula el tamaño de las celdas. **Suavizado** ajusta los vértices interiores y conserva los bordes abiertos. **Filtrar fragmentos pequeños** retira componentes sueltos y se puede desactivar para revisar piezas finas. **Afinar color con fotos** está disponible con cámaras calibradas y eje Y vertical. Si faltan fotos compatibles o la proyección es dudosa se conserva el color de la nube.
3. Activa **Borrador**, elige el radio y toca la zona. Arrastrar gira el objeto. El borrado es una esfera en el espacio de la captura y puede alcanzar la otra cara de una pieza fina. Se admiten 64 toques por selección. **Deshacer borrado** recupera el último. Bloquear la selección protege los ajustes.
4. **Descargar GLB** genera una copia independiente, centrada, con el eje Y vertical y color por vértice. **Añadir a Recursos** la incorpora al proyecto para insertarla como modelo y ajustar posición, giro y tamaño. Conserva el GLB si necesitas la geometría exacta de esa revisión. El archivo contiene la superficie visible tras los borrados, sin fotos originales ni vértices sueltos. Se expresa en escala relativa y todas las caras son estimadas.
5. Para reanudar la edición usa **Guardar recorrido 3D → Aplicar entorno → Guardar proyecto**. El proyecto y el gemelo `.stwin` conservan la receta de la malla. **Reconstruir malla 3D** vuelve a calcularla con las fuentes disponibles. El PLY sigue disponible con sus muestras originales dentro de la selección. Los borrados del GLB no afectan al PLY.

El cálculo usa un trabajador de Studio bajo demanda, independiente de la visualización móvil y de la ordenación de gaussianas. Admite hasta 96 MiB de registros seleccionados y procesa hasta 160 000 muestras distribuidas por el archivo. Usa la orientación de las gaussianas del escáner o estima planos locales en nubes XYZ. El espaciado entre vecinos fija la resolución útil. Se combinan distancias con signo en una banda local y se triangulan los cruces respaldados por muestras compatibles. El algoritmo separa abanicos de caras y rechaza uniones ambiguas. Hasta tres fotografías complementarias pueden aportar color tras comprobar proyección, profundidad y diferencia de color.

Una superficie abierta puede indicar falta de cobertura, un recorte, transparencia o una discrepancia de profundidad. Prueba primero la caja completa y cambia el punto de vista. Si también faltan puntos en la nube, hacen falta nuevas vistas con solape. La malla no certifica medidas, estanqueidad ni superficies ocultas. Para validar dimensiones sigue el control físico independiente de la captura.

### Recuperación local con IA

En la vista de la malla pulsa **Recuperar con IA**. Usa una captura PLY con el eje Y vertical y fotos rectilíneas calibradas tomadas desde posiciones distintas. Studio escoge hasta cuatro fotos y estima su profundidad con Depth Anything V2 Small cuantizado. El modelo se carga bajo demanda desde el propio sitio. La inferencia se ejecuta en un proceso de trabajo del navegador con un lado mayor de 420 o 280 píxeles según el equipo. Las fotos se procesan localmente. El modelo no se entrena con tus capturas.

- **Cancelar cálculo** conserva la base cuando inicias la recuperación desde ella. Si falta memoria, conectividad para cargar el modelo o compatibilidad del navegador, puedes seguir editando la malla base.
- **Usar malla base** y **Aplicar mejora de IA** permiten comparar desde la misma cámara. **Resaltar aportes de IA** marca los rellenos en dorado y el detalle en turquesa. Parte del detalle mejora solo el color. El contador de relieve distingue los vértices que también modifican la forma. Los conteos corresponden al cálculo previo al borrador.
- La calibración usa las muestras de la selección original. Se reserva uno de cada cinco bloques de 8 × 8 para comprobar la profundidad inversa. Se necesitan al menos 150 muestras de ajuste y 40 de control por vista. Se acepta una mediana de error relativo inferior al 3,5 % y un percentil 90 inferior al 10 %. Son controles internos frente a la nube a escala relativa.
- Para proponer un relleno pequeño y cerrado se exigen dos vistas con paralaje, profundidad continua y colores compatibles en el interior. El centro del parche sigue la pendiente de las caras que rodean el hueco. Se limita la corrección al 8 % del paso de la rejilla para reducir el efecto de sesgos comunes en las fotos. Se respetan los recortes y la silueta. El refinamiento divide aristas compartidas y limita el relieve local. Las posiciones de la malla base se conservan. Los huecos grandes, las zonas ocultas y los bordes abiertos requieren más cobertura. Revisa siempre las aberturas reales, en especial en vidrio y vegetación.
- El proyecto y el archivo `.stwin` guardan la opción `mesh.neural` para recalcular al reconstruir. El **GLB** conserva el resultado concreto con sus colores y un atributo por vértice `_STWIN_ORIGIN` (0 para base, 1 para detalle y 2 para relleno). Las marcas de inspección, las fotografías y los mapas temporales quedan fuera del GLB. Para medir, usa referencias físicas independientes y fija antes la tolerancia de la captura.

### Reconstruir el entorno completo

Abre **Entorno → Editar nube y recorrido → Reconstruir entorno 3D** en Studio con una captura PLY. Se puede empezar aunque no haya objetos detectados. Para trabajar sobre una planta o una sola sala, usa **Editar geometría** antes de reconstruir. Se respetan los recortes activos. La vista parcial muestra la malla base mientras se procesa la profundidad local. Una vez visible, **Cancelar cálculo** conserva esa base.

1. Con fotos rectilíneas calibradas, el eje Y vertical y dos o más posiciones, el primer cálculo intenta recuperar huecos automáticamente. **Usar malla base** y **Aplicar mejora de IA** permiten comparar sin mover la cámara. Si guardaste la base, pulsa **Recuperar con IA** para repetir el cálculo.
2. En **Resaltar aportes de IA**, el dorado identifica rellenos y el turquesa identifica detalle adicional. Los conteos de orientación son estimaciones según la vertical y la altura de las cámaras. Un mueble también puede tener caras horizontales. Los conteos corresponden al momento anterior al borrador.
3. **Resaltar bordes abiertos** señala en coral los límites de la superficie actual. Incluye el perímetro, los recortes y las aberturas físicas. Alterna con **Ver puntos** y revisa desde otro ángulo. Si falta una pared completa o solo hay tomas desde un sitio, añade vistas solapadas desde otra posición antes de volver a procesar.
4. **Usar en el recorrido** coloca una copia GLB en Recursos con el origen, los ejes y la escala de la nube fuente. Pulsa **Guardar recorrido 3D → Aplicar entorno** y guarda el proyecto. Al reabrir se usa esa superficie con la representación automática y el color original. Para inspeccionar la malla en una parada, desactiva **Detalle fotográfico en las paradas**. Para volver a la nube, elige **Visualización nativa** en el selector de superficie del entorno.
5. **Descargar GLB** guarda el resultado en coordenadas de la captura. El gemelo `.stwin` conserva la receta `roomMesh` y la superficie que hayas vinculado. Si cambias la malla, vuelve a pulsar **Usar en el recorrido** para actualizar la copia. El borrador afecta a la copia. Los puntos originales siguen guiando la navegación y las colisiones. Cambiar la superficie obliga a revisar la validación dimensional.

El motor busca huecos interiores con contorno cerrado y casi plano. Conserva los vértices del borde y subdivide las caras grandes hasta poder contrastar el interior con dos vistas independientes. Comprueba el color, la profundidad y la continuidad con las caras vecinas. Descarta propuestas con recortes, islas de geometría, indicios de fondo más lejano o pasos entre cámaras a través del parche. La comprobación reduce el riesgo de cerrar puertas y ventanas. Revisa manualmente el vidrio, las superficies reflectantes y los pasos sin visibilidad detrás.

Para limitar memoria y tiempo, el cálculo usa hasta 160.000 muestras y ocho fotos en escritorio. En móvil usa hasta 90.000 muestras, cuatro fotos y detalle normal inicial. Sin una calibración aceptable se conserva la malla base. El procesamiento es una operación local de edición. La escala se mantiene relativa y las áreas reconstruidas son estimaciones.

### IA multivista en Studio

Abre **Entorno → Fotogrametría → Crear recorrido desde fotos o vídeo**. Selecciona un ZIP del escáner, fotos de perspectiva o vídeo con desplazamiento. También puedes usar pasadas de dron. Las imágenes se envían al servidor de Studio al elegir **Procesar fotografías**. El visor de GitHub Pages solo realiza la previsualización local.

Con **Automático** activo, el editor usa la profundidad neuronal a partir de cinco fotos si está instalada. A partir de diez, cuando también hay entrenamiento, compara dos ajustes antes de entrenar el resultado. Sin esos motores elige el perfil disponible de barrido, de pocas vistas o de puntos. Los panoramas equirectangulares siguen su propio flujo. Si cambias el perfil, el tipo de salida o el escáner 3D se conserva tu elección manual.

El perfil aparece con el servidor actualizado y la instalación local verificada. En Windows x64 instala primero el motor fotográfico anterior. Necesitas además Git, uv, Python 3.11 y una GPU NVIDIA con controlador compatible con CUDA 12.6. Ejecuta `npm run setup:depth` en la raíz. Se descargan varios GB, incluida una distribución independiente de PyTorch. `npm run setup:depth -- --check` comprueba sin descargar el código, la huella SHA-256 de los pesos y la inferencia de tres fotogramas de ensayo en GPU. Los archivos permanecen en `data/photo-engine`. Reinicia Studio al cambiar el código del servidor. GitHub Pages puede abrir los recorridos exportados, pero carece de la API y la GPU de Studio.

Si ya tenías instalada la profundidad, vuelve a ejecutar `npm run setup:depth` para añadir los pesos de [Mask R-CNN v2 de Torchvision](https://docs.pytorch.org/vision/stable/models/generated/torchvision.models.detection.maskrcnn_resnet50_fpn_v2.html). Se verifica su SHA-256 y se cargan localmente. La profundidad sigue disponible si falta el detector.

- **Captura.** Mueve la cámara alrededor del objeto o recorre la estancia con desplazamiento lateral y vistas solapadas. Mantén el mismo objetivo. Un giro sobre un trípode no aporta la separación entre cámaras que requiere la triangulación. Para panorámicas esféricas sigue usando el perfil 360°.
- **Reconstrucción.** COLMAP calibra hasta 640 vistas de perspectiva normal o 160 de dron con un límite de 2048 px en este perfil. [Depth Anything 3 Small](https://huggingface.co/depth-anything/DA3-SMALL) estima profundidad relativa sobre un máximo de 64 vistas clave a 504 px de lado mayor en bloques solapados. El ajuste propio corrige la escala y el sesgo local según posición y profundidad. Las muestras necesitan respaldo de otra vista, separación entre cámaras y concordancia de color y profundidad.
- **Visión artificial.** Las máscaras de instancia distinguen objetos de categorías conocidas. La etapa de profundidad neuronal excluye píxeles detectados como personas y comprueba los bordes con saltos de profundidad. Las fotos, la triangulación y el entrenamiento final pueden seguir mostrando personas. No se anonimiza el contenido.
- **Verificación.** Cada muestra se vuelve a proyectar sobre su vista original. Se rechazan desplazamientos de 1,75 píxeles o más en la imagen de profundidad y etiquetas incompatibles. Se comprueban hasta dos cámaras adicionales de otras partes de la ruta cuando hay al menos 30 referencias y un 12 % de solape en la vista con menos referencias.
- **Objetos.** Una ficha necesita observaciones repetidas de la misma clase y al menos cuatro puntos triangulados compartidos. Se elige una parada donde se observó el punto de anclaje. Si la categoría se repite solo en fotos, se informa por separado. En **Revisar objetos y fichas 3D** abre la foto, comprueba la marca y desactiva etiquetas erróneas. Puedes renombrarlas o moverlas en el editor. Una marca identifica una posición aproximada y no separa la malla del objeto. La serie admite hasta 32 propuestas y cada parada hasta 12 fichas.
- **Visualización.** Se fusionan las muestras en celdas 3D y se orientan hasta 420 000 gaussianas según la superficie estimada. El PLY conserva el color y la orientación. Los bordes finos, reflejos, zonas fuera de recorrido y superficies sin textura pueden salir borrosos o incompletos. Consulta las fotos descartadas y toma vistas intermedias. Para un acabado con más detalle prueba también **Barrido · Detalle**, que entrena con [Brush](https://github.com/ArthurBrussee/brush).
- **Comparar y refinar.** Con 10 a 640 vistas normales y ambos motores instalados puedes elegir **IA · Comparar y refinar**. En automático la calibración conserva hasta 3072 px y en manual hasta 1600 px. Una de cada cinco vistas se aparta del cálculo de profundidad y de dos entrenamientos de 1500 pasos de Brush. El primero usa los puntos de COLMAP y el segundo añade a una copia hasta 12 000 muestras con respaldo multivista en lotes de hasta 24 cámaras, o 22 000 en lotes mayores. La nube geométrica original sigue separada.
- **Selección del ajuste.** Se exige mejorar ambos promedios, PSNR en color y SSIM por bloques en luminancia, y ganar en más de la mitad de las vistas para cada indicador. Si no hay ganador con IA, hay menos de 10 cámaras alineadas o falla la comparación, se usa el ajuste base. Con todas las vistas, el ajuste automático intenta 6000 pasos y hasta 600 000 gaussianas. Si falla, reintenta el ajuste compacto de 1500 pasos del perfil manual. El informe corresponde a la comparación previa. No mide el modelo final ni constituye una prueba independiente porque se usa para seleccionar el método y las poses se calibran con todas las fotos.
- **Comprobación.** El cálculo reserva los puntos con identificador múltiplo de cinco para comparar la profundidad de cada cámara antes y después de la corrección. La referencia inicial aplica solo una escala mediana. El informe calcula mediana y percentil 90 del error relativo absoluto sobre observaciones de vistas aceptadas. Una misma referencia puede aparecer en varias vistas. La calibración usa todas las correspondencias. Esto indica coherencia interna y no establece precisión en centímetros ni cobertura de zonas desconocidas.
- **Medición.** Los valores de IA quedan fuera de la nube geométrica y del control dimensional. Este último requiere distancias físicas y tolerancia elegida antes de evaluar cada captura. Si el cálculo visual falla o carece de suficiente apoyo, Studio conserva la nube triangulada y la ruta.

#### Comparar dos reconstrucciones

Aparta vistas de prueba antes de ajustar el aspecto de ambos modelos. Exporta desde las mismas cámaras, proyección, fondo, exposición y resolución. Nombra las imágenes de forma idéntica, con índices ordenables como `0000.jpg` y `0000.png`. Para comparar dos carpetas de renderizados contra las fotos corregidas ejecuta en la raíz del repositorio lo siguiente.

```powershell
.\data\photo-engine\da3\Scripts\python.exe -I -B apps/api/server/scan_metrics.py fotos referencia candidato
.\data\photo-engine\da3\Scripts\python.exe -I -B tests/framework/neural-scan.py
```

Si `fotos` contiene todas las entradas ordenadas y reservaste las posiciones 0, 5, 10 y sucesivas, añade `--every 5` al primer comando. El comparador exige las mismas cámaras en ambas carpetas, reduce únicamente las fotos originales a la resolución común y muestra PSNR en RGB y SSIM en bloques de luminancia de 8 × 8, por imagen y en promedio. Los resultados no garantizan exactitud geométrica. Para comparar con otro producto conserva también tiempos totales, hardware, memoria, tamaño, zonas sin reconstruir, distancias de control y los casos fallidos.

### Elegir el material de partida

| Lo que tienes | Dónde se usa | Resultado |
| --- | --- | --- |
| Una foto o un vídeo 360° | **Recorrido 360°** | Puedes mirar alrededor y añadir puntos, contenido y sonido desde el lugar de la cámara. |
| Varias panorámicas o un vídeo 360° con desplazamiento | **Fotogrametría → Fotos 360°** o **Vídeo 360°** | Cámaras y puntos triangulados a partir de posiciones distintas, con opción de entrenar un modelo 3D. |
| Fotos o vídeo normal de un móvil, cámara o dron inclinado | **Fotos** o **Vídeo** | Se estiman la posición y la lente de las vistas. Las referencias se rectifican al preparar el modelo. |
| Pasadas sobre un terreno con cámara hacia abajo | **Dron** o **Vídeo de dron** | La dirección media de observación determina la vertical del terreno. La escala sigue siendo relativa. |
| Una nube o un modelo ya calculado | **Importar SOG, PLY, LAS, LAZ o COPC** | Recorrido por el modelo existente, con opción de asociar una malla GLB o una visita 360°. |

Para hacer una nube con móvil o con dron puedes empezar con fotos normales. Desplázate entre tomas y procura que cada detalle aparezca desde [al menos tres posiciones](https://colmap.github.io/tutorial.html). Para cubrir un terreno con el dron mirando hacia abajo, [PIX4D recomienda como punto de partida](https://support.pix4d.com/hc/how-to-verify-that-there-is-enough-overlap-between-images-pix4dcloud) un 75 % de solape frontal y un 60 % lateral. Para fachadas, combina varias alturas y ángulos con **Fotos**. Si el dron produce esferas completas desde distintos lugares, elige **Fotos 360°**.

Para panoramas usa una imagen equirectangular completa, de ancho doble que el alto. Si tu cámara guarda dos círculos de ojo de pez o un formato propietario, primero exporta el panorama unido. Studio admite JPG, PNG y WebP. Para vídeo esférico directo usa MP4 o WebM compatibles con el dispositivo. Para extraer vistas también puedes elegir MOV o M4V si el navegador sabe decodificarlos. Exporta RAW o DNG a JPG o PNG antes de importar.

Una cámara fija que solo gira permite una visita panorámica. Para reconstruir profundidad hay que desplazarla. Studio compara los rayos de las tomas equirectangulares con el [modelo esférico de COLMAP](https://github.com/colmap/colmap/blob/main/CHANGELOG.rst). Para el entrenamiento en GPU proyecta seis caras con solape por posición calibrada. Las seis caras comparten centro y cuentan como una sola toma para la geometría.

Para densificar panoramas con el servidor local de Studio, elige **Fotos 360°** o **Vídeo 360°** y **Nube de puntos y cámaras · Solo CPU**. Studio compara detalles visibles desde tres posiciones distintas en seis direcciones, incluido el borde donde se unen los extremos de la panorámica. Descarta coincidencias aisladas y contrasta los mapas de profundidad con otra combinación de tres posiciones. Los grupos pueden compartir cámaras. Si faltan referencias o desplazamiento suficiente, conserva la nube inicial y señala la falta de cobertura. El escáner de GitHub Pages ofrece una vista previa local y guarda las tomas para Studio. El cálculo esférico completo requiere el servidor.

### Transición entre dos panorámicas calibradas

En el recorrido 3D de Studio activa **Detalle fotográfico en las paradas** con representación automática, color original y sin recortes. Usa dos paradas de una reconstrucción 360° con profundidad, en un equipo con WebGL 2, trabajadores web, `createImageBitmap` y `OffscreenCanvas`. Prueba con los números de las paradas o con **Recorrer**. El visor prepara la siguiente foto del mismo origen en segundo plano si el navegador permite la precarga. La navegación no espera el cálculo de correspondencias.

Durante un paso corto, el visor busca detalles homólogos de las dos fotos sobre las líneas definidas por los centros de cámara. Contrasta los resultados en ambos sentidos y calcula tres mapas intermedios. Los reutiliza en el trayecto inverso. Guarda en memoria como máximo dos pares y libera las texturas temporales al acabar cada paso. Este proceso es local y solo cambia la vista entre paradas. La nube, las medidas y el archivo de proyecto conservan sus datos originales.

Cuando hay poca textura o separación insuficiente, o el cálculo llega tarde, se mantiene la proyección radial disponible. Los cristales, objetos en movimiento y superficies ocultas pueden producir contornos dobles. Comprueba ambos sentidos y añade una toma intermedia donde el efecto sea visible. En movimiento libre y visión estereoscópica XR se sigue usando la geometría 3D.

### Prueba pública sin cuenta

En la [portada pública](https://luisknt07.github.io/webxr-simulator/), elige **[Escáner 3D](https://luisknt07.github.io/webxr-simulator/#escaner)**. En la estación de desarrollo puedes abrir [la misma prueba local](http://localhost:8081/#escaner). La cámara empieza apagada y el escáner guarda proyectos locales en el navegador. No requiere cuenta ni envía las capturas al servidor.

1. Las rutas nuevas empiezan en **Libre**. Pulsa **Escanear** y permite el acceso a la cámara. Si prefieres girar alrededor de la lente por posiciones, elige **Guía 360° → Iniciar 360°** y permite la orientación. Las rutas con tomas guiadas recuperan la [guía de la mira](#guía-360-con-mira). Usa **Ajustes** si necesitas otra cámara o resolución. Encuadra detalles a diferentes distancias con buena luz. Muévete de lado o en un arco corto, conservando parte de los mismos objetos a la vista y manteniendo el zoom. Si solo giras en el sitio, el motor puede guardar imágenes pero le faltará información para calcular profundidad.
2. **Libre** guarda vistas nuevas y calcula profundidad en paralelo. Filtra tomas repetidas, sin detalle o con luz insuficiente. Puedes cambiar de dirección y seguir avanzando aunque se pierda el enlace con una foto. **Vista … · Guía** superpone la última referencia solo si la tocas. Los tramos que no se puedan unir con evidencia suficiente se mantienen separados. Para disparar a mano, elige **Foto**. **Vídeo** guarda el clip y toma referencias durante la grabación. Con la cámara apagada, **Fotos, vídeo o ZIP** acepta fotos JPG o PNG ordenadas por nombre, vídeo MP4 o WebM compatible y el ZIP original de una ruta. Con la guía automática activa, al importar varias fotos se conserva la mejor toma de cada serie casi idéntica y se omiten imágenes con muy poca luz o detalle. Al importar el ZIP se crea otro proyecto con las fotos en su orden original.
3. Con dos fotos compatibles y suficiente cambio de posición puede aparecer una nube **Provisional**. Está disponible solo para consulta. A partir de la tercera toma se contrasta la profundidad. Toca la miniatura para ampliar el resultado sin detener el barrido. **Textura** proyecta las fotos sobre los últimos tramos enlazados. Si falta geometría o el navegador carece de WebGL, se muestran puntos. **Puntos** permite revisar el grupo completo y **Respaldo** marca en ámbar las celdas observadas en un solo tramo y en verde las observadas en varios. Arrastra para girar y acerca con dos dedos. La marca verde en una miniatura indica que participó en el cálculo. Ninguno de estos indicadores mide qué porcentaje de la habitación está terminado.
4. Pulsa **Ver escena**. A partir de tres vistas se prepara el modelo y se elige un tramo enlazado según el respaldo de sus cámaras. La reproducción suaviza pequeños temblores y se detiene antes de tramos desconectados. Se respeta la preferencia de movimiento reducido del dispositivo. **Opciones** permite revisar el resultado. En **Ajustes** puedes desmarcar la apertura automática para revisar las capturas primero. En ese caso **Pausar barrido** prepara el modelo en segundo plano.
5. En una foto central con profundidad, pulsa **Cobertura**. Toca un cuadro ámbar o elige su fila y columna. **Reconstruir zona** compara de nuevo el detalle con tomas vecinas. Solo agrega puntos cuando la escala coincide con la estimación anterior. Puedes usar **Deshacer mejora**. Cada foto admite una mejora activa. Si faltan ángulos, elige la imagen anterior, pulsa **Añadir después de esta vista** y vuelve al lugar. Si necesitas la referencia, toca **Vista … · Guía**, da un paso lateral corto y captura otra foto. Pulsa **Seguir al final** para continuar. Al cambiar las referencias se recalculan los tramos afectados.
6. En **Nube 3D** elige el grupo y pulsa **Guardar escena para Studio**. El archivo `.stwin` incluye la nube con sus mejoras y hasta 24 paradas fotográficas con cámaras registradas. Repite el guardado para otros grupos. Conserva el ZIP de originales para entrenar el modelo fotográfico. En **Studio → Entorno → Fotogrametría · Recorrido 3D → Importar gemelo**, abre la escena. Usa **Editar nube y recorrido** para ajustar color y recortes. En **Contenido y ambiente** añade imágenes, vídeo, fichas, locución o sonidos por parada. Guarda el recorrido, aplica el entorno y guarda el proyecto.
7. Para iniciar el ajuste a mano, usa **Reconstruir 3D** con tres o más vistas de la misma lente y formato. A partir de cinco vistas con cortes, el botón se llama **Unir recorrido**. Si ya hay un modelo de una versión anterior, abre **Ver modelo → Recalcular con originales** para actualizar su geometría sin volver a tomar las fotos. Descarga la escena previa si quieres conservar ambas versiones. Este cálculo independiente usa las fotos de la ruta y prescinde de las mejoras locales de la vista rápida. Busca referencias al volver a pasar por el mismo lugar y ajusta juntas las cámaras, los puntos y la distancia focal. Una vez alineadas las vistas, muestra puntos conforme calcula las superficies. Da prioridad a las zonas nuevas, hasta doce en el grupo principal y dieciséis en total. Si el ajuste falla, el análisis por tramos muestrea hasta nueve zonas. Los grupos sin enlace fiable se mantienen separados. También puedes elegir **Reconstruir desde esta foto** para revisar una zona concreta.
8. Para ganar detalle después del ajuste global, pulsa **Refinar en alta calidad**. El segundo análisis reutiliza las cámaras registradas y comprueba la profundidad con las fotos originales. Cuando otra pareja de vistas ofrece mejor solape, también puede aprovecharla. Puedes cancelar y volver a abrir el último modelo guardado. **Recalcular con originales** inicia de nuevo el ajuste completo y reemplaza el refinamiento al terminar.
9. **Ver modelo → Entorno 3D** abre una vista general de las superficies enlazadas de la ruta y las posiciones de cámara. Arrastra para girar el conjunto, acerca con dos dedos o la rueda y usa **Ampliar** para ocultar el panel de ajustes. En barridos desde posiciones cercanas se presenta una panorámica suavizada. Su profundidad interpolada sirve solo para la visita. Para trayectos largos y capturas desde lados opuestos se utiliza la malla texturizada. Las partes sin alineación común se eligen por separado.
10. Toca una parada numerada o **Entrar**. El mapa muestra la trayectoria y la orientación actual. Pulsa en él para desplazarte a la posición más cercana, usa la barra para avanzar entre tomas o **Recorrer** para reproducir el trayecto. Se detiene en los saltos sin enlace. Vuelve a pulsar **Recorrer** para pasar al tramo siguiente. **Ruta** oculta o muestra las marcas y **Vista general** vuelve al conjunto. Arrastra para mirar alrededor. Con el lienzo enfocado, usa las flechas para mirar, W y S para avanzar o retroceder, espacio para reproducir o pausar e Inicio para volver al conjunto.
11. **Ver foto** muestra la referencia original. En la visita las fotografías calibradas completan el fondo con fines visuales. Una dirección sin captura puede quedar vacía. Pulsa **Centrar** para recuperar el encuadre. **Puntos** muestra la profundidad estimada en varias fotos. **Malla** permite ver las superficies parciales, con pequeños huecos interpolados. El fondo fotográfico y el relieve de inspección quedan fuera del GLB. El PLY del modelo excluye los rellenos interpolados. **Guardar escena para Studio** incluye la nube del grupo y hasta 24 paradas con fotos. Para reprocesar todas las cámaras conserva también el ZIP.
12. En **Proyecto → Previsualizar escena de Studio (.stwin)** elige una escena del escáner guardada con PLY y cámaras. Se abre localmente, sin alterar el borrador. Usa las paradas, el mapa y la barra para explorar el modelo guardado. Puedes comparar sus fotos cuando se incluyan. En un modelo de gaussianas, **Puntos** muestra los centros de las gaussianas. Para estudiar la geometría abre la escena de puntos correspondiente. Con WebGL 2 desactivado solo se pueden mostrar las fotos incluidas.
13. Usa **+ Ruta** para cada pared, nivel o cambio importante de dirección. Selecciona una ruta anterior en el desplegable. **Proyecto** permite nombrar, cambiar y eliminar proyectos locales y ver qué rutas quedan abiertas. Comprueba la cobertura visual antes de **Finalizar ruta**. Cuando todas estén listas, pulsa **Finalizar proyecto**. Si hay un modelo pero faltan enlaces, **Cerrar con huecos** permite guardar ese estado tras tu confirmación. Puedes reabrir una ruta para continuar.

### Profundidad neuronal en el navegador

A partir de la versión 5 del cálculo, **Ver escena** puede mostrar **IA local** con el número de superficies que recibieron ayuda. En una ruta guardada usa **Recalcular con originales**. El barrido en vivo sigue usando la geometría rápida. Durante la reconstrucción completa, un segundo proceso analiza referencias reducidas del primer grupo alineado en paralelo con el cálculo estéreo. Para contrastarlas se necesitan al menos tres mapas útiles y cámaras con desplazamiento.

La primera vez se descargan desde el mismo sitio unos 42 MB entre modelo y motor. Las fotos se procesan en el dispositivo. Se usa [Depth Anything V2 Small](https://github.com/DepthAnything/Depth-Anything-V2) en [formato ONNX de 8 bits](https://huggingface.co/onnx-community/depth-anything-v2-small) bajo Apache 2.0. El archivo de atribución incluye la revisión y la huella del modelo. Si el dispositivo informa de 2 GB de memoria o menos, ahorro de datos o conexión 2G, se omite esta descarga. Si el modelo falla o tarda demasiado, el cálculo continúa con la geometría disponible.

- El modelo propone profundidad relativa. El escáner ajusta su escala y desplazamiento con muestras de varias cámaras. Reserva uno de cada cinco bloques de 8 × 8 celdas para contrastar el ajuste. Rechaza la predicción cuando el error relativo de profundidad inversa llega al 5,5 % en la mediana o al 20 % en el percentil 90. Es una prueba interna de consistencia con el estéreo.
- La fusión comprueba las proyecciones en otras vistas, limita los saltos de profundidad e incorpora triángulos visibles desde los lados. La **Malla fusionada** incluye estimaciones. La cobertura indica cuánto ocupa la malla en sus cuadrículas. Una superficie cubierta todavía puede estar deformada.
- **Malla observada** conserva solo triángulos con tres vértices obtenidos de varias fotos. El PLY excluye el relleno. **Refinar en alta calidad** compara la evidencia fotográfica antes de reincorporar zonas estimadas. Para obtener medidas físicas siguen siendo necesarias referencias, distancias de control independientes y una tolerancia definida para la captura.

### Recorrer sin perder el encuadre

Al entrar en una ruta calibrada, **Guiado** conserva un campo de visión estable y limita los giros a las direcciones cubiertas por cámaras cercanas. Pulsa **Guiado** para cambiar a **Libre** si quieres mirar fuera de la captura. Vuelve a pulsar el botón para recuperar el encuadre. En una captura parcial, mirar hacia atrás puede mostrar zonas incompletas. Usa **Recorrer** para volver a la trayectoria y **Ruta** para ocultar el mapa y las marcas.

Al guardar la escena desde el escáner o al procesar fotos de perspectiva en Studio, se conservan hasta 640 posiciones con sus direcciones y hasta 24 paradas con foto. Las rutas anteriores que solo guardaron las paradas siguen abriendo. Para recuperar los pasos intermedios de esas capturas, vuelve a exportar desde la ruta original. El recorrido se ajusta al cambiar de dirección y evita atravesar un tramo sin enlace al cambiar de parada. Si editas los extremos o reordenas las paradas en Studio, el visor descarta los pasos intermedios que ya no coinciden.

El visor de la malla contrasta la profundidad al proyectar las fotos para reducir los contornos dobles cuando un objeto tapa otro. La cobertura angular estima qué direcciones se fotografiaron. No certifica la geometría, la escala ni la nitidez de todas las superficies.

### Guardar y reanudar

Cada foto y cada resultado se guardan en IndexedDB. Vuelve a la misma dirección con el mismo dispositivo, navegador y perfil para reanudar el cálculo pendiente. Los datos pueden perderse si limpias el sitio o usas navegación privada. Si aparece **Temporal**, descarga antes de salir. **Guardar proyecto ZIP** incluye las fotos y los vídeos por ruta y un archivo `recorrido.json` con el orden y el estado. Es una copia de los originales. Puedes extraerlos e importar las fotos de cada ruta. El ZIP admite hasta 1,5 GiB y 8192 archivos. Para proyectos mayores, descarga cada ruta por separado.

### Guía 360° con mira

1. Con la cámara trasera, apunta al frente hacia un detalle reconocible. Pulsa **Iniciar 360°**. Si el móvil no facilita orientación, se activa **Libre**. Puedes elegir **Foto** o **Vídeo** antes de iniciar la captura.
2. El punto amarillo permanece en el centro. Gira el móvil alrededor de la lente sin cambiar de sitio para llevar el aro blanco hasta el punto. Sigue la flecha y el aviso de giro. La guía mantiene el objetivo aunque te pases de largo. Primero recorre las paredes, después la parte superior y finalmente la inferior. Cuando el aro esté centrado, mantén el móvil quieto un instante. Con luz, detalle y una imagen distinta, la foto se toma sola. La marca verde y la vibración opcional confirman que se guardó. También puedes tocar la mira o **Tomar foto** cuando esté habilitado. Si una pared lisa dificulta la toma, incluye una esquina o pulsa **Siguiente** para dejarla pendiente. Vuelve con **Mapa → Retomar pendientes**.
3. **En vivo** muestra la cámara en una esquina. El rectángulo central enmarca el objetivo. El fondo gris indica zonas pendientes y se va llenando solo con fotos guardadas de esta posición. Pulsa **Mapa** para pausar y ver la esfera desplegada. El blanco marca los objetivos pendientes, el amarillo la dirección sugerida y el verde las referencias con evidencia de profundidad desde otra posición. Revisa también techo y suelo. Pulsa **Apuntar al hueco** o toca cualquier punto del mapa. **Seguir guía** cancela la selección.
4. **Repetir última** vuelve a apuntar hacia la toma anterior y conserva el original. **Deshacer última** requiere confirmación y solo retira la última foto si pertenece a esta posición. Al reabrir una sesión, haz coincidir la referencia translúcida y pulsa **Alinear aquí**. Si la dirección deriva, usa **Alinear de nuevo**.
5. Para conseguir profundidad, abre **Mapa**, da un paso lateral manteniendo detalles comunes a la vista y pulsa **Ya me desplacé · Otra posición**. Cada posición empieza con un mosaico propio. Intenta observar el mismo detalle desde tres lugares diferentes. El motor usa la orientación para buscar posibles coincidencias entre pasadas de una misma zona. Acepta profundidad solo al comprobar correspondencias en las imágenes. En otra habitación usa **Zonas y perfiles → + Zona**.
6. Pulsa **Ver escena** para revisar la reconstrucción. En **Modelo 3D → 360°** comprueba la geometría. Los huecos por oclusión necesitan fotos tomadas desde donde se vea la superficie. **Proyecto → Guardar proyecto ZIP** conserva los originales y las orientaciones de la guía para retomar la ruta. Los proyectos antiguos siguen siendo legibles.

El porcentaje del mapa estima la superficie angular fotografiada en la posición actual, ponderando las latitudes y descontando el solape. El número de objetivos depende del encuadre. Si el navegador no informa la óptica se estima a partir de la proporción del vídeo y una diagonal de 72°. Si conoces el ángulo horizontal efectivo del vídeo en la orientación de trabajo, puedes introducirlo en **Ajustes** antes de empezar. La deriva del sensor, el recorte, los objetos en movimiento y los cambios de posición pueden desplazar las uniones. Un 100 % en el mapa no certifica una malla completa, escala física ni precisión métrica.

### Escanear una habitación en varias pasadas

1. Para barrer caminando elige **Libre**. En **Personalizar captura → Guía de captura → Habitación · 3 alturas** apunta hacia una referencia fácil de reconocer, como la puerta. Activa la orientación o toca manualmente un sector. Al iniciar esta guía en una ruta nueva se solicita vídeo 4:3 de hasta 4096 × 3072. La cámara y el navegador determinan el encuadre, el detalle y la resolución real. Consulta **Ajustes**. Conserva la misma lente y el mismo zoom.
2. Inicia el barrido. Camina de lado alrededor de la habitación apuntando a las paredes, con bastante solape. Repite la vuelta apuntando hacia el techo y luego hacia el suelo. Conserva muebles o aristas comunes entre alturas. Para ver detrás de los objetos necesitas desplazarte. Girar desde un punto fijo aporta dirección, pero no una base de triangulación.
3. Abre la miniatura de las 12 direcciones o **Ajustes → Guía de captura y cobertura**. Usa **+ Zona** al pasar a otro espacio. En una zona conocida vuelve a apuntar hacia su referencia 1 antes de reactivar el sensor. Si falta orientación o deniegas el permiso, toca el sector de la toma y pulsa **Aplicar guía**. Puedes seguir guardando fotos sin clasificarlas.
4. En el recorrido, las fotos cercanas de cámaras alineadas pueden completar el fondo visible en los bordes. Los puntos y las medidas siguen dependiendo de la geometría estimada. Cristales, reflejos, paredes lisas y partes ocultas pueden quedar sin reconstruir. Vuelve a pasar por esas zonas desde otro ángulo.

El barrido continúa tras la foto 160. Se guardan hasta 8000 originales por ruta, sujetos al espacio del navegador y al presupuesto de fotos que indica **Ajustes**. Comienza en 256 MiB y puede ampliarse hasta 1020 MiB si hay espacio. La vista móvil mantiene hasta 160 referencias, prioriza direcciones distintas y conserva el comienzo y las tomas recientes. **Proyecto → Ver los originales** permite consultar cada imagen cuando hay más fotos que referencias. El ZIP conserva la secuencia completa y las direcciones registradas. Cada vídeo importado puede durar de 1 a 90 segundos y ocupar hasta 128 MiB. Se toman muestras a lo largo del vídeo, hasta 270 por importación y hasta 3840 px de lado mayor. La grabación usa solo la cámara. El espacio disponible en el dispositivo también limita la captura. Si necesitas conservar una grabación, detén el vídeo y espera a que se guarde antes de salir.

Durante el barrido se comprime el fotograma a la resolución entregada por la cámara. Si el navegador lo admite, esta tarea se ejecuta en un hilo separado. En **Libre**, el escáner compensa cambios globales de exposición en la imagen de análisis de 128 × 80 px. Si una toma parece movida en comparación con la anterior, espera hasta dos muestras antes de volver a evaluarla sin esa restricción. Mientras se guarda una foto se puede conservar una toma adicional en memoria hasta 4K y sustituirla por otra más nítida del mismo encuadre. En **Guía 360°** se confirma cada guardado antes de aceptar el siguiente objetivo. El análisis en vivo usa una estimación inicial de dos vistas y ventanas de tres fotos de hasta 384 px de lado mayor. Si se separan en varios tramos, a partir de la quinta toma el escáner intenta unir hasta 20 fotos recientes en segundo plano (12 en equipos con pocos recursos). El indicador **Avance** muestra cuántas cámaras se enlazaron en la vista rápida. Este cálculo temporal combina hasta cuatro superficies y no modifica los originales. Usa **Unir recorrido** para procesar toda la ruta. Estima giro, traslación y profundidad relativa, y dispone de un segundo método para desplazamientos laterales. Si el primer cálculo falla, el escáner busca esquinas en la vista previa a resolución completa. Comprueba las coincidencias en ambos sentidos y contrasta su movimiento con el de los puntos vecinos. Cuando hay un enlace previo, prueba su distancia focal antes de estimar una nueva.

Si un paso corto o un cambio de dirección interrumpe el enlace, el escáner proyecta la profundidad anterior, ajusta la posición de la cámara y vuelve a triangular los puntos. Descarta las proyecciones que no concuerdan con la profundidad observada. Un giro sobre el sitio o dos copias de una misma foto no aportan una tercera posición. Los reintentos pueden tardar más que la captura. Se ejecutan en segundo plano y reutilizan las coincidencias dentro de cada ventana.

Una ruta antigua puede conservar vistas previas de 288 px. Para recalcular una ruta abierta con cortes, espera a que termine el análisis y abre **Nube 3D → Buscar enlaces en tomas anteriores**. Conserva las reparaciones manuales. También puedes importar el ZIP en otro borrador. El ajuste conjunto de **Unir recorrido** puede registrar cámaras que faltaban en las ventanas locales. Una cámara registrada indica una posición estimada y no garantiza cobertura de todas las superficies. El primer ajuste global calcula superficies de hasta 640 px de lado mayor. El segundo cálculo sube a 1280 px y mezcla colores compatibles de tres cámaras. Solo sustituye una superficie si aumenta el número de muestras observadas, conserva la cobertura y mantiene la profundidad compatible con la versión anterior.

#### Guía inteligente de captura

En **Ajustes → Guía de captura y cobertura** elige el recorrido de la ruta. La habitación propone 36 direcciones y alturas. En el perfil de objeto, mantén el sujeto centrado y rodea su cara posterior con fondo estable. Repite el recorrido desde más arriba, apuntando hacia abajo. El perfil de fachada se concentra en el frente y las diagonales contiguas a tres alturas. Las demás direcciones se conservan. Los perfiles orientan el movimiento. La aplicación no recorta automáticamente el sujeto.

| Señal durante el barrido | Qué se ha comprobado | Qué hacer |
| --- | --- | --- |
| Gris | Falta una toma con dirección registrada en esa zona. | Incluye una arista común con el encuadre anterior. |
| Ámbar | Hay una visita. Puede incluir fotos muy parecidas o referencias retiradas de la vista rápida. | Desplázate un paso de lado manteniendo el mismo detalle a la vista. |
| Azul | Se distinguen al menos dos referencias con detalle después de compensar los cambios de exposición. | Captura otra perspectiva mientras se calcula la profundidad. |
| Verde | También hay profundidad en una cámara de referencia del sector, con respaldo multivista. | Revisa cuánto falta realmente en **Modelo 3D → 360°**. |

La flecha propone un movimiento. El borde blanco marca la orientación seleccionada y el amarillo sugiere el sector siguiente. En barrido automático, una vista nítida de una dirección pendiente puede reducir la espera entre fotos. Se conservan los controles de exposición, detalle y saturación de la cola. Tras dos fallos de enlace seguidos aparece **Tramo provisional** y, si está disponible, la última referencia con profundidad. Toca la miniatura para superponerla. El motor continúa guardando y busca una unión en segundo plano. El mensaje «Similar a la vista» indica parecido visual y deja la unión pendiente de comprobación geométrica.

Para recuperar una zona concreta, abre **Modelo 3D → 360°**, selecciona una dirección y pulsa **Añadir tomas aquí**. Si la ruta está cerrada, vuelve a abrirla en **Proyecto**. En un paso intermedio la flecha se transforma a la dirección más próxima de la cámara anterior. Busca la referencia de la miniatura y haz una pasada lateral desde otra posición. Incluye vistas de transición entre el encuadre inicial, la pared y el regreso. La guía mantiene la referencia original mientras inserta fotos en orden. **Terminar refuerzo** devuelve el cursor al final de la ruta. La tarea se guarda por ruta en el navegador cuando hay almacenamiento local. El ZIP de originales guarda las fotos y direcciones, sin la tarea interactiva.

Después de reconstruir, vuelve a **360°**. Si el grupo aún incluye la misma referencia, se abre su dirección. Cuando se dispone del dato inicial y coinciden el tipo de malla, el muestreo y el encuadre, se muestra el porcentaje sin malla antes y después. Una nueva alineación puede variar la posición. Revisa también la superficie observada y las cámaras vecinas antes de interpretar una mejora.

Para fotos de dron o cámara con datos ópticos, la importación contrasta distancia focal, equivalente de 35 mm y zoom si están disponibles. Si la razón entre dos valores supera 1,06, separa las tomas en otra ruta. En vídeo se controla la resolución y la orientación expuesta por el navegador. El cambio de lente dentro de un clip de tamaño constante puede pasar inadvertido si el dispositivo no facilita esos datos.

#### Fusión geométrica por zonas

En **Modelo 3D**, las rutas guardadas con una versión anterior pueden actualizarse con **Recalcular con originales**. Desde la versión 7 el motor trabaja por grupos de cámaras alineadas, cada uno con su propia escala relativa. En la reconstrucción completa contrasta cada superficie con hasta seis vecinas solapadas, o cuatro en dispositivos con poca memoria. Conserva el contorno de los triángulos compatibles, evita duplicarlos en los solapes y reduce las caras interiores casi planas. Para suavizar una posición exige dos apoyos observados, profundidad y orientación compatibles, sin conflictos de visibilidad. Los rellenos y la ayuda neuronal quedan fuera de esa votación.

Antes de fusionar, el motor comprueba una muestra distribuida de hasta 640 vértices por vista. Busca capas que tapan el fondo pese a que tres o más cámaras independientes ven a través de ellas. Exige conflicto en cuatro o más zonas, más del 10 % de muestras contradictorias y menos de la mitad corroboradas por al menos dos cámaras. Es un filtro de consistencia visual. Puede apartar una superficie válida si se movió el objeto o falló la alineación. Se conserva la fotografía y la malla original. Cuando hay fusión, se indican las vistas apartadas y se omiten sus superficies en el entorno, los puntos, el PLY y el mapa enviado a Studio. Los números que aparecen en pantalla empiezan en 1. Los índices internos del informe empiezan en 0.

- Elige **Malla** para inspeccionar las superficies de origen. **Malla fusionada** incluye estimaciones. **Fusión observada** restringe la fusión a triángulos con tres vértices observados. El botón **360°** analiza la capa seleccionada sin fotos de fondo. El GLB conserva las etiquetas de evidencia y referencias a las fotos.
- Abre **Revisar zonas débiles**, selecciona una vista con malla y toca una celda de la cuadrícula de 6 × 4. **Refinar esta zona** necesita un original de mayor resolución y vistas de apoyo. Se conserva el perímetro y solo se añaden muestras respaldadas por las fotos. Se admite un parche por superficie sin refinar. Si falta perspectiva, añade una toma desde otra posición.
- **Refinar en alta calidad** compara las profundidades de cada vista por zonas. Si pierde bordes, muestras o consistencia, intenta conservar la zona anterior con un margen de una celda de profundidad y vuelve a comprobarla. Para ello los rayos de las cuadrículas deben coincidir. Si falla la comprobación, se conserva la superficie anterior. Solo se vuelve a fusionar el grupo afectado por cada cambio.
- **Control de geometría → Guardar comparación JSON** registra los conflictos y las pruebas de refinado disponibles. Las diferencias se refieren al cálculo anterior. Incluyen mediana, percentil 90, máximo y media del 10 % más discrepante, con el número de muestras comunes y nuevas. En el ajuste local las cifras describen la propuesta antes de insertar el parche. En el refinado completo el campo `applied` recoge el segundo control tras proteger zonas.
- **Deshacer último refinado** recupera la última versión guardada en ese navegador, incluso al reabrirla mientras se conserve el historial del modelo. Una nueva operación puede reemplazar ese historial. Los archivos exportados conservan su versión.

Las pruebas de `tests/framework/scan-fusion.test.mjs` incluyen cámaras oblicuas que no participaron en la fusión, una puerta vista desde ambos lados, patas estrechas delante de una pared y una pareja de superficies con escala incorrecta. Son ensayos sintéticos. Para aceptar una medida en campo se necesita fijar la tolerancia de esa captura y contrastar distancias independientes.

#### Materiales difíciles

El motor 8 analiza los materiales al reconstruir la ruta desde los originales. Si abres un cálculo previo, usa **Recalcular con originales** para obtener las comparaciones entre cámaras. La nube rápida del barrido sigue siendo provisional.

1. Abre **Modelo 3D → Revisar materiales**. Si estás en pantalla ampliada, entra en **Opciones**. Elige una vista de la selección de trabajo. El botón **Ver paño** salta entre las zonas sugeridas y dibuja el perímetro en amarillo. Con **Inspeccionar**, toca una zona y comprueba cuántas perspectivas se pudieron contrastar. Alterna con **Solo foto** para ver el contorno real.
2. Usa **Vidrio** o **Espejo** solo si puedes identificar el paño. Pinta su interior y deja el marco libre. Si aparece **Marcar el paño sugerido**, revisa sus límites. Un hueco verdadero también puede presentar cuatro bordes con un fondo más lejano. Revisa las vistas laterales donde se repita la zona. Hay tres grosores, flechas y barra espaciadora para editar con teclado.
3. **Deshacer trazo** revierte una pincelada. **Borrar marca** devuelve la zona al análisis automático. **Aplicar y recalcular** vuelve a resolver la ruta, lo que puede cambiar el registro de las cámaras. Al terminar, compara los puntos y la malla observada. Si el recálculo falla o pierde el registro mínimo de un grupo, se conserva la versión anterior.
4. **Restaurar modelo y marcas anteriores** recupera una revisión local, incluso tras cerrar el proyecto. Cambiar las fotos de trabajo invalida esa copia. Los proyectos bloqueados permiten consultar el resultado. El ZIP de una ruta conserva los originales, las marcas por foto y, en rutas largas con marcas, la selección de cámaras. El historial de deshacer permanece en el navegador. El entrenamiento de Studio utiliza las fotos originales, incluidas las zonas marcadas.

La cuadrícula de 32 × 32 celdas por vista distingue indicios de brillo móvil, color mate, poco contraste, repetición e incertidumbre. El análisis compara hasta cinco posiciones distintas de un mismo grupo, compensa diferencias de exposición y descarta comparaciones ocluidas. La puntuación indica la fuerza del indicio según reglas del motor. Carece de calibración probabilística. **Leyenda y respaldo de cada zona → Guardar informe de materiales** descarga el mapa, las marcas, las vistas de contraste, la variación de luz y los recuentos por malla.

| Zona | Qué ocurre en el cálculo | Cómo reforzar la captura |
| --- | --- | --- |
| Vidrio, espejo o abertura | Un fondo a mayor profundidad rodeado de cuatro bordes puede proponer un paño. Para excluirlo hace falta identificarlo y marcarlo. El recorte deja abierta la región sin datos y conserva los bordes respaldados. | Encuadra los cuatro bordes y realiza una pasada oblicua desde cada lado. Comprueba por separado las barreras de paso. |
| Metal brillante | Si un brillo cambia entre cámaras y la profundidad está respaldada, se limita el brillo de los puntos sin moverlos. La textura fotográfica original se conserva. | Cambia el ángulo, utiliza luz difusa y conserva en cuadro algún rasgo fijo. |
| Pared lisa | El relleno necesita muestras opuestas en ambos ejes con profundidades compatibles. Las estimaciones siguen separadas de los puntos observados. | Incluye esquinas, enchufes y referencias temporales permitidas. Desplázate lateralmente. |
| Patrón repetido | Se evitan referencias ambiguas para el seguimiento y el cierre de recorridos. Una marca permite excluir una capa falsa que permanezca en la malla. | Encuadra el extremo del patrón y un rasgo único. |

Las marcas manuales de vidrio, espejo, brillo, repetición o incertidumbre excluyen las referencias y las muestras afectadas antes de fusionar o refinar la malla. **Mate** y **Marco o borde** conservan evidencia existente. Ninguna marca genera por sí misma profundidad, colisiones o cotas físicas.

Para repetir el control ejecuta `node tooling/qa/scan-materials.mjs` y `node --test tests/framework/scan-materials.test.mjs`. El banco inyecta profundidades falsas o relleno en geometría conocida y separa la evaluación automática de las máscaras de ensayo. Incluye seis materiales, dos iluminaciones y dos series de cuatro cámaras con posiciones y texturas distintas. El margen de 4,1 píxeles corresponde a imágenes sintéticas de 256 × 256. Queda pendiente evaluar en campo la reconstrucción completa con fotografías de control independientes.

#### Gaussianas e híbrido en el escáner

En **Modelo 3D**, abre el selector de representación. Cuando haya cámaras alineadas y triángulos observados puedes elegir estas vistas. Pulsa **Entrar**, elige una parada y cambia de capa para comparar desde la misma cámara.

- **Malla observada** y **Fusión observada** permiten identificar zonas sin geometría. La segunda requiere una fusión disponible.
- **Gaussianas** conserva la textura de la superficie observada y suaviza el detalle con elipses orientadas según cada triángulo. Se usa la fusión observada si está disponible. Se descartan muestras interpoladas, saltos de profundidad y huellas desproporcionadas. La profundidad y la máscara de la malla limitan las elipses a los píxeles visibles de la superficie.
- **Híbrido** incorpora las fotos calibradas durante la visita y reduce el peso de las gaussianas donde el color contradice una foto. En la vista general se retira el fondo fotográfico. Para comprobar qué falta por escanear vuelve a **Fusión observada** o abre la inspección de cobertura.

El efecto se calcula localmente. Las elipses proceden de la orientación y el tamaño de los triángulos. El entrenamiento de una escena 3DGS con Brush sigue siendo un proceso independiente en Studio. El fondo y el suavizado son ayudas de visualización. Se excluyen de la cobertura, la medición, las colisiones y los archivos de geometría. **GLB observado** conserva la malla de referencia. El PLY y la escena de Studio mantienen sus formatos.

La capa usa WebGL 2 y `EXT_color_buffer_float`. Si falta soporte queda la malla observada. Si se pierde el contexto del visor, se intenta mostrar **Puntos** y se puede volver a elegir una capa cuando se recupere. Para conservar un proyecto usa su ZIP.

| Perfil del navegador | Caché de bloques | Máximo visible | Píxeles del visor |
| --- | ---: | ---: | ---: |
| Memoria declarada de hasta 2 GB | 3 MiB | 62 000 | 450 000 |
| Puntero táctil principal o hasta 4 GB | 7 MiB | 140 000 | 800 000 |
| Resto | 16 MiB | 360 000 | 1 350 000 |

Los límites de caché corresponden a los bloques de 22 bytes por elipse y hasta 4096 elipses por bloque. La memoria de las fotos, la malla, los índices, las máscaras de cámara y los destinos de dibujo se contabiliza aparte. El visor prioriza el campo visible y anticipa la siguiente parada. Ajusta el detalle al tamaño proyectado y al percentil 95 de los intervalos de movimiento, en ventanas de 24 cuadros. Prepara las máscaras de profundidad en segundo plano cuando es posible y reutiliza las ya calculadas. Al cambiar de grupo o revisión descarta los recursos de la anterior.

#### Comprobar la cobertura 360° de la malla

Abre **Modelo 3D → 360°**. En una ruta guardada con un motor anterior puedes usar **Recalcular con originales** para obtener las revisitas verificadas y las etiquetas de la fusión. El análisis funciona en el navegador. Al cerrar el panel se detiene el cálculo y se liberan sus copias de la geometría.

1. Selecciona una cámara o el punto intermedio de dos vistas enlazadas. Cada posición tiene su propio frente. El centro del mapa representa esa dirección y los dos bordes se unen detrás. La parte superior mira hacia arriba. Toca el mapa o usa la lista de direcciones.
2. El verde requiere tres vértices con evidencia multivista. El ámbar indica que interviene alguna estimación. Las zonas oscuras quedan sin malla. Una zona oscura también puede corresponder a cielo abierto o al espacio alrededor de un objeto. **Ver en 3D** abre la malla en giro libre, sin fondo fotográfico. Para volver al recorrido vuelve a pulsar **Libre**.
3. **Mayor hueco** busca la posición con más píxeles vacíos para la dirección seleccionada. Si estás en un interior, revisa también detrás de la cámara, arriba, abajo y a ambos lados de las puertas. Para añadir evidencia vuelve a la ruta, conserva referencias visibles y cambia de posición. Repite el análisis después de reconstruir.
4. **Guardar informe de cobertura** descarga un JSON de ese grupo. Incluye posiciones relativas, lente, huellas SHA-256 de las fotos registradas si el navegador lo permite, recuentos por posición y dirección, estadísticas y decisiones de revisita. Guárdalo como dato privado. El mapa de 36 sectores durante el barrido sigue indicando las fotos tomadas por zona.

La revisión 6 analiza 24 rumbos cada 15° con inclinaciones de 0° y ±30°, además del cenit y el nadir. Proyecta la geometría en seis caras de 80 × 80 por posición y muestrea una ventana vertical de 36 × 64 por dirección. Para cada muestra cuenta la cara visible más próxima del lado reconstruido. La suma de observada, estimada y ausente es 2304. Otra superficie al menos un 8 % más lejana queda registrada como superposición, fuera de esa suma. Los porcentajes dependen de la ventana y de la posición. Un giro completo con fotos de fondo puede seguir teniendo huecos geométricos.

**Entorno 3D** usa la fusión para el informe si conserva las etiquetas, y las mallas de las cámaras en caso contrario. Para inspeccionar directamente estas últimas, elige **Malla** antes de pulsar **360°**. La fusión hereda evidencia solo en rayos con un triángulo observado compatible. El GLB lleva el atributo `_OBSERVED` por vértice cuando hay etiquetas. Un vértice con respaldo fotográfico puede seguir teniendo error de profundidad.

El ajuste de revisitas reserva puntos completos y comprueba su proyección desde la otra pasada. Entre componentes independientes exige dos pares corroborados con desplazamiento en ambos extremos. Si el ajuste conjunto pierde cámaras antes vinculadas o empeora el error por encima del margen interno, conserva la solución de referencia. Una revisita aceptada significa que hay un enlace visual, no que la cámara haya vuelto exactamente al origen. Las escalas y las separaciones del informe son relativas.

#### Densidad y comprobación de profundidad

El motor busca coincidencias en varias escalas. Para añadir muestras entre puntos cercanos estima la inclinación local y compara la textura en otras dos cámaras con precisión subpíxel. Cuando una pareja solo cubre el fondo, busca otra que comparta detalles distintos. Los puntos de cámaras anteriores sirven para orientar la búsqueda. No basta con proyectarlos para que vuelvan a contar como observaciones.

Tras alinear un grupo se comprueban las profundidades en hasta seis superficies vecinas. Si una superficie más cercana tapa el punto, se conserva la duda. Si el punto aparece delante de dos superficies bien observadas y ninguna lo respalda, se retira junto con los triángulos que lo usan. La vista **Puntos** y el PLY excluyen los rellenos visuales.

La **cobertura media de malla** indica qué fracción de las cuadrículas reconstruidas tiene triángulos. El porcentaje de **muestras que coinciden** se calcula antes de fusionar la nube y cuenta las que tienen profundidad compatible en al menos otra superficie. Estos indicadores no certifican medidas físicas ni el porcentaje de una habitación capturado. Para comprobar dimensiones usa referencias conocidas y fija una tolerancia por captura.

El visor suaviza los puntos próximos en profundidad cuando dejas de arrastrar. Los archivos PLY conservan los puntos, sin el suavizado de pantalla. La memoria de vídeo disponible puede limitar la resolución que ves en pantalla. El móvil no entrena gaussianas. Un barrido con giro sin traslación, reflejos, personas en movimiento o cambios de lente puede dejar zonas sin reconstruir.

### Elegir la fuente de las fotos

- Para aprovechar la cámara del móvil, en una ruta vacía elige **Foto nativa → Tomar foto nativa**. El [control de captura del navegador](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Attributes/capture) solicita la cámara trasera. Según el equipo se abre la cámara o un selector de archivos. Elige en la cámara la mayor resolución compatible. También puedes tomar las fotos por separado y abrirlas con **Fotos, vídeo o ZIP**. Se admiten JPG y PNG de hasta 64 MP y 48 MiB por foto, con lados de 240 a 16.384 px. Si el dispositivo usa HEIC, cambia a JPG antes de la captura.
- Al volver comprueba las dimensiones reales, los megapíxeles y el peso de la toma. Toca la miniatura y pulsa **Detalle 1:1** para revisar el enfoque. Arrastra para examinar los bordes. Usa **Foto completa** para volver. También está disponible en **Ver foto** dentro del modelo. El detalle muestra un píxel de la imagen decodificada por píxel CSS. El navegador puede reducir la imagen en pantalla cuando falta memoria.
- Para caminar, empieza con **Barrido** y la resolución de vídeo que el dispositivo pueda mantener. Al pausar abre **Ajustes** para comprobar la resolución recibida y la última guardada. Si se pierden detalles o hay demasiados píxeles muy claros u oscuros, espera un momento y ajusta la luz. La detección de nitidez es una ayuda.
- Para conservar la foto de mayor resolución que permita la cámara, activa **Foto del sensor** antes de la primera vista en **Ajustes**. Sirve en **Foto** y **Barrido**. Se solicita un tamaño dentro de los límites de 64 MP y 48 MiB por imagen. La cámara decide qué tamaño entrega. Si la cámara rechaza la combinación de ancho y alto, el escáner prueba cada eje por separado y, como última opción, el tamaño predeterminado. Conserva el primer ajuste que funciona. Estos originales pueden incluir ubicación y otros metadatos. La ruta recuerda el tipo y el tamaño de la primera captura. Cambia de ruta si necesitas otra fuente.
- En el escáner público, para un objeto quieto o una ventana con contraluz, selecciona **Foto** y activa **Ráfaga de detalle** con vídeo HD o Full HD. Mantén el móvil estable hasta terminar. Se toman cuatro fotogramas. Si la cámara permite compensar la exposición, se prueban dos niveles adicionales y se repone el valor anterior. El ajuste exige coincidencia en varias regiones. Solo se usa una textura de doble resolución por eje si hay muestras en las cuatro posiciones de medio píxel. Si las exposiciones difieren se combinan luces y sombras en un JPEG de rango estándar. Un desplazamiento excesivo, muy poca textura o fotogramas iguales pueden dejar solo la foto base.
- **Ver foto** y la copia ZIP conservan la toma base. La textura adicional queda en el borrador del navegador si hay espacio. El recorrido fotográfico, el GLB y las paradas del modelo reconstruido la aprovechan. Los fotogramas auxiliares de la ráfaga se descartan. Una ráfaga desde el mismo lugar cuenta como una sola vista para medir profundidad.

### Conservar los originales y el detalle en la escena

En **Texturas al guardar** elige la calidad para el GLB y las fotos de la escena editable de Studio. Esta elección es independiente de la densidad de puntos y de la resolución de la vista previa.

- **Nativas · Resolución original** conserva las dimensiones de las fotos elegidas. Usa directamente los datos comprimidos cuando es posible. Si hay que aplicar una orientación o convertir un perfil de color, vuelve a codificar la imagen. Las texturas excluyen las etiquetas EXIF y GPS del archivo original.
- **Optimizadas · Menor peso** limita el lado mayor a 1600 px en las paradas de Studio y 2560 px en el GLB. Tras refinar, el límite es de 3840 px en ambos. Esta opción aprovecha las texturas de ráfaga y se preselecciona si hay alguna disponible.
- **Proyecto → Guardar proyecto ZIP** conserva las fotos y vídeos originales de todas las rutas. Pueden incluir ubicación y otros datos privados. Guarda esa copia aunque también descargues la escena.
- **Proyecto → Abrir copia ZIP** crea otro borrador en este navegador. Conserva los nombres de las rutas, la ruta activa, las orientaciones disponibles, la selección de vistas y las máscaras. Puedes cambiar de ruta para cargar sus miniaturas. Si solo grabaste un vídeo, abre **Proyecto**, elígelo y pulsa **Extraer fotos del vídeo**. Esa acción añade fotogramas a la ruta actual. **Guardar vídeo** permite recuperar el archivo original.
- Al restaurar se vuelve a calcular la geometría. El ZIP de originales no incluye las nubes AR, las texturas de ráfaga, el historial de edición ni una validación dimensional. Exporta las nubes y la escena por separado.
- En Studio, para reprocesar el ZIP con más detalle, elige **Original hasta 8K** antes de pulsar **Procesar fotografías**. El límite del perfil es de 8192 px por lado y la calibración puede recortar bordes. Las fotos pequeñas conservan su límite de detalle.

### Planificar, comprobar y repetir una zona

- En el escáner público, pulsa **Planificar fotos o dron** o entra en **Ajustes → Planificar captura y revisar GPS**. Hay tres modos para terreno desde arriba, pared o fachada y objeto. Cambia las dimensiones, distancia, ángulo horizontal de la imagen y resolución. La velocidad y la exposición sirven para estimar la separación y el desenfoque. Una foto recortada necesita el ángulo del recorte. El CSV contiene posiciones relativas de referencia.
- En **Revisar un vuelo con las etiquetas GPS**, selecciona los JPG originales y pulsa **Leer GPS de las fotos**. El cálculo local representa hasta 160 posiciones con norte arriba. Usa solo tomas verticales, a altura similar sobre un terreno aproximadamente plano. Los colores representan la cobertura teórica para esa lente y altura. La cámara puede ver menos por relieve, oclusión o errores de posición.
- Después de **Unir recorrido** o **Reconstruir 3D**, en un grupo ajustado pulsa **Revisar zonas débiles**. La lista ordena las fotos por la distribución de referencias en 24 celdas. Cada referencia requiere al menos tres cámaras del grupo. Selecciona una vista y pulsa **Añadir toma** para insertar una foto cerca del problema. Una superficie sin textura puede tener pocas referencias. Tras las correcciones vuelve a calcular. En modelos antiguos pulsa **Recalcular con originales** para generar esta información.
- En Studio selecciona **Dron · Fotos verticales hacia el suelo** y activa **Escáner 3D** para densificar. Con 33 a 160 JPG puedes activar **Cruzar pasadas por GPS**. Con menos vistas se comparan todos los pares. Los archivos originales que decidas procesar se envían al servidor de Studio y pueden incluir metadatos. Retocar o extraer fotogramas de vídeo puede eliminar las posiciones. Para vídeo vertical elige **Vídeo de dron**. Para fachadas inclinadas utiliza **Fotos** o **Vídeo**. El perfil **Barrido validado** también admite tomas aéreas de perspectiva con GPU.
- Consulta el [ensayo con fotografías de dron y la comparación con equipos comerciales](benchmark-captura.md).

### Capturar con profundidad del dispositivo

Si aparece **3D AR**, el navegador ofrece sesiones de realidad aumentada. Pulsa **Iniciar con profundidad** para comprobar si también permite consultar la profundidad y la posición. Puedes desmarcar la opción de color. Si no hay acceso a los píxeles de cámara, los colores representan distancia. Si la sesión no se puede iniciar, usa **Barrido**.

El escáner proyecta cada lectura en la posición anterior del mismo espacio de seguimiento y combina profundidades cercanas sobre el rayo de la cámara. Si tras doblar una esquina pierde de vista la superficie anterior, comprueba tres lecturas sucesivas de la nueva zona dentro del mismo espacio de seguimiento. Evita mezclar planos en los bordes y adapta la densidad al tiempo de procesamiento y al sensor. Actualiza la nube hasta ocho veces por segundo. La captura AR y la fotográfica mantienen sus propios sistemas de coordenadas. Las celdas son de 14 mm y el límite es de 360 000 puntos por sesión. El tamaño de la celda es un ajuste de almacenamiento, sin garantía de precisión física. Si el dispositivo reinicia el seguimiento, comienza otra nube. Mantén la página abierta y toca **Guardar y salir**. Entra en **AR** para revisar o eliminar las nubes guardadas en el proyecto. Descarga cada PLY por separado o usa **Guardar escena para Studio** para llevar la nube y las posiciones disponibles al editor. El ZIP de fotos no contiene estas nubes.

### De la captura al modelo fotográfico

- Para un interior avanza lateralmente, vuelve desde otra altura y mantén referencias a ambos lados de las puertas. En una fachada conserva las esquinas entre pasadas. Para un objeto rodea el objeto inmóvil desde dos alturas. Comprueba unas pocas vistas antes del recorrido largo.
- En **Crear recorrido desde fotos o vídeo** de Studio elige el ZIP original del escáner. En **Ruta del escáner** puedes seleccionar las fotos de una ruta o uno de sus vídeos para elegir un tramo. Si hay varias rutas con fotos, puedes elegir una o **Unir rutas con solape**. Con más de 640 fotos se proponen 640 repartidas por el recorrido. En una ruta larga también puedes elegir tramos consecutivos de hasta 640 con 12 fotos compartidas. En lotes de 161 a 640 vistas de perspectiva, Studio compara además zonas altas y bajas entre pasadas distantes y verifica los posibles enlaces mediante correspondencias geométricas. El orden de captura importa. La última zona de una ruta debe aparecer al inicio de la siguiente. Studio conserva el bloque alineado más grande e informa de las vistas excluidas.
- El ZIP propone **Lente fija** para ajustar una calibración común con las tomas de un mismo móvil. Desactívala si cambiaste de lente, zoom, resolución u orientación. Las fotos se envían al servidor de Studio solo al pulsar **Procesar fotografías**. Con GPU disponible se propone el modelo fotográfico con gaussianas 3D. La alternativa de CPU produce una nube de puntos y cámaras.
- En **Pocas vistas** elige **Ágil** o **Detalle** para 5 a 24 fotos de perspectiva normal de hasta 1600 px en el lado mayor de trabajo. Un vídeo permite seleccionar fotogramas por nitidez, solape y cambio de posición. Con 10 o más cámaras alineadas se comparan cuatro etapas de entrenamiento en fotos reservadas, hasta 3000 pasos con Ágil o 6000 con Detalle. La calibración inicial utiliza todas las cámaras. Después se elige la duración según la similitud estructural y el error de color, y se hace el ajuste final con todas las fotos. Con menos de 10 cámaras o sin validación se usan 3000 pasos.
- En **Barrido validado** puedes entrenar con 5 a 640 fotos de perspectiva normal, con GPU y hasta 1600 px de lado mayor. Se propone para rutas ZIP de más de 24 fotos y admite fotogramas de vídeo. Con al menos diez cámaras alineadas se reservan vistas para comparar la apariencia durante el entrenamiento, hasta 3000 pasos. El ajuste final vuelve a usar las vistas alineadas. Las imágenes no registradas se conservan en los originales.
- **Barrido · Detalle** sirve para 5 a 640 fotos de cámara o hasta 160 de dron. Conserva hasta 3072 px por lado mayor y admite hasta 600 000 gaussianas. A partir de diez vistas registradas compara 1500, 3000, 4500 y 6000 pasos. Con menos vistas o si la validación falla se usan 3000. Requiere más memoria de GPU. Si la GPU no puede terminar el modelo, Studio conserva la nube. Usa **Barrido validado** para una prueba más rápida.
- Durante la validación, Studio muestra una predicción al completar cada etapa. Al terminar, **Mostrar diferencias** señala dónde la predicción elegida se aleja más de una foto reservada. Revisa solape, reflejos, movimiento e iluminación antes de repetir la zona. El mapa de diferencias describe la apariencia. No mide el error físico ni confirma por sí solo que falten puntos. El cálculo completo puede tardar varios minutos.
- Revisa las posiciones y los huecos desde varios ángulos. Un error de reproyección en píxeles describe el ajuste de las cámaras. Para evaluar distancias reales, fija antes la tolerancia de esa captura y usa referencias de escala y distancias independientes de control.

### Escáner con móvil o cámara externa

Para una primera prueba, abre [Prueba de cámara 3D](http://localhost:8081/editor?escaner=1) en el PC donde se ejecuta Studio. Inicia sesión con permiso de edición y completa el perfil si se solicita. Comprueba que está seleccionado **Escáner 3D** y pulsa **Crear y abrir escáner**. Solo al confirmar se crea el proyecto independiente. La cámara empieza apagada. Cada visita a ese enlace ofrece crear otro proyecto.

Si ya tienes un proyecto abierto, usa **Escenario → Escanear con cámara…**. También puedes acceder desde **Entorno → Fotogrametría · Recorrido 3D → Crear recorrido desde fotos o vídeo → Escanear con cámara**. El nivel necesita la función **Recorrido 360°**. Si Studio muestra un lote anterior, revisa su estado antes de iniciar otro. Para conservar un resultado, pulsa **Usar recorrido en este nivel → Aplicar entorno** y guarda el proyecto. Descarga las mediciones que necesites antes de descartar el lote temporal.

Para probar directamente desde el móvil, consulta [Conectar dispositivos en la misma red](metaverse-devices-and-replication.md#conectar-dispositivos-en-la-misma-red) y añade `/editor?escaner=1` a la dirección HTTPS de Studio. En el PC puedes usar `localhost`. El acceso web a la cámara requiere [permiso y un contexto seguro](https://developer.mozilla.org/es/docs/Web/API/MediaDevices/getUserMedia). Para una cámara USB o capturadora, conéctala primero. Solo aparecen las [entradas de vídeo que el navegador permite enumerar](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/enumerateDevices). También puedes procesar fotos o vídeo de una cámara independiente cargando los archivos en Studio.

1. Para abrir la cámara del dispositivo, elige **Foto nativa → Tomar foto nativa**. Para encuadrar en Studio, pulsa **Activar cámara**. Studio solicita solo vídeo y prefiere la cámara trasera. Elige la cámara y la resolución antes de iniciar el lote. El encabezado indica la resolución recibida, que puede ser inferior a la solicitada. Mantén el mismo objetivo, orientación y zoom.
2. Elige el modo. La **Foto manual** conserva el encuadre de la vista previa en JPEG. En equipos compatibles puedes seleccionar [foto directa del sensor](https://developer.mozilla.org/en-US/docs/Web/API/ImageCapture/takePhoto), tanto en Foto como en Barrido. Puede cambiar la resolución e incluir metadatos. El **Barrido automático** conserva vistas con suficiente luz, detalle y desplazamiento. **Vídeo continuo** graba sin audio hasta 90 segundos con parada al alcanzar aproximadamente 128 MiB. Guarda el vídeo localmente si lo necesitas y selecciona el tramo y el número de vistas al volver al editor.
3. Desplázate lateralmente con un solape aproximado del 70 al 80 %. Haz varias pasadas a distintas alturas para un objeto. Para un interior, recorre el perímetro y cubre ambos lados de las puertas. Vuelve a pasar por el inicio. El indicador de solape sigue parches de textura en la vista previa, así que úsalo como guía. La cámara necesita cambiar de posición para triangular profundidad. Las superficies lisas, transparentes, reflectantes o móviles pueden quedar sin puntos.
4. Pulsa **Usar vistas** o **Usar vídeo**. Usa **Guardar fotos ZIP** antes de aceptar o procesar para conservar una copia local de cada vista del lote. Las fotos quedan en memoria durante la sesión y se liberan al terminar la subida. La cámara de Studio admite hasta 640 vistas y 1020 MiB de fotos. Ocultar la página apaga la cámara. Si el sistema cierra la pestaña, se pierde la sesión local.
5. Al aceptar se activan **Escáner 3D** y **Lente fija**. Con **Foto nativa** o **Foto del sensor**, Studio propone **Original hasta 8K**. Con el resto de modos propone un perfil según el lote y el motor disponible. Puedes revisarlo antes de procesar. También puedes activar el escáner sobre archivos de perspectiva, incluidas fotos aéreas. Los panoramas 360° mantienen su reconstrucción esférica. Completa [Control dimensional](#control-dimensional-por-captura) antes de procesar si buscas validar la escala. Solo al pulsar **Procesar fotografías** se envían a Studio las imágenes seleccionadas o los fotogramas extraídos.

Para fotos con **Escáner 3D** y **Lente fija**, Studio separa la resolución de alineación de la de reconstrucción. Busca coincidencias hasta 3072 px. Si faltan cámaras o referencias estables y el primer intento usó más de 1600 px, vuelve a intentarlo una vez a 1600 px con una base independiente. Mantiene el perfil elegido para corregir la lente y estimar profundidad con los originales. Al terminar muestra el lado mayor de las imágenes calibradas e indica si recuperó la alineación.

El servidor ejecuta la calibración de PyCOLMAP y una búsqueda estereoscópica propia en CPU. Descarta referencias sin tres observaciones o con más de 0,8 píxeles de error. Selecciona parejas auxiliares por coincidencias y separación entre cámaras, considerando también pasadas anteriores en las que se ven los mismos detalles. Para cada nueva posición compara parches de intensidad normalizada a distintas profundidades inversas y refina el máximo a nivel subpíxel. Exige coincidencia en ambas vistas auxiliares y descarta ambigüedades, duplicados próximos y vértices aislados. En recorridos terrestres añade un barrido de planos en hasta 10, 16 o 24 vistas según el perfil, con comprobaciones de textura, paralaje y consistencia entre tres cámaras. Los perfiles alta y original repiten el análisis con cámaras más cercanas para recuperar detalles en primer plano. En la búsqueda local alrededor de las referencias, los perfiles de prueba, estándar, Barrido · Detalle, alta y original presupuestan respectivamente hasta 80.000, 200.000, 325.000, 450.000 y 800.000 candidatos adicionales. La cantidad aceptada depende del material. La profundidad es una estimación fotogramétrica posterior a la captura.

#### Medir y llevar las posiciones al proyecto

En **Ver profundidad y medir en 3D**, elige una cámara y cambia entre profundidad, color y foto con puntos. El color recorre del amarillo próximo al azul lejano. La escala cromática cubre los percentiles 2 a 98 de profundidad visible. El rumbo y la inclinación corresponden al sistema local de la reconstrucción. Pellizca con dos dedos o usa la rueda para ampliar. Arrastra para encuadrar. Un toque selecciona el vértice visible más próximo, incluso si estás viendo una fotografía.

- Marca **A y B** en los extremos del ancho. **C** debe estar en la parte superior de la misma cara. Su distancia perpendicular a la línea AB da la altura. También se informa la longitud BC y el ángulo ABC.
- Cambia de cámara si hace falta para marcar **D** en la cara opuesta. El largo corresponde a la distancia de D al plano ABC. Evita puntos casi alineados. Las marcas mantienen sus coordenadas 3D al cambiar de vista.
- Sin escala física se muestran unidades de reconstrucción. Para estimar metros introduce una distancia real AB en **Escala orientativa**. La conversión solo afecta esta ventana y el informe. La validación de escala del lote requiere la revisión de campo y la tolerancia previa. Incluso con escala validada, las cotas sobre vértices aproximados están sujetas al error de la superficie y de la selección.
- **Puntos CSV** incluye todas las coordenadas XYZ y el color RGB. Añade columnas métricas únicamente con escala de campo validada. La vista previa utiliza hasta 125.000 puntos en pantallas pequeñas y 320.000 en escritorio. **Medición JSON** conserva la cota actual, las marcas, las cámaras, el sistema de unidades y la referencia utilizada. Descárgala antes de empezar una nueva cota o cerrar la ventana. El PLY mantiene la nube completa en unidades originales.
- Pulsa **Usar recorrido en este nivel**, aplica el entorno y guarda el proyecto. Descarga las evidencias antes de descartar el resultado temporal.

### Selección automática en Studio

- Para lotes de más de cinco fotos, **Automático** revisa exposición y nitidez en miniaturas y agrupa encuadres consecutivos casi iguales. Conserva una toma por grupo, en orden. El recuento enviado aparece en el panel. Desactiva **Automático** para enviar el lote completo. La selección de fotos se omite en proyectos ZIP del escáner, fichas de campo, fotos verticales de dron y lotes con ajustes individuales.
- En **Vídeo** y **Vídeo 360°**, deja activado **Elegir vistas nítidas según el desplazamiento y omitir pausas**. Primero se analizan hasta 1280 muestras pequeñas. Después se extraen los instantes elegidos a la resolución del vídeo. Se conservan los extremos útiles y se reparten las demás vistas según el cambio visual. Para repartirlas a intervalos iguales desactiva la casilla. El escáner público también usa la selección automática al importar MP4 o WebM de hasta 90 segundos.
- Para **Fotos 360°** y **Vídeo 360°** usa material equirectangular 2∶1 ya unido. Se comprueba si un giro horizontal reproduce la misma vista incluso al cruzar la costura. El movimiento de personas, reflejos o cambios de luz locales pueden confundirse con desplazamiento. La selección estima cambios de imagen. Solo la reconstrucción posterior permite comprobar qué cámaras se pudieron alinear.

### Crear la ruta

1. Con una cuenta de creador abre **Entorno → Fotogrametría · Recorrido 3D → Crear recorrido desde fotos o vídeo**. Selecciona el origen antes de elegir los archivos. Usa de 5 a 640 fotos de perspectiva de una misma escena. En modo dron o 360° el máximo es de 160. Numéralas en orden de recorrido. En vídeo elige un tramo continuo sin cortes. Deja **Máximo de vistas** en blanco para calcularlo por duración. El valor cero en el final usa toda la duración restante.
2. En el **Laboratorio fotográfico** corrige exposición, contraste, saturación, temperatura y nitidez. Los ajustes se aplican al lote o solo a la foto seleccionada. Mantén pulsada la comparación para comprobar el original. Puedes guardar una copia en Recursos o procesar el lote ajustado. En vídeo los ajustes afectan a los fotogramas extraídos. Para reconstruir solo se envían al servidor los fotogramas elegidos.
3. Usa **Nube de puntos y cámaras** para inspeccionar cobertura en CPU sin entrenar. Obtendrás las referencias trianguladas con su color y, donde haya suficientes coincidencias, muestras de profundidad adicionales. Revisa los huecos antes de dar por terminada la captura. Para una visita visual elige **Modelo fotográfico 3D + nube de puntos**. Se conservan dos PLY diferentes. Si el entrenador de GPU falla, Studio intenta recuperar el resultado de CPU.
4. Empieza con **Prueba**. Con más de 32 imágenes se comparan fotos próximas en la secuencia. De varios grupos aislados se elige el de mayor cobertura. Revisa las vistas sin alinear y el mínimo de puntos compartidos entre cámaras consecutivas. Se señalan pares con menos de 30 puntos en común o menos del 8 % de las observaciones de la vista con menos puntos. Son indicios para repetir un tramo, por ejemplo al cruzar una puerta. Un error de reproyección pequeño mide la concordancia de las imágenes y no garantiza precisión en centímetros.
5. Terminada la carga, puedes cerrar el panel y volver con la misma cuenta mientras el servidor siga activo. Se procesa un lote a la vez y es posible cancelarlo. Por defecto el servidor descarta las fotos de entrada. Si activas el [control dimensional](#control-dimensional-por-captura), también conserva un ZIP privado. Los resultados temporales caducan tras una hora de inactividad. Un PLY descargado por separado contiene el modelo. Guarda el proyecto para conservar también el itinerario y las fichas.
6. Marca la opción para conservar las fotos si quieres ver el detalle original en las paradas y pulsa **Usar recorrido en este nivel**. Comprueba la cuota de Recursos. Abre **Editar nube y recorrido**, revisa las paradas, pulsa **Guardar recorrido 3D**, aplica el entorno y guarda el proyecto. Se eligen hasta 24 cámaras para la ruta inicial y puedes editar hasta 48. Antes de caminar configura el suelo, comprueba las dimensiones con referencias conocidas y añade barreras donde falte cobertura.

Los siguientes límites corresponden al entrenamiento del modelo visual. En panoramas, cada cara para entrenar mide como máximo 2560 px de lado. La imagen esférica original se conserva como referencia por separado si cabe en el presupuesto.

| Perfil | Lado largo máximo | Pasos | Máximo de gaussianas |
| --- | ---: | ---: | ---: |
| Prueba | 1280 px | 1000 | 90 000 |
| Estándar | 2048 px | 10 000 | 400 000 |
| Alta | 4096 px | 30 000 | 800 000 |
| Original hasta 8K | 8192 px | 30 000 | 800 000 |

Los límites son 48 MiB y 64 megapíxeles por archivo, 1,5 GiB por lote y cuatro horas de proceso. El perfil original puede requerir mucha memoria de GPU. Reduce el tamaño de las fotos o usa **Alta** si se interrumpe. Para las referencias corregidas se reservan hasta 256 MiB por lote. Studio muestra el peso y el número de referencias antes de importar.

### Personalizar la visita y probarla

- En una vista 3D abre **Contenido y ambiente → Añadir ficha**. Añade título, texto, imagen, vídeo, una audioguía grabada y un enlace HTTPS. Puedes cargar archivos o reutilizar los de Recursos, previsualizar y quitar cada ficha. Se admiten hasta 12 por vista. La lectura de texto depende de las voces instaladas en el dispositivo.
- En una ficha con imagen puedes dejar la proyección plana o marcar **Imagen panorámica 360°** para explorarla con el ratón, el dedo o en RV. La proporción 2:1 es necesaria. Comprueba que se vea el entorno completo antes de guardar. Una foto normal recortada a ese tamaño se deformará al envolverla en una esfera.
- Elige el ambiente heredado del nivel, silencio, una pista predefinida o un archivo del proyecto. Ajusta volumen, velocidad y repetición. El control de ambiente del visitante es independiente del reproductor de la ficha. Al salir de una parada se detiene su contenido. En RV abre **Fichas** en el panel del recorrido 3D.
- En **Recorrido 360° → Editar puntos y vistas 360°**, coloca las etiquetas sobre el encuadre. Para vídeo se usa un fotograma de referencia. El punto conserva su dirección angular durante el vídeo y no sigue automáticamente un objeto en movimiento. Añade una segunda parada para colocar enlaces entre ambas.
- En **Probar**, arrastra para mirar y usa la palanca táctil para caminar en cualquier dirección. Cerca del centro te moverás despacio. En escritorio usa W, A, S y D. En vuelo, E y Q cambian la altura. En interiores puedes marcar el suelo o usar el plano. Las vistas 360° calibradas enlazan sus fotos con un fundido orientado. En saltos cortos se compensa el cambio de perspectiva con una cuadrícula de 64 × 32 distancias relativas por foto, derivada de las observaciones trianguladas. En zonas ocultas o con escasos puntos todavía pueden verse bordes dobles. La cuadrícula sirve para la transición y carece de precisión topográfica. Al caminar libremente, ver en estéreo o inspeccionar los puntos, se aprecia la calidad de la reconstrucción real.

### Detalle y exportación

En una parada calibrada, **Detalle fotográfico en las paradas** proyecta la fotografía corregida según la lente y la orientación de captura. Gira la vista y comprueba el resultado con y sin detalle. Al trasladar la cámara, activar RV, recortar el modelo o cambiar el eje, el visor usa la geometría 3D. Al reemplazar la posición de una parada se desvincula su fotografía.

En el visor abre **Vista y controles → Exportar imagen · 4K y 8K**. En el editor está en **Ajustes**. Elige un JPEG de perspectiva 16∶9 o un panorama equirectangular 2∶1. La perspectiva se calcula por bloques con la cámara virtual a resolución de salida. El panorama combina seis vistas ordenadas por profundidad y se puede importar después en **Recorrido 360°**. El tamaño de salida no garantiza detalle óptico 8K. Usa 4K si el dispositivo tiene poca memoria, sal de RV antes de exportar y revisa que la captura cubra las seis direcciones.

## Atelier con Gaussian Splatting 3D

Abre [Atelier](https://luisknt07.github.io/webxr-simulator/?recorrido=atelier#demostracion) o usa **Sala principal → Menú → Atelier · Casa con patio**. **Cine** recorre siete vistas desde el comedor hasta el ventanal del patio. Pulsa **Plano** para elegir un destino. En **Vista y controles → Representación** puedes alternar entre la reconstrucción, los puntos continuos y los centros individuales. Es otra vivienda, independiente del [apartamento de Kirkland](https://luisknt07.github.io/webxr-simulator/?recorrido=apartamento#demostracion).

En Studio, abre **Entorno → Fotogrametría · Recorrido 3D** y selecciona **Atelier · Casa con patio · 3DGS** o importa tu SOG o PLY. En **Editar nube y recorrido**, comprueba el eje vertical, el suelo y la escala. Añade vistas desde las zonas bien cubiertas, marca la entrada y prueba todas las conexiones con **Cine**. Guarda el recorrido, aplica el entorno y guarda el proyecto. Para comparar los acabados de la misma captura, usa el color original. Un GLB vinculado tiene prioridad en la representación automática.

El modelo [SA3D_R&D_XP47 de Stephane Agullo](https://github.com/playcanvas/engine/blob/main/examples/assets/splats/apartment.txt) se distribuye bajo [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). El [archivo de PlayCanvas](https://github.com/playcanvas/engine/blob/main/examples/assets/splats/apartment.sog) conserva sus 661 466 gaussianas y pesa 8,38 MB. Se descarga al abrir el recorrido. El nombre Atelier, el plano, la ruta y las cámaras corresponden a esta adaptación. Las distancias son aproximadas.

### Preparar un PLY con herramientas externas

El [SLAM2000 de Foxtech](https://www.foxtechrobotics.com/slam2000-lidar-scanning-gaussian-splatting-3dgs-technology.html) combina LiDAR, cámaras y 3DGS. El [método 3DGS](https://repo-sam.inria.fr/fungraph/3d-gaussian-splatting/) optimiza los parámetros de la escena a partir de varias vistas. Este visor reproduce un modelo procesado. El entrenamiento se hace fuera del navegador.

1. Fotografía cada estancia desde varias posiciones, con solape en puertas, a ambos lados de los muebles y en las esquinas. Mantén la luz y la exposición estables. Guarda algunas fotos sin usar para comprobar después la reconstrucción desde otros ángulos.
2. Si tienes LiDAR, conserva la nube métrica y distancias de control. Verifica la escala y la alineación de la reconstrucción antes de exportar. El archivo visual de gaussianas por sí solo no certifica medidas.
3. En un equipo de procesamiento con [Nerfstudio y COLMAP](https://docs.nerf.studio/quickstart/custom_dataset.html) puedes alinear las imágenes, entrenar [Splatfacto](https://docs.nerf.studio/nerfology/methods/splat.html) y exportar el PLY. Sustituye la ruta de configuración por la generada durante el entrenamiento.

```sh
ns-process-data images --data fotos --output-dir captura
ns-train splatfacto --data captura
ns-export gaussian-splat --load-config ruta/config.yml --output-dir exportacion
```

4. Para publicar, revisa el modelo desde las fotos reservadas y durante el desplazamiento. Corrige puntos flotantes, revisa ventanas y repite la captura en zonas sin cobertura. Para reducir el peso, exporta un SOG con [SplatTransform](https://github.com/playcanvas/splat-transform). Subdivide por plantas cuando exceda el presupuesto del dispositivo.
5. Comprueba que las rutas no atraviesen vidrio ni tabiques. Añade barreras manuales en puertas cerradas o cristal transparente. Las colisiones se estiman a partir de centros cuya opacidad es de al menos 0,32. En suelos con muestras dispersas se cubren huecos cortos entre muestras opuestas. Una transparencia puede dejar pasar al visitante si faltan puntos sólidos.

### Qué acepta el visor 3DGS

- Un archivo [SOG v2](https://developer.playcanvas.com/user-manual/gaussian-splatting/formats/sog-v2/) o [v3](https://developer.playcanvas.com/user-manual/gaussian-splatting/formats/sog/) en ZIP estándar sin comentario, con `meta.json` y mapas WebP sin pérdida VP8L. Se leen entradas almacenadas o Deflate. El límite es de 128 MiB por archivo y al descomprimir, cuatro millones de gaussianas y 4 194 304 píxeles por mapa con un máximo de 4096 por lado. SOG usa Y vertical tras la transformación de coordenadas. Se necesita WebGL 2 y decodificación WebP en el trabajador del navegador.
- PLY de gaussianas sin empaquetar, con `x y z`, `f_dc_0..2`, `opacity` logit, `scale_0..2` logarítmicas y `rot_0..3` en orden wxyz. Se conservan los ejes del PLY. Los PLY convencionales siguen disponibles como puntos. Una malla dañada o una nube RGB no contienen los parámetros de una reconstrucción entrenada.
- El visor proyecta las elipses según la perspectiva de cada ojo, ordena la transparencia en un hilo separado y usa hasta tres bandas de color direccional si existen coeficientes. La paleta cuantizada tiene un presupuesto de 32 MiB. En modelos grandes se reduce el número de bandas. El modelo Atelier contiene color base.
- El límite de carga para 3DGS es de 800 000 gaussianas en móvil y 1 600 000 en escritorio, con 280 000 en modo ligero. Por encima se reduce la muestra y pueden aparecer huecos. Conviene revisar el archivo en el dispositivo final. Para dibujar en calidad automática, se priorizan las huellas más visibles y se adapta el presupuesto al dispositivo y a la resolución. En WebXR ambos ojos conservan el mismo conjunto de gaussianas. Si sus ejes difieren, cada ojo recibe su propio orden de profundidad. Las cámaras paralelas pueden compartirlo. Al perder el seguimiento se restablece la vista común. La importación de SOG y PLY sigue leyendo el archivo completo. La carga por bloques de la previsualización del escáner se aplica a su malla local.

## Recorrer el apartamento por dentro

En la [demo pública](https://luisknt07.github.io/webxr-simulator/#demostracion) abre **Sala principal → Menú → Kirkland · Apartamento**. El apartamento es una captura independiente del edificio del dron y de la iglesia en 360°. Los archivos de esta visita se descargan al abrirla.

- Arrastra para mirar. Usa la palanca táctil o WASD para caminar. **Vista y controles → Representación** permite comparar la superficie fotográfica con la nube individual o suavizada.
- Abre **Plano**. La flecha amarilla marca tu posición y hacia dónde miras. Pulsa un número o una zona clara para ver el trayecto y su longitud aproximada. Confirma con **Ir aquí**. También puedes hacer doble clic o doble toque en el suelo despejado que tienes delante.
- **Recorrer** y **Cine** siguen el suelo entre las seis paradas. Arrastra para interrumpir. Si no hay una ruta libre, revisa la cobertura, los recortes y las barreras. **Orbitar** sirve para inspeccionar la geometría desde fuera de las zonas de paso.
- En RV el mando izquierdo desplaza al visitante por la planta. El derecho gira por pasos. Al cambiar de parada se comprueba la conexión por el suelo y se salta al destino. La cámara sigue los movimientos de la cabeza.

### Preparar una planta en Studio

1. Abre **Entorno → Fotogrametría · Recorrido 3D** y pulsa **Kirkland · Apartamento escaneado** o selecciona tu archivo. Revisa el eje vertical, la escala y el origen común de la nube y su GLB.
2. En **Editar nube y recorrido → Ajustes → Escala, colisiones y acceso**, activa **Recorrido interior a nivel de suelo**. El campo **Cota del suelo** usa la coordenada vertical original de la captura. Si queda vacío, se estima la superficie horizontal más frecuente de la mitad inferior visible. Comprueba la cota mostrada en Ajustes y corrígela si se detecta una mesa u otra planta.
3. Ajusta la altura de los ojos entre 1 y 2 m y la velocidad entre 0,4 y 2 m/s. En modo de órbita, abre **Plano**, selecciona una posición libre y pulsa **Colocar aquí**. Orienta la cámara, guarda la vista y márcala como **Entrada a pie y en RV**.
4. Recorre las habitaciones, añade vistas y prueba el paso por cada puerta. Usa barreras en cristales y huecos de captura. Pulsa **Guardar recorrido 3D**, **Aplicar entorno** y guarda el proyecto.

Cada nivel usa una planta horizontal. Separa los pisos en niveles distintos. El plano se calcula con los puntos cargados, una banda de suelo de ±8,5 cm y una cuadrícula de 10 cm que aumenta para escaneos de más de 64 m de ancho o fondo. Con las colisiones activas se reserva un radio de paso de 20 cm en pantalla y 26 cm en RV, redondeado a la cuadrícula. Un tramo sin puntos de apoyo puede interrumpir el paso. En COPC, espera a que se cargue la zona que quieres recorrer. Esta función no resuelve escaleras ni rampas entre pisos.

La muestra parte del [escaneo de un apartamento en Kirkland de Tosolini Productions](https://sketchfab.com/3d-models/matterport-obj-model-of-luxurious-condo-b7d59f5c84324f3f8e8e6d55e4bc2524) con licencia [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Los 780 000 puntos RGB se muestrearon sobre la malla texturizada. La capa visual incorpora reparaciones geométricas estimadas en el comedor, la campana, la placa, el frutero, las lámparas, la maceta y el marco del ventanal. La nube original sigue disponible para inspección. Los reflejos, las ventanas y algunos muebles conservan imperfecciones del original. La longitud calculada corresponde al itinerario virtual. Para usar el recorrido como referencia dimensional, verifica varias distancias conocidas del inmueble. Consulta las [fuentes y modificaciones](../modules/turismo/assets/clouds/NOTICE.txt).

## Probar el edificio

Abre la [demostración](https://luisknt07.github.io/webxr-simulator/#demostracion), entra en **Sala principal** y elige **Menú → Edificio · Vuelo de dron**. Pulsa **Recorrer** para pasar de la vista aérea al acceso, la fachada lateral, la cubierta y la entrada a pie. El archivo del edificio se descarga al abrir el visor. Con **Cerrar** vuelves a la sala.

- **Orbitar** permite rodear el punto de interés. Arrastra para girar. Acerca con la rueda o separando los dedos y desplázate con el botón derecho o dos dedos. Haz doble clic o doble toque sobre una superficie para enfocar un detalle.
- **Caminar** mantiene el desplazamiento horizontal. **Volar** sigue la mirada y permite cambiar de altura. Usa la palanca táctil o WASD y ajusta la altura con + y − o con E y Q. Mayús acelera en vuelo.
- **Inicio** vuelve al primer encuadre. Usa **Vista y controles** para distinguir alturas, ver los colores de la captura o cambiar el tamaño de los puntos.

## Ver la fachada y entrar en un interior

- En **Edificio 3D**, pulsa **A pie** para ver de cerca la entrada del edificio del dron. **Vista y controles → Representación** permite alternar entre la superficie fotográfica, los puntos continuos y los puntos individuales. Altitud y monocromo muestran los puntos originales. Los recortes se aplican en ambos modos. Las colisiones y el enfoque se calculan sobre la nube.
- Para visitar otra ubicación, cierra el edificio y elige **Menú → Plaza e interior 360°** en la sala. Toca **Entrar** en la escalera de la iglesia. Desde la nave, usa **Salir a la plaza** para volver. Puedes mirar en cualquier dirección y ampliar la imagen desde ambas posiciones.
- Para adaptar esta segunda visita en Studio, abre **Entorno → Recorrido 360°** en un nivel sin paradas. Pulsa **Probar plaza e interior 360°**. Las fotos quedan en Recursos. Edita los enlaces, la orientación de llegada y las fichas. Aplica el entorno y guarda el proyecto.

## Reproducir la toma de cámara

En **Edificio 3D** pulsa **Cine**. La cámara desciende desde el vuelo, se desplaza frente al edificio y termina a la altura de los ojos. Pulsa **Salir de cine**, Esc o arrastra para interrumpir. En RV la cámara sigue al visitante. El botón de cine se oculta si el sistema solicita movimiento reducido.

En modo de vuelo, guarda al menos dos vistas y ordénalas en el editor. **Cine** interpola la posición y el punto de mira entre ellas. Añade vistas intermedias antes de un giro cerrado o una puerta. Revisa el trayecto en el visor. Los saltos y las curvas de cámara permiten inspeccionar zonas fuera de los límites de caminata. Las barreras de caminata no modifican las curvas de vuelo. Con el modo interior activo, Cine calcula la ruta sobre el plano de la planta.

## Entorno, reflejos y exposición

Con la superficie visible, abre **Vista y controles → Entorno y reflejos** en la demo o **Ajustes** en el editor.

- **Solo captura** retira el entorno añadido. Los colores de la foto original incluyen sus propias sombras y reflejos. Pon la exposición en 0 EV para compararlos.
- **Parque** añade una panorámica de referencia y prolonga el suelo en perspectiva. El paisaje y el pavimento fuera de la nube son una ambientación. Se excluyen de la nube, las colisiones y los datos geográficos.
- Para utilizar el entorno del emplazamiento, importa en **Recursos** una imagen 360° equirectangular 2:1 en JPG, PNG o WebP. Elígela en **Fondo 360°** y gira el horizonte hasta que las referencias coincidan. La vista y los reflejos usan el mismo giro. Un panorama mantiene un centro fijo y no registra distancias.
- **Reflejo de los materiales** controla el reflejo de entorno según el ángulo de visión y el acabado del material. En el GLB identifica los materiales con nombres como `Vidrio`, `Glass`, `Cristal`, `Metal`, `Aluminio` o `Acero`. El visor también reconoce factores de metal superiores a 0,6. Se mantienen las fotos de base. Los reflejos ya impresos en las fotos pueden seguir siendo visibles y las personas u objetos ajenos a la panorámica no aparecen en los reflejos.
- **Luz y color · Tiempo real → Exposición** ajusta la luminosidad entre −2 y +2 EV. En Studio pulsa **Guardar recorrido 3D**, **Aplicar entorno** y guarda el proyecto. La demo aplica ajustes temporales.

## Acabado fotográfico para una captura propia

Importa en **Recursos** un GLB 2.0 estático con texturas de color integradas y hasta dos millones de triángulos. Exporta la malla y la nube desde la misma reconstrucción. Deben coincidir el origen, las unidades y los ejes, incluidas las transformaciones del GLB. Comprueba la posición de puertas y esquinas alternando las representaciones.

En **Entorno → Fotogrametría · Recorrido 3D** elige la nube y luego **Superficie fotográfica opcional**. Abre **Editar nube y recorrido** y selecciona el color de la captura. La malla se descarga al solicitar la vista fotográfica. Si falta la malla o no se puede abrir, sigue disponible la nube. Para examinar la densidad real, elige **Puntos individuales**.

Para combinar exterior e interior de una misma propiedad, enlaza la vista de la puerta con una panorámica tomada en su vestíbulo. La malla permite desplazamiento libre en la zona escaneada. En las panorámicas se cambia de posición pasando de una foto a otra. Para documentar con fidelidad las partes sin cobertura hacen falta tomas adicionales.

## Crear una visita en Studio

1. En el [editor local](http://localhost:8081/editor), abre un proyecto, elige el nivel y entra en **Entorno → Fotogrametría · Recorrido 3D**. Habilita la función de recorridos 360° del nivel para que los visitantes tengan acceso.
2. Elige **Edificio · Exterior con dron**, importa tu archivo o selecciónalo entre los recursos del proyecto. Cada nivel admite una nube y su propio recorrido. En **Recursos** puedes previsualizar las capturas antes de asignarlas.
3. Si vas a combinar la vista exterior con interiores, añade las panorámicas en **Recorrido 360°**. Para una vivienda, prepara por ejemplo el vestíbulo, la sala y el patio. Mantén el mismo sentido de avance entre fotos y coloca el siguiente destino sobre la puerta o el camino visible.
4. En **Editar nube y recorrido**, elige primero el eje vertical, normalmente Z en topografía o Y en modelos 3D. Ajusta el color, el tamaño de los puntos y el detalle. Prueba el modo adaptable en el dispositivo de destino.
5. En **Editar geometría** dibuja un volumen, comprueba su altura y usa **Conservar** u **Ocultar zona**. Puedes revisar los grupos de puntos aislados, restaurar una zona y deshacer cambios. Consulta la [guía de edición](#edición-de-geometría-y-limpieza).
6. Encuadra la entrada, pulsa **Guardar vista actual** y asígnale un nombre. Repite el proceso para cada posición, hasta 48. Puedes actualizar, reordenar o quitar vistas. En **Enlazar parada 360°**, elige la foto del vestíbulo para que el visitante pueda entrar desde el acceso. Antes de eliminar una foto enlazada, quita o cambia el vínculo.
7. Pulsa **Guardar recorrido 3D**, **Aplicar entorno** y guarda el proyecto. En **Probar**, abre **Recorrido 3D** y selecciona **Abrir parada 360°** en la vista enlazada. Comprueba los cambios desde una pantalla estrecha y desde escritorio.
8. **Ocultar en la visita** conserva el montaje. **Retirar del nivel** quita su configuración y sus vistas. La captura permanece en Recursos para reutilizarla.

## Preparar la entrada y las colisiones

En **Ajustes → Escala, colisiones y acceso**, elige metros, centímetros, milímetros o pies de acuerdo con la exportación. Una escala errónea cambia la velocidad aparente, la distancia entre los ojos en relación con el edificio y el tamaño del cuerpo que se usa para detectar obstáculos. Para capturas de campo procesadas con control dimensional, el factor verificado se muestra bloqueado. Elegir una unidad manualmente solo define la escala de visualización.

1. Coloca la cámara en una zona despejada, por ejemplo frente a la puerta a la altura de los ojos. Guarda la vista y marca **Entrada a pie y en RV**. Solo una vista puede llevar esa marca. Al entrar desde la primera parada, **Caminar** o **RV** llevarán allí al visitante. Si ya eligió otra parada, conservará su posición.
2. Con **Colisiones al caminar**, la captura detiene los desplazamientos contra los puntos cargados. Para el control en pantalla se usa un radio de 20 cm al caminar y una esfera de 17 cm en vuelo, que permite pasar sobre los muebles. En RV se conserva la cápsula de 26 cm de radio. El gesto de apuntar y avanzar funciona con ratón o pantalla táctil. El movimiento se subdivide para detectar superficies finas y mantener el desplazamiento paralelo a una pared. Los puntos recortados quedan fuera de la prueba. La altura se controla manualmente.
3. Para proteger una ventana de vidrio, un borde o un hueco en la reconstrucción, delimita el obstáculo en **Editar geometría** y pulsa **Crear barrera**. El editor dibuja las barreras en naranja. Puedes revisar cada caja por número, eliminarla y crear otra. Se admiten 32 barreras por nivel. Una barrera sigue activa aunque ocultes los puntos de su zona.
4. Guarda, aplica el entorno y prueba el acceso también en modo **Ligero**. Las áreas sin puntos suficientes pueden dejar paso. Las barreras son la forma de asegurar los límites de la visita en esos lugares. La órbita, los saltos entre vistas y las transiciones de cámara permiten cambiar de encuadre libremente.

## Usar el visor de RV

Activa **Permitir realidad virtual**. Desde una sesión normal en pantalla abre **Recorrido 3D** y pulsa **RV** en un navegador WebXR compatible mediante HTTPS o localhost. La nube inicia su propia sesión inmersiva. Si estabas en la RV de la sala, sal primero de ella.

- Apunta al menú y usa el gatillo o la pinza de la mano. Fuera del menú, la selección avanza y el botón de agarre vuelve a la vista anterior. Con las manos, el dispositivo debe generar el evento de selección WebXR.
- El mando izquierdo desplaza. Inclina el derecho hacia un lado para girar 30° o en vertical para cambiar de altura en vuelo. Para repetir un giro, suelta la palanca hasta el centro. Tras recuperar el seguimiento o cerrar un contenido, devuelve las dos palancas al centro antes de avanzar. Al cambiar de parada se conserva el control de la mirada sin reproducir un vuelo de cámara.
- Sin mandos activos, mira el botón durante 1,4 segundos. El indicador aumenta de tamaño. Aparta la mirada antes de volver a elegir. **Salir RV** recupera la vista de pantalla.
- Las colisiones son límites virtuales. Respeta siempre el espacio físico de uso del visor.

## Visitar en grupo

La demo estática de GitHub Pages permite la visita individual. Para compartir, utiliza el servidor de Studio y activa **Compartir vistas en sala grupal** en la captura. Guarda el proyecto antes de iniciar la sala.

1. En **Probar**, crea una sala grupal e invita a los participantes. Todos deben abrir **Recorrido 3D** en la misma revisión del proyecto y en el mismo nivel.
2. El anfitrión pulsa **Guiar recorrido**. Cada invitado decide si pulsa **Seguir guía**. La barra indica cuántas personas están dentro de la misma captura. Aparecen etiquetas en sus posiciones virtuales cuando están separadas de la cámara.
3. En pantalla se sigue la cámara del guía. En RV se siguen los cambios de parada y cada persona controla la orientación de su cabeza. Selecciona **Explorar por mi cuenta**, cambia de vista o desplázate para dejar el seguimiento. Si el guía deja la visita se cancela el seguimiento.
4. El canal de presencia de la nube comunica la identificación del recurso, la parada, el estado de guía y dos posiciones virtuales normalizadas. No contiene ubicación GPS, coordenadas topográficas originales ni datos de articulaciones. La voz usa el sistema de audio de la sala y sus permisos. Las modificaciones de la captura se guardan en el proyecto y se comparten mediante su revisión. El modo grupal está diseñado para visitas.

## Preparar capturas

- **Empieza con el móvil que ya tienes.** Limpia la lente, usa la cámara principal 1×, mantén la focal, el enfoque y la luz estables, y toma fotos nítidas desde distintas posiciones. Procura que cada detalle aparezca desde al menos tres lugares. Recorre cada estancia en dos sentidos, con pasos cortos y algo de desplazamiento lateral. Vuelve a cubrir las esquinas, los marcos y las puertas desde ambos lados. Evita objetos en movimiento, superficies uniformes, reflejos intensos y sobreexposición. Consulta [las recomendaciones de COLMAP](https://colmap.github.io/tutorial.html) y [las pautas de captura de Apple](https://developer.apple.com/documentation/realitykit/capturing-photographs-for-realitykit-object-capture).
- **Dron.** Prueba primero las fotos de tu equipo actual. Para terreno visto desde arriba, empieza con [75 % de solape frontal y 60 % lateral](https://support.pix4d.com/hc/how-to-verify-that-there-is-enough-overlap-between-images-pix4dcloud). Para fachadas añade una serie oblicua y usa el modo de cámara normal. Si necesitas más detalle en exteriores, el [DJI Air 3S](https://www.dji.com/air-3s/specs) es un ejemplo con cámara principal de una pulgada y 50 MP. No hace falta comprar un dron para un interior.
- **Cámara 360°.** Es útil para cubrir techos, pasillos e interiores con pocas tomas por estación. La [Insta360 X5](https://www.insta360.com/product/insta360-x5) admite vídeo 360° de hasta 8K. Los píxeles se reparten por toda la esfera. Para carteles o acabados pequeños añade una fotografía de detalle a la ficha. En **Recorrido 360°**, el GPS de cada JPG se importa solo si lo activas. Revisa el mapa, sobre todo en interiores. El archivo original puede conservar metadatos aunque la casilla esté desmarcada.
- **Para verificar medidas**, registra al menos tres distancias de ajuste y veinte de control por captura. Fija el error máximo admisible antes de procesar. Si necesitas coordenadas o tolerancias certificadas, usa control topográfico o un levantamiento LiDAR contrastado. La reconstrucción local no ajusta por sí sola una red de control ni calcula el norte geográfico con el GPS del teléfono.
- **Escáner o LiDAR.** Alinea las estaciones en un mismo sistema y exporta LAS, LAZ, COPC o PLY con posición y, si es posible, color. Para formatos propietarios o E57, convierte la nube antes de importarla. Si el modelo tiene varios pisos, conviene asignar una captura por nivel.

## Rendimiento y alcance

[COPC](https://copc.io/) organiza una nube LAZ por bloques y niveles de detalle. Usa la extensión `.copc.laz`. El visor solicita los bloques según el encuadre y el presupuesto de puntos. Para capturas grandes evita aplicar compresión HTTP adicional al archivo y comprueba que el servidor acepte `Range` y responda `206`. Cuando solo se admite descarga completa se necesita más memoria. Para proyectos pequeños también se admiten PLY ASCII y binario en ambos órdenes de bytes, LAS y LAZ convencional.

| Detalle | Móvil o pantalla estrecha | Escritorio |
| --- | ---: | ---: |
| Ligero | 140 000 | 140 000 |
| Adaptable | 280 000 | 800 000 |
| Alto | 520 000 | 1 600 000 |

En los modos Ligero y Adaptable, la resolución de pantalla puede bajar por pasos durante el movimiento cuando los fotogramas tardan en llegar. El visor recupera la resolución de reposo al detenerse. El ajuste deja intactas la resolución del visor XR y las dimensiones de exportación. Una foto que cubre toda la vista permite omitir el dibujo de la nube. La resolución de la imagen final sigue dependiendo de las fotografías y la cobertura de la captura.

Son presupuestos de dibujo. El número cargado cambia con el archivo, la cámara y los recortes. El ajuste de detalle se aplica al abrir. Para LAZ convencional el límite de lectura es de 128 MiB y 30 millones de puntos. El servidor de Studio admite por defecto 256 MiB por recurso. El administrador puede configurar `HELLO_WEBXR_MAX_ASSET_MIB` hasta 2048 MiB. Estos límites de entrada no garantizan la fluidez en todos los equipos.

El visor centra y escala las coordenadas manteniendo las proporciones. No transforma sistemas de referencia ni registra automáticamente fotos contra la nube. Los enlaces de cámara se asignan en el editor. Los recortes y barreras son reversibles. La edición individual de vértices y la medición topográfica certificada quedan fuera del alcance del visor. Las [panorámicas enlazadas](vr-workshop-and-wrist.md#visitas-interiores-y-panoramas-360) mantienen su propio modo de realidad virtual y visitas en grupo.

Con **Puntos continuos** el navegador solapa las muestras y resuelve la profundidad. En equipos con WebGL 2 y soporte de color flotante, al detenerse la cámara se combinan los colores de la capa visible para suavizar el mosaico. Este refinamiento se omite en RV, en detalle ligero, con barreras de edición visibles y a partir de cuatro millones de píxeles de dibujo.

La vista fotográfica limita el lado mayor de cada textura a 8192 píxeles en escritorio, 4096 en móvil o equipos con poca memoria y 2048 con detalle ligero en el visor de nubes. El límite de la GPU puede reducir estos valores. Las panorámicas se cargan al visitar cada parada.

## Ruta de desarrollo del motor 3D

La ruta vigente sigue el [plan de reconstrucción 3D por siete puntos críticos](plan-reconstruccion-3d.md). Consulta el [resumen de las cuatro fases](#cuatro-fases-de-trabajo) para ubicar los siete puntos críticos. Los apartados siguientes conservan las referencias de rendimiento, el avance y los protocolos que ya existen.

**Objetivo del piloto.** Un visitante abre Edificio desde un enlace, sigue al dron, identifica tres anomalías y entrega sus observaciones. En Studio, el instructor puede revisar lo que vio y las decisiones que tomó. Kirkland sirve para probar interiores y colisiones. Atelier sirve para comprobar la calidad de las gaussianas 3D en movimiento.

### Punto de partida

En la revisión `7ddfd5c` del 20 de diciembre de 2026, las medianas de apertura en escritorio fueron **9,2 s en Atelier, 14,7 s en Kirkland y 15,7 s en Edificio**. Se hicieron tres aperturas por modelo en Chrome 159, Windows, Intel UHD, 1440 × 900, caché desactivada y red sin limitar. Las nueve sesiones de escritorio y tres de móvil emulado llegaron a la segunda parada. Queda por medir el rendimiento en dispositivos físicos.

Las metas siguientes son propuestas para el piloto. Marcar una etapa como terminada exige guardar la revisión, el equipo, el resultado y los defectos pendientes. Si se cambia la conexión, la calidad o el equipo, repetir la medición inicial en las mismas condiciones.

<a id="primera-entrega--entrar-antes-y-conservar-el-detalle"></a>

### Optimización inicial del visor

- [x] **1. Medir el arranque.** Ampliar [la prueba de navegador existente](../tooling/qa/web-loading.cjs) con los tres enlaces directos de [la galería](#identificar-y-personalizar-las-tres-visitas). Separar el tiempo de inicio de la sala, la descarga, la preparación del modelo y el primer movimiento. Medir también los bytes solicitados antes de poder interactuar.
- [x] **2. Abrir el modelo elegido.** Revisar [la selección de visita](../apps/public-viewer/main.js) y [el inicio de la sala](../apps/public-viewer/MuseumScene.js). Empezar con Edificio. Cargar los recursos exclusivos del museo cuando el visitante decida entrar en la sala. Reutilizar el visor, el audio y la configuración de permisos. Comprobar que cerrar el recorrido recupera la sala una sola vez y que una URL desconocida conserva el acceso restringido al catálogo público.
- [x] **3. Aumentar el detalle por etapas.** Priorizar la primera vista y los controles. Cargar después el detalle lejano y los medios de otras paradas según el [presupuesto de cada dispositivo](#rendimiento-y-alcance). Cancelar las solicitudes pendientes al salir. Extender el cambio a Kirkland y Atelier cuando Edificio mejore sin degradar su acabado.
- [x] **4. Comparar antes y después.** Hacer cinco aperturas en frío por modelo y versión, alternando las versiones en el mismo equipo y conexión. Contar desde la navegación hasta ver la superficie o las gaussianas, tener los cuatro puntos interactivos y poder volar. Registrar mediana, peor tiempo y fallos. Anotar por separado cuándo se recupera el detalle final.

**Meta propuesta.** Reducir primero un 30 % la mediana de Edificio frente a su referencia medida en las mismas condiciones. El objetivo final es alcanzar 5 s o menos en cada modelo de escritorio. Completar la segunda parada en las 15 pruebas de la versión nueva. Comparar capturas finales desde las mismas cámaras, revisar cristales, bordes de mobiliario y vegetación, y comprobar que el acceso normal a la sala y la bodega se conserva. Si no se alcanza el tiempo, identificar qué tramo domina antes de reducir calidad.

<a id="resultados-de-la-fase-1-en-el-visor-local"></a>

### Resultados iniciales del visor local

El enlace directo abre la captura con su propio visor y la configuración de sonido de la sala. Al cerrar se inicia el museo. Al ir a Inicio durante la carga se cancela la visita. Los enlaces de la bodega y los permisos del catálogo conservan su recorrido habitual.

El lector de puntos y la descarga de la superficie fotográfica trabajan en paralelo. Los bloques COPC listos se procesan en el siguiente fotograma. La fachada reutiliza programas gráficos entre materiales y la geometría original de importación se libera al terminar la conversión. Cuando el navegador lo admite, un lienzo fuera de pantalla prepara las texturas grandes que requieren una reducción pequeña. Se conserva el tamaño de salida y el método alternativo de alta calidad.

| Recorrido | Mediana anterior | Mediana nueva | Reducción | MB pedidos antes → ahora | Detalle final antes → ahora | Peor apertura nueva |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Edificio | 3,93 s | 2,28 s | 42 % | 32,2 → 17,5 | 10,85 s → 4,92 s | 3,21 s |
| Kirkland | 3,29 s | 2,72 s | 17 % | 30,2 → 13,7 | 3,95 s → 2,73 s | 3,00 s |
| Atelier | 2,62 s | 1,30 s | 50 % | 29,7 → 13,2 | 2,63 s → 1,31 s | 1,48 s |

Se alternaron cinco aperturas por modelo y versión en el mismo equipo con Chrome sin interfaz, Windows, Intel UHD, 1440 × 900, escala 1 y caché de red desactivada. Los dos paquetes se sirvieron por HTTPS local con lecturas parciales. El navegador pudo reutilizar programas de GPU. Incluimos la primera ejecución. Las cifras comparan los mismos modelos con el mismo equipo. Para evaluar la red pública hace falta repetir la medición después del despliegue.

La columna de MB suma los tamaños de los recursos y rangos solicitados al servidor hasta la primera vista interactiva, incluido el lector de nubes. El detalle final se registra al completar los bloques visibles, recuperar la resolución y disponer del entorno exterior. Las 15 visitas nuevas llegaron a la segunda parada con el mismo recuento inicial de puntos o gaussianas que la referencia al terminar el refinamiento. Se verificó por separado el doble toque para caminar y volar, silenciar el ambiente y liberar la visita en una pantalla táctil emulada de 390 × 844. Queda pendiente medir dispositivos físicos.

Para probar la compilación actual, ejecutar `npm.cmd run test:web-loading -- --tours`. Para comparar dos versiones, usar `npm.cmd run test:web-loading -- --tours --baseline=<raíz-de-referencia>` con una carpeta que contenga el paquete anterior en `artifacts/public-viewer`. La prueba valida ambos paquetes, guarda los tiempos y las solicitudes en `data/qa-studio/` y conserva capturas de las dos primeras paradas en `data/qa-studio/workspace-production/`.

<a id="fase-2--navegación-y-realidad-virtual"></a>

### Navegación y realidad virtual

- [x] El visor mantiene el modo de movimiento, la guía y la multimedia a mano. El plano del visitante se dibuja al desplegarlo. Cada parada sigue disponible desde su nombre.
- [x] El primer toque indica la distancia y el segundo confirma la misma dirección. Arrastrar, cambiar de dispositivo de entrada o usar la palanca cancela la pareja de toques. Dos pulgares permiten caminar y mirar a la vez.
- [x] La planta distingue suelo, margen transitable y obstáculos. En vuelo se comprueba el espacio de la cámara. Al caminar se comprueba el cuerpo. La malla fotográfica se mantiene separada de los contactos y de las barreras del autor. Al retirar bloques COPC de la GPU, el índice de contactos conserva hasta 100 000 muestras adicionales en bloques cercanos (2,5 m en horizontal). La precisión sigue dependiendo de la cobertura y escala del escaneo.
- [x] El giro en RV conserva la posición del visor respecto al suelo. Se comprueban por separado el desplazamiento físico, la orientación, los mandos y la pérdida de seguimiento.
- [ ] Validar diez minutos en cada dispositivo físico, con Android, iPhone y un visor WebXR. Las pruebas automatizadas de toque y estéreo usan emulación.

#### Registrar una prueba en el dispositivo

1. Abre **Apartamento Kirkland**. Entra en **☰ → Vista y controles → Prueba de navegación** y pulsa **Iniciar registro**. Cierra los ajustes. Si vas a usar un visor, entra en RV tras iniciar el registro.
2. Gira sin avanzar. Pasa por la puerta, rodea la mesa, abre una audioguía, camina mientras suena y ciérrala. Abre y cierra un panorama. Cambia entre caminar y volar. Vuelve a **Inicio** y repite durante diez minutos. En RV comprueba también la pinza, el gatillo, el giro por pasos y la recuperación del seguimiento.
3. Sal de RV sin cerrar el recorrido. En el mismo panel pulsa **Detener y ver resultados** y luego **Descargar resultados**. Anota aparte equipo, navegador, parada y cualquier atasco, giro involuntario o cierre. El registro se queda en memoria hasta iniciar otro o cerrar la visita. El archivo local `navegacion.json` contiene solo métricas agregadas.
4. Compara **Pantalla** y **WebXR** por separado. Se miden los intervalos entre llamadas de animación en primer plano, antes de limitar el paso de física. La mediana y el percentil 95 se redondean a décimas de milisegundo y se agrupan hasta 1000 ms. El máximo conserva las pausas mayores. Un aviso de paso bloqueado indica un obstáculo o una ruta invalidada. Distingue esos avisos de los intervalos de más de 100 ms al revisar la fluidez.

Para comprobar el visor compilado usa `npm.cmd run test:web-loading -- --tours`. Con `--tours --endurance` se repite la ruta del apartamento durante al menos diez minutos en Chrome con pantalla táctil emulada. El informe se guarda en `data/qa-studio/tour-loading-*.json`. La prueba completa `npm.cmd run test:web-loading` incluye mandos, pinza, mirada y pérdida de seguimiento simulados. El criterio de aceptación en los equipos físicos es completar la ruta sin cierres ni desplazamientos al girar la vista.

<a id="referencia-local-de-la-fase-2"></a>

#### Referencia local de navegación

El 20 de diciembre de 2026 se probó la compilación `8fc80b47fe2b` en Chrome para Windows con WebGL y entrada táctil emulada. Se comprobó la disposición de los controles a 320 × 568, 390 × 844 y 844 × 390. Edificio, Kirkland y Atelier completaron el primer tramo sin errores WebGL.

| Recorrido sostenido | Tiempo de registro | Vueltas completas | Mediana / P95 | Intervalos > 100 ms | Máximo | Avisos de paso bloqueado |
| --- | --- | --- | --- | --- | --- | --- |
| Kirkland a 390 × 844 | 610,321 s | 15 | 4 / 4 ms | 26 | 208 ms | 0 |

Cada vuelta recorrió las seis paradas, abrió y cerró el panorama y regresó al comedor. El registro también incluye la comprobación del doble toque al caminar y volar. Los 145 067 intervalos corresponden al reloj de animación del navegador de escritorio. La frecuencia efectiva de presentación y el rendimiento térmico en los dispositivos físicos quedan por medir.

### Medir la cámara y el recorrido

En **Escáner 3D → Ajustes → Prueba de cámara** se puede consultar y descargar `prueba-camara.json` antes de cerrar el escáner. La ficha acumula datos de esa apertura y de sus rutas. Registra la última resolución del vídeo y la frecuencia nominal que declara el navegador. Cuenta las aperturas, denegaciones, desconexiones, pausas en segundo plano, errores y descartes al guardar. Distingue fotos del sensor de fotogramas del flujo en vivo. La duración va desde la selección del fotograma o el inicio de la toma hasta que el proyecto acepta la vista. Incluye compresión, cola y escritura locales. La reconstrucción posterior, los archivos importados y la aplicación externa de cámara quedan fuera de ese tiempo.

El P95 de guardado se redondea a 5 ms y se agrupa hasta 10.000 ms. Se conserva el máximo, incluso para valores superiores. El archivo excluye fotos, ubicación, rutas, etiquetas de cámara e identificadores del dispositivo. Al volver del segundo plano hay que activar la cámara de nuevo. Si se pierde el permiso mientras la cámara se abre, se detienen las pistas que lleguen tarde.

El registro de navegación cuenta intervalos entre llamadas de animación en primer plano. Distingue los dibujos de foto, panorama, puntos, malla y gaussianas de las llamadas sin dibujo. Una pestaña en segundo plano, la pérdida de seguimiento, una exportación y la pérdida de contexto interrumpen el intervalo. El archivo conserva los recuentos por causa. En Studio, durante una visita compartida también registra consultas a la sala, tiempos acumulados y máximos de ida y vuelta, antigüedad estimada del guía, reintentos, interrupciones y rechazos observados entre consultas. Durante un corte la última observación puede quedar pendiente hasta la reconexión.

La pantalla compacta usa como referencia 33,3 ms y el escritorio 16,7 ms. El tamaño de la ventana y la entrada táctil sirven para ajustar el presupuesto. Anota aparte qué equipo se usó. Para WebXR se separan los intervalos según la frecuencia comunicada por la sesión. Los refrescos perdidos se estiman por la duración de cada intervalo. Si falta la frecuencia, el informe deja la estimación en blanco. El recuento de pares de vistas tampoco establece la calidad óptica de un visor.

Al moverse en una escena de gaussianas con detalle adaptable se comprueba si hay tres intervalos lentos consecutivos. La escala de dibujo puede bajar hasta el 62,5 % por eje. Con la cámara quieta se recupera la resolución base. El recurso original, las coordenadas y el número de gaussianas cargadas se conservan. La adaptación se omite en detalle alto, en WebXR y durante la exportación.

| Plataforma | Prueba automatizada en esta entrega | Evidencia de campo por recoger |
| --- | --- | --- |
| PC | Chrome para Windows, WebGL, carga en frío y trayectos | Cámara del equipo o externa y sesión con una persona |
| Android | Gestos y tamaños de pantalla emulados en Chrome de escritorio | Chrome en el teléfono, cámara, batería y temperatura |
| iPhone | Comprobación de diseño a distintas anchuras | Safari, permisos, cámara, memoria y reanudación en iOS |
| WebXR | Dos vistas, mandos, mano y pérdida de seguimiento simulados | Visor, frecuencia física, confort y artefactos por ojo |

Para cada equipo, conserva el código de revisión, navegador y versión, modelo y cámara, modo de dibujo, red, cinco aperturas en frío, diez minutos por modo, memoria disponible si se conoce, batería inicial y final, reinicios y cortes. Repite con red limitada, batería baja, permiso revocado y cambio de aplicación. Separa mediciones reales de la emulación y deja sin dato cualquier condición que falte. La [prueba de sala](autonomous-multiuser.md#recorridos-compartidos-y-recuperación-de-la-sesión) necesita el servidor de Studio.

#### Comparación en el mismo PC, 22 de diciembre de 2026

Chrome para Windows con D3D11, ventana de 1440 × 900 y servidor HTTPS local. Se alternaron las versiones en cinco rondas sin caché para cada lugar, con 30 aperturas en total. Las dos primeras columnas indican la mediana del tiempo hasta poder interactuar. Se midió también la llegada al detalle final de la versión nueva y la mediana del P95 de los intervalos de animación del primer trayecto. La referencia 1aec29a redondeaba estos intervalos a milisegundos enteros. El paquete 8375b5799214 los redondea a décimas.

| Escenario | Apertura anterior | Apertura actual | Detalle final actual | P95 anterior | P95 actual |
| --- | ---: | ---: | ---: | ---: | ---: |
| Edificio | 1889 ms | 1892 ms | 4625 ms | 8 ms | 8,4 ms |
| Apartamento | 2567 ms | 2519 ms | 2530 ms | 4 ms | 4,3 ms |
| Atelier | 1263 ms | 1266 ms | 1282 ms | 29 ms | 16,8 ms |

En Atelier el ancho de renderizado bajó hasta 900 px en movimiento y volvió a 1440 px en las cinco paradas. El ajuste recuperó la resolución base en los 15 trayectos de la nueva versión. En Atelier se obtuvieron 16,7, 16,8, 16,7, 20,8 y 16,8 ms. La mediana aún rebasa en 0,1 ms el objetivo de 16,7 ms de escritorio. La comparación se limita al equipo de prueba. Los tiempos de descarga desde Internet, la cámara y la frecuencia física de la pantalla se deben medir por separado.

En una prueba de duración del apartamento con la compilación intermedia 7552553fa74e se hicieron 15 vueltas en 611,4 segundos de animación activa. Chrome emuló una pantalla táctil de 390 × 844 en este PC. De 145.487 intervalos, 26 superaron 100 ms y el más largo fue de 204,3 ms. Hubo 15 interrupciones por foco y ningún aviso de paso bloqueado.

<a id="fase-3--control-dimensional-por-captura"></a>

### Control dimensional por captura

**Estado al 22 de diciembre de 2026**. El flujo incluye revisiones, comparación de dos levantamientos y control del muestreo de la nube. Se ensayó con datos sintéticos. Pendientes las fotografías y las mediciones físicas de un interior y un exterior. Cada sitio requiere su propia ficha y su propia tolerancia.

#### Preparar el levantamiento

Desde el móvil puedes preparar la ficha sin iniciar sesión en **Escáner 3D → Proyecto → Control dimensional → Preparar ficha de captura**. Guarda el JSON separado del ZIP de fotos. En Studio activa el control dimensional y usa **Abrir ficha de campo JSON**. El registro se fija al iniciar el cálculo en Studio. La vista previa del móvil conserva su escala relativa.

1. Identifica detalles fijos, nítidos y repetibles. Distribúyelos por el espacio, a varias alturas y en direcciones distintas. Incluye puertas, esquinas, cambios de plano y los tramos largos que requieran precisión. Mide en línea recta entre las mismas marcas, sin seguir los contornos. Conserva aparte los originales, la fecha y las notas del instrumento.
2. En Studio abre **Entorno → Fotogrametría · Recorrido 3D → Crear recorrido desde fotos o vídeo**. Activa **Control dimensional y archivo de captura**. Indica el nombre y elige **Interior** o **Exterior**. El valor inicial es **Ensayo**. Usa **Medidas físicas en el lugar** únicamente con referencias medidas allí.
   En campo, registra el código del lugar y del operador, la cámara, la fecha, las condiciones y el instrumento con su resolución de lectura en milímetros. Elige un instrumento capaz de leer el margen declarado y comprueba su calibración de forma independiente. Cambiar de entorno o de tipo de referencia vuelve a dejar en blanco la tolerancia.
3. Decide el error absoluto máximo admisible por distancia en milímetros **antes de procesar**. El campo empieza vacío. Cambiar la tolerancia o las referencias requiere un lote nuevo. Sin ficha puedes crear recorridos visuales.
4. Descarga la plantilla, completa los metros y la zona y vuelve a cargarla, o pega los datos. Usa una línea por segmento, con punto y coma o tabulador, sin separador de miles. Este fragmento muestra el formato.

```csv
uso;desde;hasta;metros;zona
ajuste;A01A;A01B;2,415;Acceso
control;C01A;C01B;4,028;Pasillo
```

La ficha admite hasta 96 distancias. Incluye como mínimo tres de ajuste y veinte diferentes de control. La pareja inversa cuenta como repetición. Los puntos de ajuste deben ser independientes de los de control, incluso si se les cambia el nombre. La ficha y el orden de las imágenes quedan registrados al procesar. Para una segunda campaña con cambios de geometría, toma nuevas referencias.

#### Revisar las marcas y los defectos

- Abre **Marcar puntos y comprobar distancias**. Elige un punto y marca el mismo detalle en tres o más fotos tomadas desde posiciones distintas. La rueda o los botones cambian la ampliación. Arrastra para desplazar la foto. Un clic o toque coloca una marca y otro en la misma foto la corrige. Se admiten hasta 1.600 marcas.
- **Siguiente pendiente** recorre los puntos por completar. Evita las tomas desde un único trípode. Las marcas se triangulan sobre las cámaras calibradas, en imágenes corregidas o panoramas equirectangulares. Se exige un par de rayos con separación útil de al menos 3°, profundidad positiva y desviación máxima de 2,5 píxeles en todas las vistas. En 360° la desviación angular se expresa en píxeles del ecuador para tratar la costura y los polos. Estos umbrales filtran marcas deficientes. La tolerancia dimensional se aplica aparte.
- En **Cobertura y superficies** registra por foto la zona sin cobertura, deformación o reparación estimada y su descripción. Guarda el informe de esa revisión antes de actualizar el registro. Una reparación estimada queda pendiente hasta verificarla físicamente. Si faltan imágenes alineadas o hay enlaces débiles, repite las tomas necesarias. Confirma la inspección al terminar. Cambiar las marcas o los hallazgos obliga a revisarla otra vez.
- La vista de marcado oculta las desviaciones y las longitudes de control hasta guardar la revisión. Muestra el reparto por eje dominante, la altura en el eje Y y el intervalo de longitudes en unidades de reconstrucción. Las marcas pendientes quedan fuera de esos intervalos. La persona que prepara la ficha conoce las referencias. Para una evaluación ciega separa la preparación y el marcado entre operadores.
- **Evaluar y guardar** permite conservar una revisión parcial. El servidor vuelve a calcular los valores con la ficha original y rechaza una edición desactualizada de otra ventana. En **Distancias y desviaciones** aparecen las filas que faltan y los errores por zona. El informe JSON incluye la ficha, huellas SHA-256, marcas, hallazgos, cobertura, resultados y revisión. Las marcas de un informe se pueden reutilizar en el mismo lote activo.

La escala corresponde a la mediana de los cocientes entre metros de ajuste y longitud reconstruida. Los controles quedan fuera del ajuste. El informe usa el signo de **reconstruida menos referencia** para el sesgo, y errores absolutos para la mediana, el percentil 95 y el máximo. Incluye también la raíz del error cuadrático medio. Todas las distancias registradas cuentan, incluso las ausentes o fuera de tolerancia.

Studio solo aplica la escala a una captura de campo completa, dentro de tolerancia en todos los ajustes y controles, con cobertura revisada y sin incidencias abiertas. El estado representa las comprobaciones registradas por el operador. La verificación se limita a las distancias examinadas. Las escenas de ensayo siguen siendo orientativas aunque todas las cifras estén dentro del límite.

#### Repetir y comparar una captura

1. Desde otro recorrido vuelve a fotografiar las mismas marcas. Conserva el código del lugar, los identificadores de punto y su función. Usa fotos nuevas y cambia de operador o de equipo para comprobar la reproducibilidad. Elige la tolerancia de la segunda visita antes del cálculo.
2. Descarga el **Informe JSON** de cada visita. En **Comparar dos capturas**, tanto en Studio como en **Escáner 3D → Proyecto → Control dimensional**, abre los dos archivos. El navegador procesa los datos localmente. Hace falta HTTPS o localhost para verificar los archivos. El comparador admite la versión 2 del informe. Los informes anteriores se conservan para consulta.
3. Se vuelven a calcular las distancias desde las marcas y las cámaras. El comparador identifica cada segmento por sus dos extremos aunque cambien el orden de la tabla y la dirección. Comprueba la coincidencia de lugar y origen, el reparto de puntos y la independencia de las fotos. Rechaza el mismo lote, la misma geometría, archivos de imagen compartidos y revisiones con una huella incoherente.
4. **Diferencia B − A** compara la longitud reconstruida en cada visita. Los cambios de referencia física se indican por separado. Por prudencia se usa el menor de los dos márgenes para esta comparación. Cada ensayo conserva su propia tolerancia. Los controles ausentes y los fallos se mantienen en el recuento. La comparación describe la diferencia de dos observaciones. Hacen falta más repeticiones para caracterizar la variabilidad del sistema.

**Alcance de la verificación.** Las huellas permiten detectar cambios de archivo. La identificación del operador y del equipo sigue siendo declarada. **Muestreo de la nube** muestra cuántas marcas trianguladas tienen al menos un vértice de `points.ply` a una distancia menor o igual al margen elegido. Es un indicador de densidad local. Una muestra cercana puede corresponder a otra superficie. Una distancia entre marcas puede ser precisa en una nube dispersa. Para medir el error de superficie se necesita geometría independiente de referencia.

#### Conservar la evidencia

En **Revisiones del lote** se puede descargar cada versión guardada por el propietario mientras el lote siga activo. Importar las marcas exige coincidencia con el lote, la ficha, las cámaras, la lista ordenada de imágenes y la geometría. Comprueba otra vez las superficies después de restaurar marcas.

Descarga **Evidencia ZIP** e **Informe JSON** antes de descartar el lote, cerrar el servidor o dejarlo inactivo una hora. El ZIP contiene las imágenes enviadas en orden numérico, sus huellas y ficha en `plan.json`, cámaras en `cameras.json`, geometría en `points.ply`, calibración y observaciones en `calibrated/` y las vistas corregidas de perspectiva en `stations/`. Con panoramas se consulta directamente `input/`. La copia de medición admite hasta 2 GiB de vistas corregidas. Protege el ZIP, que puede incluir metadatos de ubicación. Si usas vídeo, WebP o ajustes del laboratorio, el archivo conserva los fotogramas o imágenes convertidas que recibió el servidor.

Usa **Usar recorrido en este nivel**, aplica el entorno y guarda el proyecto. El proyecto y el paquete `.stwin` conservan los pares numéricos, origen, tolerancia y revisión. Al abrirlos se recalculan los indicadores. Las fotos elegidas como paradas se guardan por separado sin metadatos privados. El informe con marcas, notas, ficha de campo y nombres de zonas permanece fuera de la escena. Las nuevas evaluaciones vinculan el modelo a su huella por bloques. Al incorporarlo, empaquetarlo y volver a abrirlo se comprueba el archivo. Si cambian el recorte, las zonas ocultas, el eje, la superficie o el recurso, las medidas pasan a ser orientativas. Cambiar la unidad de una escala verificada requiere otra evaluación. El color y la iluminación conservan el registro. Los paquetes antiguos carecen de la comprobación de bytes.

#### Ensayos reproducibles

Con el motor local instalado mediante `npm.cmd run setup:photos`, ejecuta `npm.cmd run test:capture-survey`. La prueba genera dos lotes temporales, alinea las cámaras por CPU y transforma a píxeles marcas de una geometría conocida de antemano. Los puntos de control proceden de la escena generadora y son independientes de la reconstrucción. La tolerancia de **15 mm** solo pertenece a este ensayo automatizado. El operador elige la de cada captura real.

Para evaluar la repetición, ejecuta `npm.cmd run test:capture-survey -- --repeat --reports`. Cada escena se renderiza con una segunda trayectoria. Los informes de ensayo se guardan en `data/qa-studio/controles-ensayo/`. En el interior se mide la distancia de cada vértice a la superficie más cercana de la sala, incluidas las aristas. Se divide cada una de las seis caras en 8 × 8 celdas. Una celda cuenta si tiene al menos una muestra a 40 mm o menos de la superficie. La prueba exige al menos 346 de las 384 celdas, 48 por cara y un percentil 95 (P95) menor de 40 mm. En el exterior se calcula también la separación vertical de cada vértice al más próximo de los tres planos de referencia, en archivos que terminan en `-planos.json`. Esta comprobación de altura no evalúa la posición horizontal ni la distancia a bordes. El criterio de regresión del P95 de altura es de 40 mm, independiente del margen de 15 mm para las distancias entre marcas.

| Ensayo | Fotos alineadas | Ajustes | Controles | Mediana absoluta | P95 absoluto | Máximo absoluto | Fotos perdidas / enlaces débiles |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Sala 360° | 9/9 | 3 | 20/20 | 0,931 mm | 1,868 mm | 1,910 mm | 0 / 0 |
| Patio aéreo con desniveles | 9/9 | 3 | 20/20 | 0,143 mm | 1,599 mm | 1,640 mm | 0 / 0 |

En las segundas pasadas, los máximos de las 20 distancias fueron 1,041 mm en la sala y 1,411 mm en el patio. La mayor diferencia entre pasadas fue 2,187 mm y 3,040 mm respectivamente.

**Comprobación de la nube completa**. En la sala se midió la separación a las seis superficies conocidas. En el patio solo se midió la separación vertical al plano más próximo. La última columna cuenta las marcas con algún vértice a 15 mm o menos.

| Escena y pasada | Vértices | Mediana | P95 | Máximo | Marcas con muestra cercana |
| --- | ---: | ---: | ---: | ---: | ---: |
| Sala 360° A | 123.038 | 3,599 mm | 22,313 mm | 122,922 mm | 8/46 |
| Sala 360° B | 120.237 | 3,721 mm | 24,865 mm | 194,415 mm | 6/46 |
| Patio A | 82.841 | 6,358 mm | 18,633 mm | 40,873 mm | 38/46 |
| Patio B | 104.292 | 5,971 mm | 16,596 mm | 51,883 mm | 38/46 |

En la sala hubo muestras en 375 y 373 de las 384 celdas. En las dos pasadas se recuperaron las seis direcciones. El contraste entre grupos de cámaras confirmó 99.035 y 97.144 muestras de profundidad. Una celda con una muestra puede tener huecos en el resto de su superficie. Las distancias entre marcas por sí solas no certifican la precisión del modelo completo.

Resultados de una ejecución local. Pueden variar con la alineación y el equipo. Las 414 observaciones de cada lote son automáticas y no incorporan el error de puntería de una persona, el del instrumento ni las condiciones de campo. Las ocho panorámicas sintéticas de Atelier sirven también para comprobar la interfaz y el archivo. Para cerrar la validación conserva los dos informes físicos, el ZIP de cada campaña y los defectos pendientes.

El ensayo aéreo también ejecuta el escáner. En una ejecución de referencia con nueve imágenes de 960 × 720 se obtuvieron 47.112 vértices. La desviación absoluta respecto al plano horizontal conocido más próximo tuvo mediana de 5,81 mm, percentil 95 de 15,74 mm y máximo de 41,35 mm. Esta prueba independiente de superficie emplea el sistema de la primera cámara y la escala de ajuste. Solo mide el componente perpendicular a los planos. Los errores superan en algunos puntos los 15 mm usados para las veinte distancias de control. Se puede repetir esta parte con `node tooling/qa/capture-survey.cjs --scanner`.

<a id="fase-41--edición-de-geometría-y-limpieza"></a>

### Edición de geometría y limpieza

En **Entorno → Fotogrametría · Recorrido 3D → Editar nube y recorrido → Editar geometría** se trabaja sobre una copia temporal de los ajustes. El editor toma una muestra estable al abrir, hasta 90.000 puntos en móvil y 240.000 en escritorio. Los conteos corresponden a esa muestra. En COPC depende de los bloques cargados en ese momento. Para inspeccionar otra zona, vuelve al recorrido, acércate, espera a que se refine y abre de nuevo la herramienta.

1. En **Planta**, arrastra un rectángulo alrededor de una habitación. Cambia a **Frente** o **Perfil** y ajusta las esquinas para delimitar la altura. El eje perpendicular a la vista mantiene su intervalo. Los seis porcentajes corresponden a los ejes originales de la captura. Se pueden introducir a mano. **Todo** selecciona el volumen completo.
2. Gira el conjunto en **Órbita 3D** para comprobar la profundidad. Usa la rueda o dos dedos para acercarte, **Mover vista** para desplazar el encuadre y **Encajar** para recuperar la vista general. **Original** alterna entre la muestra de origen y el resultado de los cambios.
3. **Conservar** sustituye los límites visibles por la selección. **Ocultar zona** excluye el interior del volumen sin cambiar el recorte exterior. **Quitar recorte** recupera los límites originales y conserva las exclusiones. En **Zonas ocultas** puedes revisar y recuperar cualquiera de las ocho cajas de forma independiente. Una selección por sí sola no cambia el proyecto.
4. En **Limpieza de puntos aislados** busca grupos separados. El editor agrupa los puntos visibles en celdas cúbicas, conecta las celdas vecinas por caras, aristas y vértices y descarta las propuestas que incluirían otros puntos de la muestra. Una separación grande une más puntos y suele dar menos propuestas. Si no hay un conjunto principal claro, no sugiere cortes. Las cajas rosas pueden corresponder a objetos auténticos. Toca el número sobre la nube o el grupo en la lista para acercarte. Revísalo desde varios ángulos. Puedes ocultarlas de una en una o como lote y deshacer todo el lote en un paso.
5. La línea azul muestra el recorrido actual de la simulación, si existe. Si el cambio bloquea el paso del robot, se conserva el borrador para deshacerlo. Para modificar el trazado, pulsa **Aplicar y revisar ruta** y corrige la trayectoria en **Simulación 3D** antes de guardar.
6. **Deshacer** y **Rehacer** admiten hasta 50 pasos durante la sesión, también con Ctrl+Z y Ctrl+Mayús+Z. **Cancelar** o Esc descarta los cambios desde que abriste la herramienta. **Aplicar al recorrido** vuelve al visor. Comprueba la visita a pie, el plano y las vistas guardadas. Después pulsa **Guardar recorrido 3D**, **Aplicar entorno** y guarda el proyecto.

Los límites y las exclusiones se guardan en el nivel y viajan en el paquete `.stwin`. Se aplican sobre la nube, las gaussianas, la superficie texturizada, el plano y los contactos. Las barreras manuales son independientes. El detalle fotográfico superpuesto de las paradas se suspende mientras haya recortes o exclusiones. Las dimensiones del volumen son estimaciones. La edición no valida una captura ni cambia las referencias o la tolerancia de la captura.

**Exportar nube filtrada** admite archivos PLY binarios con un único elemento de vértices, como los del escáner. La descarga reutiliza el lector por rangos de la nube. Para archivos de más de 256 MiB, el servidor debe admitir lecturas parciales. Procesa los registros originales por bloques y usa los filtros aplicados en el momento de iniciar la copia. Conserva las coordenadas, los colores y los demás atributos de cada vértice incluido. La copia PLY excluye las barreras, el historial y la ruta. Al reimportarla, sus límites se calculan de nuevo. Para conservar las vistas y editar los cortes más adelante, guarda el gemelo completo. Los recortes del recorrido son reversibles y el paquete conserva el original, por lo que ocultar una zona no elimina información privada del archivo.

<a id="siguientes-entregas"></a>

### Cuatro fases de trabajo

| Fase | Puntos críticos | Resultado que se debe demostrar |
| --- | --- | --- |
| 1 · Captura guiada y cierre de recorridos 360° | 1 y 2 | Recuperar una pared omitida, seguir desde otra posición y cerrar la vuelta sin perder originales ni duplicar puertas. |
| 2 · Fidelidad geométrica y materiales difíciles | 3 y 5 | Conservar aberturas y bordes con la misma escala. Comprobar por separado vidrio, reflejos, metales y superficies uniformes. Identificar las estimaciones. |
| 3 · Gaussian Splatting, navegación y edición | 4 y preparación del 7 | Cargar por niveles de detalle, verificar ambos ojos en RV y abrir de nuevo una práctica con las capas, los medios y los permisos correctos. |
| 4 · Validación física, plataformas y publicación | 6 y 7 | Validar cada lote de campo con su tolerancia, repetir las pruebas en dispositivos reales, ensayar la [visita en grupo](#visitar-en-grupo) en Studio y verificar el [paquete público](public-publication.md). |

Preparar referencias de campo y equipos desde la primera fase. El [plan detallado](plan-reconstruccion-3d.md) reúne las tareas del editor, las salas y el piloto dentro de las fases 3 y 4. Las pruebas de demostración y los controles físicos conservan estados independientes.

### Verificación por entrega

Las pruebas locales de recorridos y arquitectura se pueden repetir desde la raíz del repositorio.

```powershell
node --test --test-concurrency=1 tests/framework/point-cloud.test.mjs tests/framework/panorama-tour.test.mjs tests/framework/photo-jobs.test.mjs tests/framework/capture-survey.test.mjs tests/framework/camera-scanner.test.mjs tests/framework/public-welcome-controls.test.mjs tests/framework/xr-hand-interaction.test.mjs
npm.cmd run audit:architecture
```

Después de modificar el visor, ejecutar `npm.cmd run build:public`, `npm.cmd run pages:verify` y `npm.cmd run test:web-loading`. Registrar las mediciones de carga y las pruebas en hardware por separado. La verificación del paquete comprueba los archivos locales.

## Créditos

El ejemplo procede de [Drone Building Scans de Matthew Guertin](https://github.com/Matt1Up/drone-building-scans-dataset), 2026, con licencia [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Muestreamos la superficie texturizada de [flat-roof.glb](https://huggingface.co/datasets/Matt1up/drone-building-scans/resolve/main/flat-roof/model/flat-roof.glb), filtramos rellenos, recortamos el perímetro y exportamos 720 575 puntos coloreados a COPC. El archivo pesa 7,86 MB. Se mantiene en coordenadas locales.

La versión de superficie del edificio simplifica la geometría a unos 261 000 triángulos, conserva el atlas fotográfico e incorpora tres fotos del mismo vuelo sobre los paños de la entrada. Los cristales, marcos, luminarias, alero y tirador reconstruidos tienen geometría aproximada. Los archivos fuente y las modificaciones constan en [los créditos de la captura](../modules/turismo/assets/clouds/NOTICE.txt).

La visita de la iglesia usa [Afrikaans Church Exterior](https://polyhaven.com/a/afrikaans_church_exterior) y [Afrikaans Church Interior](https://polyhaven.com/a/afrikaans_church_interior) de Poly Haven, fotografiados por Dimitrios Savva y procesados por Jarod Guest bajo [CC0](https://polyhaven.com/license). Partimos de las capturas originales HDR, adaptamos el contraste local sobre luminancia logarítmica y comprimimos las altas luces antes de generar dos WebP de 8192 × 4096 píxeles. La pantalla recibe color de rango estándar.

La ambientación de referencia utiliza [J&E Gray Park de Greg Zaal](https://polyhaven.com/a/je_gray_park), [Sparse Grass de Amal Kumar](https://polyhaven.com/a/sparse_grass) y [Asphalt 02 de Rob Tuytel](https://polyhaven.com/a/asphalt_02), con licencia [CC0 de Poly Haven](https://polyhaven.com/license).

Se integran [copc.js](https://github.com/connormanning/copc.js), [laz-perf](https://github.com/hobuinc/laz-perf) y [exifr](https://github.com/MikeKovarik/exifr). Consulta los [avisos y licencias](../modules/turismo/assets/clouds/NOTICE.txt).
