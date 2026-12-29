# Proyectos y módulos reutilizables

Consulta [Instalaciones por módulo](instalaciones-modulares.md) para elegir qué se ofrece en Studio y preparar entregas reducidas.

La plataforma tiene una base compartida y sectores que se seleccionan por proyecto. Un proyecto de Agricultura puede utilizar almacenamiento de Logística sin incorporar robots, montacargas, museo ni editor industrial. Cada función portable declara sus archivos, dependencias, servicios y permisos.

```text
apps/                              Aplicaciones y sus interfaces
  core-empty/                      WebXR sin sectores
  project-viewer/                   Visor genérico y gestor de módulos
  public-viewer/                    Demostración pública acotada
  workspace/                       Editor industrial existente
  api/                             Autenticación, permisos y datos privados
packages/                          Infraestructura reutilizable
  core/                            Registro, ciclo de vida y sesiones de proyectos
    project-selection.js           Selección y cierre de dependencias
    project-session.js             Cambiar de proyecto y gestionar sus módulos
  contracts/                       Esquemas y datos JSON validados
  project-format/                  Carpetas de proyecto y archivos .stproject
  module-sdk/                      API para implementar funciones
  render-three/                    Adaptador de render, entrada y WebXR
  voice-assistant/                 Asistencia opcional mediante un puerto
modules/                           Sectores completos
  logistica-industrial/
  artes/
  agricultura/
  turismo/
  educacion/
  alimentos/
    manifest.json                  Identidad, versión y funciones del sector
    functions/<funcion>/
      function-manifest.json       Paquete y lista completa de archivos
      manifest.js / index.js       Declaración y registro del runtime
      schema.js / runtime.js       Datos y comportamiento propios
      scene.js                     Contenido 3D opcional de la función
      ui.js / server.js            Interfaz y validación propias
      migrations.js               Migraciones explícitas del estado
      assets/                     Recursos de esta función, si los necesita
      contract.test.mjs            Comprobaciones de su contrato
projects/<proyecto>/project.json    Selección, entidades y componentes
tooling/modules/                   Crear, descubrir y copiar paquetes
tooling/scenarios/                 Adaptadores de construcción de escenarios con Node
artifacts/projects/                Distribuciones seleccionadas e inmutables
data/                             Datos privados, temporales y resultados locales
```

Los nombres internos de las funciones existentes pueden ser distintos; el manifiesto declara sus archivos reales. La plantilla nueva usa esta estructura. No es necesario mover archivos antiguos ni reescribir rutas guardadas para utilizarla.

## Crear un proyecto con funciones instaladas

El generador crea un manifiesto en una carpeta nueva de `projects/` a partir de la plantilla del núcleo. Cada proyecto recibe su propio identificador de mundo.

```sh
npm.cmd run framework:create -- --list
npm.cmd run framework:create -- --project laboratorio
npm.cmd run framework:create -- --project visita-museo --title "Visita al museo" --function tourism.routes
npm.cmd run project:build -- --project projects/laboratorio/project.json
npm.cmd run project:build -- --project projects/visita-museo/project.json
```

Repite `--function` para combinar funciones instaladas o usa `--all` para seleccionarlas todas. El compilador resuelve las dependencias de la selección.

## Crear otro sector

```sh
npm.cmd run module:create -- --sector salud --id sector.health --folder checklist --function health.checklist --project salud --title Salud
npm.cmd run project:build -- --project projects/salud/project.json
```

El primer comando crea un sector con una función completa y un proyecto inicial. Incluye estado propio, esquema, acciones, interfaz, validador, migración y prueba. No sobrescribe carpetas ni modifica una lista central de sectores. La función de ejemplo permite configurar e inspeccionar sus datos; se sustituye su comportamiento por el del nuevo dominio.

El segundo comando genera una carpeta nueva en `artifacts/projects/`. Esa carpeta contiene el visor, el código seleccionado y sus recursos declarados. Puede trasladarse como distribución estática; no incorpora la API, usuarios, proyectos privados ni recursos de los otros sectores. El visor 3D inicial muestra primitivas de referencia: cada sector aporta su experiencia mediante adaptadores autorizados.

Para partir de un proyecto madre sin sectores:

```sh
npm.cmd run project:build -- --project projects/framework-base/project.json
```

