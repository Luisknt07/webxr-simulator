# De una captura a un recorrido 3D

## Recorrer el apartamento por dentro

En la [demo pública](https://luisknt07.github.io/webxr-simulator/#demostracion) abre **Sala principal → Menú → Apartamento 3D · Interior**. El apartamento es una captura independiente del edificio del dron y de la iglesia en 360°. Los archivos de esta visita se descargan al abrirla.

- Arrastra para mirar. Usa las flechas táctiles o WASD para caminar. **Vista → Representación** permite comparar la superficie fotográfica con la nube individual o suavizada.
- Abre **Plano**. La flecha amarilla marca tu posición y hacia dónde miras. Pulsa un número o una zona clara para ver el trayecto y su longitud aproximada. Confirma con **Ir aquí**. También puedes hacer doble clic o doble toque en el suelo despejado que tienes delante.
- **Recorrer** y **Cine** siguen el suelo entre las seis paradas. Arrastra para interrumpir. Si no hay una ruta libre, revisa la cobertura, los recortes y las barreras. **Orbitar** sirve para inspeccionar la geometría desde fuera de las zonas de paso.
- En RV el mando izquierdo desplaza al visitante por la planta. El derecho gira por pasos. Al cambiar de parada se comprueba la conexión por el suelo y se salta al destino. La cámara sigue los movimientos de la cabeza.

### Preparar una planta en Studio

1. Abre **Entorno → Fotogrametría · Recorrido 3D** y pulsa **Probar apartamento interior** o selecciona tu archivo. Revisa el eje vertical, la escala y el origen común de la nube y su GLB.
2. En **Editar nube y recorrido → Ajustes → Escala, colisiones y acceso**, activa **Recorrido interior a nivel de suelo**. El campo **Cota del suelo** usa la coordenada vertical original de la captura. Si queda vacío, se estima la superficie horizontal más frecuente de la mitad inferior visible. Comprueba la cota mostrada en Ajustes y corrígela si se detecta una mesa u otra planta.
3. Ajusta la altura de los ojos entre 1 y 2 m y la velocidad entre 0,4 y 2 m/s. En modo de órbita, abre **Plano**, selecciona una posición libre y pulsa **Colocar aquí**. Orienta la cámara, guarda la vista y márcala como **Entrada a pie y en RV**.
4. Recorre las habitaciones, añade vistas y prueba el paso por cada puerta. Usa barreras en cristales y huecos de captura. Pulsa **Guardar recorrido 3D**, **Aplicar entorno** y guarda el proyecto.

Cada nivel usa una planta horizontal. Separa los pisos en niveles distintos. El plano se calcula con los puntos cargados, una banda de suelo de ±8,5 cm y una cuadrícula de 10 cm que aumenta para escaneos de más de 64 m de ancho o fondo. Se reserva espacio para un radio corporal de 26 cm con las colisiones activas. Un tramo sin puntos de apoyo puede interrumpir el paso. En COPC, espera a que se cargue la zona que quieres recorrer. Esta función no resuelve escaleras ni rampas entre pisos.

La muestra parte del [escaneo de un apartamento en Kirkland de Tosolini Productions](https://sketchfab.com/3d-models/matterport-obj-model-of-luxurious-condo-b7d59f5c84324f3f8e8e6d55e4bc2524) con licencia [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Los 780 000 puntos RGB se muestrearon sobre la malla texturizada. Los reflejos, las ventanas y algunos muebles conservan imperfecciones del original. La longitud calculada corresponde al itinerario virtual. Para usar el recorrido como referencia dimensional, verifica varias distancias conocidas del inmueble. Consulta las [fuentes y modificaciones](../modules/turismo/assets/clouds/NOTICE.txt).

## Probar el edificio

Abre la [demostración](https://luisknt07.github.io/webxr-simulator/#demostracion), entra en **Sala principal** y elige **Menú → Edificio 3D · Nube de puntos**. Pulsa **Recorrer** para pasar de la vista aérea al acceso, la fachada lateral, la cubierta y la entrada a pie. El archivo del edificio se descarga al abrir el visor. Con **Cerrar** vuelves a la sala.

- **Orbitar** permite rodear el punto de interés. Arrastra para girar. Acerca con la rueda o separando los dedos y desplázate con el botón derecho o dos dedos. Haz doble clic o doble toque sobre una superficie para enfocar un detalle.
- **Caminar** permite explorar a la altura que elijas. Arrastra para mirar y usa el mando táctil para avanzar, retroceder, moverte lateralmente o ajustar la altura. En teclado usa WASD, E para subir y Q para bajar. Mayús acelera.
- **Inicio** vuelve al primer encuadre. Usa **Vista** para distinguir alturas, ver los colores de la captura o cambiar el tamaño de los puntos.

## Ver la fachada y entrar en un interior

- En **Edificio 3D**, pulsa **A pie** para ver de cerca la entrada del edificio del dron. **Vista → Representación** permite alternar entre la superficie fotográfica, los puntos continuos y los puntos individuales. Altitud y monocromo muestran los puntos originales. Los recortes se aplican en ambos modos. Las colisiones y el enfoque se calculan sobre la nube.
- Pulsa **Otra visita 360°** o elige **Menú → Plaza e interior 360°** en la sala. Es una segunda ubicación. Toca **Entrar** en la escalera de la iglesia. Desde la nave, usa **Salir a la plaza** para volver. Puedes mirar en cualquier dirección y ampliar la imagen desde ambas posiciones.
- Para adaptar esta segunda visita en Studio, abre **Entorno → Recorrido 360°** en un nivel sin paradas. Pulsa **Probar plaza e interior 360°**. Las fotos quedan en Recursos. Edita los enlaces, la orientación de llegada y las fichas. Aplica el entorno y guarda el proyecto.

## Reproducir la toma de cámara

En **Edificio 3D** pulsa **Cine**. La cámara desciende desde el vuelo, se desplaza frente al edificio y termina a la altura de los ojos. Pulsa **Salir de cine**, Esc o arrastra para interrumpir. En RV la cámara sigue al visitante. El botón de cine se oculta si el sistema solicita movimiento reducido.

En modo de vuelo, guarda al menos dos vistas y ordénalas en el editor. **Cine** interpola la posición y el punto de mira entre ellas. Añade vistas intermedias antes de un giro cerrado o una puerta. Revisa el trayecto en el visor. Los saltos y las curvas de cámara permiten inspeccionar zonas fuera de los límites de caminata. Las barreras de caminata no modifican las curvas de vuelo. Con el modo interior activo, Cine calcula la ruta sobre el plano de la planta.

## Entorno, reflejos y exposición

Con la superficie visible, abre **Vista → Entorno, reflejos y exposición** en la demo o **Ajustes** en el editor.

- **Solo captura** retira el entorno añadido. Los colores de la foto original incluyen sus propias sombras y reflejos. Pon la exposición en 0 EV para compararlos.
- **Parque** añade una panorámica de referencia y prolonga el suelo en perspectiva. El paisaje y el pavimento fuera de la nube son una ambientación. Se excluyen de la nube, las colisiones y los datos geográficos.
- Para utilizar el entorno del emplazamiento, importa en **Recursos** una imagen 360° equirectangular 2:1 en JPG, PNG o WebP. Elígela en **Fondo 360°** y gira el horizonte hasta que las referencias coincidan. La vista y los reflejos usan el mismo giro. Un panorama mantiene un centro fijo y no registra distancias.
- **Reflejo de los materiales** controla el reflejo de entorno según el ángulo de visión y el acabado del material. En el GLB identifica los materiales con nombres como `Vidrio`, `Glass`, `Cristal`, `Metal`, `Aluminio` o `Acero`. El visor también reconoce factores de metal superiores a 0,6. Se mantienen las fotos de base. Los reflejos ya impresos en las fotos pueden seguir siendo visibles y las personas u objetos ajenos a la panorámica no aparecen en los reflejos.
- **Exposición** ajusta la luminosidad entre −2 y +2 EV. En Studio pulsa **Guardar recorrido 3D**, **Aplicar entorno** y guarda el proyecto. La demo aplica ajustes temporales.

## Acabado fotográfico para una captura propia

Importa en **Recursos** un GLB 2.0 estático con texturas de color integradas y hasta dos millones de triángulos. Exporta la malla y la nube desde la misma reconstrucción. Deben coincidir el origen, las unidades y los ejes, incluidas las transformaciones del GLB. Comprueba la posición de puertas y esquinas alternando las representaciones.

En **Entorno → Fotogrametría · Recorrido 3D** elige la nube y luego **Superficie fotográfica opcional**. Abre **Editar nube y recorrido** y selecciona el color de la captura. La malla se descarga al solicitar la vista fotográfica. Si falta la malla o no se puede abrir, sigue disponible la nube. Para examinar la densidad real, elige **Puntos individuales**.

Para combinar exterior e interior de una misma propiedad, enlaza la vista de la puerta con una panorámica tomada en su vestíbulo. La malla permite desplazamiento libre en la zona escaneada. En las panorámicas se cambia de posición pasando de una foto a otra. Para documentar con fidelidad las partes sin cobertura hacen falta tomas adicionales.

## Crear una visita en Studio

1. En el [editor local](http://localhost:8081/editor), abre un proyecto, elige el nivel y entra en **Entorno → Fotogrametría · Recorrido 3D**. Habilita la función de recorridos 360° del nivel para que los visitantes tengan acceso.
2. Elige **Probar edificio capturado con dron**, importa tu archivo o selecciónalo entre los recursos del proyecto. Cada nivel admite una nube y su propio recorrido. En **Recursos** puedes previsualizar las capturas antes de asignarlas.
3. Si vas a combinar la vista exterior con interiores, añade las panorámicas en **Recorrido 360°**. Para una vivienda, prepara por ejemplo el vestíbulo, la sala y el patio. Mantén el mismo sentido de avance entre fotos y coloca el siguiente destino sobre la puerta o el camino visible.
4. En **Editar nube y recorrido**, elige primero el eje vertical, normalmente Z en topografía o Y en modelos 3D. Ajusta el color, el tamaño de los puntos y el detalle. Prueba el modo adaptable en el dispositivo de destino.
5. En **Recortar, ocultar y añadir barreras** ajusta los mínimos y máximos de X, Y y Z por porcentaje. Deja los límites activos para conservar solo una planta o pulsa **Ocultar este volumen** para excluir el interior de la selección. Puedes excluir ocho zonas, recuperar la última y restablecer los límites. Los ajustes conservan el archivo original.
6. Encuadra la entrada, pulsa **Guardar vista actual** y asígnale un nombre. Repite el proceso para cada posición, hasta 48. Puedes actualizar, reordenar o quitar vistas. En **Enlazar foto 360°**, elige la foto del vestíbulo para que el visitante pueda entrar desde el acceso. Antes de eliminar una foto enlazada, quita o cambia el vínculo.
7. Pulsa **Guardar recorrido 3D**, **Aplicar entorno** y guarda el proyecto. En **Probar**, abre **Recorrido 3D** y selecciona **Abrir foto 360°** en la vista enlazada. Comprueba los cambios desde una pantalla estrecha y desde escritorio.
8. **Ocultar en la visita** conserva el montaje. **Retirar del nivel** quita su configuración y sus vistas. La captura permanece en Recursos para reutilizarla.

## Preparar la entrada y las colisiones

En **Ajustes → Escala, colisiones y acceso**, elige metros, centímetros, milímetros o pies de acuerdo con la exportación. Una escala errónea cambia la velocidad aparente, la distancia entre los ojos en relación con el edificio y el tamaño del cuerpo que se usa para detectar obstáculos. Si la reconstrucción carece de escala, calíbrala con una distancia conocida antes de exportar.

1. Coloca la cámara en una zona despejada, por ejemplo frente a la puerta a la altura de los ojos. Guarda la vista y marca **Entrada a pie y en RV**. Solo una vista puede llevar esa marca. Al entrar desde la primera parada, **Caminar** o **RV** llevarán allí al visitante. Si ya eligió otra parada, conservará su posición.
2. Con **Colisiones al caminar**, la captura detiene los desplazamientos contra los puntos cargados. Se usa una cápsula vertical con 26 cm de radio y 1,60 m entre los ojos y los pies. El movimiento se subdivide para detectar superficies finas y mantener el desplazamiento paralelo a una pared. Los puntos recortados quedan fuera de la prueba. La altura se controla manualmente.
3. Para proteger una ventana de vidrio, un borde o un hueco en la reconstrucción, delimita la zona con los seis límites de **Recortar, ocultar y añadir barreras**. Pulsa **Crear barrera en este volumen**. El editor restablece los límites y dibuja la barrera en naranja. Puedes revisar cada caja por número, eliminarla y crear una nueva. Hay hasta 32 barreras independientes por nivel. Una barrera sigue activa aunque ocultes los puntos de su zona.
4. Guarda, aplica el entorno y prueba el acceso también en modo **Ligero**. Las áreas sin puntos suficientes pueden dejar paso. Las barreras son la forma de asegurar los límites de la visita en esos lugares. La órbita, los saltos entre vistas y las transiciones de cámara permiten cambiar de encuadre libremente.

## Usar el visor de RV

Activa **Permitir realidad virtual**. Desde una sesión normal en pantalla abre **Recorrido 3D** y pulsa **RV** en un navegador WebXR compatible mediante HTTPS o localhost. La nube inicia su propia sesión inmersiva. Si estabas en la RV de la sala, sal primero de ella.

- Apunta al menú y usa el gatillo o la pinza de la mano. Fuera del menú, la selección avanza y el botón de agarre vuelve a la vista anterior. Con las manos, el dispositivo debe generar el evento de selección WebXR.
- El mando izquierdo desplaza. El derecho gira en pasos de 30° y ajusta la altura. Al cambiar de parada se conserva el control de la mirada sin reproducir un vuelo de cámara.
- Sin mandos activos, mira el botón durante 1,4 segundos. El indicador aumenta de tamaño. Aparta la mirada antes de volver a elegir. **Salir RV** recupera la vista de pantalla.
- Las colisiones son límites virtuales. Respeta siempre el espacio físico de uso del visor.

## Visitar en grupo

La demo estática de GitHub Pages permite la visita individual. Para compartir, utiliza el servidor de Studio y activa **Compartir vistas en sala grupal** en la captura. Guarda el proyecto antes de iniciar la sala.

1. En **Probar**, crea una sala grupal e invita a los participantes. Todos deben abrir **Recorrido 3D** en la misma revisión del proyecto y en el mismo nivel.
2. El anfitrión pulsa **Guiar recorrido**. Cada invitado decide si pulsa **Seguir guía**. La barra indica cuántas personas están dentro de la misma captura. Aparecen etiquetas en sus posiciones virtuales cuando están separadas de la cámara.
3. En pantalla se sigue la cámara del guía. En RV se siguen los cambios de parada y cada persona controla la orientación de su cabeza. Selecciona **Explorar por mi cuenta**, cambia de vista o desplázate para dejar el seguimiento. Si el guía deja la visita se cancela el seguimiento.
4. El canal de presencia de la nube comunica la identificación del recurso, la parada, el estado de guía y dos posiciones virtuales normalizadas. No contiene ubicación GPS, coordenadas topográficas originales ni datos de articulaciones. La voz usa el sistema de audio de la sala y sus permisos. Las modificaciones de la captura se guardan en el proyecto y se comparten mediante su revisión. El modo grupal está diseñado para visitas.

## Preparar capturas

- **Dron o cámara fotográfica.** Fotografía las mismas zonas desde posiciones distintas, incluyendo vistas oblicuas de fachadas y vistas superiores. Revisa cobertura, nitidez, reflejos y huecos antes de crear la ruta. Procesa las imágenes en un programa de fotogrametría. [OpenDroneMap produce nubes y modelos](https://docs.opendronemap.org/outputs/) y ofrece [la opción `--pc-copc`](https://docs.opendronemap.org/arguments/pc-copc/) para generar la nube jerárquica. Importa en Studio el resultado en coordenadas proyectadas o locales con unidades uniformes. Se parte de una reconstrucción ya calculada.
- **Cámara 360°.** Une las lentes con el programa del fabricante y exporta panoramas equirectangulares completos 2:1 en JPG, PNG o WebP. Para la reconstrucción externa, [OpenDroneMap incluye modelos de lente esférica y equirectangular](https://docs.opendronemap.org/arguments/camera-lens/). En Studio, activa **Usar el GPS de cada JPG para ubicar las paradas al importar** si deseas leer las coordenadas EXIF. El editor informa cuántas fotos pudo ubicar. Revisa las restantes en el mapa, sobre todo en interiores. La casilla viene desactivada. El original puede contener metadatos de ubicación incluso si dejas la casilla sin marcar. Si la ubicación es privada, elimina esos datos antes de subirlo.
- **Escáner o LiDAR.** Alinea las estaciones en un mismo sistema y exporta LAS, LAZ, COPC o PLY con posición y, si es posible, color. Para formatos propietarios o E57, convierte la nube antes de importarla. Si el modelo tiene varios pisos, conviene asignar una captura por nivel.

## Rendimiento y alcance

[COPC](https://copc.io/) organiza una nube LAZ por bloques y niveles de detalle. Usa la extensión `.copc.laz`. El visor solicita los bloques según el encuadre y el presupuesto de puntos. Para capturas grandes evita aplicar compresión HTTP adicional al archivo y comprueba que el servidor acepte `Range` y responda `206`. Cuando solo se admite descarga completa se necesita más memoria. Para proyectos pequeños también se admiten PLY ASCII y binario en ambos órdenes de bytes, LAS y LAZ convencional.

| Detalle | Móvil o pantalla estrecha | Escritorio |
| --- | ---: | ---: |
| Ligero | 140 000 | 140 000 |
| Adaptable | 280 000 | 800 000 |
| Alto | 520 000 | 1 600 000 |

Son presupuestos de dibujo. El número cargado cambia con el archivo, la cámara y los recortes. El ajuste de detalle se aplica al abrir. Para LAZ convencional el límite de lectura es de 128 MiB y 30 millones de puntos. El servidor de Studio admite por defecto 256 MiB por recurso. El administrador puede configurar `HELLO_WEBXR_MAX_ASSET_MIB` hasta 2048 MiB. Estos límites de entrada no garantizan la fluidez en todos los equipos.

El visor centra y escala las coordenadas manteniendo las proporciones. No transforma sistemas de referencia ni registra automáticamente fotos contra la nube. Los enlaces de cámara se asignan en el editor. Los recortes y barreras son reversibles. La edición individual de vértices y la medición topográfica certificada quedan fuera del alcance del visor. Las [panorámicas enlazadas](vr-workshop-and-wrist.md#visitas-interiores-y-panoramas-360) mantienen su propio modo de realidad virtual y visitas en grupo.

Con **Puntos continuos** el navegador solapa las muestras y resuelve la profundidad. En equipos con WebGL 2 y soporte de color flotante, al detenerse la cámara se combinan los colores de la capa visible para suavizar el mosaico. Este refinamiento se omite en RV, en detalle ligero, con barreras de edición visibles y a partir de cuatro millones de píxeles de dibujo.

La vista fotográfica limita el lado mayor de cada textura a 8192 píxeles en escritorio, 4096 en móvil o equipos con poca memoria y 2048 con detalle ligero en el visor de nubes. El límite de la GPU puede reducir estos valores. Las panorámicas se cargan al visitar cada parada.

## Créditos

El ejemplo procede de [Drone Building Scans de Matthew Guertin](https://github.com/Matt1Up/drone-building-scans-dataset), 2026, con licencia [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Muestreamos la superficie texturizada de [flat-roof.glb](https://huggingface.co/datasets/Matt1up/drone-building-scans/resolve/main/flat-roof/model/flat-roof.glb), filtramos rellenos, recortamos el perímetro y exportamos 720 575 puntos coloreados a COPC. El archivo pesa 7,86 MB. Se mantiene en coordenadas locales.

La versión de superficie del edificio simplifica la geometría a unos 261 000 triángulos, conserva el atlas fotográfico e incorpora tres fotos del mismo vuelo sobre los paños de la entrada. Los cristales, marcos, luminarias, alero y tirador reconstruidos tienen geometría aproximada. Los archivos fuente y las modificaciones constan en [los créditos de la captura](../modules/turismo/assets/clouds/NOTICE.txt).

La visita de la iglesia usa [Afrikaans Church Exterior](https://polyhaven.com/a/afrikaans_church_exterior) y [Afrikaans Church Interior](https://polyhaven.com/a/afrikaans_church_interior) de Poly Haven, fotografiados por Dimitrios Savva y procesados por Jarod Guest bajo [CC0](https://polyhaven.com/license). Partimos de las capturas originales HDR, adaptamos el contraste local sobre luminancia logarítmica y comprimimos las altas luces antes de generar dos WebP de 8192 × 4096 píxeles. La pantalla recibe color de rango estándar.

La ambientación de referencia utiliza [J&E Gray Park de Greg Zaal](https://polyhaven.com/a/je_gray_park), [Sparse Grass de Amal Kumar](https://polyhaven.com/a/sparse_grass) y [Asphalt 02 de Rob Tuytel](https://polyhaven.com/a/asphalt_02), con licencia [CC0 de Poly Haven](https://polyhaven.com/license).

Se integran [copc.js](https://github.com/connormanning/copc.js), [laz-perf](https://github.com/hobuinc/laz-perf) y [exifr](https://github.com/MikeKovarik/exifr). Consulta los [avisos y licencias](../modules/turismo/assets/clouds/NOTICE.txt).
