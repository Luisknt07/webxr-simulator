# Dispositivos, representación y replicación de SMART-TWIN

Actualización del 17 de diciembre de 2026.

## Estándares y autoridad

El visor utiliza glTF 2.0 para los humanos, WebXR para cabeza/manos/cuerpo
disponibles, WebRTC para audio, video y canales de datos, y HTTPS para cuentas,
acciones y estados duraderos. El protocolo de la aplicación está versionado.
Las posiciones son metros en coordenadas mundiales, con Y hacia arriba,
orientación de cuaternión `[x,y,z,w]` y frente hacia −Z.

```mermaid
flowchart LR
  P[PC / móvil / visor] -->|HTTPS: acción autenticada| A[API y reservas en SQLite]
  A -->|Eventos ordenados| H[Navegador del creador: física]
  H -->|HTTPS: estado y revisión| A
  A -->|Estado, eventos y recuperación| P
  P <-->|WebRTC: presencia, audio y video| S[SFU propio]
  H -->|WebRTC: transformaciones visuales| S
```

La física y el reloj industrial permanecen en el navegador del creador. Los
participantes reciben estados completos y eventos ordenados; los observadores
tienen acceso de lectura. Al faltar el creador se rechazan controles, nuevos
agarres y movimientos de objetos, y se permite liberar una carga ya reservada.
La conversación continúa. El panel indica que la simulación espera su regreso.
La presencia del creador puede tardar hasta 45 segundos en expirar tras un corte
abrupto. No existe migración automática de la física a otro navegador.

## Capas de replicación

| Datos | Canal | Reglas |
| --- | --- | --- |
| Controles, custodia y reservas | HTTPS autenticado | Un propietario por carga; validación de rol, alcance y obstáculo; caducidad y liberación de reservas. |
| Recuperación completa | HTTPS, estado aproximadamente cada 750 ms | Revisión y cursor de eventos; entrada tardía y recuperación sin reutilizar una escena de otra sala. |
| Chat de sala | HTTPS autenticado, junto a la consulta de sala | Audiencia de cada envío, confirmación del servidor y recuperación independiente del audio. |
| Cabeza, manos y cuerpo opcional | Canal WebRTC `st.pose.v1`, hasta 15 Hz | Identidad de miembro, secuencia, límites numéricos y número fijo de articulaciones. Pérdida de seguimiento visible. |
| Vehículos y cargas | Canal WebRTC `st.visual.v1`, hasta 10 Hz | Solo el creador puede enviarlos con autoridad visual; posición, orientación y escala mundiales; interpolación y retirada de destinos viejos. |
| Presentación y monitor | Pista WebRTC `screen_share` + pose HTTPS | Un presentador autenticado; posición común, SID comprobado y caducidad de preparación. |
| Cámara y micrófono | Pistas WebRTC separadas | Permisos propios, apagados al entrar; sin grabación del SFU. La captura manual de la escena sigue disponible. |

Los identificadores duraderos de cargas proceden de actores, entradas de fuente
y del checkpoint. El flujo rápido recorre las cargas y vehículos por turnos,
con hasta 96 elementos por envío y lotes de seis; los objetos posteriores al
número 96 también reciben actualizaciones. Cada nueva sesión de transporte del
creador reinicia el contexto de secuencias recibido. Se rechazan paquetes viejos,
escalas inválidas, mensajes grandes y visuales de participantes sin autoridad.
El flujo visual conserva masa, custodia y colas, y respeta la carga sostenida
localmente. La interpolación del checkpoint se retira para cada carga con
transformaciones WebRTC recientes, evitando sobrescribir una pose más nueva. Los estados completos resuelven creación, eliminación y recuperación.

El límite actual es diez miembros por sala. El ancho de banda y la frecuencia
efectiva deben medirse en la red y en los dispositivos físicos de destino.

## Entrada, avatar y cámara

Crear una sala o abrir una invitación lleva primero a la configuración. La
persona revisa el avatar y sus preferencias guardadas, elige representación y
confirma. En el primer uso ninguna base está preseleccionada. El visor recomienda
avatar 3D; PC y móvil ofrecen cámara cuando el navegador permite solicitarla.
La disponibilidad de la API no garantiza que exista una cámara libre.

Elegir «Cámara en directo al entrar» y confirmar «Guardar y entrar con cámara»
solicita el dispositivo. Guardar la preferencia fuera de ese flujo no abre la
cámara. La barra de sala permite activarla/apagarla en cualquier momento. Nadie
puede encender una cámara ajena. El creador puede silenciar micrófonos ajenos,
conservando sus cámaras; encender una cámara mantiene el micrófono apagado.
La confirmación de entrada conserva la solicitud de cámara mientras se establece
la conexión, incluso si el primer intento falla. Salir de la sala cancela esa
solicitud. Una conexión inicial atascada caduca a los 25 segundos y se reintenta
con acceso nuevo. El elemento de video se prepara silenciado y con reproducción
en línea antes de adjuntar la pista; su fuente no usa `display:none`.

