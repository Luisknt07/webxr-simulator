# Seguridad y despliegue del framework

El perfil público contiene un escenario de solo lectura. El editor, el catálogo adicional, los proyectos y la administración requieren sesión y permisos comprobados por el servidor. El código público y el historial del repositorio pueden inspeccionarse; esta arquitectura protege los datos privados mediante autorización, no mediante ofuscación.

## Fronteras implementadas

- `apps/api/index.cjs` sirve únicamente archivos de artefactos incluidos en sus manifiestos y verifica sus hashes. No publica carpetas del repositorio, bases de datos, `.env`, pruebas ni source maps. Rechaza rutas fuera de la distribución y enlaces simbólicos.
- `/editor` y `/workspace/` requieren sesión. Sus bundles y recursos también requieren sesión; una cuenta observadora no obtiene permiso de escritura por cargar la interfaz. La API verifica autorización en cada operación.
- El catálogo anónimo contiene `vr-robot-dispatch`. El catálogo completo requiere autenticación. La proyección pública elimina imports y metadatos globales privados; el verificador de Pages rechaza archivos adicionales y campos globales desconocidos.
- El alta del propietario se hace localmente con `node apps/api/admin.cjs bootstrap --username USUARIO`. Una petición remota no puede apropiarse del primer administrador de una base vacía. La CLI no acepta la contraseña como argumento de proceso; usa solicitud oculta, entrada estándar o una variable efímera.
- Las sesiones usan cookies opacas `HttpOnly`, `SameSite=Strict` y `Secure` en el perfil de producción. Alta, administración y acceso comparten una política scrypt con N=32.768, r=8, p=3 y sal aleatoria. El inicio de sesión válido actualiza los hashes antiguos con una nueva sal. Los límites de acceso, comprobaciones de esquema y origen, y autorización se ejecutan en el servidor. [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).
- El visor, el editor y el catálogo permiten scripts del mismo origen en su CSP. El visor y el catálogo usan `wasm-unsafe-eval` para decodificadores y módulos WebAssembly. La entrada autenticada del renderizador conserva `unsafe-eval` porque Troika r16 construye el código de los workers de texto. Retirar esa excepción requiere migrar los rótulos y validar su aspecto en WebXR. Los ejemplos empotrados conservan una política aislada y la página de acceso utiliza un nonce.
- El servidor exige TLS o un proxy HTTPS declarado por IP exacta. No confía en encabezados reenviados de cualquier cliente. El modo HTTP local se habilita explícitamente y solo permite escucha en loopback.
- Los documentos genéricos tienen almacenamiento propio y revisiones optimistas. No ejecutan código recibido, no conceden permisos mediante JSON y no habilitan automáticamente funciones desconocidas. Los permisos de comandos se obtienen de las implementaciones locales confiables.
- Discovery y copia aceptan paquetes locales con rutas y archivos declarados. Rechazan enlaces, escapes de directorio, versiones incompatibles y proveedores duplicados. Las funciones siguen siendo código confiable del desarrollador: no son un sandbox para plugins hostiles.

## Operación

Conserva `data/` fuera del directorio web. Incluye la base SQLite y los archivos asociados en una copia de seguridad consistente antes de actualizar. Usa el mismo `SMARTTWIN_DATA_DIR` para la CLI de administración y el servidor. Las migraciones son aditivas y no convierten documentos industriales antiguos en documentos genéricos.

No incluyas claves, certificados privados, tokens ni datos reales en `projects/`, `modules/`, modelos o recursos exportables. `.gitignore` excluye datos locales, variables de entorno, claves, bases y salidas temporales. Un archivo ya publicado o presente en el historial no se vuelve secreto al moverlo.

GitHub Pages aloja solo el visor estático. Para edición real hay que desplegar la API en un servidor HTTPS y configurar la URL privada en `apps/public-viewer/config.js` antes de empaquetar. Este repositorio no aporta un alojamiento privado ni un proveedor externo de identidad. Consulta [la guía del servidor](../apps/api/README.md).

## Riesgos conocidos y alcance de las pruebas

La migración a Webpack 5 redujo los avisos de npm de 77 (14 críticos) a 3 altos. El 3 de diciembre de 2026, `npm audit --include=dev` seguía identificando el mismo problema en el analizador de colores CSS de Three.js r112 y en sus dependientes `troika-3d` y `troika-3d-text`. Al compilar los bundles, el framework aplica la corrección del analizador de r125 y limita la entrada a 128 caracteres. El paquete instalado conserva la versión r112. Retirar el aviso del árbol de dependencias requiere migrar el renderizador y validar geometrías, texto y WebXR. [GHSA-fq6p-x6j3-cmmq](https://github.com/advisories/GHSA-fq6p-x6j3-cmmq) · [Auditoría del framework](framework-audit.md).

Las funciones nuevas tienen pruebas de contratos, permisos, composición, copia y limpieza. El navegador se verifica con servidores y cuentas temporales, incluidos HTTPS, cookies, acceso anónimo, guardado, reapertura y restauración de WebGL. Estas pruebas no sustituyen una auditoría externa de seguridad ni una prueba física de Quest 3.

El Workspace conserva un adaptador de compatibilidad con ciclo de vida de página. Bloquea su retirada y pausa completas a través del SDK porque aún mantiene UI, listeners y recursos propios. Sus funciones industriales se conservan; su aislamiento interno completo requiere trabajo adicional. Los sectores nuevos son funciones iniciales, no aplicaciones completas de cada industria.
