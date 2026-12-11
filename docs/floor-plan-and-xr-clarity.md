# Piso editable y nitidez de realidad virtual

Esta revisión permite construir equipos dentro de las zonas pintadas, diseñar pasillos y escribir nombres propios en el piso y en carteles. Añade controles de nitidez para Quest sin aumentar la resolución del framebuffer ni incorporar pases de posprocesado.

## Editar pasillos y nombres

1. Abre una variante editable de la plantilla y entra en el editor. Los ejemplos públicos conservan su acceso de consulta.
2. Usa **Escenario → Señalización del piso…**. También puedes abrir **Editar señalización** desde el plano de la instalación o desde el inspector de la capa.
3. Pulsa una marca en la planta para encontrar su fila. Edita el texto, las medidas o el giro según el tipo de marca. Con **Ubicar en la planta** puedes elegir una posición nueva. **Quitar** elimina la marca de la edición en curso.
4. Elige el tipo de marca en **Nueva marca** y pulsa **Añadir**. Puedes crear pasillos, perímetros de precaución, bahías, cruces, carriles de montacargas, flechas blancas o amarillas, líneas de alto, textos y carteles. Pulsa **Aplicar cambios** y después **Guardar**.

Los cambios admiten deshacer/rehacer y mantienen la identidad de la capa. Se guardan y reabren con el proyecto o su JSON. La ventana rechaza una aplicación si el nivel, proyecto, permiso de edición o capa cambiaron mientras estaba abierta.

Las marcas pintadas y los carteles adheridos no reservan espacio sólido. La colocación sigue comprobando el suelo de apoyo, paredes y equipos. No aparecen obstáculos invisibles donde hay pintura.

Los carteles nuevos y los antiguos sin información de montaje se dibujan sobre el piso. Para montar uno sobre pared, selecciona **Pared / superficie vertical**, ajusta su altura y coloca X/Z en la cara del muro; el giro orienta la lectura hacia el pasillo. La opción horizontal admite la altura de una mesa o equipo. En la demostración pública, seis carteles están adheridos a paredes y dinteles, incluidos los dos muelles, y dos avisos están pintados en el piso, junto a sus zonas de acceso y cruce. Los rótulos de la salida peatonal se apoyan sobre su dintel.

En el descriptor `industrialFloor`, cada señal mantiene `[x,z,giro,tipo,texto]` y admite `[x,z,giro,tipo,texto,altura,superficie]`: superficie `0` horizontal o `1` vertical; altura relativa a `floorY`. Los cinco valores antiguos se interpretan como pintura en piso. La geometría tiene una sola cara de lectura, separada del apoyo entre 1 y 4 mm para evitar interferencias de profundidad. El montaje se conserva al editar, deshacer y guardar.

La señalización conserva ocho lotes de materiales como máximo y un atlas compartido. Admite hasta 24 textos personalizados de 64 caracteres, además de los nombres originales. El atlas tiene mipmaps y filtrado anisotrópico; crece por potencias de dos hasta 1024 × 1024, sin crear una textura por palabra. Los límites de cantidad de marcas existentes siguen activos.

Las tres prácticas compactas incorporan una capa de ejemplo con zona de trabajo, pasillo, dos rótulos y un cartel. Ahora contienen 11 o 12 objetos principales, además de sus hijos de control y marcadores. Conservan un robot, un montacargas, una o dos bandas y el límite de dos pallets de cuatro cajas.

## Colores y pictogramas de seguridad

Los carteles utilizan superficies opacas, texto negro sobre blanco y pictogramas vectoriales: triángulo amarillo/negro para advertencias, círculo azul/blanco para obligaciones y círculo rojo con barra para prohibiciones. Las salidas peatonales son verdes y los extintores rojos. Los destinos de almacén y despacho usan información neutra; no se confunden con salidas de emergencia. El selector de tipo de cartel conserva la categoría al guardar y reabrir.

El piso distingue pasillos peatonales verdes con bordes blancos, circulación de montacargas delimitada en amarillo, cruces blancos y perímetros de equipos amarillos con franjas negras a 45°. En zonas largas las franjas mantienen su tamaño en los extremos y el tramo central conserva una línea amarilla continua, con geometría acotada incluso en una nave grande. Las uniones de pasillos no llevan líneas que parezcan barreras. La instrucción ALTO tiene un fondo rojo octogonal. El verde de los pasillos es una convención de esta instalación, no una exigencia universal de ISO.

Referencias visuales: [HSE, formas y colores de señales](https://www.hse.gov.uk/workplacetransport/safetysigns/), [HSE L64, señales y marcas de circulación](https://www.hse.gov.uk/pubns/priced/L64.pdf) y [OSHA 1910.144, colores para riesgos físicos](https://www.osha.gov/laws-regs/regulations/standardnumber/1910/1910.144). Los pictogramas son dibujos propios simplificados para la simulación; los colores de pantalla no certifican materiales físicos.

La geometría comparte un atlas y siete lotes en la demostración. Las bandas limitan su cantidad de franjas incluso en rectángulos de autoría de 500 m. `node tooling/qa/industrial-signage.cjs` comprueba la aplicación compilada en Chrome y Edge con cuentas y bases temporales; las capturas y el informe quedan en `data/qa-studio/industrial-signage`.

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
