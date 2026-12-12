# Piso editable y nitidez de realidad virtual

Esta revisión permite construir equipos dentro de las zonas pintadas, diseñar pasillos y escribir nombres propios en el piso y en carteles. Añade controles de nitidez para Quest sin aumentar la resolución del framebuffer ni incorporar pases de posprocesado.

## Editar pasillos y nombres

En el inspector derecho, **Señalización** abre las herramientas sobre el escenario 3D. **Pintar línea** permite arrastrar un trazo directamente sobre el piso y **Colocar señal** muestra una vista previa al apuntar al piso o, para carteles, a una pared. **Seleccionar** permite arrastrar, girar, redimensionar cuando el tipo lo admite, reemplazar o quitar marcas existentes. Cada operación se aplica al soltar el puntero o pulsar el control del inspector y admite deshacer. Usa **Guardar** para conservar el proyecto.

- Al pintar, **Ajuste angular → Automático** activa las guías de inferencia. Acerca el cursor a un extremo, punto medio, cruce o borde para encajar. Pasa sobre un borde para usarlo como referencia de paralelismo o perpendicularidad. La línea punteada indica la posición que quedará al confirmar.
- **Recto** permite arrastrar o dar un clic en cada extremo. Durante el tramo, **→** fija el eje X, **←** fija Z y **↓** fija la dirección prevista. Pulsa la misma flecha para soltarla. En modo automático, **Mayús** mantiene la guía mientras la sostienes. También puedes elegir 90°, 45°, 15° o libre. Con un ajuste fijo, **Mayús** lo libera temporalmente.
- En **Seleccionar**, arrastra el tirador ⟳ para girar y los puntos para editar los vértices. Al arrastrar un empalme perpendicular con el ajuste de 90°, sus tramos rectos se deslizan y conservan la escuadra. El inspector muestra el ángulo del primer tramo o el giro de la marca y ofrece botones de 0°, 90°, 180° y 270°. Las zonas rectangulares giran en cuartos de vuelta.
- En **Pintar línea → Polilínea**, cada clic añade un vértice al mismo trazado. **Longitud fija del tramo** conserva la medida mientras eliges la dirección. Usa **Cerrar trazado** o haz clic en **Inicio** para unir el final al punto original. **Terminar abierto** e **Intro** conservan el final libre. **Empalme** permite un inglete o una curva con radio ajustable.
- Para ampliar o unir un trazado existente, selecciónalo, elige **Desde el inicio** o **Desde el final** y pulsa **Continuar polilínea**. También puedes pulsar un extremo visible al empezar una polilínea. Añade los vértices que hagan falta y pulsa el extremo de la otra línea para incorporarla al mismo trazado. La unión usa el acabado activo.
- En **Medidas del trazado**, pulsa un tramo para introducir su longitud. El inspector muestra también el perímetro por vértices y la longitud con curvas cuando corresponde. En un rectángulo, editar un lado ajusta el opuesto y **Igualar los cuatro lados** aplica la medida del tramo elegido al cuadrado.

**Plano 2D** abre una planta ampliada con la escala en metros, la huella de la instalación y los pictogramas de cada señal. Usa la rueda o los botones de zoom para acercarte. Con **Desplazar** o el botón central puedes recorrer el plano. **Encuadrar** vuelve a mostrar el perímetro completo.

1. Abre una variante editable de la plantilla y entra en el editor. Los ejemplos públicos conservan su acceso de consulta.
2. Usa **Escenario → Señalización del piso…**. También puedes abrir **Editar señalización** desde el plano de la instalación o desde el inspector de la capa.
3. Usa **Pintar línea** para elegir un trazo recto, una polilínea o un trazo a mano alzada. Ajusta el color, grosor y empalme. Al dibujar una polilínea se muestran la longitud, el ángulo y la guía de encaje. Pulsa el punto inicial o **Cerrar trazado** para cerrarla. Al seleccionarla puedes arrastrar los vértices y cambiar la longitud de cada tramo.
4. Usa **Colocar señal**, filtra el catálogo por categoría o nombre y haz clic en la planta. Con **Seleccionar**, arrastra la marca para moverla o cambia su giro, texto o diseño en el panel lateral. **Reemplazar** cambia entre carteles, flechas, carriles y otras marcas. **Edición por coordenadas** permite editar el perímetro, la altura y el conjunto de marcas en una tabla.
5. Usa **Deshacer** mientras editas, **Aplicar cambios** para llevar la planta al escenario y **Guardar** para conservar el proyecto.

Los cambios admiten deshacer/rehacer y mantienen la identidad de la capa. Se guardan y reabren con el proyecto o su JSON. La ventana rechaza una aplicación si el nivel, proyecto, permiso de edición o capa cambiaron mientras estaba abierta.

