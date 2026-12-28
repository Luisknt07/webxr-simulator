# SmartTwin Cámara para Android

Aplicación de prueba para el visor público de SmartTwin. Requiere Android 10 o posterior, conexión a internet y un WebView actualizado con WebGL. La instalación es independiente de abrir la demo en Chrome o añadirla al escritorio.

## Grabar

1. Abre SmartTwin Cámara, acércate al monitor e inicia la reproducción.
2. En Cámara, elige Vídeo y selecciona **3D + monitores** o **Con menús**. Elige la resolución antes de preparar el vídeo.
3. Pulsa **Preparar vídeo**. Comprueba que la miniatura cambia con el vídeo. Tócala para inspeccionar un fotograma. Si el monitor aparece negro, congelado o vacío, cancela con ×.
4. Pulsa **Grabar** y, al terminar, **Detener**. Busca el MP4 en la galería o en `Movies/SmartTwin`. El botón de detener queda fuera de la imagen.

El archivo es H.264 **sin audio**. La app solo solicita acceso a internet. No usa micrófono, accesibilidad, proyección de todo el dispositivo ni acceso general a la galería. El usuario debe poder grabar el material mostrado. El código respeta superficies protegidas y no accede al contenido interno del reproductor.

El límite es la resolución de la zona visible, con máximos de 1080p o 4K, ajustados a la orientación y al codificador disponible. La vista previa indica las dimensiones. La frecuencia objetivo es de hasta 30 fotogramas por segundo. Si el codificador rechaza el formato grande, se intenta hasta 720p. No hay temporizador de corte. Al salir de la aplicación, cambiar de tamaño de ventana, navegar a otro documento o agotar el espacio pueden finalizar las capturas. Cambiar de escena en el mismo visor conserva la sesión si la ventana sigue activa.

## Implementación

La página recibe un puerto de mensajes dirigido al origen del visor. Solo puede solicitar una vista previa. Un toque en un control nativo inicia la grabación. La app toma el rectángulo del WebView en la ventana con PixelCopy y lo dibuja en la superficie de MediaRecorder. Las imágenes de la vista previa proceden del mismo búfer. Si el dispositivo presenta el vídeo en una superficie independiente o protegida, Android puede excluirla. No existe una garantía para todos los reproductores. La app no extrae ni descarga el vídeo.

El resultado se escribe en una entrada pendiente de MediaStore y se publica al terminar si contiene vídeo y duración. Las capturas inválidas se descartan. La app no exporta la grabación al servidor. El modo web de escritorio sigue usando la pestaña compartida. En navegadores sin esa función, el modo 3D únicamente graba el lienzo. La aplicación Android no añade una capa web al renderizador de WebXR.

## Compilar y verificar

Con JDK 17, Android SDK Platform 36 y Build Tools 36.0.0, define `JAVA_HOME` y `ANDROID_HOME` y ejecuta desde la raíz del proyecto

```sh
node native/android/build.mjs
node --test packages/scene-capture/tests/*.test.mjs tests/framework/android-capture.test.mjs
```

La compilación verifica la firma y deja `SmartTwin-Camara.apk` en `data/qa-studio/android-capture/`. Allí se genera una clave local exclusiva de pruebas. No compartas la clave ni su contraseña. No uses esta firma para distribuir en producción.

Antes de distribuir, verifica en un teléfono físico con un vídeo propio en movimiento. Reproduce el MP4 guardado, busca varios instantes y contrasta el contenido del monitor con la vista previa. Repite con ambos modos, en vertical y horizontal, con un cambio de escena, cancelación y paso a segundo plano. Comprueba que el control de grabación no aparezca en el MP4 y que no se guarden vídeos al cancelar.
