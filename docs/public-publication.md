# Publicación y aplicaciones privadas

GitHub Pages recibe exclusivamente la distribución de `artifacts/public-viewer`. Incluye la interfaz, la configuración pública, el motor compartido y las dos demos de `PUBLIC_DEMOS` en `projects/smarttwin/public-scenes.js`. La Sala principal (`original-hall`) se abre con `#demostracion` y la bodega con `#demostracion/vr-robot-dispatch`. Cada visita descarga el código y los recursos de la escena elegida. El editor, las demás escenas, la API, los datos de usuarios y los mapas de código fuente quedan fuera del sitio.

El servidor privado se despliega por separado. `apps/api/index.cjs` sirve el mismo visor público y protege `/editor`, `/workspace/`, sus recursos y las APIs con sesión. Consulta [la configuración del servidor](../apps/api/README.md). Una publicación estática no puede autenticar ni almacenar proyectos privados por sí sola.

## Preparar una publicación

```powershell
npm.cmd ci
npm.cmd run build:public
npm.cmd run pages:prepare
```

`build:public` compila el visor con ambas escenas guardadas y ejecuta la verificación. Los estilos compartidos se agrupan en el orden de la página. El robot conserva íntegra la geometría del nivel de detalle de la escena. El editor mantiene disponibles todos los niveles. Ejecuta `npm.cmd run build:apps` para preparar también el editor y el núcleo. Las salidas de las tres aplicaciones se generan localmente y están excluidas de Git.

`pages:verify` compara cada recurso con `publication.json`, comprueba la lista de archivos permitidos y rechaza escenas adicionales, versiones desactualizadas de cualquiera de las dos demos y metadatos privados. `pages:prepare` copia únicamente los archivos autorizados a `data/pages-site`, añade `.nojekyll` y registra la revisión publicada.

Al subir a `main`, `.github/workflows/pages.yml` instala las dependencias fijadas en `package-lock.json`, compila el visor, ejecuta las pruebas de aislamiento en Linux y despliega `data/pages-site`. En Settings → Pages debe estar seleccionado GitHub Actions. `publication.json` permite comprobar el commit y el SHA-256 de los archivos publicados.

El visor usa rutas relativas para funcionar bajo `/webxr-simulator/`. El visor solo acepta enlaces del catálogo público. Los parámetros de URL y los fallos de red mantienen restringidos los escenarios privados. El botón de acceso muestra instrucciones si no hay backend configurado. Para conectar un servidor, configura las URLs HTTPS admitidas en `apps/public-viewer/config.js` y vuelve a empaquetar; las credenciales y claves nunca pertenecen a esa configuración.

## Otras aplicaciones

- `artifacts/workspace`: editor y mundo industrial existentes; se sirve autenticado desde la API. No publicar esta carpeta en un hosting estático abierto.
- `artifacts/core-empty`: prueba independiente del núcleo y BrowserHost, sin sectores.
- `artifacts/projects/<nombre>-…`: resultado de `npm.cmd run project:build -- --project projects/agricultura/project.json`. Contiene únicamente la composición elegida y sus dependencias. Es una aplicación local de referencia con estado en memoria; su despliegue no crea un backend ni convierte datos en privados automáticamente.

Las herramientas heredadas de empaquetado y sus pruebas permanecen para compatibilidad de los ejemplos antiguos. El flujo oficial de Pages es `tooling/deploy/{verify-public,prepare-pages}.cjs`; no se debe volver a publicar el empaquetador antiguo del catálogo completo.

## Validación

`tests/framework/publication.test.mjs` comprueba aislamiento, hashes, campos privados y archivos extra. `packaging.test.mjs` comprueba listas de recursos y empaquetado transaccional. La revisión de navegador cubre el visor público, la entrada independiente, las composiciones de Agricultura y Turismo, y el editor privado con una base temporal HTTPS.

### Ensayo de reversión del visor

Antes de compilar la siguiente versión conserva una copia verificada de `artifacts/public-viewer` en una carpeta local excluida de Git. Mantén la misma estructura bajo una raíz nueva. Por ejemplo, para la versión 1aec29a la raíz de referencia es `data/qa-studio/validacion-7/estable-1aec29a`. Tras compilar el candidato se puede ensayar el cambio con estas órdenes.

```powershell
npm.cmd run pages:verify
npm.cmd run test:web-loading -- --rollback=data/qa-studio/validacion-7/estable-1aec29a
npm.cmd run test:web-loading -- --rollback=data/qa-studio/validacion-7/estable-1aec29a --no-depth-model
npm.cmd run test:web-loading -- --tours --baseline=data/qa-studio/validacion-7/estable-1aec29a
```

El ensayo verifica el inventario y los hashes de los dos paquetes antes de arrancar Chrome. Usa un solo origen HTTPS local, un perfil temporal y rutas sintéticas. Abre el candidato, carga la referencia y vuelve al candidato con caché para los recursos versionados. Comprueba que se conserva el número de rutas y que la cámara sigue apagada. Al añadir `--no-depth-model` el servidor de ensayo responde con un 503 solo al solicitar el asistente neuronal de profundidad. Se exige que el navegador haya intentado cargarlo y que concluya la reconstrucción geométrica. Si el dispositivo ya omite la IA por falta de recursos, la prueba lo señala. El resultado queda en un archivo separado con sufijo `-sin-ia`. La última prueba compara cinco aperturas en frío por escenario y versión, con orden alternado. Guarda los resultados en `data/qa-studio/tour-rollback-*.json` y `tour-compare-*.json`. La prueba se ejecuta en local sin cambiar la web pública.

La estabilidad y calidad en Quest 3 requieren además probar el visor físico. Los resultados de Chrome de escritorio no son una medida de FPS del dispositivo.
