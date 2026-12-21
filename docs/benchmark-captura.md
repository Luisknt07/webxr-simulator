# Eficiencia de captura y ensayo de dron

## Qué se midió

Se utilizó el vuelo [Caliterra de Dennis Baldwin, publicado en OpenDroneMap](https://github.com/OpenDroneMap/odm_data_caliterra/tree/bec3dc7296e90aacb3930eb9df8061849fbfe0d0) con [licencia CC0 1.0](https://github.com/OpenDroneMap/odm_data_caliterra/blob/master/license.html). Las 77 imágenes JPG originales de 4000 × 3000 incluyen GPS. Se conservaron el orden y los píxeles. Dos lecturas coincidieron a menos de 10 cm en la proyección horizontal aproximada. Eso no garantiza que las cámaras estuvieran a esa distancia.

En el mismo PC se ejecutó una vez cada variante con PyCOLMAP 4.2.1, cuatro hilos para extracción, emparejamiento y alineación, perfil Prueba, salida de puntos y escáner activo. El tiempo incluye el arranque, la calibración, la corrección de lente y la densificación. Excluye transferencia, visor y entrenamiento de gaussianas. Se midió desde antes de iniciar el proceso hasta su salida. La caché de disco y la carga pueden variar entre ejecuciones.

| Medición | Original 125bc28 | Solo búsqueda con GPS | Final con GPS y estéreo corregido |
| --- | ---: | ---: | ---: |
| Fotos alineadas | 77/77 | 77/77 | 77/77 |
| Tiempo total | 593,9 s | 621,5 s | 382,4 s |
| Tiempo de emparejamiento | 167,6 s | 114,4 s | 93,7 s |
| Error medio de reproyección de la calibración | 0,992 px | 1,019 px | 1,022 px |
| Puntos comunes mínimos entre tomas consecutivas | 176 | 192 | 198 |
| Intentos de profundidad | 60.833 | 58.516 | 149.544 |
| Puntos finales filtrados | 17.332 | 15.770 | 75.884 |

La variante final empleó un 35,6 % menos de tiempo y produjo 4,38 veces la cantidad inicial de puntos. El error de reproyección aumentó 0,030 px. El GPS por sí solo resultó insuficiente. La revisión final ajusta con menor frecuencia el conjunto de cámaras durante el crecimiento, conserva el ajuste global final, busca otras pasadas por referencias visuales compartidas y reproyecta la vecindad de cada píxel según las orientaciones y profundidades de prueba. Aumenta además el presupuesto de muestras. Los umbrales de correlación y descarte de puntos aislados se mantienen.

Tras alinear los centros comunes con una rotación, traslación y escala, la diferencia mediana de posición fue del 0,064 % de la diagonal de la trayectoria original. Una cuadrícula de 100 × 100 sobre la planta, limitada por los percentiles 1 y 99 de cada eje horizontal de la primera nube, pasó de 1.959 a 2.593 celdas con puntos. Esta comparación mide consistencia y distribución en ese rectángulo. El área del proyecto puede ser irregular y hay superficies sin reconstruir. Faltan referencias independientes para medir el error real en centímetros.

## Repetición y límites

Para repetir, coloca los 77 JPG en una carpeta de trabajo vacía bajo `input` con nombres `0000.jpg` a `0076.jpg` en el orden original. Desde esa carpeta usa la ruta absoluta al script de cada versión, en carpetas de trabajo separadas.

```text
python -I -B <ruta-al-script>/align-photos.py 1280 aerial points --scan
python -I -B <ruta-al-script>/align-photos.py 1280 aerial points --scan --aerial-gps
```

La primera línea corresponde al código original. La segunda ejecuta la variante final. En la versión actual omitir el GPS conserva la búsqueda secuencial en lotes grandes y sigue aplicando la corrección estéreo aérea. Los resultados se leen en `cameras.json` y `points.ply`. El ensayo intermedio probó solo el cambio de emparejamiento. En el proyecto, `python -I -B tests/framework/capture-flight.py` comprueba el cruce de pasadas y el giro de 180° con geometría controlada.

El modo aéreo admite hasta 160 tomas por lote y 1,5 GiB en Studio. El escáner web tiene sus propios límites de almacenamiento. No pilota drones ni genera órdenes de vuelo. Los intervalos y distancias se basan en un modelo de cámara de perspectiva con un plano de referencia. Para terreno general [PIX4D recomienda](https://support.pix4d.com/hc/en-us/articles/202557459) un mínimo orientativo de 75 % frontal y 60 % lateral. El ejemplo del planificador propone 80 % y 70 %. Para vegetación o estructuras complejas hay que ajustar el plan. El GPS solo propone pares para comparar. Si hay pocas posiciones fiables o enlaces débiles, se recurre a la secuencia de captura.

## Referencias de mercado

Esta tabla contrasta capacidades documentadas. Los tiempos anteriores comparan versiones de nuestro motor. No se ejecutaron las aplicaciones comerciales sobre Caliterra.

| Referencia | Capacidad documentada | Situación en este proyecto |
| --- | --- | --- |
| [RealityScan Mobile](https://dev.epicgames.com/documentation/en-us/realityscan-mobile/realityscan-camera-view) | Visualización de puntos analizados durante la captura compatible | Vista rápida, ajuste de ruta y revisión por celdas para insertar nuevas fotos |
| [Polycam](https://learn.poly.cam/hc/en-us/articles/30549121659412-How-to-Create-Photogrammetry-and-Gaussian-splats-from-Existing-Images-and-Videos-on-Mobile-and-Web) | Procesamiento en la nube de fotos y vídeo, con lotes mayores según el plan | Planificación y revisión local, más entrenamiento en el servidor propio |
| [PIX4Dcatch](https://support.pix4d.com/hc/en-us/articles/7636967841437) | Previsualización LiDAR y conexión con receptores RTK compatibles | Captura visual y profundidad AR cuando el navegador la ofrece. Falta validar posicionamiento RTK |
| [Matterport Pro3](https://support.matterport.com/s/article/FAQ-Pro3-Camera?language=en_US) | El fabricante indica unos 20 mm de error de profundidad bruta a 10 m en condiciones controladas | Las fotos comunes producen escala relativa. Un error en píxeles no equivale a una tolerancia en milímetros |
| [DJI Matrice 4E](https://enterprise.dji.com/matrice-4-series/specs) | Obturador mecánico en gran angular y fotografía por intervalos desde 0,5 s | Se pueden importar imágenes de perspectiva del vuelo. Este equipo concreto no se probó |

Para afirmar superioridad se necesitarían los mismos originales en cada aplicación, mediciones independientes, tolerancias predefinidas, varias repeticiones y registro del tiempo de campo, memoria máxima y necesidad de repetir tomas. Los equipos con sensores propios requieren ensayos paralelos en el mismo espacio. Conviene incluir interiores lisos, fachadas, objetos pequeños y terreno con vegetación.
