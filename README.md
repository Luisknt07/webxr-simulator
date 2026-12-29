# SmartTwin · Framework WebXR por sectores

El repositorio separa el núcleo genérico, las aplicaciones y los módulos grandes por sector. Cada proyecto selecciona sus funciones y dependencias locales; no necesita incorporar todo SmartTwin. El visor público contiene un único escenario de robot, banda y montacargas. El editor, el catálogo completo y la administración se sirven desde la API con sesión y permisos.

## Organización

```text
apps/
  api/                    Servidor, autenticación, almacenamiento y administración
  core-empty/             Núcleo y adaptador WebXR sin módulos sectoriales
  public-viewer/          Demostración pública limitada y de solo lectura
  workspace/              Editor y simulación SmartTwin existentes
  project-viewer/         Visor genérico de composiciones sectoriales
  sector-demo/            Ejemplos ejecutables de integración
packages/
  contracts/              Documentos genéricos, validación y versiones
  core/                   Registro, dependencias, estados, reloj y ciclo de vida
  module-sdk/             Contrato de funciones y recursos administrados
  render-three/           Render, entrada de escritorio/móvil y WebXR
  project-format/         Formato de carpetas de proyecto y contenido .stproject
  project-model/          Modelo y esquemas de compatibilidad del editor existente
  assistant-core/         Agente, herramientas tipadas y ciclo de vida independiente
  assistant-ui/           Conversación, fuentes y análisis visual opcionales
  voice-assistant/        Voz y micrófono contextual reutilizables
  input-devices/          Mandos, volante, pedales y calibración local opcional
  tools/                  Herramientas opcionales: editor, CAD, IA y colaboración
modules/
  logistica-industrial/   Robots, bandas, montacargas, almacén y flujo de materiales
  agricultura/            Cosecha y conexión selectiva con almacenamiento
  turismo/                Recorridos y experiencia del museo existente
  educacion/              Evaluación y aprendizaje
  alimentos/              Lotes y trazabilidad
projects/                 Composiciones JSON, marca, ejemplos y escenas por proyecto
artifacts/                Salidas locales reproducibles, excluidas de Git
  public-viewer/          Único contenido que publica GitHub Pages
  workspace/              Distribución privada; exige sesión en el servidor
  core-empty/             Ejemplo independiente, sin sectores
  projects/               Distribuciones generadas por composición
tests/                   Contratos nuevos y regresiones de compatibilidad
tooling/                 Compilación, módulos, publicación, mantenimiento y QA
  scenarios/             Adaptadores para generar escenarios con Node
data/                    SQLite, archivos y resultados locales fuera de Git
```

Dentro de un sector, `functions/<función>/` reúne su implementación, esquema, UI, validación de servidor, migraciones, pruebas y manifiesto. Las funciones exportables se conectan mediante contratos versionados; el núcleo no importa sectores. Los archivos físicos del sistema anterior se trasladaron a estas carpetas y sus imports se actualizaron. `tooling/layout-map.json` documenta la correspondencia de rutas y ayuda a ejecutar las herramientas antiguas.

El Workspace incorpora un [asistente inteligente modular](docs/intelligent-assistant.md) con herramientas del editor, consulta web, fuentes y gráficos. DeepSeek y ElevenLabs se configuran en el servidor; sin claves funcionan los comandos locales y la guía existente. La investigación visual es una pantalla complementaria de escritorio/móvil, y la voz conserva sus controles WebXR.

La [configuración de mandos y volante](docs/input-devices.md) permite detectar entradas estándar, calibrar pedales y adaptar los mandos del vehículo. El paquete no depende del renderizador ni escribe contenido de proyectos; utiliza el bucle existente y preferencias locales del navegador.

El [taller opcional de diseño Anatomy](docs/anatomy-design.md) crea piezas paramétricas, materiales, articulaciones y despieces 2D/3D. Se abre desde **Añadir → Diseño y despiece 2D/3D** o el inspector de un objeto. Inserta mallas CAD reales, conserva el modelo editable y guarda planos SVG y diseños JSON en los archivos del proyecto; el kit completo original se conserva con licencia MIT.

