# CEDI compartido: instalación y preparación de prácticas

Las prácticas CEDI-01 a CEDI-05 usan la misma nave de 64 × 60 m, con cubierta y cuatro muelles frontales: dos de recepción y dos de despacho. Los camiones, las aperturas y los puentes de muelle conservan posiciones comunes. La operación sigue un flujo en U; el corredor frontal de cross-docking permite conectar recepción y despacho sin pasar por la reserva.

| Zona | Áreas y equipamiento |
| --- | --- |
| Recepción | Muelles REC-01/REC-02, transportadores de rodillos para pallets, espera y control de ingreso. |
| Calidad y cuarentena | Mesas de inspección, identificación, pesaje, rack de retención y posiciones segregadas en piso. |
| Almacén automático | Dos conjuntos de racks AS/RS con transelevador y transportadores de alimentación. |
| Reserva | Filas de racks con ocupación visible, clasificación ABC y almacenamiento especial con soportes adecuados al producto. |
| Picking | Entrepaños, extracción y reposición, posiciones de piso identificadas por SKU y consolidación de pedidos. |
| Packing | Puestos manuales protegidos, transportadores de cinta, sellado, etiquetado y embalajes de reposición. |
| Paletizado | Célula robotizada, salida de pallets y envoltura; el proceso activo conserva los controles nativos de la práctica. |
| Despacho | Posiciones de preembarque, control de salida y muelles DES-01/DES-02. |
| Servicios exteriores | Taller de mantenimiento con acceso al almacén y al patio; administración lateral de dos plantas, escaleras, baños y vestuario. |

## Preparar un intento

1. En **Prácticas de simulación**, elige modo libre o progresivo y selecciona la operación.
2. El primer paso permite practicar individualmente, crear una sala o abrir una invitación. Los invitados entran al mismo montaje que preparó el anfitrión.
3. Confirma caso, dificultad, equipos y ayudas. Puedes conservar los valores sugeridos en cada paso.
4. Revisa por orden productos, compras, inventario, pedidos y capacidad. El sistema valida las referencias, las cantidades y las posiciones.
5. Consulta el origen, el destino y las misiones en el paso final. Desde allí puedes iniciar el intento. El plano y la órbita 3D de la preparación muestran la instalación completa.

La dificultad modifica la ayuda y la tarea de análisis. La automatización cambia los equipos y responsabilidades indicados en la configuración. Una modalidad que todavía no dispone de un proceso completo evaluable se identifica como montaje de consulta; no concede resultados ni desbloqueos ficticios.

## Operación, inventario y rendimiento

La vista general y el editor conservan la distribución completa. Al iniciar un nivel CEDI, el juego construye los equipos, el stock físico y el contexto de sus zonas operativas. En recepción se sigue el trayecto desde el camión hasta inspección y liberación o cuarentena. En los niveles siguientes se cargan reserva y picking, consolidación, empaque o despacho según el recorrido. La nave conserva sus accesos y el libro mantiene las existencias y pedidos de toda la instalación.

La tableta WMS muestra las existencias físicas actuales por SKU y custodio, el inventario inicial por ubicación, las compras y los pedidos del intento. Al trasladar una carga se actualiza su custodia. Las cajas contenidas en un pallet se contabilizan una sola vez. Las etiquetas Code 39 identifican pallets y cajas. La lectura desde escritorio o mediante el mando XR recupera la referencia, el lote y la información de control. Las lecturas del intento individual se guardan por usuario en la tabla `logistics_practice_scans` de SQLite. El saldo proyectado compara inventario inicial y demanda configurada. El monitor físico muestra el avance de la operación y la pizarra y el monitor web se montan sobre la pared del área activa.

La ampliación no reemplaza proyectos guardados ni mueve sus elementos automáticamente. Se obtiene al preparar un montaje nuevo de las prácticas. Los montajes guardados conservan su geometría, incluidas las superficies estáticas compactadas en Float32; la validación de tamaño, coordenadas y triángulos sigue activa.