La representación de cámara es una pantalla de video situada en la posición del
participante, orientada hacia cada observador y con la proporción de imagen
conservada, también en orientación vertical. Los demás dispositivos, incluidos
los visores, ven esa pantalla en la escena. El video se muestra tras recibir
fotogramas; al apagarse, fallar o salir se recupera el avatar 3D. Una fuente que
termina durante la publicación no se anuncia como cámara activa. Si el
dispositivo deja de capturar, la barra permite una nueva activación explícita.
Se detiene la captura física al apagarla. El SDK silencia y conserva la publicación para
evitar renegociaciones en cada cambio; el servidor silencia la pista y marca
la cámara apagada. La autorización de publicación obtenida por la persona se
retira al abandonar o renovar la sesión y nunca abre el sensor por sí sola.
Se solicita VP8 a 480×360 y 15 fps, con presupuesto
de 300 kbit/s para la capa principal. No se reconstruye el cuerpo desde el video.

El avatar 3D incorpora caminata representada y balanceo de brazos en PC/móvil,
orientación gradual hacia el movimiento, postura sentada y vista previa «Ver
caminar». La caminata se deriva del desplazamiento, no es captura física. El
vuelo y el asiento no generan pasos. En RV tienen prioridad las articulaciones
medidas; las piernas no se inventan cuando faltan datos corporales. Los ajustes
incluyen piel, cabello, ojos, prendas, siete controles faciales, gafas y casco.
La interfaz nativa de RV ofrece estas opciones en cuatro páginas.
En escritorio se normaliza la escala a los 1,60 m de altura de ojos de la
navegación; así los zapatos originales quedan sobre el piso. El pantalón conserva
el color original del calzado masculino. El giro del torso respecto a la mirada
se limita a un radián, la cabeza mantiene la posición local de la articulación
del cuello y las rodillas flexionan hacia atrás. Los accesorios siguen la posición
real de los ojos del modelo; el seguimiento físico de RV conserva su escala.

## Audio, retorno y calidad