La [presentación de los equipos existentes](docs/native-equipment-design.md) integra acabados de fabricación, normales de superficie corregidas, paneles de control seleccionables y vistas técnicas de Anatomy en los monitores. Actúa directamente sobre los robots, montacargas, transportadores y estanterías nativos; las vistas 2D usan sus propias mallas y poses. La mejora conserva sus presupuestos de triángulos y sus mecanismos de simulación.

## Ejecutar y compilar

Requiere Node.js 24 o posterior. En PowerShell utiliza `npm.cmd` si la política bloquea `npm.ps1`.

```powershell
npm.cmd ci
npm.cmd run build:apps
npm.cmd run audit:architecture
npm.cmd run core:empty
npm.cmd run sector:demo -- agricultura
npm.cmd run sector:demo -- alimentos
npm.cmd run project:build -- --project projects/agricultura/project.json
npm.cmd run module:discover -- --project projects/turismo/project.json
```

El repositorio guarda una sola copia de cada recurso de origen. `npm.cmd run build:apps` reconstruye las tres aplicaciones con las escenas guardadas. En una copia nueva, `npm.cmd start`, `serve:local`, `serve:lan` y `test:framework` las preparan si faltan sus manifiestos. Tras modificar el código, vuelve a ejecutar `build:apps`. Reserva `npm.cmd run build` para regenerar también los shaders, las escenas de ejemplo y el catálogo de recursos.

`npm.cmd run build:public` compila y verifica únicamente la demostración. GitHub Actions lo ejecuta desde el código de cada publicación en `main`. Para medir una visita sin caché en Chrome, ejecuta `npm.cmd run test:web-loading` después de compilar. El informe en `data/qa-studio/` indica solicitudes y bytes descomprimidos por pantalla para escritorio y móvil emulado.

`core:empty` demuestra que el núcleo funciona sin sectores. `project:build` genera un visor independiente con las funciones seleccionadas por el documento y sus dependencias. La compilación comprueba su cierre de imports para evitar arrastrar otros sectores. Sus paneles son modelos declarativos. Un documento JSON no ejecuta código ni concede permisos.

