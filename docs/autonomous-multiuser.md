# Salas propias de SMART-TWIN

Diseño para diez personas por sala, publicado el 27 de noviembre de 2026.
La aplicación conserva sus equipos industriales, documentos, cuentas y física.
No utiliza EOS, LiveKit Cloud, cuentas sociales ni CDN para las salas.

## Qué aprendimos de otras plataformas

| Plataforma | Cómo conecta a las personas | Qué se aprovecha aquí |
| --- | --- | --- |
| Hubs | Three.js/A-Frame en el navegador; Reticulum/Phoenix para estado; Dialog/mediasoup como SFU para audio y vídeo | Separar presencia, autoridad de objetos y audio; ejecutar los servicios en la institución |
| WorkAdventure | Servicios propios de mundo y usuarios; LiveKit y TURN propios para comunicación grupal | Utilizar un SFU instalado localmente para evitar una malla de conexiones entre diez equipos |
| Vircadia | Estado de entidades en PostgreSQL, API por WebSocket/HTTP e instalación propia | Mantener estado y permisos bajo control de la institución |

Fuentes primarias: [arquitectura de Hubs](https://docs.hubsfoundation.org/system-overview),
[WorkAdventure autoalojado](https://workadventu.re/open-source/),
[Vircadia](https://vircadia.com/).
Mozilla terminó su servicio Hubs el 31 de mayo de 2024; el proyecto pasó a Hubs
Foundation. No se requiere un servicio de Mozilla para este desarrollo.
[Anuncio de Mozilla](https://support.mozilla.org/en-US/kb/end-support-mozilla-hubs).

## Implementación

- Cuentas y salas mediante la API y SQLite existentes. El límite es diez miembros,
  incluido el instructor. Un observador puede hablar, pero no manipular cargas.
- Cualquier cuenta autenticada puede crear una sala con un escenario accesible,
  incluso una cuenta exploradora sin permiso de edición. Crear una sala desde el
  catálogo usa una instantánea inmutable, compartida por contenido y versión;
  no crea proyectos personales ni consume el límite de dos proyectos. Los
  proyectos privados conservan sus controles de acceso y revisión. El estado de
  las salas sí se contabiliza en la cuota de almacenamiento de su creador.
- El rol de creador de sesión depende de quién creó esa sala, no de ser
  administrador del sitio. Solo su creador puede guardar el estado común,
  pausar/reiniciar y finalizar la sesión para todos. La interfaz distingue Crear,
  Unirse, Mis sesiones recientes y Administrar sesión, también en el panel RV.
  Salir mantiene el código para reanudar; Finalizar requiere una segunda selección,
  invalida el código y retira a todos de la sala, sus medios y reservas. Finalizar
  también libera sus estados y trazos temporales de la cuota de almacenamiento;
  los proyectos y las ejecuciones individuales guardadas se conservan.
- LiveKit Server 1.13.11 de código abierto funciona en el mismo servidor universitario.
  El SDK de navegador 2.25.0 se conserva dentro del artefacto privado con su licencia
  y recibo de integridad; se carga al entrar a la sala y no se descarga de un CDN.
- Cabeza y manos medidas se transmiten a 15 Hz; se interpolan avatares ligeros
  con nombres e indicador de voz. No se modifican las matrices del visor local.
- Todos entran con el micrófono apagado. Cada participante puede encender o
  apagar el suyo sin pedir permiso; varias personas pueden hablar a la vez.
  Solo quien creó esa sesión puede silenciar a otra persona o a los demás.
  Ser superadministrador no concede ese control en una sesión ajena. Nadie
  puede encender el micrófono de otra persona. Después de un silencio del
  creador, el participante puede volver a activarlo con su propio botón.
- El permiso se aplica en LiveKit mediante `UpdateParticipant`, conservando
  suscripciones y datos de presencia. Los cambios concurrentes se serializan
  por sala y el estado de cada micrófono se conserva en SQLite. Los tokens de
  entrada comienzan sin permiso de micrófono; entrar o reconectar no activa
  ningún dispositivo. Levantar la mano es una señal opcional e independiente.
- La barra inferior de una sesión reúne micrófono, levantar/bajar la mano,
  escucha, participantes, chat, personalización del avatar y salida. El acceso
  **Sala grupal** permanece arriba; se retira su duplicado lateral.
- Cuatro humanos Rocketbox alojados localmente, con rostro y ropa texturizados,
  esqueleto de 80 huesos y elección libre de apariencia. La sala incluye las
  articulaciones de los dedos y el cuerpo opcional cuando el navegador lo
  expone. El torso y los codos pueden ser estimados. PC y móvil incorporan
  caminata representada; RV conserva la prioridad de las articulaciones medidas.
  Hay modos de cabeza/manos, torso o cuerpo disponible. Véase el
  [análisis de avatares y seguimiento](avatar-design-and-tracking.md).
  El cartel muestra nombre, rol, estado de voz y tipo de seguimiento.
- Cámara WebRTC opcional e independiente del micrófono, con pantalla de video
  en la posición del participante y retorno al avatar al apagarla. La elección
  y personalización aparecen antes de crear una sala o entrar con invitación.
  [Conexión LAN segura y protocolo de replicación](metaverse-devices-and-replication.md).
- Poses visuales de vehículos y cargas del instructor se envían a 10 Hz.
  Colas, identidad, masa, custodia y controles conservan la autoridad de los
  eventos autenticados y los estados de Studio. Los datos visuales de un
  participante nunca tienen autoridad sobre el estado industrial.
- Los estados completos existentes siguen siendo el mecanismo de recuperación.
  La simulación continúa en el navegador del instructor: debe permanecer abierto.
  El servidor no ejecuta por sí solo la física industrial ni migra ese reloj
  automáticamente al desconectarse el instructor. Un participante tampoco recibe
  control remoto del puesto de conducción por el mero hecho de entrar a la sala.
- El webhook firmado del servicio local comprueba cada ingreso. Salir o cerrar
  sesión retira al participante; una conexión con un token anterior se comprueba
  otra vez contra la membresía vigente. Las claves privadas no se exportan.

## Instalación universitaria

Se prepara para Linux, Node.js 24, Caddy y LiveKit Server. No exige una GPU en el
servidor para dibujar el mundo: cada navegador renderiza su propia escena.
Las ocho CPU y ocho GB de RAM deben validarse con las salas realmente concurrentes;
las pruebas locales no establecen el rendimiento de la red universitaria ni del visor.

TI debe proporcionar tres nombres DNS, una IP pública o encaminamiento equivalente,
y certificados públicos válidos que cubran los tres nombres. El servicio media
recibe acceso de lectura al certificado y su clave; ninguna clave va al repositorio.
Se pueden usar certificados institucionales existentes, sin depender de una cuenta
de un proveedor de metaversos. Se necesita Internet y DNS para usuarios remotos.

Generar en el servidor, con los nombres y rutas reales:

```sh
node tooling/deploy/university/configure.cjs \
  --app-host simulador.universidad.edu \
  --media-host voz.universidad.edu \
  --turn-host turn.universidad.edu \
  --public-ip 203.0.113.10 \
  --directory /etc/smarttwin \
  --certificate /etc/smarttwin/tls/fullchain.pem \
  --private-key /etc/smarttwin/tls/privkey.pem
```

`203.0.113.10` es una dirección de documentación: sustituirla. El generador crea
`runtime.env`, `livekit.yaml` y `Caddyfile` con secretos aleatorios y no sobrescribe
archivos existentes. La carpeta y archivos deben ser privados del administrador
y los servicios. Copiar la aplicación y sus artefactos a `/opt/smarttwin`, preparar
`/var/lib/smarttwin` para el usuario `smarttwin`, instalar las dependencias fijadas
con `npm ci`, instalar el binario oficial de LiveKit 1.13.11 y verificar su hash.
Las unidades systemd de `tooling/deploy/university` permiten reiniciar ambos servicios
sin intervención. Usar el Caddyfile generado en el servicio Caddy de la institución.
Crear el administrador con la herramienta local documentada en `apps/api/README.md`.
El administrador debe asignar al usuario/grupo `smarttwin` la lectura de los
archivos privados de `/etc/smarttwin` y escritura solo en `/var/lib/smarttwin`.
El usuario de Caddy también necesita lectura del certificado y su clave. Mantener
las copias de seguridad de SQLite y archivos privados dentro de la institución.

Abrir desde Internet HTTPS 443/TCP, ICE 7881/TCP y 7882/UDP, TURN 3478/UDP y
5349/TCP. El puerto de administración 7880 y la API 8081 deben permanecer
bloqueados desde Internet. La API confía únicamente en el proxy local declarado.
El certificado también debe ser válido para `turn.universidad.edu`.

Esta configuración publica TURN/TLS en 5349. Si los participantes están en redes
que solo permiten 443, TI debe proporcionar un segundo IP para TURN/443 o un proxy
de capa 4 con enrutamiento SNI; un proxy HTTP normal no retransmite TURN.
No se soluciona este caso llamando a un TURN público externo.
[Referencia de puertos](https://docs.livekit.io/transport/self-hosting/ports-firewall/).

## Uso

1. Abrir el dominio HTTPS de la universidad e iniciar sesión local.
2. Abrir un escenario y pulsar **Sala grupal** en la cabecera.
   El acceso de la demostración pública abre directamente este panel; si hace
   falta iniciar sesión, conserva el destino al finalizar el acceso.
3. Crear la sala o introducir el código. El enlace de invitación carga el visor
   y permite unirse antes de pedir el proyecto privado compartido.
4. Pulsar el micrófono para encenderlo o apagarlo. La mano es opcional y no
   solicita permiso. Quien creó la sesión puede abrir **Participantes y
   micrófonos** y pulsar **Silenciar** o **Silenciar a los demás**. En RV se
   utilizan los mismos controles dentro del panel de Sala grupal.
5. El instructor conserva abierta la ejecución y comparte los controles admitidos.

GitHub Pages sigue siendo la demostración individual estática. Las salas se abren
en el dominio del servidor de la universidad. Suscripción y coste por minuto de
software: ninguno para esta instalación. Conectividad, equipos, administración,
integración y copias de seguridad siguen siendo recursos de la institución.

## Recorridos compartidos y recuperación de la sesión

En Studio, activa **Compartir vistas en sala** en el recorrido y guarda el proyecto. Abre la misma revisión en la sala. El creador pulsa **Guiar recorrido** y cada invitado decide si activa **Seguir guía**. Al tomar el control del desplazamiento o del reloj, el visitante vuelve a explorar por su cuenta. En realidad virtual el guía puede cambiar la parada, mientras que cada persona conserva el control de su orientación. La posición física de la cabeza y los datos de ubicación del teléfono quedan fuera del mensaje de recorrido.

El servidor acepta la dirección de la visita únicamente del creador. El seguimiento utiliza la parada, la cámara virtual, la fase del actor, la velocidad y la pausa. El reloj utiliza el tiempo que la muestra lleva en el servidor y estima el último trayecto como medio viaje de ida y vuelta de la consulta. Las correcciones pequeñas cruzan el final de la ruta por el camino corto. Tras cinco segundos sin guía vigente se libera el seguimiento. Para retomarlo se vuelve a pulsar **Seguir guía**. La latencia de subida y la asimetría de red siguen siendo fuentes de error.

El botón **Ver ficha** aparece si el guía tiene abierta una ficha disponible en esa parada. La referencia es un número que se resuelve en el proyecto de la sala. Abrirla requiere una acción local. El volumen, los permisos de reproducción y las preferencias de comodidad permanecen en cada dispositivo.

### Escrituras que se pueden repetir

El servidor anuncia `roomReceipts` en las capacidades de Studio. La conexión ordenada y el taller envían un `operationId` por acción persistente. Tras perder una respuesta, el cliente admite un reintento con la misma cuenta, sala, generación y cuerpo. El servidor vuelve a validar la pertenencia y el rol. La acción, el evento y el comprobante se confirman en la misma transacción de SQLite. La misma operación devuelve su secuencia o identificador y el taller entrega su estado actual. Reutilizar la clave con otro contenido produce un conflicto 409. Las peticiones antiguas sin clave conservan el protocolo anterior y carecen de esta garantía.

Los comprobantes se cuentan en la cuota del creador y se retiran al finalizar la sala. Las poses y las renovaciones de reserva del taller siguen su propio ciclo de vida. Reservar y soltar una pieza actualiza la lista de objetos en movimiento sin cambiar la revisión de la pizarra. Al salir o pasar a observador se liberan ambas clases de reserva.

## Verificación realizada

La prueba `tooling/qa/autonomous-rooms.cjs` usa dos perfiles independientes de
Chrome/Edge con la aplicación compilada y ocho clientes WebRTC adicionales. Comprueba
diez participantes en el SFU local, nueve avatares remotos, encendido y apagado
propio, micrófonos simultáneos, silencio individual del creador y silencio de
los demás conservando su propio micrófono. También comprueba recepción RTP y chat
entre navegadores, movimiento visual compartido y expulsión al abandonar la sala. Los micrófonos
eran sintéticos y todas las solicitudes HTTP/WebSocket se dirigían a localhost.
No aparecieron errores de JavaScript ni WebGL. No sustituye la prueba de diez
visores físicos, redes remotas, reconexión prolongada o saturación del servidor.

Con `SMARTTWIN_QA_RESTART_MEDIA=1`, la misma prueba detiene y vuelve a iniciar
solo su SFU desechable. Exige un SID nuevo para ambos navegadores, conexión
mutua recuperada y micrófonos todavía apagados. Después ejecuta las pruebas
habituales de diez participantes y recepción de audio. Conserva en
`expectedRestartLogs` únicamente los diagnósticos de reconexión del SDK dentro
del corte provocado; cualquier error desconocido o excepción de aplicación
sigue haciendo fallar la prueba. No reinicia el servidor del usuario.

LiveKit 1.13.11 registra `CPU monitoring unsupported on current platform` en
Windows. Su [implementación oficial del monitor](https://github.com/livekit/protocol/blob/main/utils/hwstats/cpu_null.go)
devuelve un monitor alternativo y continúa: quedan desactivadas sus decisiones
de capacidad basadas en carga de CPU. El límite explícito de diez participantes
y los permisos de micrófono siguen aplicándose. Tras un reinicio también puede
registrar `could not restart participant` para la sesión anterior; el SDK
recibe una orden de conexión nueva. La prueba anterior comprueba la recuperación
real en lugar de aceptar solamente el texto «conectado» de la interfaz.

Las pruebas de API comprueban autenticación, permisos de los tokens, rechazo de
un undécimo miembro y firma de los webhooks. Las pruebas de presentación y
restauración comprueban liberación de recursos, muestras fuera de orden,
reservas de objetos y referencias de los controles nativos entre clientes.

No se ha instalado nada en el servidor universitario desde esta sesión: faltan
acceso, sistema operativo, nombres DNS, IP y configuración de red reales.

## Corrección de creación y administración · 29 de noviembre de 2026

La creación anterior copiaba cada escenario público a un proyecto personal y
fallaba al alcanzar dos proyectos. Ahora `POST /api/studio/rooms` resuelve las
referencias `public-*` y `library-*` en el servidor, valida la escena y guarda una
instantánea de catálogo sin propietario, deduplicada por fuente, revisión y
contenido. Su acceso es de lectura por pertenencia a una sala activa; no aparece
en Mis proyectos y ni siquiera un administrador puede editarla. No se aceptan
documentos arbitrarios del cliente para eludir la cuota de proyectos.

`GET /api/studio/rooms` muestra hasta veinte salas recientes de la cuenta,
incluidas aquellas de las que salió y puede reanudar. `POST /rooms/:id/close`
admite únicamente a su creador, también después de salir; funciona con la cuota
llena, libera estados y reservas y desactiva todas las membresías. Un participante
detecta el cierre y retira la conexión, medios y avatares locales.

Verificación:

- `node --test tests/framework/room-media-server.test.mjs`: 23 pruebas, incluidas
  creación sin permiso de edición con dos proyectos ocupados, reutilización del
  catálogo, nueva revisión con contenido idéntico, cierre y liberación de cuota.
- `node --test tests/framework/room-presence.test.mjs tests/framework/metaverse-devices.test.mjs`:
  37 pruebas de presencia, medios, avatares y réplicas.
- Suites legacy de experiencia, acceso, cliente, permisos de proyectos y menú RV,
  incluido el control con ambos mandos de pausa/guardado/cierre confirmado.
- `node tooling/qa/session-management.cjs`: Chrome y Edge reales con perfiles y
  datos desechables, sin servicios externos. Una cuenta exploradora con dos
  proyectos crea dos salas, reanuda la primera y conserva dos proyectos. Un
  administrador que entra como participante carece de controles del creador.
  Finalizar retira ambos clientes; cero excepciones, errores de consola o
  solicitudes fallidas. Vista móvil de 390 × 844 sin desbordamiento y con blancos
  de interacción de al menos 44 px, sin botones de salida tapados por la barra.

Evidencia local: `data/qa-studio/session-management/report.json` y capturas de esa
carpeta. La prueba RV usa mandos simulados; esta corrección no implica una nueva
prueba física con Quest.
