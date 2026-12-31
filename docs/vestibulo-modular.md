# Salas por módulo

En Inicio, elige una de las salas habilitadas en [la instalación](instalaciones-modulares.md). Cada módulo usa la arquitectura de Hello. Al entrar encontrarás la guía del módulo en el atril de la izquierda. Las puertas azules llevan a otros escenarios o salas. Consulta la foto y la explicación a un lado de la puerta. Las esferas abren lienzos o visitas panorámicas. Las estaciones locales se exploran en la sala.

## Accesos de Inicio

**Sala principal** abre la galería original de Hello con xilófono, baquetas, cuadros y portales. Su enlace es `#demostracion/principal`. Las instalaciones reducidas mantienen el acceso a esa sala y respetan la disponibilidad de los módulos.

Cada [imagen de módulo](portadas-modulos.md) abre su portada de proyectos. Abre el primer proyecto y elige **Lobby** para entrar al vestíbulo o usa los tres puntos de la tarjeta de Inicio para elegir directamente una actividad. **Industria y logística** incluye **Centro de operaciones** y **Modo juego**. **Turismo y patrimonio** reúne Escáner 3D, Sala principal y los recorridos. En pantalla también puedes acceder a estas opciones desde el menú de la sala correspondiente. El escáner pide permiso para usar la cámara al activarla. El modo juego requiere una cuenta de Studio.

## Proyectos

La dirección de una portada tiene la forma `#proyectos/artes`. También funcionan `industria`, `turismo`, `agropecuaria`, `alimentos` y `educacion`. Desde el menú superior de cada lobby puedes volver con **Ver proyectos**.

La biblioteca muestra una tarjeta por proyecto. El contador incluye únicamente las tarjetas que coinciden con los filtros. Pulsa una tarjeta con niveles para escoger dónde empezar. Si el proyecto incluye un lobby, aparece primero y se distingue como nivel inicial.

- **Artes → Taller de artes** incluye Lobby, Retrato, El Ángel, Paisaje y Pintar el muro. También puedes llegar a la escultura desde la puerta azul del lobby o desde su ficha lateral si el nivel está disponible.
- **Turismo y patrimonio** reúne el lobby y las seis visitas en un proyecto. El escáner sigue siendo una herramienta.
- En **Industria y logística** hay diez proyectos de referencia. **Centro de operaciones** incluye dos niveles, **Lobby** y **Bodega Industrial**. El portal de la bodega en el vestíbulo y la ficha del segundo nivel abren la misma instalación. Además de **Modo juego**, ocho proyectos reúnen las otras 24 prácticas. Hay nueve niveles de Fundamentos, cuatro de Automatización avanzada, dos de Centros de distribución, dos de CEDI robotizados, dos de Robótica industrial, tres de realidad virtual, uno de Montacargas y uno de Laboratorio industrial. Se mantienen los [archivos editables de ejemplo](../modules/logistica-industrial/projects/examples/README.md).
- En **Agropecuaria**, **Alimentos** y **Educación**, el lobby incluye las estaciones de trabajo. Medición, Pizarra y Monitor web se utilizan dentro de las salas.

### Administrar la biblioteca de un módulo

En Studio, entra como superadministrador, abre **Administración → Proyectos** y elige un módulo activo. Selecciona un proyecto o pulsa **Nuevo proyecto**, escribe el nombre y usa **Asociar nivel**. Puedes reutilizar actividades del módulo. El lobby se ordena primero. Guarda los cambios antes de cambiar de módulo. Al recargar la portada, los visitantes verán la nueva organización.

| Acceso | Cómo se entra |
| --- | --- |
| Libre | Se puede elegir cualquier nivel visible. |
| Entrada por el lobby | Solo el lobby se abre desde la biblioteca. Dentro, usa los portales o el menú superior **Niveles del proyecto**. |
| Misiones y XP | El lobby queda disponible. Para los demás niveles puedes exigir XP, una misión o ambas cosas. Si se exige experiencia, hay que alcanzarla antes de responder. |