Para desarrollar una experiencia con nuevos puertos, la aplicación debe implementar y conceder esos adaptadores. El compilador genérico admite `platform.scene`; rechaza capacidades para las que no tiene adaptador. No concede permisos porque aparezcan escritos en un JSON.

## Crear un escenario 3D

Desde la raíz del repositorio, elige nombres libres para el sector y el proyecto. Este ejemplo genera una función con un indicador, la prueba y construye una distribución independiente.

```powershell
npm.cmd run module:create -- --sector laboratorio --id sector.lab --folder indicador --function lab.indicator --project estacion-lab --title "Laboratorio" --scene
node --test modules/laboratorio/functions/indicador/contract.test.mjs
npm.cmd run project:build -- --project projects/estacion-lab/project.json
```

Abre la carpeta generada bajo `artifacts/projects/` mediante un servidor web. Para WebXR utiliza HTTPS o localhost. Al desactivar la función desaparece el indicador. Al reactivarla se monta una sola vez y recupera su configuración. El cubo del visor sirve de referencia cuando el contenedor queda vacío.

1. Reemplaza el indicador en `modules/laboratorio/functions/indicador/scene.js`. Usa metros y añade los objetos a `scope.port('platform.scene').root`. El host aporta cámara, renderizador y reloj. Registra la simulación con `scope.register('systems', nombre, {step(delta) {}})`.
2. Libera las geometrías y materiales propios con `scope.own`. Retira el grupo y los listeners con `scope.onDispose`. Los recursos compartidos pertenecen a quien los creó.
3. Define los datos en `schema.js` y el comportamiento en `runtime.js`. Mantén los contratos y `metadata.files` sincronizados en `manifest.js`, `function-manifest.json` y la entrada de `manifest.json` del sector. `module:manifests` normaliza los descriptores JSON. El descubrimiento lee estos descriptores sin ejecutar `manifest.js`.
4. Usa nombres de carpeta que empiecen con una letra minúscula y continúen con minúsculas, dígitos o guiones. El límite es de 60 caracteres en sectores y funciones y de 40 en proyectos. Respeta mayúsculas y minúsculas en las rutas. Cada función tiene un identificador y una carpeta propios.

Los escenarios del catálogo de SmartTwin siguen su proceso de generación en `tooling/assets/generate-public-scenes.js`. Los adaptadores de `tooling/scenarios/` permiten generarlos sin instalar el árbol de pruebas. Los archivos de compatibilidad en `tests/support/` delegan en esos mismos adaptadores.

Los shaders se editan en `packages/render-three/shaders/*.glsl`. `npm.cmd run build` genera `packages/render-three/src/shaders.js` antes de compilar. Con el servidor de desarrollo abierto, usa `npm.cmd run shaders:pack` después de modificar GLSL. La auditoría verifica que el archivo generado coincida con las fuentes.

## Seleccionar únicamente lo necesario

```json
{
  "format": "smarttwin.project",
  "version": 1,
  "id": "project.finca",
  "worldId": "world.finca",
  "modules": [
    {"id": "sector.agriculture", "version": "1.0.0", "functions": ["agriculture.harvest"]},
    {"id": "sector.tourism", "version": "1.0.0", "enabled": false}
  ],
  "entities": []
}
```

La función de cosecha incorpora su dependencia `logistics.storage`, compartiendo un único servicio de inventario. Turismo desactivado permanece en el documento y queda fuera de sus loaders, recursos y bundle. También se admite desactivar una raíz con `{"id":"agriculture.harvest","enabled":false}` dentro de `functions`.

Una dependencia requerida permanece disponible mientras exista un consumidor. Desactivar una referencia directa de Almacenamiento no elimina el inventario que todavía necesita Agricultura. La interfaz distingue estas funciones de las elegidas directamente.

La comprobación de compilación rechaza imports hacia sectores ajenos a la selección y helpers propios omitidos en `metadata.files`. Esquemas, UI, validadores, migraciones, pruebas y assets declarados también deben pertenecer a esa lista: una copia no puede parecer completa y omitir un archivo necesario.

## Activar, desactivar y cambiar de proyecto

El visor genérico incluye controles para cada módulo y función:

| Acción | Resultado |
| --- | --- |
| Pausar / Continuar | Suspende o reanuda sistemas y comandos; conserva recursos y estado. |
| Desactivar / Activar | Retira o registra funciones, libera recursos propios sin consumidores y conserva sus datos. |
| Quitar del proyecto / Añadir | Cambia la selección del documento. Los datos opacos permanecen disponibles para recuperarlos. |
| Abrir proyecto | Abre otro JSON compatible con los paquetes incluidos en esa distribución. |
| Descargar proyecto y estado | Guarda selección, entidades, estado lógico y módulos pausados en un JSON local. |

El catálogo compilado determina qué código está disponible. Un JSON no instala scripts ni descarga módulos. Para incluir otro paquete hay que añadirlo al repositorio y volver a compilar. Las referencias ausentes opcionales se conservan y pueden quitarse desde el gestor. Si falta un proveedor requerido, se informa el problema antes de detener el proyecto actual.

La sesión reutiliza un solo renderizador y reloj. Antes de cambiar de mundo valida versiones, capacidades y estado; retira el anterior y activa el nuevo. Si la activación falla, intenta restaurar el anterior. No ejecuta dos mundos sobre los mismos puertos para simular un cambio instantáneo. Los errores de limpieza o recuperación se comunican, no se ocultan.

El estado lógico se conserva en memoria, separado por `worldId` e `id` de proyecto; use identificadores distintos para proyectos diferentes. La descarga es necesaria para conservarlo al cerrar o recargar. No constituye un checkpoint de custodia física industrial: ese contrato sigue siendo independiente.

La API compartida también puede usarse desde otra aplicación:

```js
import {createProjectSession} from './packages/core/index.js';

const session = createProjectSession({catalog, grants, ports});
await session.open(project);
await session.pauseModule('sector.agriculture');
await session.resumeModule('sector.agriculture');
await session.disableModule('sector.agriculture');
await session.enableModule('sector.agriculture');
// En el único loop de la aplicación: session.step(delta).
const snapshot = session.capture();
await session.dispose();
```

Cada función registra recursos mediante su scope y los libera al retirarse. Las cargas retenidas y reservas pueden bloquear la retirada mediante `canStop`. Cerrar la página admite una limpieza terminal forzada; no debe usarse para ignorar una operación pendiente durante cambios normales de módulo.

## Compartir funciones entre sectores

Preferir una dependencia y un servicio compartido cuando dos sectores deban operar sobre el mismo inventario o proceso. Para una variante independiente de código:

```sh
npm.cmd run module:copy -- --function logistics.storage --sector agricultura --folder almacenamiento-propio --id agriculture.storage-propio --version 1.0.0
```

La copia transporta los archivos declarados, registra un namespace nuevo y conserva procedencia y hashes. No copia estado vivo ni actualiza el origen. Dos proveedores del mismo servicio no se activan juntos; utilice un consumidor o adaptador si necesita dos interfaces para el mismo inventario.

## Compatibilidad del editor existente

`apps/workspace` mantiene el editor y la simulación industrial completos mediante `logistics.workspace`. Ese adaptador conserva ciclo de vida de página: cambiarlo por otra aplicación requiere guardar y recargar. El gestor impide presentarlo como un paquete que se pueda retirar en caliente. Los componentes visuales antiguos de montacargas, robots y simulación no se han convertido automáticamente en funciones portables por estar bajo una carpeta `functions/`.

El núcleo, los proyectos genéricos y las funciones portables se pueden utilizar sin cargar ese editor. Algunos helpers antiguos de `render-three` conservan configuraciones de materiales y salas por compatibilidad, pero no pertenecen al grafo de los proyectos genéricos seleccionados. La voz ya es opcional y recibe su contexto mediante un puerto; la integración industrial vive en su sector.

## Auditar el proyecto

Ejecuta la auditoría después de compilar y antes de publicar. El informe se genera localmente y conserva los archivos encontrados.

```sh
npm.cmd run audit:architecture
npm.cmd run --silent audit:architecture -- --json
npm.cmd run test:modularity
npm.cmd run test:modular-browser
npm.cmd run pages:verify
```