### Medición del modo juego

La matriz de diciembre de 2026 construye las diez prácticas en sus tres modos de automatización. Con el agrupamiento nativo de geometría, las 30 configuraciones quedan por debajo de 200.000 triángulos y 400 llamadas de dibujo. El máximo observado fue de 127.822 triángulos y 396 llamadas. Dieciocho configuraciones superaron el objetivo orientativo de 250 llamadas.

| CEDI en modo manual | Triángulos | Llamadas de dibujo |
| --- | ---: | ---: |
| Recepción | 73.256 | 300 |
| Almacenamiento | 87.898 | 282 |
| Preparación de pedidos | 59.754 | 245 |
| Empaque | 100.736 | 228 |
| Despacho | 63.688 | 262 |

La medición corresponde a la geometría de los actores antes del descarte por cámara. La interfaz, las etiquetas de la tableta durante el juego, la resolución del visor y el coste por fotograma requieren mediciones en el dispositivo. Para reproducir la matriz y la comparación con la vista general, ejecuta `node --test tests/framework/configurable-practice-budgets.test.mjs tests/framework/practice-operation-scope.test.mjs`.

## Recepción e inspección: tres puestos conectados

La recepción tiene tres entradas de rodillos para pallets, cada una terminada en una transferencia nativa a 90°. Las tres transferencias conectan con un colector longitudinal y una salida común a clasificación. Las superficies comparten la cota de apoyo de 1 m; los ocho enlaces comprueban posición y orientación de sus puertos. Las cintas no atraviesan los puestos de trabajo.

Entre las entradas se distribuyen los puestos QC-01 (conteo y estado), QC-02 (muestreo y medición) y QC-03 (identidad y registro). Cada puesto incluye mesa, estantería, útiles apoyados, iluminación de tarea representada, alfombra y cerramiento de protección frente al colector. Un paso posterior permite circular sin pisar los transportadores. Las entradas, el sentido de salida y la zona E04 de inspección del lote están señalizados.

En el montaje completo de CEDI-01, la línea tiene nueve transportadores. El intento de descarga utiliza el montacargas, el puesto E04 y los destinos segregados. La línea auxiliar y sus tres puestos QC se reservan para el montaje completo. El montacargas sale de E04 por el corredor frontal antes de girar al pasillo este.

El tablero de recepción consulta el libro de la práctica: carga pendiente de descargar, inspecciones, registros, entregas y retenciones, con seis filas de pallets, SKU y ubicación física. Preparar el muelle no se cuenta como descarga. En los demás niveles muestra los datos de la operación seleccionada. Su pantalla se actualiza como máximo dos veces por segundo, omite lecturas fuera de vista y libera sus recursos al cerrar la práctica.

La distribución es una adaptación genérica de las vistas aportadas por el usuario, no una reproducción dimensional certificada de una instalación real. Para verla, prepara un nuevo intento CEDI-01 desde **Prácticas**. Los proyectos previamente guardados no se sustituyen.

Los archivos específicos son `CediReceivingLayout.cjs`, `runtime/CediReceivingConveyors.js` y `runtime/ReceivingAnalyticsBoard.js`, dentro de `modules/logistica-industrial/practices/configurable/`.

## Archivos comunes de la instalación

- `modules/logistica-industrial/practices/configurable/CediLayout.cjs`: distribución, zonas, subáreas, muelles y anexos.
- `modules/logistica-industrial/practices/configurable/runtime/CediFacility.js`: estructura, accesos, servicios y señalización.
- `modules/logistica-industrial/practices/configurable/runtime/CediSceneComposition.js`: equipos comunes, stock de exposición y montaje de la operación seleccionada.
- `modules/logistica-industrial/practices/configurable/CediOperatingData.cjs`: libro y validación de productos, compras, inventario, pedidos y capacidad.
- `modules/logistica-industrial/practices/ui/PracticeSetupForm.js`: configuración, guía y previsualización.
