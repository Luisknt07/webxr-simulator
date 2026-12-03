# Auditoría del framework SmartTwin

El inventario inicial del 29 y 30 de noviembre de 2026 corresponde a `ed1abec`. Incluyó el código versionado, los manifiestos, los puntos de entrada, el árbol instalado de npm y pruebas del servidor, la composición y el renderizador. El 3 de diciembre se amplió la revisión a los proveedores de Jarvis, la tableta, la publicación y las credenciales de esta instalación.

## Comprobación del 3 de diciembre de 2026

| Área | Qué se comprobó |
| --- | --- |
| Jarvis y voz | DeepSeek respondió una consulta real y devolvió cinco fuentes en una búsqueda. ElevenLabs sintetizó una instrucción en español y entregó 41.003 bytes de audio MP3. La API mostró estas funciones disponibles para una cuenta autenticada. El dictado de esta instalación usa el navegador. |
| Tableta WMS | En la demostración, el anfitrión cambió un robot articulado de seis ejes por un paletizador compatible de cuatro. La tableta mostró las imágenes de los modelos y descartó el SCARA para esa celda. En un segundo navegador, el participante recibió el equipo instalado y el diseño guardado en modo de consulta. |
| Reutilización | En Chrome, el proyecto de agricultura activó y retiró funciones y restauró su inventario. La voz se verificó además como módulo opcional. Cada proyecto aporta sus misiones, sus controles y las alternativas que valida su biblioteca. [Integración de la voz en otro proyecto](voice-assistant.md#módulo-reutilizable). |
| Credenciales | La búsqueda de las dos claves y su codificación Base64 dio cero coincidencias en los 11.849 objetos Git inspeccionados y en los 4.299 archivos revisados del árbol y las distribuciones. El empaquetado rechaza formatos de clave de proveedor. Se comprobó que el archivo de configuración privado solo concede acceso a la cuenta que ejecuta el servicio, SYSTEM y administradores locales. |
| Simulación | Se verificaron las misiones de almacén, el contacto de las horquillas con el pallet y la cámara de aproximación. Las pruebas cubrieron escritorio y entradas XR simuladas. Queda pendiente la comprobación con un visor físico. |

La suite del framework registró 1.144 pruebas. En la primera pasada completa hubo 1.142 aprobadas, un bloqueo intermitente de Windows al publicar una copia de una función y una omisión por falta de permiso para crear enlaces simbólicos de archivo. Se corrigió la copia y se reprodujo el bloqueo en su prueba de regresión. En la repetición de copia, compilación modular y publicación pasaron 38 de 39 pruebas. La única omisión fue la misma prueba de enlaces. Las pruebas de uniones de directorios y de protección de destinos pasaron.

Sobre Ubuntu, GitHub ejecutó las 15 pruebas de publicación, incluida la del enlace simbólico de archivo. Las 15 pasaron y el visor se desplegó correctamente. El flujo comprueba en cada publicación la protección frente a credenciales en archivos y enlaces a contenido privado. [Resultado de las pruebas y del despliegue en GitHub](https://github.com/Luisknt07/webxr-simulator/actions/runs/47190547151).

Los 307 programas de regresión industrial pasaron tras repetir los nueve que habían fallado y completar la prueba continua. En el laboratorio, la clasificación y el empaque se simularon 20 minutos por escenario. Generaron 2.473, 387 y 633 cargas respectivamente. Al cierre, la suma de las unidades despachadas y del inventario físico coincidió con lo generado, conservando referencia, masa y origen. Se comprobó además que cada identificador de carga era único.

La auditoría de dependencias registró tres avisos altos asociados al analizador de colores de Three.js. La distribución incorpora la corrección de ese analizador. La actualización de Three.js y la verificación de compatibilidad con WebXR siguen pendientes. [Detalle de la dependencia](framework-security.md#riesgos-conocidos-y-alcance-de-las-pruebas).

Una clave compartida por mensajería debe renovarse en el proveedor. El administrador puede sustituir el valor en el almacenamiento privado de la instalación y reiniciar la API. La inspección del repositorio y sus distribuciones cubre la aplicación. La revisión de consumos y accesos de terceros corresponde al historial de cada cuenta del proveedor. [Configuración privada de Jarvis](intelligent-assistant.md#activación-privada).

## Estructura y reutilización

| Capa | Responsabilidad |
| --- | --- |
| `packages/core`, `contracts` y `module-sdk` | Ciclo de vida, selección y dependencias de funciones, contratos de estado y puertos. El núcleo se ejecuta independientemente del navegador y del sector. |
| `packages/render-three` | Adaptador WebGL y WebXR compartido. Gestiona renderizado, recursos, entrada y perfiles del dispositivo. |
| `modules/<sector>/functions/<función>` | Comportamiento, esquemas, recursos y permisos de cada función. El manifiesto declara los archivos que pueden incluirse en un proyecto. |
| `projects/<proyecto>/project.json` | Selección y configuración de funciones para esa aplicación. `framework-base` es el punto de partida sin sectores. |
| `apps/` | Visores, catálogo, Workspace y API. El backend aplica la autorización y aporta almacenamiento e integraciones. |
| `artifacts/`, `data/` y `tooling/` | Distribuciones reproducibles, datos locales excluidos del repositorio y herramientas de compilación y verificación. |

La compilación por proyecto comprueba los archivos físicos del grafo de imports frente a los manifiestos. Puede combinar funciones de varios dominios y detecta imports de sectores no seleccionados o archivos sin declarar. Un sistema integrado se conecta mediante un adaptador que el host concede explícitamente y contratos versionados. Las credenciales y la autorización de las integraciones privadas pertenecen al servidor. El Workspace industrial aún reúne funciones históricas en su aplicación. La composición independiente es el punto de entrada para proyectos de otros sectores. [Guía de proyectos y módulos](modular-projects.md).

El inventario inicial incluyó 3.624 archivos versionados y 507.567.892 bytes lógicos, de los cuales 235.206.588 bytes eran distribuciones en `artifacts/`. Se revisaron 11 grupos de archivos idénticos por SHA-256 fuera de los artefactos y de los archivos menores de 32 bytes. Los grupos conservados corresponden a recursos con rutas de catálogo, publicaciones con su propia licencia o procedencia, iconos de plataforma y declaraciones de formato de paquetes. Se retiraron la configuración heredada de Webpack, cuatro alias a mapas de código que ya no existían y un caché de Python versionado.

La futura página informativa puede ampliarse en la entrada HTML/CSS de `apps/public-viewer`. El módulo de navegación carga `DemoScene.js` al abrir la demostración y el catálogo privado tiene su propia entrada. Cada aplicación mantiene su manifiesto de publicación.

## Seguridad

- La revisión usó OWASP ASVS 5.0 como referencia para autenticación, autorización, validación, comunicación segura y publicación. En noviembre se buscaron patrones de credenciales en los archivos fuente versionados. En diciembre también se comprobaron los valores de las dos claves de proveedor en los objetos Git locales y en las distribuciones. [OWASP ASVS](https://asvs.owasp.org/).
- El árbol npm pasó de 77 avisos a 3, con 0 críticos en el lockfile actual. La cadena de compilación usa Webpack 5 y TLS local generado por las herramientas de desarrollo, con el servidor propio como entrada HTTP. Los avisos altos restantes identifican el mismo analizador CSS de Three.js r112 y dos dependientes. El cargador de compilación acota sus entradas a 128 caracteres. La migración del motor sigue pendiente de compatibilidad con geometrías, texto y visores. [Migración a Webpack 5](https://webpack.js.org/migrate/5/) · [Aviso de Three.js](https://github.com/advisories/GHSA-fq6p-x6j3-cmmq).
- La CSP restringe scripts, workers, marcos y formularios. La entrada privada del motor conserva una excepción de evaluación para el texto 3D heredado. Para las escrituras, el servidor comprueba el origen completo y la conexión HTTPS o proxy de confianza. El manifiesto y el hash de cada recurso siguen limitando la publicación de contenidos. El hash de contraseña usa una política scrypt común con migración al iniciar sesión. [Controles y operación](framework-security.md).

Las funciones instaladas localmente pertenecen a la base de código de confianza. Las pruebas cubren las fronteras del repositorio. Una certificación requiere una evaluación independiente.

## Carga web y gráficos

| JavaScript de entrada | Antes, bytes | Después, bytes | Después, gzip estimado |
| --- | ---: | ---: | ---: |
| Bienvenida pública | 4.892.574 | 63.683 | 22.727 |
| Catálogo de escenarios | 858.622 | 75.243 | 25.444 |
| Workspace industrial | 7.808.323 | 7.500.161 | 2.601.513 |

Las cifras corresponden a archivos de producción. La demostración añade 4.763.679 bytes de JavaScript cuando se abre, además de sus datos. El catálogo puede mostrar fichas y opciones básicas con su índice pequeño. Las recetas completas y los recursos de previsualización se solicitan desde los flujos que los usan.

La iluminación en tiempo real usa materiales PBR, reflejos HDR prefiltrados desde un entorno compacto y oclusión de contacto en el piso para apoyos fijos. El mapa de contacto de 128 × 128 ocupa hasta 87.382 bytes con mipmaps y se calcula al cambiar la distribución. Su muestreo se integra en el material que ya dibuja el piso. El visor público usa hasta una sombra direccional y el presupuesto de escritorio, móvil o WebXR determina su resolución y disponibilidad. La implementación usa el renderizador WebGL nativo del proyecto. [Perfiles gráficos y pruebas](adaptive-graphics.md) · [Presupuestos de iluminación de Unreal](https://dev.epicgames.com/documentation/en-us/unreal-engine/lumen-performance-guide-for-unreal-engine).

En una cámara fija de 1.582 × 848, se comparó el mismo fotograma alternando la textura de contacto. Cambiaron 165.063 píxeles, con 313 llamadas de dibujo y 81.177 triángulos en ambas capturas. Chrome sobre Direct3D 11 registró cero errores de WebGL. Este ensayo mide el efecto visual y las llamadas de dibujo de esa vista.

## Comprobación

```powershell
npm.cmd ci --ignore-scripts
npm.cmd run build
npm.cmd run test:framework
npm.cmd run test:sectors
npm.cmd run test:graphics
npm.cmd run test:api-production
node tooling/deploy/verify-public.cjs
```

Se verificaron el núcleo sin sectores, la mezcla de funciones de varios sectores, los cinco contratos sectoriales, las fronteras de publicación, la API y la configuración de prácticas. En Chrome se abrió la bienvenida sin WebGL, se recorrió el catálogo en escritorio y a 390 píxeles de ancho, se inició CEDI-01 con 48 unidades y se restauró la práctica con Atrás. Se comprobó la recogida, el depósito y el contacto con los pallets del camión en escritorio y con el perfil Quest simulado a 72 Hz.

La evaluación de fluidez en móviles y visores físicos requiere medir los tiempos de fotograma en esos dispositivos.