Para una clase de pintura, escribe una pregunta o pide el código que entregas al terminar un ejercicio. Asigna 10 XP a la misión de Retrato y exige 10 XP en El Ángel. Al comprobar la respuesta correcta, se habilita Retrato y se puede acceder a El Ángel. Repetir la misión no duplica la recompensa. Cambiar la pregunta o la respuesta crea un reto nuevo. Studio calcula el progreso por cuenta y proyecto. Las misiones de esta biblioteca son independientes de las prácticas industriales y no califican automáticamente una obra.

**Ocultar** conserva la asociación. **Quitar** la retira solo del proyecto seleccionado. **Eliminar proyecto** lo retira de la biblioteca cuando guardas. Las escenas originales y las copias personales del editor se conservan. **Restaurar catálogo** recupera la lista de referencia del módulo. Las reglas organizan el recorrido público. Los permisos de los originales, el editor y los proyectos privados se gestionan por separado.

En GitHub Pages, **Administrar aquí** permite ensayar la configuración en un navegador. Tanto las respuestas como el progreso se guardan localmente. Para distribuir una configuración a toda la clase y verificar respuestas en el servidor, usa Studio.

### Crear un lobby y conectar proyectos

1. Pulsa **Usar como base** en la primera tarjeta. También puedes entrar por **Crear proyecto** y elegir el lobby o un espacio en blanco. El original conserva su configuración.
2. Escribe un nombre. Si tienes otros proyectos jugables guardados en el módulo, abre **Enlazar otros proyectos** y elige el destino de cada uno de los tres portales. Si no eliges un destino, se conserva la configuración original de esa posición.
3. Pulsa **Crear y abrir**. Para regresar desde un proyecto enlazado usa **Atrás** del navegador.
4. Para cambiar los enlaces de una copia local, pulsa **Portales** en su tarjeta. En Studio, abre el proyecto en el editor, entra en **Proyectos**, selecciona el proyecto actual, cambia **Portales del lobby**, pulsa **Aplicar portales** y guarda el proyecto.

Un enlace conserva el identificador del destino. El visitante necesita acceso a ese proyecto para entrar. Las salas grupales mantienen sus estaciones compartidas para evitar sacar a un participante de la sesión. Los archivos modulares que solo se abren en el editor quedan fuera del selector de portales.

**Demostración pública.** Cada copia tiene un identificador en este navegador y su propio espacio de guardado para el taller. Usa **Guardar** dentro de la sala y recupera la vista desde el mismo control. La opción en blanco abre un recinto sin exposiciones. Conserva los datos del sitio para no perder tus copias. Las direcciones de las copias locales solo son válidas en el navegador y el sitio que las crearon.

**Studio.** Con tu cuenta verás los proyectos a los que tienes acceso, incluidos los compartidos y los archivos modulares. Puedes crear con permiso de edición. La portada abre el editor con un borrador de un solo uso y guarda el proyecto en el módulo seleccionado. Las copias de navegador y los proyectos privados se almacenan por separado. Las instalaciones estáticas no exponen los documentos de cuentas ni los escenarios privados.

En la parte superior encontrarás **Modo editor** y el acceso a tu espacio de trabajo. **Ver galería** abre el catálogo de escenarios disponibles en la instalación.

## Conectar niveles desde Studio

1. Abre el proyecto en el editor y elige el nivel de origen.
2. Busca **Portal azul entre niveles** en **Biblioteca** y pulsa **Añadir al escenario**. También puedes abrir **Biblioteca de escenarios → Portales azules**.
3. Elige el nivel de destino del mismo proyecto. Si solo existe un nivel, crea el segundo con **+ Nuevo escenario** y vuelve a abrir el selector.
4. Marca **Añadir un acceso de regreso si falta** para conectar ambos sentidos. Pulsa **Crear enlace**, coloca la puerta y guarda. Puedes volver a seleccionar la puerta para cambiar el destino.
5. Para explicar una estación, busca **Panel informativo flotante**, añádelo junto al objeto y personaliza el título y el texto en el inspector. Los avisos automáticos se muestran cerca de la entrada o la estación y se ocultan al alejarse.

## Guía de estaciones

Acércate al atril o selecciona **Guía de estaciones** en el menú del módulo de la demostración. En el visor también puedes abrirla desde el menú de realidad virtual. Pulsa el nombre de una actividad para consultar su ficha. **Entrar** abre el destino. **En esta sala** indica una herramienta local. Puedes caminar hasta ella sin cambiar de nivel. **Inicio** recupera el acceso a **Sala grupal**.

