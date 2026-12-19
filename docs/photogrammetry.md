# De una captura a un recorrido 3D

## Probar el edificio

Abre la [demostración](https://luisknt07.github.io/webxr-simulator/#demostracion), entra en **Sala principal** y elige **Menú → Edificio 3D · Nube de puntos**. Pulsa **Recorrer** para pasar de la vista aérea al acceso, la fachada lateral y la cubierta. El archivo del edificio se descarga al abrir el visor. Con **Cerrar** vuelves a la sala.

- **Orbitar** permite rodear el punto de interés. Arrastra para girar. Acerca con la rueda o separando los dedos y desplázate con el botón derecho o dos dedos. Haz doble clic o doble toque sobre una superficie para enfocar un detalle.
- **Caminar** permite explorar a la altura que elijas. Arrastra para mirar y usa el mando táctil para avanzar, retroceder, moverte lateralmente o ajustar la altura. En teclado usa WASD, E para subir y Q para bajar. Mayús acelera.
- **Inicio** vuelve al primer encuadre. Usa **Vista** para distinguir alturas, ver los colores de la captura o cambiar el tamaño de los puntos.

## Crear una visita en Studio

1. En el [editor local](http://localhost:8081/editor), abre un proyecto, elige el nivel y entra en **Entorno → Fotogrametría · Recorrido 3D**. Habilita la función de recorridos 360° del nivel para que los visitantes tengan acceso.
2. Elige **Probar edificio capturado con dron**, importa tu archivo o selecciónalo entre los recursos del proyecto. Cada nivel admite una nube y su propio recorrido. En **Recursos** puedes previsualizar las capturas antes de asignarlas.
3. Si vas a combinar la vista exterior con interiores, añade las panorámicas en **Recorrido 360°**. Para una vivienda, prepara por ejemplo el vestíbulo, la sala y el patio. Mantén el mismo sentido de avance entre fotos y coloca el siguiente destino sobre la puerta o el camino visible.
4. En **Editar nube y recorrido**, elige primero el eje vertical, normalmente Z en topografía o Y en modelos 3D. Ajusta el color, el tamaño de los puntos y el detalle. Prueba el modo adaptable en el dispositivo de destino.
5. En **Recortar y ocultar zonas** ajusta los mínimos y máximos de X, Y y Z por porcentaje. Deja los límites activos para conservar solo una planta o pulsa **Ocultar este volumen** para excluir el interior de la selección. Puedes excluir ocho zonas, recuperar la última y restablecer los límites. Los ajustes conservan el archivo original.
6. Encuadra la entrada, pulsa **Guardar vista actual** y asígnale un nombre. Repite el proceso para cada posición, hasta 48. Puedes actualizar, reordenar o quitar vistas. En **Enlazar foto 360°**, elige la foto del vestíbulo para que el visitante pueda entrar desde el acceso. Antes de eliminar una foto enlazada, quita o cambia el vínculo.
7. Pulsa **Guardar recorrido 3D**, **Aplicar entorno** y guarda el proyecto. En **Probar**, abre **Recorrido 3D** y selecciona **Abrir foto 360°** en la vista enlazada. Comprueba los cambios desde una pantalla estrecha y desde escritorio.
8. **Ocultar en la visita** conserva el montaje. **Retirar del nivel** quita su configuración y sus vistas. La captura permanece en Recursos para reutilizarla.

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

El visor centra y escala las coordenadas manteniendo las proporciones. No transforma sistemas de referencia ni registra automáticamente fotos contra la nube. Los enlaces de cámara se asignan en el editor. La nube es una representación visual para escritorio y pantallas táctiles, sin colisiones físicas, edición individual de puntos ni garantías de medición topográfica. Las [panorámicas enlazadas](vr-workshop-and-wrist.md#visitas-interiores-y-panoramas-360) mantienen su propio modo de realidad virtual y visitas en grupo. El vuelo en la nube se controla de forma local.

## Créditos

El ejemplo procede de [Drone Building Scans de Matthew Guertin](https://github.com/Matt1Up/drone-building-scans-dataset), 2026, con licencia [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Muestreamos la superficie texturizada de [flat-roof.glb](https://huggingface.co/datasets/Matt1up/drone-building-scans/resolve/main/flat-roof/model/flat-roof.glb), filtramos rellenos, recortamos el perímetro y exportamos 720 575 puntos coloreados a COPC. El archivo pesa 7,86 MB. Se mantiene en coordenadas locales.

Se integran [copc.js](https://github.com/connormanning/copc.js), [laz-perf](https://github.com/hobuinc/laz-perf) y [exifr](https://github.com/MikeKovarik/exifr). Consulta los [avisos y licencias](../modules/turismo/assets/clouds/NOTICE.txt).
