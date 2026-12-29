# Salas por módulo

En Inicio, elige una de las salas habilitadas en [la instalación](instalaciones-modulares.md). Cada módulo usa la arquitectura de Hello. Al entrar encontrarás la bienvenida en el atril de la izquierda y tres esferas en los pedestales originales. La placa junto a cada puerta indica el número y el destino de la esfera correspondiente.

## Accesos de Inicio

Cada [imagen de módulo](portadas-modulos.md) abre su sala. Pulsa los tres puntos de la tarjeta para elegir directamente una actividad. **Industria y logística** reúne Bodega y Modo juego. **Turismo y patrimonio** reúne Escáner 3D, Sala principal y los recorridos. En pantalla también puedes acceder a estas opciones desde el menú de la sala correspondiente. El escáner pide permiso para usar la cámara al activarla. El modo juego requiere una cuenta de Studio.

En la parte superior encontrarás **Modo editor** y el acceso a tu espacio de trabajo. **Ver galería** abre el catálogo de escenarios disponibles en la instalación.

## Guía de estaciones

Acércate al atril o selecciona **Guía de estaciones** en el menú del módulo de la demostración. En el visor también puedes abrirla desde el menú de realidad virtual. Pulsa el nombre de una actividad para consultar su ficha. **Entrar** abre esa estación e **Inicio** recupera la bienvenida y el acceso a **Sala grupal**. También puedes entrar directamente por una puerta o esfera.

| Módulo | Estación 01 | Estación 02 | Estación 03 |
| --- | --- | --- | --- |
| [Industria y logística](https://luisknt07.github.io/webxr-simulator/#demostracion/industria) | Bodega de logística y robótica | Medición | Monitor web |
| [Artes](https://luisknt07.github.io/webxr-simulator/#demostracion/artes) | Retrato con grafito, 30 × 40 cm | El Ángel, óleo sobre la superficie | Paisaje por capas |
| [Turismo y patrimonio](https://luisknt07.github.io/webxr-simulator/#demostracion/turismo) | Galería panorámica | La plaza | Visita del museo |
| [Agropecuaria](https://luisknt07.github.io/webxr-simulator/#demostracion/agropecuaria) | Parcelas | Muestras | Cosecha |
| [Alimentos](https://luisknt07.github.io/webxr-simulator/#demostracion/alimentos) | Proceso | Envases | Lotes |
| [Educación](https://luisknt07.github.io/webxr-simulator/#demostracion/educacion) | Aula | Laboratorio | Exposición |

En Industria, la ventana muestra la línea de producción y el atril propone ejercicios con la carga. En Artes puedes estudiar los cuadros con la lupa y practicar en el muro de aerosol. En Turismo, la ventana panorámica da a la montaña y el selector ofrece las tres visitas de escaneo en pantalla.

Selecciona una esfera, su rótulo o una puerta. También puedes usar el selector superior o el menú del visor de realidad virtual. El botón de regreso vuelve al vestíbulo del módulo. Elige **Sala principal** para recuperar el museo original con las seis esferas, el xilófono y sus carteles.

En el retrato, activa **Guías** para practicar proporciones y sombras. Los lienzos se recuperan por nombre y formato. Usa **Obras** para guardar una copia. La demostración guarda los cambios en el navegador. El vestíbulo de Artes utiliza el historial del museo original y los otros dos módulos tienen borradores separados. Exporta lo que quieras conservar antes de borrar datos o cambiar de equipo.

## Punto de encuentro

En la instalación de Studio con servidor, acércate a la pared izquierda para que aparezca el monitor **Punto de encuentro**, o selecciona **Sala grupal** desde la bienvenida. Inicia sesión y configura tu avatar. Elige **Crear sala con este escenario** y comparte la invitación con el grupo. Quien entra por código recibe el módulo del anfitrión. Las entradas se reparten en el espacio libre frente a los pedestales. Cada participante puede consultar las fichas a su ritmo.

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
node --test tests/framework/module-lobbies.test.mjs tests/framework/welcome-navigation.test.mjs modules/artes/functions/atelier/contract.test.mjs
node tooling/qa/public-module-lobbies.cjs
node tooling/qa/public-welcome-layout.cjs
node tooling/qa/shared-module-lobbies.cjs industria
node tooling/qa/shared-module-lobbies.cjs artes
node tooling/qa/shared-module-lobbies.cjs turismo
```

Las pruebas de Chrome usan perfiles temporales. Para comprobar un visor físico, selecciona cada puerta con ambos mandos, revisa la altura de las señales y prueba el acceso a una actividad con la mano derecha e izquierda.
