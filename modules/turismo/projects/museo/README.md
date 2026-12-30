# Museo Virtual

Se abre en **Turismo y patrimonio → Museo Virtual**. En una instalación con el catálogo inicial también se puede visitar desde `#demostracion/turismo/museo`. El proyecto y el recorrido turístico conservan recepciones distintas.

Si el administrador guardó una biblioteca de Turismo antes de instalar el museo, puede abrir **Administrar aquí → Añadir Museo Virtual → Guardar cambios**. Se respetan sus otros proyectos. El administrador puede ocultar niveles, exigir el paso por recepción y definir misiones con XP igual que en los demás proyectos.

## Visitar

- Las puertas azules conducen a otras salas. Las flechas de **Guía** recorren las salas disponibles en orden. El menú superior permite elegir un nivel.
- En la recepción se puede tocar el xilófono y en la galería se puede ampliar una pintura manteniendo la selección sobre el detalle.
- Al pulsar la maqueta, la vasija, la escultura o el relieve se abre su ficha. Pulsa **Solo controles** para dejar más espacio a la obra. Los botones permiten girar la pieza, cambiar el tamaño y alternar dos luces. En la maqueta se pueden comparar tres etapas de una ciudad ficticia.
- El atril funciona dentro de la escena con puntero, mando y selección de mano compatible. En RV, seleccionar la pieza inicia la narración. El menú de RV del visor público ofrece también acciones de visita.
- **ES / EN / PT** cambia el texto narrado y el idioma solicitado al sintetizador de voz del dispositivo. Los controles y las preguntas están en español. Jarvis recibe el contexto de la sala. Las respuestas generativas requieren el servicio de IA de Studio.
- **Reto** permite practicar la observación. El auditorio muestra el avance y permite retomar retos pendientes. Este avance se guarda en el navegador, separado de las misiones y el puntaje administrados por Studio.

## Visita de grupo

Desde el museo, abre **Sala grupal** en una instalación con Studio, crea la sala y comparte el código. El grupo comienza en recepción. El anfitrión cambia la sala y la etapa de la maqueta. Cada visitante decide hacia dónde mirar, qué ampliar, qué escuchar y cómo responder. En la parada 360° cada participante abre su panorama.

Una sala nueva requiere una recepción disponible. Las salas de grupo omiten los niveles ocultos o sujetos a requisitos de misión o de XP. El acceso individual conserva las reglas del proyecto.

## Crear una exposición

En la biblioteca del editor, busca **museografía**. Inserta una vitrina, un pedestal o un marco. Mueve el grupo como una unidad o usa **Mayús + G** para ajustar sus piezas. Se pueden cambiar escala, color, acabado y opacidad del vidrio. Añade una luz de exposición y un panel informativo, coloca tu propio modelo o imagen y enlaza las salas con portales azules.

La exposición de demostración se monta sobre la sala original. Sus piezas didácticas y fichas se definen en `packages/museography`. El editor guarda los objetos que se insertan en proyectos propios. Las ocho imágenes de esta carpeta son vistas de la demostración generadas por la prueba `node tooling/qa/museum.cjs --covers` en `data/build`.