| Módulo | Estación 01 | Estación 02 | Estación 03 |
| --- | --- | --- | --- |
| [Industria y logística](https://luisknt07.github.io/webxr-simulator/#demostracion/industria) | Bodega Industrial | Medición | Monitor web |
| [Artes](https://luisknt07.github.io/webxr-simulator/#demostracion/artes) | Retrato con grafito, 30 × 40 cm | El Ángel, óleo sobre la superficie | Paisaje por capas |
| [Turismo y patrimonio](https://luisknt07.github.io/webxr-simulator/#demostracion/turismo) | Galería panorámica | La plaza | Visita del museo |
| [Agropecuaria](https://luisknt07.github.io/webxr-simulator/#demostracion/agropecuaria) | Parcelas | Muestras | Cosecha |
| [Alimentos](https://luisknt07.github.io/webxr-simulator/#demostracion/alimentos) | Proceso | Envases | Lotes |
| [Educación](https://luisknt07.github.io/webxr-simulator/#demostracion/educacion) | Aula | Laboratorio | Exposición |

En el menú del proyecto, elige **Ver** junto al nombre de una muestra para situarte frente a ella. Los mismos accesos están disponibles en el visor. Pulsa una maqueta con la marca **i** para consultar su ficha y elegir la acción. Las esferas y las miniaturas de Egipto con flecha abren directamente la visita.

La **Sala de vídeo** está frente a la entrada. La **Pizarra** ocupa la pared izquierda, junto al área de trabajo en grupo. Desde ella puedes elegir **Diapositivas**, **Web** o **Compartir**. Para usar el metro, cruza hacia la galería de la derecha y busca el banco de **Medición** en la pared corta, frente al ventanal.

En Industria, gira hacia la pared trasera para encontrar el portal de **Bodega Industrial** junto a la carga paletizada. La estantería de carga está junto al ventanal de la galería y el transportador de rodillos está cerca del atril. La ficha de la carga también permite entrar en la bodega. En Artes puedes estudiar los cuadros con la lupa y practicar en el muro de aerosol. En Turismo, gira hacia la pared trasera para entrar en los recorridos de Edificio, Kirkland y Atelier. Cuando el lobby carece de mural y de visitas adicionales, esa pared ofrece un acceso a **Sala grupal**.

### Galerías de Turismo

- En [Egipto monumental](https://luisknt07.github.io/webxr-simulator/#demostracion/turismo/egipto) las trece visitas se distribuyen en dos galerías de dos filas cada una. Al entrar, gira hacia la derecha para ver las seis de **Arte y arquitectura**. Detrás de ti encontrarás las siete de **Monumentos y tumbas**. Pulsa la foto, la maqueta o su rótulo para empezar la visita. Las maquetas llevan a la Gran Pirámide, Abu Simbel y la tumba de Menna.
- Frente a la entrada verás la **Sala de vídeo**. A su izquierda están la **Pizarra** y la mesa de **Medición**. Pulsa el botón **+** de cada estación para desplegar la ayuda. En la mesa puedes tomar el metro amarillo, marcar dos puntos y contrastar la distancia con la regla de 100 cm.
- **Visitas** enumera los destinos. Los números de las fotos coinciden con los del selector dentro del recorrido. Las fotos y las maquetas se ajustan a los permisos y las misiones. Si se ocultan niveles, los demás se redistribuyen.
- El visor abre cada recorrido dentro del simulador. La visita necesita conexión con el proveedor y se realiza fuera de la sesión inmersiva. **Volver** cierra el recorrido y conserva la posición en la sala.
- En el museo, las tres puertas azules y la galería de la pared trasera ofrecen los demás destinos habilitados. Tanto la puerta como su ficha lateral permiten entrar. Cada cambio de sala actualiza los accesos.

Selecciona una esfera, su rótulo o una puerta. También puedes usar el selector superior o el menú del visor de realidad virtual. El botón de regreso vuelve al vestíbulo del módulo. Elige **Sala principal** para recuperar el museo original con las seis esferas, el xilófono y sus carteles.

En el retrato, activa **Guías** para practicar proporciones y sombras. Los lienzos se recuperan por nombre y formato. Usa **Obras** para guardar una copia. La demostración guarda los cambios en el navegador. El vestíbulo de Artes utiliza el historial del museo original y los otros dos módulos tienen borradores separados. Exporta lo que quieras conservar antes de borrar datos o cambiar de equipo.

## Punto de encuentro

En la instalación de Studio con servidor, acércate a la pared izquierda para que aparezca el monitor **Punto de encuentro**, o selecciona **Sala grupal** desde la bienvenida. Inicia sesión y configura tu avatar. Elige **Crear sala con este escenario** y comparte la invitación con el grupo. Quien entra por código recibe el módulo del anfitrión. Las entradas se reparten en la zona central. Al coincidir dos personas se retiran las muestras laterales y sus colisiones para la reunión. Cada participante puede consultar las fichas a su ritmo.

Cada sesión comparte un escenario. El modo grupal adapta las estaciones para mantener a todos en él.

| Sala grupal | Actividades de la sesión |
| --- | --- |
| Industria y logística | Pizarra, medición y monitor |
| Artes | Retrato, pizarra y paisaje |
| Agropecuaria, Alimentos y Educación | Pizarra, medición y monitor con guía de la especialidad |
| Turismo y patrimonio | Museo, Tiger & Turtle y Lago Byllesby, con el visor panorámico de grupo |

Para practicar en otro escenario, por ejemplo la bodega, abre ese escenario y crea allí la sesión. Cambiar de nivel no traslada a los participantes. El enlace de demostración pública abre el vestíbulo y el enlace de invitación de Studio conecta al grupo. GitHub Pages sirve la demostración local y solicita la dirección del servidor de la institución para trabajar en grupo. Las obras locales no se publican automáticamente.

En realidad virtual usa el rayo del mando o la selección con las manos. Al saltar de Hello a la bodega o volver, vuelve a activar **Realidad virtual** en el destino porque cambia el motor de la escena.

## Extender el sistema

1. Registra el sector y sus funciones según [Proyectos y módulos reutilizables](modular-projects.md). Por ejemplo, `modules/artes/projects/demo/project.json` declara los ejercicios de `arts.atelier`.
2. Define el perfil en `modules/<sector>/lobby.js` y regístralo en `modules/lobbies.js`. Declara la bienvenida, el color, tres estaciones y sus destinos. En `guide` escribe una ficha por identificador, incluidos los destinos de grupo. El atril combina `InfoMessageCard` de Hello y `SpatialPanel` de la bodega. La numeración se conserva al desactivar una herramienta. El monitor web y la pizarra se reutilizan desde el registro común.
3. Usa `apps/public-viewer/HallModules.js` para conectar las acciones con escenarios autorizados. `packages/navigation-ui/LobbyPortals.js` aplica y retira el montaje en memoria. Conserva los originales, los materiales compartidos y los identificadores de la escena.
4. Añade el acceso en la portada y la proyección grupal en `apps/workspace/studio/SharedLobby.js`. Define el identificador de sala en el catálogo de proyectos del módulo. El servidor conserva el módulo en las actualizaciones. La presentación no cambia permisos de edición.
5. Verifica la compilación, las rutas, el regreso al museo y la entrada por invitación.

```sh
node tooling/build/build.cjs --apps
node --test tests/framework/module-library.test.mjs tests/framework/module-lobbies.test.mjs tests/framework/welcome-navigation.test.mjs modules/artes/functions/atelier/contract.test.mjs
node tooling/qa/module-projects.cjs
node tooling/qa/module-projects.cjs --studio
node tooling/qa/module-studies.cjs
node tooling/qa/public-module-lobbies.cjs
node tooling/qa/egypt.cjs --gallery
node tooling/qa/egypt.cjs
node tooling/qa/museum.cjs
node tooling/qa/public-welcome-layout.cjs
node tooling/qa/shared-module-lobbies.cjs industria
node tooling/qa/shared-module-lobbies.cjs artes
node tooling/qa/shared-module-lobbies.cjs turismo
```

Las pruebas de Chrome usan perfiles temporales. Para comprobar un visor físico, selecciona cada puerta con ambos mandos, revisa la altura de las señales y prueba el acceso a una actividad con la mano derecha e izquierda.