Las marcas pintadas y los carteles adheridos no reservan espacio sólido. La colocación sigue comprobando el suelo de apoyo, paredes y equipos. No aparecen obstáculos invisibles donde hay pintura.

Los trazos de brocha se guardan con sus puntos, color, grosor y patrón. Los tres estilos se dibujan en un lote de pintura compartido y conservan sus ajustes al reabrir el proyecto.

Los carteles nuevos y los antiguos sin información de montaje se dibujan sobre el piso. Para montar uno sobre pared, selecciona **Pared / superficie vertical**, ajusta su altura y coloca X/Z en la cara del muro; el giro orienta la lectura hacia el pasillo. La opción horizontal admite la altura de una mesa o equipo. En la demostración pública, seis carteles están adheridos a paredes y dinteles, incluidos los dos muelles, y dos avisos están pintados en el piso, junto a sus zonas de acceso y cruce. Los rótulos de la salida peatonal se apoyan sobre su dintel.

En el descriptor `industrialFloor`, cada señal mantiene `[x,z,giro,tipo,texto]` y admite `[x,z,giro,tipo,texto,altura,superficie]`: superficie `0` horizontal o `1` vertical; altura relativa a `floorY`. Los cinco valores antiguos se interpretan como pintura en piso. La geometría tiene una sola cara de lectura, separada del apoyo entre 1 y 4 mm para evitar interferencias de profundidad. El montaje se conserva al editar, deshacer y guardar.

La señalización conserva ocho lotes de materiales como máximo y un atlas compartido. Cada capa admite hasta 64 carteles y 96 textos personalizados de 64 caracteres, además de los nombres originales. El atlas tiene mipmaps y filtrado anisotrópico y crece por potencias de dos hasta 1024 × 1024.

Las tres prácticas compactas incorporan una capa de ejemplo con zona de trabajo, pasillo, dos rótulos y un cartel. Ahora contienen 11 o 12 objetos principales, además de sus hijos de control y marcadores. Conservan un robot, un montacargas, una o dos bandas y el límite de dos pallets de cuatro cajas.

## Colores y pictogramas de seguridad

