# Instalaciones por módulo

## Activar una especialidad en Studio

1. Entra con la cuenta propietaria del servidor. Abre **Administración → Módulos**.
2. Selecciona al menos un módulo disponible y pulsa **Guardar disponibilidad**. La selección se aplica a toda la instalación. Para una escuela de arte, marca únicamente Artes. Para demostraciones, usa **Seleccionar disponibles**.
3. Recarga las pestañas abiertas. Revisa Inicio, la galería y la biblioteca de un proyecto nuevo. En el editor se conservan instalaciones, señalización, controles, pizarra, monitor e importaciones privadas. Los recursos especializados dependen del proyecto.

La configuración persiste en SQLite. El servidor comprueba los permisos de acceso y la disponibilidad al abrir proyectos. Desactivar conserva los trabajos y los archivos. Para recuperarlos, reinstala el mismo paquete si se retiró y vuelve a habilitarlo. GitHub Pages muestra la demostración pública y carece de una base privada de cuentas. La selección de un servidor pertenece solo a ese servidor.

## Directorios de trabajo

| Módulo | Carpeta dentro de modules | Contenido |
| --- | --- | --- |
| Artes | artes | Taller, lienzo, pintura, escultura y sonido |
| Turismo y patrimonio | turismo | Sala original con portales, rutas 360°, visitas y escáner 3D |
| Industria y logística | logistica-industrial | Bodega, CEDI, robótica, prácticas de juego y estudios industriales |
| Agropecuaria | agricultura | Cosecha y almacenamiento |
| Alimentos | alimentos | Lotes, caducidad y trazabilidad |
| Educación | educacion | Actividades y evaluación |

Los tres últimos vestíbulos ofrecen actividades guiadas con pizarra, medición y monitor. Sus plantillas portátiles contienen funciones sectoriales de registro y evaluación. Consulta [Salas por módulo](vestibulo-modular.md).

- Cada carpeta contiene un `manifest.json`, funciones, un perfil de sala y `projects/catalog.json`. El catálogo vincula la plantilla de demostración y los identificadores de escenarios. Las proyecciones históricas de `projects/smarttwin/scenes` siguen disponibles para las compilaciones existentes. El empaquetador copia las seleccionadas al módulo. Los tres estudios originales de Industria están en `modules/logistica-industrial/projects/examples`.
- Los proyectos privados se guardan por usuario en `data/users/<usuario>/modules/<carpeta>/projects/<proyecto>`. La base mantiene las revisiones y el vínculo con el módulo. Cambiar la selección global conserva el vínculo. Para cambiar de especialidad se necesita un proyecto nuevo o una copia compatible.
- Al iniciar Studio, los proyectos anteriores se asocian según su perfil, recorrido u origen conocido. Los proyectos antiguos sin indicios se asignan a Industria y logística por compatibilidad. Se conservan los directorios anteriores. Los archivos portátiles de sectores desconocidos se conservan sin ejecutar sus funciones.
- Para añadir una plantilla de desarrollo, ejecuta `npm run framework:create -- --module artes --project retrato --title "Estudio de retrato"`. Se crea `modules/artes/projects/retrato/project.json`. Para distribuir una escena o plantilla, declárala en el catálogo. Los proyectos de usuarios permanecen en su almacenamiento privado.

## Crear una entrega reducida

Desde la raíz del repositorio con dependencias instaladas ejecuta una compilación y elige la combinación deseada.

```sh
npm run build:apps
npm run module:distribution -- --module artes --studio
npm run module:distribution -- --module agropecuaria --module alimentos
```

Cada ejecución de distribución genera un directorio nuevo `artifacts/installation-<id>` con los siguientes elementos.

- **public/** contiene la demostración estática. Sirve solo esa carpeta por HTTP local o HTTPS y abre `#inicio`. El navegador necesita un servidor para cargar los módulos y los escenarios.
- **registry/** contiene los paquetes portátiles, el núcleo, las dependencias necesarias y los proyectos seleccionados. En la instalación de Studio configura la variable de entorno `SMARTTWIN_MODULES_ROOT` con la ruta absoluta de **registry** antes de iniciar el servidor. Mantén esta carpeta fuera del sitio público. En desarrollo local puedes arrancar Studio con `npm run serve:local`.
- **workspace/** aparece cuando incluyes `--studio`. Contiene el editor privado, una biblioteca de escenarios filtrada y su manifiesto de integridad. En este caso, configura `SMARTTWIN_INSTALLATION_ROOT` con la ruta absoluta de `installation-<id>` para que la API use juntos el visor, el registro y el editor de esa entrega. Esta variable tiene prioridad sobre el registro individual.
- **installation.json** enumera módulos, dependencias internas, versión de origen y bytes del visor incluidos y omitidos.

Para agregar o retirar paquetes genera la combinación nueva, apunta al nuevo registro, reinicia Studio y revisa **Administración → Módulos**. El núcleo descubre las carpetas del registro por su manifiesto. Una selección explícita exige habilitar cualquier módulo nuevo. Agropecuaria importa almacenamiento de Industria. La dependencia queda disponible para Agropecuaria sin abrir la sala industrial.

Para las entregas con `--studio` reinicia siempre con la raíz completa de la nueva entrega. El servidor de cuentas y la base de datos se administran por separado. El registro es una extensión de Studio. La distribución estática recorta los recursos grandes, pero el editor de Studio y el motor de la sala aún comparten código de la compilación general. Conserva los directorios fuente originales para recompilar. Eliminar carpetas del árbol de desarrollo puede romper importaciones heredadas. La administración de disponibilidad por sí sola mantiene el mismo uso de disco.

## Verificación local

```sh
node tooling/qa/architecture.mjs
node tooling/qa/public-module-lobbies.cjs
node tooling/qa/editor-modules.cjs
node tooling/qa/editor-modules.cjs --reduced
node tooling/qa/installation-modules.cjs
node tooling/qa/shared-module-lobbies.cjs artes
```