La voz solicita captura mono a 48 kHz con cancelación de eco, reducción de ruido
y control automático de ganancia del navegador. Publica Opus con un presupuesto
de 48 kbit/s, redundancia de audio y transmisión continua mientras el micrófono
está encendido. No se añade un segundo filtro de ruido ni un retorno propio en
vivo. Los ajustes de publicación usan las
[opciones oficiales del SDK](https://docs.livekit.io/reference/client-sdk-js/interfaces/TrackPublishDefaults.html).

Si el navegador bloquea la reproducción, la barra muestra **Activar audio de la
sala**. El primer clic desbloquea la escucha sin encender el micrófono. Se usa
el evento de estado de reproducción y la acción de usuario indicados por el
[SDK de salas](https://docs.livekit.io/reference/client-sdk-js/#audio-playback).
Cada participante tiene un único reproductor de voz. Sustituir una pista retira
el anterior; una baja tardía de la pista vieja no retira el nuevo. El volumen de
proximidad cambia gradualmente y los valores estables no se reescriben cada frame.
La publicación del micrófono se conserva entre cambios de silencio para evitar
carreras de suscripción y renegociaciones. Al apagarlo se detiene el sensor y el
servidor silencia la pista publicada. La autorización de esa fuente solo se
obtiene tras la primera activación propia y se elimina al renovar o abandonar
la sesión. Conservarla no abre el micrófono. El creador puede silenciar una pista
ajena, y cada persona conserva el derecho a reactivar la suya.

En **Sala grupal → Audio y micrófono** se puede elegir entrada/salida, ajustar
el volumen y comprobar altavoces y micrófono. Para escucharse, apagar primero el
micrófono de la sala, pulsar **Grabar prueba de micrófono**, hablar tres segundos
y pulsar **Escuchar mi prueba**. La captura se detiene antes de reproducir.
La prueba permanece solo en memoria del navegador, no se publica ni se sube,
y se elimina al cerrar el panel o salir. Abrir el micrófono de la sala cancela
la prueba; sus botones de grabación y reproducción quedan desactivados mientras
el micrófono está abierto. El selector de salida depende del soporte `setSinkId`.

Dos ventanas en el mismo PC con altavoces pueden realimentarse entre sí:
lo que reproduce una ventana vuelve a entrar por el micrófono de la otra.
Para conversar entre ellas se recomiendan audífonos, una medida también indicada
en la [guía oficial para reducir eco](https://support.google.com/meet/answer/10620583?hl=es). Para probar el retorno
sin audífonos se utiliza la grabación local de tres segundos, con los micrófonos
de la sala apagados. No se ha medido la cancelación acústica de ese PC físico.

**Comprobar recepción de voz** mide dos muestras de estadísticas del receptor:
paquetes, pérdida, variación de llegada, muestras reconstruidas, retardo del
buffer y energía decodificada. Las fórmulas siguen los contadores de
[WebRTC Statistics](https://www.w3.org/TR/webrtc-stats/). Una conexión estable
no demuestra por sí sola que el dispositivo de salida sea el correcto.

## Conectar dispositivos en la misma red

`npm.cmd run serve:lan` inicia HTTPS/WSS en una IPv4 privada real de este equipo,
además del acceso local `http://localhost:8081`. Puede fijarse la dirección con
`SMARTTWIN_LAN_HOST` y el puerto con `SMARTTWIN_LAN_PORT`. El servidor de API y
el control del SFU continúan en loopback; el proxy sobrescribe los encabezados
de seguridad y usa una única dirección de proxy confiable.

En esta instalación la dirección detectada es `https://192.168.0.100:8443`.
El botón **Copiar invitación** utiliza esta dirección compartida incluso si el
creador entró por `localhost`, para que el enlace se pueda abrir desde móviles.
La configuración vigente se guarda en
`data/local-native-rooms/lan/connection.json`. Una nueva dirección IP renueva el
certificado del servidor y conserva la misma CA local.

Cada dispositivo debe estar en la misma red y confiar en el certificado público
`data/local-native-rooms/lan/smarttwin-lan-ca.crt`. Solo ese archivo público se
comparte; las claves PEM permanecen en el servidor. La instalación y confianza
del certificado se realiza manualmente en cada dispositivo. Los permisos de
cámara y micrófono requieren un contexto seguro reconocido por el navegador.
Véase [getUserMedia y contexto seguro](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia).

La red/firewall debe permitir TCP 8443 para HTTPS/WSS y UDP 7882 o TCP 7881 para
WebRTC hacia el equipo. La herramienta no modifica reglas del firewall ni
instala confianza de certificados en el sistema. Para redes externas se usa
el despliegue universitario con dominio, TLS público y TURN propio descrito en
[autonomous-multiuser.md](autonomous-multiuser.md).

## Presentaciones de pantalla en el monitor

En un PC conectado a la sala, pulsa **Compartir pantalla** en la barra inferior
o en **Sala grupal → Presentación de pantalla**. El selector del navegador permite
elegir una pestaña, ventana o pantalla. Todos los miembros pueden presentar;
solo una persona a la vez. El creador también puede detener la presentación de
otro miembro. Compartir no activa ni sustituye la cámara, el avatar o el micrófono.
Se transmite la imagen; utiliza el micrófono para explicarla.

La sala tiene un monitor legible por ambos lados, con posición y orientación
comunes. El creador y el presentador pueden colocarlo frente a ellos. El monitor
permanece disponible al dejar de compartir; la imagen se retira. Desde el panel
se puede **Ampliar presentación** y usar **Pantalla completa**. Esta vista reutiliza
el mismo video decodificado y respeta la proporción original. Los participantes
móviles pueden verla ampliada y los visores pueden verla en el escenario; la
captura se inicia desde PC. Requiere HTTPS o localhost y un navegador con
`getDisplayMedia`.

La [Screen Capture API](https://www.w3.org/TR/screen-capture/) se invoca dentro del
clic original, antes de esperar una petición HTTP. Cada captura requiere una
nueva elección; nunca se reanuda sola tras reconectar. Se detiene al pulsar
**Dejar de compartir pantalla**, al detenerla desde el navegador, al cerrar la
fuente o salir de la sala. Una desconexión también detiene la captura.

El SFU propio transporta una pista `screen_share`, VP8, hasta 1080p/15 fps y
2,5 Mbit/s. El servidor concede exclusivamente esa fuente al presentador y
verifica el SID publicado antes de anunciarlo. Una reserva autenticada y
ordenada evita dos presentadores, y su identificador impide que un evento de
una captura antigua termine otra nueva. Una preparación abandonada caduca a
los 30 segundos. Al detener a otro presentador, el servidor silencia su pista
primero y conserva temporalmente el permiso hasta recibir su despublicación
firmada. Esto evita adelantar la revocación a los avisos de suscripción. Si el
presentador no libera la pista en diez segundos, se retira su conexión de medios.
Solo el creador o presentador puede mover el monitor; este es
un elemento de sala, sin colisión ni inclusión en los estados de las máquinas.

## Comprobaciones

Las pruebas automatizadas cubren permisos separados, cámara apagada por defecto,
cancelación de una captura tardía al salir, recuperación tras una caída
prolongada, proporción vertical, accesorios y retirada de recursos, caminata,
cuaterniones, escala bajo padres transformados, objetos posteriores al 96,
reservas y ausencia del creador. La prueba de navegador usa cámaras/micrófonos
sintéticos y conexiones WebRTC reales entre Chrome y Edge, junto a ocho clientes
adicionales. El video de prueba procede de un patrón Y4M local mediante la
[opción de captura de Chromium](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/media/base/media_switches.cc),
sin abrir una cámara física. Se comprueban paquetes RTP, fotogramas decodificados,
retorno al avatar y detención de la captura. El diseño móvil se comprueba por emulación.

La revisión final pasó 99 pruebas automatizadas, las comprobaciones de API y
experiencia y la integridad de los 1.029 archivos publicados. El bundle de
workspace tiene SHA-256
`3d51d05160681ed33ad692bcbaa2dde2ba8d71e584e8965c9e083fedbf303c55`.
La prueba Chrome/Edge confirma la cámara desde la pantalla de entrada, sin
desactivar las políticas de reproducción automática, y recorre los cuatro humanos
caminando hacia atrás y de lado. Verifica cuello sin desplazamiento, piernas
visibles, paquetes de video y retorno al avatar al detener la cámara.
Los informes previos de audio comprobaron, en dos sesiones consecutivas, grabación y retorno local,
prueba de altavoces, escucha con el micrófono propio apagado, audio decodificado
en ambas direcciones y silencio/reactivación sobre la misma publicación con el
sensor detenido al silenciar. Las muestras de audio sintético registraron 0 % de
pérdida y de muestras reconstruidas, con variación de llegada de 10–14 ms. No
hubo excepciones ni errores de consola. No es una medición acústica del micrófono
y los altavoces físicos del usuario. Los resultados están en
`data/qa-studio/autonomous-rooms/report-audio-final-1.json` y
`data/qa-studio/autonomous-rooms/report-audio-final-2.json`.

La presentación se comprueba con la captura nativa de una pestaña generada
exclusivamente para QA, seleccionada por su título mediante la
[opción de Chromium](https://chromium.googlesource.com/chromium/src/+/HEAD/chrome/common/chrome_switches.h).
No se captura el escritorio del usuario. La prueba verifica la fuente
`displaySurface: browser`, paquetes y resolución recibidos en Edge, el monitor
con la misma posición, cámara simultánea, vista ampliada móvil con un único
video, cierre físico del sensor y retirada al cerrar la pestaña fuente. También
comprueba que un participante presente, que el creador lo detenga y que su cámara
siga activa. La ejecución final con diez conexiones WebRTC pasó sin excepciones
ni errores de consola. El informe se conserva en
`data/qa-studio/autonomous-rooms/report-screen-final.json`.

Los informes están en `data/qa-studio/room-access/report.json` y
`data/qa-studio/autonomous-rooms/report.json`. La comprobación física en Android,
iPhone/iPad y Quest sigue siendo necesaria; la emulación y las muestras de
seguimiento controladas no equivalen a haber probado esos equipos.


## Taller y reloj RV

El [taller y reloj de muñeca](vr-workshop-and-wrist.md) incorpora pizarra,
marcador 3D, distancias y áreas, construcción modular reservada y pantallas web.
La prueba final del taller entre Chrome y Edge comprobó el color real del trazo
recibido, un módulo que cambió mientras seguía sujeto, la medida de 5 m, un área
de 1,5 m², video local 1080p en una textura 3D, un sitio HTTPS dentro del panel
con sandbox, vista móvil y recuperación al confirmar de nuevo la entrada.
El reloj se comprobó con poses controladas y reutilizó la textura de la pizarra.
No hubo excepciones, errores de consola ni errores WebGL. La comodidad y el
rendimiento del reloj requieren aún una prueba en visor físico.

Los informes de esta versión están en
`data/qa-studio/workshop/report-workshop-final.json` y
`data/qa-studio/autonomous-rooms/report-with-workshop-final.json`.

Consulta la [auditoría de RV y multiusuario](vr-audit-2026-11-28.md) para la réplica
rápida del taller, reservas, estabilidad del reloj y mediciones de recursos.

## Recuperación de la simulación y el chat

El recorrido compartido se abre en la aplicación con servidor. GitHub Pages
solo entrega el visor individual. Las cuentas, el control de la simulación y
los mensajes funcionan en Studio. La voz, la cámara y la pantalla compartida
requieren además el servicio de medios de la instalación.
Los participantes pueden levantar y bajar la mano aunque el audio esté
desconectado o la instalación todavía no tenga servicio de medios.

El cliente envía `after` y la última `revision` aplicada en la consulta de sala.
Si cambió la revisión, la misma respuesta contiene el estado y las acciones
posteriores. Cada lote incluye hasta 1.000 eventos. `sequence` señala el último
evento entregado y `hasMore` activa otra consulta inmediata. El cliente confirma
el avance al terminar de aplicar el lote. El servidor conserva los eventos
pendientes hasta recibir el estado del anfitrión que los incluye, sujeto a la
cuota del proyecto. Un fallo al aplicar el estado inicial provoca una nueva
lectura completa. Una pestaña suspendida debe disponer de una plaza al volver.

En **Sala grupal → Chat** también pueden escribir los observadores. La API
`POST /api/studio/rooms/:id/chat` admite hasta 400 caracteres y 15 solicitudes
por usuario y dirección en diez segundos. La identidad procede de la sesión.
El navegador conserva el borrador si falla el envío y reutiliza su identificador
al reintentar el mismo texto. La marca `chatAfter` permite recuperar los mensajes
que faltan sin avanzar el cursor de acciones. El contador de mensajes pendientes
se restablece al abrir el chat.

El proceso de Studio permite recuperar hasta 40 mensajes por sala de los dos
últimos minutos, en un máximo de 256 salas recientes. Solo los miembros presentes
al enviar el mensaje pueden recuperarlo. Salir y volver a entrar inicia otra
conversación para esa persona. Reiniciar el servidor vacía la memoria del chat.
Los navegadores mantienen los últimos 40 mensajes durante la sesión, incluso al
renovar la conexión de medios. Los textos quedan fuera de los proyectos, el
registro de acciones y los estados guardados.

## Recuperación de audio y video

La sala usa dos conexiones WebRTC con el servidor de medios por cliente que
envía y recibe datos. Los cambios de cámara y de presentador se negocian en la
conexión de recepción de cada espectador. Su otra conexión sigue enviando la
posición, las manos y la voz. Cada nueva sesión de medios tiene su propia
secuencia de poses para poder reanudar el movimiento al reconectar.

La actualización de respaldo por HTTPS conserva la cabeza, las muñecas,
la postura de cabina y el modo de movimiento. Así cabe en 4 KiB incluso si el
visor rastrea ambas manos y el cuerpo. El servidor usa estas posiciones para
comprobar el alcance antes de reservar una carga. La réplica detallada de los
dedos y del cuerpo viaja por WebRTC.

La conexión HTTPS de la sala y la conexión WebRTC de medios son independientes.
Ver participantes o el rótulo de una presentación no confirma que estén llegando
los fotogramas de cámara o de pantalla. La barra indica ahora el estado de
**audio y video**, y ofrece **Reconectar audio y video** si no está conectado.
Los controles de participantes, avatar y mano siguen disponibles durante un
corte de medios.

Una reconexión del SDK que no termina en 20 segundos provoca una entrada nueva
con credenciales recientes. También se atiende la recuperación de señalización.
Cada entrada y recuperación revisa las publicaciones existentes, y una revisión
cada 1,5 segundos recupera suscripciones omitidas sin crear decodificadores
duplicados. Los reintentos de cada publicación están limitados.

Una entrada nueva detiene las capturas anteriores e inicia con micrófono y
cámara apagados. El usuario vuelve a activarlos desde la barra; compartir otra
vez requiere elegir la fuente en el selector del navegador. La selección
explícita de cámara durante la entrada inicial conserva su comportamiento.

Verificación: 53 pruebas automatizadas y una ejecución nativa en Chrome y Edge,
con diez participantes y candidatos ICE de la interfaz LAN. La ventana receptora
recibió una presentación ya publicada tras una reconexión forzada mediante un
evento de prueba del SDK; su cámara permaneció apagada hasta la nueva activación
explícita, y el otro navegador recibió el video sobre el avatar. Las dos
presentaciones llegaron a los nueve receptores antes de probar el cierre de la
fuente o la detención por el creador. También se comprobaron audio, moderación y
restauración del avatar. No hubo excepciones de aplicación, errores de consola
ni errores WebGL en la ejecución final. Evidencia conservada en
`data/qa-studio/autonomous-rooms/report-media-recovery-final.json` y
`data/qa-media-recovery-summary.json`. Se usaron dispositivos multimedia
sintéticos; esta ejecución no sustituye una prueba física en móvil o visor.

### Entrada sin permisos de captura: corrección del servidor local

El caso real seguía fallando porque las pruebas anteriores concedían permisos de
cámara y micrófono antes de conectar. Al repetir la entrada por HTTP local con
ambos permisos en estado `prompt`, la configuración antigua quedó atascada en
«Conectando audio y video». Ese estado impide recibir tanto cámara como pantalla,
aunque los avatares y el nombre del presentador lleguen por HTTPS/HTTP.

El generador común `tooling/dev/media-config.cjs`, utilizado por el lanzador y
por la auditoría nativa, habilita `enable_loopback_candidate` y
`advertise_internal_ip`. Así conserva rutas internas y de loopback además de la
dirección LAN configurada. Estas opciones pertenecen a la
[configuración de LiveKit](https://github.com/livekit/livekit/blob/master/config-sample.yaml).

Con esa configuración, Chrome y Edge conectaron sin solicitar captura: ambos
mantuvieron los permisos en `prompt`, micrófono y cámara apagados, y cero llamadas
a `getUserMedia` durante la conexión. Después de aplicarla y reiniciar el servidor
activo, sus dos participantes reales, Usuario de práctica y Superadministrador,
aparecieron como `ACTIVE`; antes solo aparecía uno. El reinicio deja las capturas
apagadas y cada usuario las vuelve a activar desde la barra.

La reproducción que falló está en
`data/qa-studio/autonomous-rooms/report-http-no-permission-before.json` y la prueba
de conexión corregida en
`data/qa-studio/autonomous-rooms/report-http-no-permission-loopback.json`.

La auditoría completa posterior pasó con diez participantes: HTTP local,
permisos iniciales sin conceder en ambos navegadores, cero solicitudes de
captura durante la entrada, cámara activada después por una acción explícita,
pantalla compartida en ambos sentidos recibida por los nueve participantes,
recuperación de la ventana receptora, audio y moderación. No hubo errores de
consola, excepciones de aplicación ni errores WebGL en la ejecución final.
Los resultados están en
`data/qa-studio/autonomous-rooms/report-http-no-permission-final.json` y
`data/qa-media-http-no-permission-summary.json`. La lectura del servidor activo
con las dos ventanas reales conectadas quedó en
`data/qa-active-media-after-loopback.json`.

## Manipulación compartida y hologramas de destino

Los productos agarrados envían poses efímeras por WebRTC hasta 20 veces por
segundo. Cada pose incluye la reserva concedida por el servidor y un número
de secuencia. El anfitrión comprueba propietario, alcance, orientación y
colisiones antes de mover el cuerpo real. Los mensajes repetidos o de una
reserva anterior se descartan. La adquisición, renovación y liberación siguen
por el canal autenticado; si el anfitrión no anuncia soporte del canal rápido,
se conserva el envío HTTP cada 160 ms. Con soporte anunciado, HTTP renueva la
reserva cada 500 ms y WebRTC transmite el movimiento.

La salida del anfitrión prioriza cargas sostenidas o en caída a 20 Hz; los
demás productos y vehículos conservan el recorrido a 10 Hz y los límites de
muestreo por lote. Los receptores interpolan las poses y no sobrescriben un
agarre local con un eco antiguo. Después de soltar, esperan un checkpoint que
incluya la liberación antes de aceptar de nuevo la réplica del anfitrión.
Las poses privadas de los mandos y el temporizador local de la guía se omiten
del checkpoint.

La guía local usa las mallas y el contorno del objeto real: cian al sostenerlo,
un holograma amarillo en el destino sugerido y verde cuando la posición
permite soltar. Una línea y una instrucción indican el recorrido. En una caja
abierta se previsualiza un hueco libre cercano y la orientación vertical que
cabe dentro. Esta sugerencia no autoriza un depósito desde lejos: al soltar se
vuelven a comprobar ajuste, colisiones y disponibilidad. Se reutilizan los
destinos nativos de superficies, pallets y entradas compatibles de proceso;
esta guía no crea nuevas reglas de ensamblaje para modelos arbitrarios.

Al soltar se ocultan inmediatamente el destino y las instrucciones, y el
contorno se desvanece en 0,18 s. La limpieza avanza con los fotogramas aunque
la física del receptor esté pausada, que era la causa de las marcas fijas.
Los otros participantes reciben el producto físico sin duplicar esta guía
privada. La geometría y los materiales originales permanecen intactos.

Para reducir trabajo durante el agarre se reutiliza la caché de colisiones por
fotograma, se actualiza solo la carga afectada por un paquete y se omiten las
búsquedas de guía del mando remoto. Las poses estáticas recibidas tampoco
invalidan innecesariamente las colisiones de todos los productos.

La prueba nativa se ejecutó en Chrome y Edge sobre HTTP local, sin conceder
permisos de captura para conectar. Movió una botella real con la física
pausada y las coordenadas HTTP congeladas, para demostrar que el movimiento
llegaba por WebRTC. También comprobó el holograma de la misma forma, el cambio
a verde, el embalaje por el anfitrión y cero guías residuales tras el depósito.
La prueba utiliza entradas controladas y no sustituye una prueba con mandos
en un Quest físico. El informe final y las capturas están en
`data/qa-studio/autonomous-rooms/report-shared-products-final.json` y los PNG
`product-shape-and-destination-guide`, `product-guide-ready-to-deposit` y
`product-deposited-without-stale-mark` de la misma carpeta.

## Física reutilizable para modelos nativos e importados

La caída libre utiliza cuerpos rígidos de [cannon-es 0.20.0](https://github.com/pmndrs/cannon-es),
con gravedad, inercia, contactos, fricción, rebote y amortiguación. El mundo
avanza a 120 pasos por segundo de simulación y subdivide los pasos rápidos;
la representación y la física conservan su frecuencia independiente. La
resistencia a rodar solo se aplica cuando existe un contacto. Los cuerpos
reposan cuando su movimiento en el contacto es pequeño, sin enderezar la
botella ni cancelar su giro en el aire. Los perfiles blandos representan
cuerpos rígidos amortiguados; no simulan deformación de tejidos o líquidos.

En el editor, importa y coloca el modelo y abre **Funciones / componentes**.
**Activar física y agarre** añade el componente `product` y una colisión sólida
al modelo seleccionado, conservando su archivo, mallas, materiales y pivote.
En **Física y manipulación** se elige un perfil automático, cartón, plástico,
botella, vidrio, metal, goma o personalizado. Se pueden ajustar:

- Masa, forma de colisión (caja, cilindro, esfera o botella compuesta) y eje.
- Fricción, rebote, amortiguación lineal y angular, resistencia a rodar y centro de masa.
- Intensidad del lanzamiento, permiso de agarre y modo libre o fijo.
- Gravedad desde el inicio, o activación al soltar para conservar los stocks de las estaciones.

Modificar un coeficiente selecciona el perfil personalizado y conserva los
demás valores efectivos. Los límites de manipulación por masa y dimensiones
siguen vigentes: marcar un pallet cargado como agarrable no lo convierte en
una carga de una mano. Las formas de colisión son aproximaciones editables;
no se infieren materiales ni cavidades de una malla externa arbitraria. Los
recipientes abiertos nativos usan cinco paredes de contacto y mantienen su
capacidad de embalaje. El entorno cercano usa volúmenes orientados obtenidos
de las mallas sólidas; los objetos cóncavos complejos necesitan una configuración
de colisión apropiada para su uso.

La configuración común y validada está en
`packages/physics/shared/object-physics.cjs`. La misma configuración sirve para
productos originales, modelos importados y recetas de generadores. Los valores
se guardan en el proyecto y los estados de caída guardan velocidades lineales
y angulares. Al reanudar se reconstruyen los cuerpos; el checkpoint no contiene
referencias del motor ni mandos privados. El mundo mantiene hasta 128 cuerpos
libres residentes, retira cuerpos dormidos cuando hace falta espacio y limita
el entorno cercano a 512 volúmenes. Si todos están activos, las cargas adicionales
conservan temporalmente la caída y la colisión simplificadas hasta disponer de
un cuerpo residente, en vez de congelarse en el aire. No equivale a una simulación de capacidad
ilimitada ni a certificar rendimiento en un Quest físico.

Para compartir un modelo nuevo, guarda el proyecto y crea la sala sobre esa
revisión. Los participantes cargan el mismo recurso y su actor `actor:<id>`;
los cambios de transformada no dependen de que el modelo sea un prefab. La
física se calcula en el anfitrión, que publica posición y orientación mientras
el objeto cae o rueda. Una confirmación de liberación en los paquetes rápidos
permite mostrar la caída antes del siguiente checkpoint y mantiene el bloqueo
contra estados antiguos. La edición de otra revisión requiere abrir una nueva
sesión; esta función no introduce recursos nuevos en una sala ya fijada a una
revisión anterior.

Las pruebas cubren rodadura y reposo de una botella horizontal, vuelco por
impacto, rebotes de distintos perfiles, pivotes importados, escala, guardado y
restauración durante la caída, objetos fijos, embalaje y réplica. La prueba nativa
importa un glTF por la biblioteca del editor, aplica el perfil desde sus controles,
guarda el proyecto y comprueba en Chrome y Edge la caída y el giro del mismo
actor antes del checkpoint. Su informe final se conserva en
`data/qa-studio/autonomous-rooms/report-object-physics-final.json`.

La validación final pasó con 46 pruebas automatizadas, 12 suites de regresión
y el flujo nativo en Chrome y Edge. El glTF conservó su identidad, perfil y
escala; no hubo excepciones, errores de consola, solicitudes fallidas ni
errores WebGL. Los cuaterniones redondeados de la réplica se normalizan antes
de interpolar y componer las matrices, para que su redondeo no deforme la
escala. También se corrigió la inyección repetida de detalle de superficie al
clonar materiales durante la transición del editor a la simulación.
El resumen está en `data/qa-object-physics-summary.json` y el estado del servicio
actualizado en `data/qa-object-physics-server-after.json`.

### Recoger, orientar y colocar dentro de una caja

En escritorio, recoger un objeto caído recupera su orientación inicial de
ejecución. Esa referencia se conserva al guardar y restaurar la sesión; la
posición de una caída no se convierte en la nueva referencia. Primero se
levanta lo necesario sobre el apoyo y después se comprueba el giro por etapas
contra la geometría real. Una pared u otro objeto pueden impedir la corrección.

Mientras sostienes el objeto, la rueda cambia la distancia, **Shift + rueda**
gira sobre el eje vertical, **Alt + rueda** lo inclina y **R** recupera la
orientación inicial. Estos controles solo actúan sobre una carga local de
escritorio y no capturan la escritura en formularios. El giro con la rueda
conserva el centro visible y utiliza la comprobación de colisiones.

En RV se conserva el agarre directo: el objeto sigue la mano y puede girarse
con ella. En ambos modos, al acercarlo a una posición válida de una caja abierta,
el holograma verde y la liberación utilizan el mismo cálculo de colocación.
La botella se alinea verticalmente en una celda libre, sin superponerse con las
demás; los perfiles con eje largo X o Z también se alinean con el contenedor.
El objetivo lejano sigue siendo una guía y no permite depositar a distancia.

Los productos colocados dejan de ser cuerpos sueltos. Al volver a recoger uno
se libera su celda, se conserva su identidad y se actualizan unidades y masa
de la caja, también en escritorio. Las reservas y la autoridad multiusuario
siguen usando los mecanismos existentes. Las pruebas de regresión específicas
están en `data/qa-orientation-final-unit.log`; los eventos de mandos se simulan
en geometría real, sin sustituir una comprobación de comodidad con visor físico.

La autoridad de la sala reproduce primero el levantamiento comprobado contra
colisiones, después el giro y finalmente el apoyo cuando recibe una pose vertical
de un objeto que estaba apoyado. Así puede confirmar una recogida local válida sin dejar su
réplica lateral atascada contra la mesa. No se omiten paredes ni techos. Esta
transición y los filtros de propietario, reserva y paquetes atrasados se cubren
en `data/qa-orientation-final-replica.log`.

La comprobación específica del 29 de noviembre de 2026 cubre 23 pruebas
automatizadas y tres suites heredadas de manipulación, colocación y reservas
compartidas. La publicación de Workspace es
`57467daced46efd00a7f1f58dedba1f949bcbc740738f2ff66114d0bb3ffd452`.
En Chrome y Edge se verificaron una caída real replicada, recogida vertical,
inclinación mediante un evento real de rueda, restablecimiento con la tecla R,
movimiento WebRTC mientras las coordenadas HTTP permanecían congeladas y
depósito vertical de la misma botella en ambos clientes. El informe final no
registró excepciones, errores de consola, solicitudes fallidas ni errores WebGL:
`data/qa-studio/autonomous-rooms/report-object-orientation-final.json`.

### Bloqueo al retirar una caja del estante · 29 de noviembre de 2026

Se reprodujo el clic sobre la caja frontal del pallet `DEMO-STOCK-02`.
Al extraerla, un registro temporal se trataba como actor de pallet; su
identificador provocaba `El identificador de pallet no es válido` durante
`syncIdentification`. La actualización de la simulación se interrumpía.
El informe anterior está en `data/qa-studio/rack-carton/baseline.json`.

Las cajas originales extraídas utilizan ahora una identidad de carga estable.
La identificación de estantería se limita a las cargas que realmente tienen
ubicación o reserva; una caja individual no se rechaza como si necesitara una
celda de pallet. Las colisiones del conjunto respetan su base y cada caja,
incluidos los huecos que deja una extracción. Guardar, restaurar y detener
conservan los objetos, su orden original y sus recursos gráficos. El anfitrión
resuelve la misma caja aunque el participante sea el primero en acercarse.

Se comprobaron 24 pruebas específicas y las suites de checkpoints y reservas
compartidas. Las pruebas de navegador reprodujeron el clic real, verificaron
que la imagen siguiera avanzando y completaron recogida, réplica, liberación y
guardado entre Chrome y Edge, sin errores de consola ni WebGL. Informes:
`data/qa-studio/rack-carton/report.json` y
`data/qa-studio/autonomous-rooms/report-rack-carton-final.json`.
# Estabilidad de superficies a distancia · 29 de noviembre de 2026

Se reprodujo la superposición en el monitor real de recepción usando el artefacto
de Workspace y un búfer de profundidad de 24 bits. En una prueba del equipo
aislado a 18 m, con el plano cercano anterior de 5 mm y sin sesgo de profundidad,
los 1.922 píxeles del recorte interior de pantalla cambiaban al retirar
temporalmente el material de su carcasa. Esa muestra competía con una superficie
que debía quedar detrás. Con la cámara a 5 cm, la misma prueba dejó de presentar
esa interferencia. El aislamiento solo se aplica durante la medición; las
capturas completas conservan las paredes y los demás objetos.

La cámara principal de escritorio usa ahora 5 cm de plano cercano. Conserva el
alcance lejano existente. En RV se aplican temporalmente 2 cm para interacción
cercana, tanto con visor autónomo como conectado al PC; al salir se restaura la
proyección de escritorio. Los rótulos de equipos y puertas, los monitores y las
tarjetas informativas reciben un sesgo de profundidad limitado a esas capas.
Las tarjetas sobre objetos muy delgados mantienen al menos 2 mm de separación
real. Continúan usando la prueba de profundidad para respetar las oclusiones.

Los monitores dinámicos emplean respaldos de textura de potencia de dos,
filtrado trilineal y anisotropía limitada al dispositivo. La cuadrícula lógica
de dibujo e interacción sigue siendo 1024 × 576; las asignaciones GPU son
256 × 128, 512 × 256 o 1024 × 512, con sus mipmaps. La reducción por distancia
conserva su histéresis y recupera detalle al acercarse o interactuar. Los lienzos
propios del taller conservan sus coordenadas y proporciones de dibujo mientras
usan el mismo filtrado. Las texturas prestadas de presentaciones y vídeo mantienen
su ciclo de vida independiente.

Verificación de esta corrección:

- `node tooling/qa/view-stability.cjs --baseline` compara los planos cercanos de
  5 mm y 5 cm, con el sesgo de profundidad anterior desactivado. Aísla el equipo
  por capas de render temporales para separar su propia superposición de la
  oclusión legítima de otras máquinas o paredes. Conserva las medidas en
  `data/qa-studio/view-stability/baseline.json`.
- `node tooling/qa/view-stability.cjs` comprueba la geometría real de puerta y
  monitor a 2 y 18 m, de frente y en ángulo, en Chrome y Edge; también revisa el
  visor público, los lienzos del taller y los errores de WebGL. Capturas y medidas
  quedan en `data/qa-studio/view-stability/`.
- Pasaron las pruebas de cámara adaptativa, componentes nativos, HMI completo,
  páginas del monitor, distribución industrial, tarjetas contextuales, costuras
  de bandas y separación de superficies de estanterías. La prueba de 24 monitores
  conserva selección por UV, poses de ambos ojos y liberación de recursos; su
  memoria adaptada es aproximadamente 12 MiB frente a 64 MiB a resolución plena.
- Pasaron las 15 pruebas de pizarra, navegación del monitor, trazos, mediciones,
  reloj RV, reproducción y propiedad de las texturas compartidas. Las pruebas
  controladas Quest 3/3S conservan sus presupuestos de 72/90/120 Hz; no representan
  una medición nueva de FPS en un visor físico.