Para [crear un módulo con un escenario 3D](docs/modular-projects.md#crear-un-escenario-3d), usa `module:create` con `--scene`. La [auditoría de arquitectura](docs/modular-projects.md#auditar-el-proyecto) revisa dependencias, archivos idénticos, posibles huérfanos, escenas y publicaciones locales. El informe completo se obtiene con `npm.cmd run --silent audit:architecture -- --json`.

Para trabajar localmente:

```powershell
npm.cmd run admin:init -- bootstrap --username administrador
npm.cmd run dev
```

El arranque local también inicia LiveKit Server desde `data/vendor/livekit-1.13.11`
para los avatares, chat y micrófono de las salas. Sus claves se conservan en
`data/local-native-rooms/`, fuera de Git. Para servir lo ya compilado, utiliza
`npm.cmd run serve:local`. Ambos procesos se detienen al cerrar el servidor.

Para conectar móviles, PC y visores de la misma red utiliza `npm.cmd run serve:lan`.
Inicia HTTPS/WSS, anuncia una dirección ICE de la red privada y muestra la URL
compartida. Cada dispositivo debe confiar manualmente en el certificado público
local. Consulta [dispositivos y replicación](docs/metaverse-devices-and-replication.md)
para puertos, preparación de sesión, cámara opcional y límites de validación.
Si ya has configurado `SMARTTWIN_ROOM_URL`, se utiliza ese servicio de salas.

Si reenvías el puerto **8081** desde **Ports** en VS Code, configura la dirección
HTTPS que aparece en **Forwarded Address** antes de arrancar `serve:local` o
`serve:lan`. El servidor usa esa dirección exacta para el inicio de sesión y el registro.

```powershell
$env:SMARTTWIN_DEV_TUNNEL_ORIGIN = 'https://tu-tunel-8081.use.devtunnels.ms'
npm.cmd run serve:lan
```

Para conservarla en este equipo, también puedes guardarla en una sola línea en
`data/local-native-rooms/dev-tunnel-origin.txt`. Actualiza el valor si VS Code cambia
la dirección reenviada.

Desde un PC conectado a una sala, **Compartir pantalla** abre el selector de
pestaña, ventana o escritorio. Los demás ven la presentación en un monitor
dentro del escenario y pueden ampliarla desde **Sala grupal**. Hay un presentador
a la vez; el creador puede detenerlo. Cámara y micrófono tienen controles propios.

El [taller de RV y reloj de muñeca](docs/vr-workshop-and-wrist.md) incorpora
pizarra, marcador 3D, medición de distancias y áreas, módulos con rejilla y
reserva compartida, pantallas web y reproducción de video directo. Se abre
desde **Mi espacio → Taller** o desde el reloj en el visor.
La fábrica incluye una estación preparada con pizarra, marcadores, borrador y
monitor. **Ir al espacio de trabajo** permite localizarla; el monitor reproduce
el video guía, abre páginas interactivas en PC y muestra la presentación compartida.

La CLI solicita la contraseña sin mostrarla. Conserva el directorio `data/` y haz copia de seguridad antes de una migración de datos. `dev` recompila y utiliza HTTP exclusivamente en loopback, por defecto `http://localhost:8081`. Abre `/login` y luego `/editor`. WebXR requiere un contexto seguro; para entrar desde Quest configura HTTPS con un certificado confiable para el visor.

En el modo local explícito, el servidor detecta los nuevos manifiestos de `artifacts/` después de publicar una compilación y vuelve a verificar sus archivos sin reiniciar las cuentas ni las sesiones. Un archivo modificado sin su manifiesto válido sigue siendo rechazado. En producción se conserva la publicación cargada al arrancar; reinicia el servidor al desplegar otra versión.

En producción, configura `SMARTTWIN_TLS_KEY` y `SMARTTWIN_TLS_CERT`, o declara las IP exactas de tu proxy HTTPS en `SMARTTWIN_TRUSTED_PROXY_ADDRESSES`. Después ejecuta `npm.cmd start`. El servidor rechaza un arranque sin TLS/proxy salvo el modo local explícito. Consulta [configuración y API](apps/api/README.md) y [límites de seguridad](docs/framework-security.md).

## Demostración y gestión de proyectos

La [demostración principal](https://luisknt07.github.io/webxr-simulator/#demostracion) abre la Sala principal del museo. Sus portales permiten explorar instrumentos, fotogrametría, vértigo y panoramas de 360°. La [galería](https://luisknt07.github.io/webxr-simulator/#escenarios) permite alternar entre ambas demostraciones sin iniciar sesión.

El [enlace directo a la bodega](https://luisknt07.github.io/webxr-simulator/#demostracion/vr-robot-dispatch) abre la escena completa. La pared de trabajo incluye el plano de la bodega, la pizarra de operaciones, el monitor web y la pantalla para compartir. El navegador solicita permiso al iniciar una captura. La portada y la galería cargan el entorno 3D solo al elegir la demostración.

En [cada módulo](docs/vestibulo-modular.md), cada tarjeta representa un proyecto. El lobby aparece como primer nivel dentro de su proyecto. El superadministrador puede configurar la biblioteca y el acceso por misiones en **Administración → Proyectos**. Pulsa **Usar como base** para crear una copia y enlazar proyectos del mismo módulo. Las tarjetas con niveles agrupan las prácticas de un proyecto. Desde [Industria y logística](https://luisknt07.github.io/webxr-simulator/#proyectos/industria) se pueden abrir la Bodega y otros 24 escenarios industriales en modo de solo lectura. El catálogo público incluye la sala principal. Los proyectos de cuenta, la edición y el modo juego requieren Studio.

- En **Proyectos y niveles → Modulares**, elige una plantilla y pulsa **Crear copia** o usa **Importar JSON**. Puedes descargar la copia con su estado para abrirla en su visor modular. Las plantillas originales se conservan.
- En **Objetos del proyecto**, elige una entidad como una ruta o una evaluación. Puedes ocultar sus datos en el visor, bloquearla o eliminarla de la copia. Los objetos ocultos siguen disponibles para volver a mostrarlos desde esa lista.
- En **Guardados** y **Modulares**, selecciona una copia para bloquearla, ocultarla o eliminarla con confirmación. El bloqueo protege la edición y el borrado. Para operar sobre la copia abierta, cambia primero de proyecto.
- Para recuperar una copia oculta, activa **Incluir ocultos**, selecciónala y pulsa **Mostrar**. Ocultar filtra la lista y conserva los permisos de acceso.
- En el **Inspector** del editor, usa **Visible** y **Bloqueado** para cada objeto. La jerarquía permite seleccionar objetos ocultos. Desbloquea el objeto antes de editarlo o eliminarlo. Al eliminar un elemento nativo de la escena base se conserva oculto para mantener las referencias del escenario.

Para verificar la publicación en Chrome, ejecuta `node tooling/qa/warehouse-release.cjs --pages`. Sin opciones comprueba el paquete local y con `--editor` prueba los controles en una cuenta temporal.

## Conectar o copiar una función

El descubrimiento lee `modules/<sector>/manifest.json` y los manifiestos de funciones instaladas. El proyecto declara qué sector y funciones utiliza. Agregar una carpeta no activa automáticamente todo su código: se valida y se incorpora al seleccionar la función. Una dependencia ausente o incompatible produce un error explícito; una referencia opcional puede conservarse sin activación.

Agricultura usa `agriculture.harvest` y la dependencia exportada `logistics.storage`. Este último proporciona un inventario lógico transaccional; no inicia el mundo físico industrial. Si necesitas una copia independiente:

```powershell
npm.cmd run module:copy -- --function logistics.storage --sector agricultura --folder almacenamiento-propio --id agriculture.storage
```

La copia incluye todos los archivos declarados, mantiene procedencia y hashes, cambia el espacio de nombres y no modifica el origen. Luego selecciona el nuevo identificador en el proyecto y ajusta explícitamente los consumidores que deban utilizarlo. Un mundo permite un único proveedor de cada servicio compartido, para evitar dos inventarios contradictorios. Véase [guía del SDK y composición](docs/framework-modules.md).

## Alcance de la migración

El núcleo independiente, el SDK, el descubrimiento, la copia, los cinco sectores de ejemplo y la API de documentos genéricos son ejecutables y tienen pruebas. Agricultura, alimentos, educación y recorridos aportan funciones iniciales de dominio; no representan simuladores completos de todos esos sectores.

La simulación industrial y el museo conservan su comportamiento y modelos existentes. El editor completo usa un adaptador de compatibilidad con ciclo de vida de página: para cambiar esa aplicación se guarda y recarga. No admite retirar todo el editor en caliente. Las funciones SDK sí tienen ciclo de vida, dependencias y limpieza administrados. El inventario lógico portable y las cargas físicas industriales mantienen registros distintos y no se presentan como una misma simulación.

## Publicación y seguridad

GitHub Pages publica únicamente `artifacts/public-viewer`, verificado mediante hashes y una lista cerrada de archivos. No aloja la API ni el editor. El botón de acceso del visor puede apuntar a un backend HTTPS configurado; sin backend muestra la información de conexión. No existe un servidor privado nuevo desplegado automáticamente.

El repositorio y el código que recibe un navegador son públicos. La protección de proyectos, sesiones y archivos privados ocurre en el servidor, no ocultando botones. No guardes secretos en módulos, escenas, bundles ni Git. El servidor sirve artefactos aprobados, nunca la raíz del repositorio.

## Validación y documentación

```powershell
npm.cmd run test:framework
npm.cmd run test:api-production
npm.cmd run test:legacy
npm.cmd run pages:verify
```

La comprobación de navegador exige el SHA-256 del bundle de Workspace que se haya revisado: `npm.cmd run test:browser -- --expected-workspace-sha256 <hash-revisado>`. Sustituye el marcador por los 64 caracteres de la huella; sin ella se rechaza la ejecución para evitar comprobar un artefacto diferente.

`test:legacy` incluye una prueba de simulación prolongada que puede tardar bastante. Las pruebas gráficas automatizadas usan un navegador de escritorio; la estabilidad y el rendimiento final en Quest 3 necesitan una sesión física en el visor.

Las manos WebXR usan una piel articulada local de 25 juntas por mano. El índice medido pulsa los botones industriales, los mandos de cabina y los paneles 3D; el contacto exige retirar el dedo antes de repetir y se cancela si se pierde el seguimiento, cambia la visibilidad de la sesión o se cierra la interfaz. La pinza permite seleccionar, agarrar las cajas y soltar al abrir los dedos; el agarre cercano conserva el desplazamiento respecto a la mano sin saltos. Volante y palancas mantienen el agarre físico con pinza. El teletransporte original se confirma apuntando al suelo y soltando la acción principal; rechaza obstáculos y se bloquea al conducir. El seguimiento depende de que el visor/navegador conceda `hand-tracking` ([WebXR Hand Input](https://immersive-web.github.io/webxr-hand-input/)); con mandos continúa disponible el gatillo y se reenvían los eventos nativos de agarre que Three r112 no expone. `node --test tests/framework/xr-hand-interaction.test.mjs` verifica medidas, UV, pulsación, pinza, pérdida de seguimiento y teletransporte con entradas XR emuladas; no certifica un visor físico.

- [Referencia histórica de la propuesta modular](docs/modular-framework-proposal.md)
- [SDK, módulos y composición](docs/framework-modules.md)
- [Motor de recorridos 3D · etapas, pruebas y criterios de entrega](docs/photogrammetry.md#ruta-de-desarrollo-del-motor-3d)
- [Organización reutilizable, gestor de módulos y nuevos proyectos](docs/modular-projects.md)
- [Proyectos independientes con Content, niveles e intercambio de módulos](docs/projects-content-levels.md)
- [Seguridad y despliegue](docs/framework-security.md)
- [Auditoría del framework y resultados](docs/framework-audit.md)
- [Resultados de validación](docs/framework-validation.md)
- [Auditoría del 30 de octubre de 2026: correcciones, pruebas y pendientes](docs/audit-2026-10-30.md)
- [Pantalla inicial e instalaciones compactas de RV](docs/vr-facility-home.md)
- [Guía del editor](docs/studio-guide.md)
- [Cuentas y sesiones](docs/studio-service.md)
- [Bandas](docs/conveyor-library.md), [estanterías](docs/warehouse-racks.md), [robots](docs/robot-grasp-clearance.md), [montacargas](docs/vehicle-front-mirror.md)

El plano del montacargas utiliza una cámara cenital de la escena con materiales, demarcaciones y equipos reales; rutas y objetivos conservan la misma proyección métrica. Comparte un único render auxiliar con la inspección y el retrovisor, a un máximo de 6 actualizaciones/s en escritorio y 4 en RV para la vista de instalación. El esquema de inserción ocupa toda su columna y adapta su encuadre a las horquillas y entradas físicas. `node --test tests/framework/vehicle-live-facility.test.mjs` comprueba la proyección, el presupuesto, la restauración del techo y del estado de render; `tooling/qa/public-facility-display.cjs <sha256>` verifica el artefacto público en Chrome aislado, los colores, pantallas, ampliación y reutilización de recursos.

Los rótulos de volante, palancas, pedales y botones se mantienen al abrir menús y se dibujan después de la carrocería, con oclusión física. Las marcas de las horquillas separan su profundidad del acero para evitar superficies en conflicto. La consola hidráulica se acerca 10 cm al operario; los pomos se inclinan hacia el volante conservando la separación durante todo el recorrido y sus agarres de ratón, tacto y RV. `tooling/qa/public-xr-cab.cjs` comprueba los píxeles reales de los rótulos con el plano activo, los controles y la estabilidad de la pose de horquillas en el navegador; la evaluación ergonómica en un visor físico sigue pendiente.

Los racks selectivos y de doble profundidad dejan abiertos los vanos superiores, con uniones y diagonales a fondo en los bastidores laterales y largueros naranjas en cada nivel de carga. El rótulo de fila se fija al primer montante. Los bancos de picking de un nivel y las ventanas de extractores conservan su acceso operativo. Los códigos utilizan una hoja de glifos compartida de 512 × 512, trazos más gruesos y placas mayores dentro de los largueros; las etiquetas pequeñas de pallet distribuyen el texto completo en dos líneas. El conjunto de texturas del rack, incluidos mipmaps, queda por debajo de 1,5 MiB. Las pruebas de geometría, recogida alta/baja, custodia, robots y movimientos de racks verifican sus contactos e identidades; `tooling/qa/public-rack-readability.cjs <sha256>` captura el modelo público real, sus códigos y vistas de estudio.

SmartTwin conserva código y recursos procedentes de Hello WebXR de Mozilla y las licencias de sus dependencias y activos. Consulta `LICENSE` y las licencias incluidas junto a cada recurso.
