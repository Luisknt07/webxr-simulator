# De una captura a un recorrido 3D

## Reconstrucción local desde fotos en Studio

El servidor privado usa [PyCOLMAP 4.2.1](https://pypi.org/project/pycolmap/4.2.1/) para encontrar correspondencias, estimar cámaras y corregir la lente. [Brush 0.3.0](https://github.com/ArthurBrussee/brush/releases/tag/v0.3.0) entrena las gaussianas en la GPU del servidor. El visor de GitHub Pages reproduce y exporta imágenes de recorridos publicados. La preparación del modelo requiere Studio y su API.

### Preparar la estación de trabajo

En Windows x64 con Node 24, Python 3.13, pip y un controlador de GPU actualizado, ejecuta `npm run setup:photos` una vez en la raíz. El instalador descarga las dependencias en `data/photo-engine`, verifica el SHA-256 del paquete de Brush y deja su licencia junto al ejecutable. Para seleccionar otro intérprete, configura `SMARTTWIN_PYTHON` con su ruta tanto en la instalación como al iniciar el servidor. Usa `npm run build:apps` y `npm run serve:local` al actualizar la aplicación.

Desde otro dispositivo, las fotografías viajan al servidor de Studio donde iniciaste sesión. Con el servidor local de este equipo, el cálculo y los archivos permanecen aquí. El motor es opcional y los recursos privados se excluyen del paquete web público.

### Crear la ruta

1. Con una cuenta de creador abre **Entorno → Fotogrametría · Recorrido 3D → Crear recorrido desde fotografías**. Selecciona de 5 a 160 JPG o PNG de una misma escena. Usa fotos convencionales tomadas desde posiciones diferentes. Las equirectangulares se importan en **Recorrido 360°**.
2. Nombra las fotos en orden de avance. Usa pasos cortos, mantén la cámara nivelada y conserva alrededor del 70–80 % de la vista anterior. Cruza los umbrales mirando hacia los dos espacios. Incluye techo y suelo si quieres panoramas completos. Evita capturar personas, espejos en movimiento, ventanas sobreexpuestas y paredes lisas sin referencias.
3. Prueba primero el perfil rápido. En lotes de más de 32 imágenes se comparan fotos cercanas en la secuencia. Si se reconocen varios grupos aislados se usa el de mayor cobertura. Revisa la cantidad de imágenes alineadas y el error medio de reproyección. Un error bajo indica que las proyecciones encajan con las observaciones. Las zonas sin cobertura pueden seguir mostrando huecos y manchas.
4. Al terminar la transferencia puedes cerrar el panel y volver con la misma cuenta mientras el servidor siga activo. Se procesa un lote a la vez. Puedes cancelarlo o descargar el PLY sin incorporarlo al proyecto. El servidor descarta los originales y conserva temporalmente el PLY y las paradas rectificadas durante una hora. El PLY por sí solo no incluye la ruta.
5. Elige si guardar las fotografías rectificadas y pulsa **Usar recorrido en este nivel**. Comprueba la cuota de Recursos. Abre **Editar nube y recorrido**, revisa las paradas, pulsa **Guardar recorrido 3D**, aplica el entorno y guarda el proyecto. El recorrido usa hasta 24 cámaras de la captura y permite editar hasta 48 vistas. La escala de la reconstrucción es relativa. Contrasta las medidas y configura el suelo y los obstáculos antes de permitir recorridos a pie.

| Perfil | Lado largo máximo | Pasos | Máximo de gaussianas |
| --- | ---: | ---: | ---: |
| Prueba | 1280 px | 1000 | 90 000 |
| Estándar | 2048 px | 10 000 | 400 000 |
| Alta | 4096 px | 30 000 | 800 000 |
| Original hasta 8K | 8192 px | 30 000 | 800 000 |

Los límites son 48 MiB y 64 megapíxeles por archivo, 1,5 GiB por lote y cuatro horas de proceso. El perfil original puede requerir mucha memoria de GPU. Reduce el tamaño de las fotos o usa **Alta** si se interrumpe. Para las referencias corregidas se reservan hasta 256 MiB por lote. Studio muestra el peso y el número de referencias antes de importar.

### Detalle y exportación

En una parada calibrada, **Detalle fotográfico en las paradas** proyecta la fotografía corregida según la lente y la orientación de captura. Gira la vista y comprueba el resultado con y sin detalle. Al trasladar la cámara, activar RV, recortar el modelo o cambiar el eje, el visor usa la geometría 3D. Al reemplazar la posición de una parada se desvincula su fotografía.

En el visor abre **Vista → Exportar imagen · 4K y 8K**. En el editor está en **Ajustes**. Elige un JPEG de perspectiva 16∶9 o un panorama equirectangular 2∶1. La perspectiva se calcula por bloques con la cámara virtual a resolución de salida. El panorama combina seis vistas ordenadas por profundidad y se puede importar después en **Recorrido 360°**. El tamaño de salida no garantiza detalle óptico 8K. Usa 4K si el dispositivo tiene poca memoria, sal de RV antes de exportar y revisa que la captura cubra las seis direcciones.

## Atelier con Gaussian Splatting 3D

Abre [Atelier](https://luisknt07.github.io/webxr-simulator/?recorrido=atelier#demostracion) o usa **Sala principal → Menú → Atelier · Interior 3DGS**. **Cine** recorre siete vistas desde el comedor hasta el ventanal del patio. Pulsa **Plano** para elegir un destino. En **Vista → Representación** puedes alternar entre la reconstrucción, los puntos continuos y los centros individuales. Es otra vivienda, independiente del [apartamento de Kirkland](https://luisknt07.github.io/webxr-simulator/?recorrido=apartamento#demostracion).

En Studio, abre **Entorno → Fotogrametría · Recorrido 3D** y selecciona **Probar Atelier · Interior 3DGS** o importa tu SOG o PLY. En **Editar nube y recorrido**, comprueba el eje vertical, el suelo y la escala. Añade vistas desde las zonas bien cubiertas, marca la entrada y prueba todas las conexiones con **Cine**. Guarda el recorrido, aplica el entorno y guarda el proyecto. Para comparar los acabados de la misma captura, usa el color original. Un GLB vinculado tiene prioridad en la representación automática.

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
- El límite de carga para 3DGS es de 800 000 gaussianas en móvil y 1 600 000 en escritorio, con 280 000 en modo ligero. Por encima se reduce la muestra y pueden aparecer huecos. Conviene revisar el archivo en el dispositivo final. La realidad virtual conserva el campo de ambos ojos y comparte el orden de profundidad de la cabeza.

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

La muestra parte del [escaneo de un apartamento en Kirkland de Tosolini Productions](https://sketchfab.com/3d-models/matterport-obj-model-of-luxurious-condo-b7d59f5c84324f3f8e8e6d55e4bc2524) con licencia [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Los 780 000 puntos RGB se muestrearon sobre la malla texturizada. La capa visual incorpora reparaciones geométricas estimadas en el comedor, la campana, la placa, el frutero, las lámparas, la maceta y el marco del ventanal. La nube original sigue disponible para inspección. Los reflejos, las ventanas y algunos muebles conservan imperfecciones del original. La longitud calculada corresponde al itinerario virtual. Para usar el recorrido como referencia dimensional, verifica varias distancias conocidas del inmueble. Consulta las [fuentes y modificaciones](../modules/turismo/assets/clouds/NOTICE.txt).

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