| Comprobación | Interpretación |
| --- | --- |
| Dependencias | Revisa imports relativos literales, reexportaciones y llamadas literales a `require` e `import()` desde las entradas conocidas. Las rutas calculadas y los scripts externos requieren revisión manual. |
| Posibles huérfanos | Un archivo JavaScript sin ruta desde esas entradas es un candidato. Confirma su uso como adaptador, trabajador o recurso cargado en el navegador antes de retirarlo. |
| Identidad por SHA-256 | Compara archivos de `apps`, `packages`, `modules`, `projects`, `tooling`, `tests`, `docs` y `skills`. Excluye instalaciones, datos locales y copias de distribución. Las miniaturas por escena y los `package.json` que delimitan CommonJS pueden requerir archivos idénticos. |
| Escenarios | Comprueba los documentos y sus miniaturas. `historical` enumera capturas cuyo documento de referencia cambió. Revisa la imagen antes de renovar su procedencia. |
| Publicación | Comprueba la lista de archivos y sus hashes en `public-viewer`, `workspace` y `core-empty`. Vuelve a compilar si cambian las fuentes. Una publicación íntegra por sí sola no demuestra que esté actualizada. |

Los errores de estructura o integridad devuelven un código de salida distinto de cero. Los grupos idénticos, las capturas anteriores y los posibles huérfanos son avisos para revisión. El informe detallado muestra las rutas.

La prueba de navegador utiliza una distribución real de Agricultura, HTTPS y Chrome temporales: pausa, retirada, reactivación, cambio de proyecto e importación de estado. No utiliza cuentas ni proyectos del usuario. El rendimiento y los controles físicos de Quest 3 requieren además una sesión en el visor.

[Resultados y límites de esta validación](modularity-validation-2026-10-30.md).

## Funciones de cada escenario

En **Administración → Funciones de escenarios**, el superadministrador define la política del servidor. Una función activa por defecto se hereda en los niveles sin cambios. **Activar desde el editor** permite que el autor la habilite expresamente. **Bloqueado** suspende la función y sus dependientes, incluso si un proyecto anterior los activó. Los ajustes se conservan. El cambio se aplica en la consola actual y al recargar las demás sesiones. El servidor comprueba el bloqueo en cada solicitud del asistente.

En **Escenario → Configurar entorno, audio y Jarvis → Funciones del escenario**, elige **Heredar**, **Activar** o **Desactivar**. Pulsa **Aplicar entorno** y después **Guardar**. Cada nivel conserva sus propios ajustes.

- **Jarvis** muestra la guía. Puedes escribir el mensaje del recorrido. Durante una práctica prevalecen los pasos de la misión. Para mostrar solo texto desactiva **Voz, micrófono y chat** y **Jarvis en 3D**. El asistente avanzado requiere conversación y una aplicación con cuenta. El micrófono se abre a petición del usuario.
- **Fondo sonoro** admite hasta cuatro pistas por nivel. Selecciona el original de la sala, un ambiente generado, un archivo de biblioteca o **Importar audio**. Ajusta volumen, velocidad y repetición. **Escuchar** permite probar hasta 12 segundos. **Quitar pista** retira la asignación. Para borrar el archivo importado usa la sección de recursos del proyecto después de quitar todas sus referencias.
- **Zonas de sonido** y **Audio de equipos** se controlan por separado. El volumen general y el silencio afectan a la escucha del dispositivo. El audio de la sala multiusuario es independiente.

La biblioteca acepta OGG, MP3, WAV, M4A, AAC y FLAC. El editor comprueba el códec con Web Audio antes de importar desde la pista. Cada clip admite hasta 24 MiB, 180 segundos y 64 MiB decodificados. También rigen las cuotas del servidor. El navegador puede esperar una interacción para iniciar la reproducción.

La política se guarda en SQLite mediante `/api/studio/admin/features`. Los ajustes por nivel se guardan en `studio.environments`. La primera pista usa los campos históricos `ambientSound`, `ambientPreset` y `ambientVolume`. Las demás usan `ambientTracks`. Cada una admite `ambientRate` y `ambientLoop`.

El [catálogo de funciones](../packages/project-model/shared/scene-features.cjs) define los identificadores, etiquetas y dependencias. Para añadir una función, declara su entrada después de su dependencia y conecta el resultado de `resolve` con el ciclo de vida del servicio. Administración y editor generan los controles desde el catálogo. GitHub Pages usa el documento publicado y los valores de `SMARTTWIN_PUBLIC_VIEWER_CONFIG.sceneFeatures` incluidos al compilar. Actualizar esa publicación requiere un despliegue.