El catálogo de escritorio y de la barra 3D comparte 77 diseños de carteles. Incluye circulación, equipo de protección, advertencias, prohibiciones, evacuación y auxilio, protección contra incendios, logística y carteles personalizables. Los carteles usan pictogramas vectoriales, como el triángulo amarillo para advertencias, el círculo azul para obligaciones, el verde para evacuación y el rojo para equipos contra incendios. El proyecto conserva el diseño y el texto de cada cartel. [HSE L64](https://www.hse.gov.uk/pubns/books/l64.htm), [INEN](https://www.normalizacion.gob.ec/wp-content/uploads/downloads/2025/05/8.-Trabajadores.pdf#page=5).

El piso distingue pasillos peatonales verdes con bordes blancos, circulación de montacargas delimitada en amarillo, cruces blancos y perímetros de equipos amarillos con franjas negras a 45°. En zonas largas las franjas mantienen su tamaño en los extremos y el tramo central conserva una línea amarilla continua, con geometría acotada incluso en una nave grande. Las uniones de pasillos no llevan líneas que parezcan barreras. La instrucción ALTO tiene un fondo rojo octogonal. El verde de los pasillos es una convención de esta instalación, no una exigencia universal de ISO.

Las opciones de circulación incluyen cruces, límites de velocidad, giros, alto y ceda el paso. Los pictogramas son dibujos propios simplificados para la simulación. [HSE, circulación segura en el lugar de trabajo](https://www.hse.gov.uk/pubns/priced/hsg136.pdf#page=16), [RTE INEN 004-1](https://www.normalizacion.gob.ec/buzon/reglamentos/RTE-004-1-1R.pdf#page=194).

En **Plano de la instalación → Texturas → Piso**, la loseta conserva las juntas de su imagen. **Hormigón con juntas** añade juntas geométricas cada cuatro metros sobre el acabado continuo.

La geometría comparte un atlas y siete lotes en la demostración. Las bandas limitan su cantidad de franjas incluso en rectángulos de autoría de 500 m. `node tooling/qa/industrial-signage.cjs` comprueba la aplicación compilada en Chrome y Edge con cuentas y bases temporales; las capturas y el informe quedan en `data/qa-studio/industrial-signage`.

## Editar la instalación

En el editor, **Instalación** en la barra superior abre el panel del inspector. También se abre desde **Escenario → Editar instalación**. **Ampliar plano** abre la planta grande con las mismas medidas y referencias.

- En **Medidas**, escribe en metros o elige un paso de ajuste desde 1 mm. Los botones y las flechas del teclado aplican ese paso al campo. El plano muestra el contorno y las referencias, y la escena muestra el volumen propuesto mientras ajustas las medidas. Pulsa **Aplicar medidas** para incorporarlas al proyecto.
- En **Diseños** puedes aplicar un conjunto de estructura y acabados. Los diseños de almacén de ambiente controlado y de mantenimiento incluyen variantes de cubierta y vigas. **Estructura** permite elegir cada componente 3D por separado.
- En **Materiales** puedes consultar muestras para piso, paredes y techo. **Acabados** admite un color HEX y ajustes de material en porcentajes. Los cambios de apariencia se ven en la nave al aplicarlos y **Guardar** los conserva.

El tablero junto a la pizarra permite cambiar las mismas opciones. Sus botones de página recorren los diseños y materiales.

## Guardar el original y guardar copias

Abre **Editar escenario** desde el recorrido y pulsa **Guardar original** en la barra del editor. La instalación, las señales y los equipos se guardan en SQLite. El editor y el recorrido vuelven a cargar esa versión al abrir la misma dirección con tu cuenta, incluso si ya ocupaste los dos cupos de proyectos. La cuenta administradora puede actualizar el original compartido del espacio de trabajo.

Durante el recorrido, **Guardar → Guardar copia** conserva el estado que estás usando. **Nueva desde la original** toma el estado inicial de la versión abierta. Puedes volver a abrir las copias desde **Escenas guardadas** en el mismo navegador y versión del escenario. Para crear un proyecto editable independiente, usa **Archivo → Guardar como…** en el editor.

## Bordes y parpadeo en Quest

En navegadores identificados como Quest/Oculus Browser/Wolvic se selecciona inicialmente **Más nítida**. Esta preferencia limita la pérdida de detalle periférico; el control de presión de fotogramas sigue ajustando el perfil de recursos. Para comparar fluidez puedes usar **Priorizar rendimiento**.

- Antes de entrar en RV: abre **Menú → Ajustes**, o **Rendimiento** en el editor, y cambia **Nitidez de bordes en RV**.
- Dentro del visor: abre **Menú → Sonido y controles** y pulsa el botón **Nitidez** para alternar los dos modos.
- La preferencia se guarda en este navegador, no en el proyecto ni en el perfil del servidor.

El renderer ya solicitaba antialiasing. Ahora el diagnóstico informa si el contexto o la capa XR realmente lo proporciona. El navegador decide el tipo de suavizado disponible; solicitarlo no garantiza que cada dispositivo lo conceda. La foveación reduce la resolución periférica y puede degradar su detalle, como documentan [Meta](https://developers.meta.com/vr/documentation/web/webxr-ffr/) y [MDN](https://developer.mozilla.org/en-US/docs/Web/API/XRWebGLLayer/antialias).

Solo durante la presentación en un visor autónomo, una cámara con plano cercano inferior a 2 cm utiliza 2 cm. Esto mejora la precisión de profundidad de superficies lejanas y cercanas entre sí, como pintura y chapas, frente al valor inicial de 5 mm. Se conserva el plano lejano y se restaura el valor anterior al salir de RV; la geometría y la cámara de escritorio conservan su configuración. Los objetos a menos de 2 cm de la cámara pueden recortarse durante esa presentación.

## Comprobaciones

- Colocación real sobre pasillos, letras y zonas pintadas sin obstáculos invisibles; las cuatro esquinas de cada cartel de pared coinciden con una superficie física de la demostración.
- Texto español personalizado en piso/cartel, identidad y transformaciones de capa, reconstrucción visual al deshacer/rehacer, guardado, reapertura y validación de servidor.
- Nitidez persistente, límites de foveación, adaptación bajo presión, diagnóstico de antialiasing real y restauración del plano cercano y de la capa XR.
- Acceso con ambos mandos al botón inmersivo de nitidez, sin escritura del perfil del usuario.
- Recorrido físico robot → bandas → horquillas → bahía en la variante compacta con giro y la señalización nueva.

`npm run test:floor-plan` ejecuta las pruebas del editor de piso y colocación. `node tooling/qa/qa-floor-plan-browser.js` utiliza la aplicación compilada, Chrome y una cuenta/base de datos temporales para comprobar la ventana, los textos, construcción sobre pintura, guardado y ajustes de nitidez.

La nitidez percibida, los FPS y la estabilidad prolongada requieren comprobar el Quest 3 físico. La revisión se aplica al repositorio local; no publica automáticamente en GitHub Pages.
