# Asistente inteligente de SmartTwin

El Workspace incorpora **✦ Asistente** para conversar, consultar fuentes y utilizar herramientas del proyecto. **Chat** y **Mic** comparten la conversación. La demostración también admite preguntas y voz natural con una sesión autenticada. Los visitantes pueden consultar la guía local.

Jarvis tiene una identidad visual propia con formas redondeadas en blanco perla y turquesa. **Jarvis 3D** presenta un robot nativo en la escena y se puede alternar desde su guía o desde los ajustes de RV. Su luz, mirada, boca y brazos responden a los estados del servicio de voz y del agente. Comparte la cámara y el renderizador de la escena. La experiencia de voz y chat conserva su activación explícita. El retrato habitual sigue disponible en los controles de escritorio, móvil y en el lanzador espacial.

## Arquitectura y proveedores

| Capa | Implementación | API opcional |
| --- | --- | --- |
| Razonamiento y elección de herramientas | Agente acotado por permisos y contratos | DeepSeek u OpenAI |
| Consulta de Internet | Búsqueda con texto recuperado y fuentes | DeepSeek Search; Tavily como alternativa |
| Voz natural | Una respuesta hablada a la vez, con cancelación y texto visible | ElevenLabs u OpenAI en selección automática, o una voz del dispositivo elegida en los ajustes |
| Micrófono | Pregunta breve, envío por silencio o pulsación | ElevenLabs Scribe u OpenAI; reconocimiento del navegador como respaldo |
| Control del proyecto | Herramientas propias del framework y APIs del editor | No necesita otra API |
| Análisis visual | Tablas y gráficos SVG declarativos | No necesita otra API |
| Web y videos | Lector de fuentes y marcos aislados bajo petición | No requiere clave de YouTube para insertar videos públicos compatibles |

**DeepSeek + ElevenLabs es una combinación compatible con esta implementación.** La búsqueda nativa de DeepSeek permite reutilizar su clave; Tavily es opcional. El razonamiento usa llamadas a funciones en modo sin pensamiento para interacciones breves. Las voces y la transcripción pueden cambiarse sin reemplazar las herramientas del proyecto. Referencias: [herramientas de DeepSeek](https://api-docs.deepseek.com/guides/tool_calls/), [Search & Fetch](https://api-docs.deepseek.com/guides/search/), [voz de ElevenLabs](https://elevenlabs.io/docs/api-reference/text-to-speech/convert) y [transcripción de ElevenLabs](https://elevenlabs.io/docs/api-reference/speech-to-text/convert).

No se ha incorporado escucha permanente ni conversación de audio simultánea en streaming: el micrófono existente recoge turnos breves, con permiso del usuario. Para una futura conversación de voz a voz por WebRTC puede añadirse otro adaptador, por ejemplo [OpenAI Realtime](https://developers.openai.com/api/docs/guides/voice-webrtc?voice-api=realtime). Ese transporte no forma parte de esta entrega.

### Consumo de voz bajo petición

La narración automática del escenario utiliza las voces o grabaciones del dispositivo y no solicita síntesis de pago. Las consultas expresas sí pueden utilizar el proveedor configurado. La captura con analizador descarta una grabación sin voz detectada; el límite de doce segundos solo envía automáticamente si el analizador detectó una frase. Si no hay analizador, se requiere pulsar de nuevo para enviar y el tiempo máximo cancela la captura. La detección por energía no garantiza distinguir palabras de ruido.

El adaptador conserva hasta ocho audios recientes durante sesenta segundos, con un máximo conjunto de 4 MiB, para reutilizar una misma narración sin otra solicitud de síntesis. La caché vive en memoria, se elimina al cambiar de identidad y al cerrar el adaptador, y entrega copias para permitir la decodificación nativa. No reutiliza respuestas de razonamiento ni resultados de herramientas; tampoco es una deduplicación entre dispositivos o procesos. Una configuración de voz cambiada en el servidor requiere recargar el cliente para invalidar inmediatamente sus audios recientes.

Estos controles complementan los límites existentes por minuto y de concurrencia. Aún no hay cuota monetaria persistente, identificador idempotente por invocación ni una entrada Jarvis unificada entre escritorio y muñeca RV. Son requisitos de la siguiente integración, junto con el transporte de voz en streaming y las herramientas autorizadas de la sala compartida. El sondeo de estado no invoca al modelo. Las cuentas y claves API siguen siendo necesarias para probar voz real, facturación y latencia.

### Diseño Jarvis revisado: servidor, escritorio y Quest

**Propuesta de integración, todavía no implementada como agente de voz en tiempo real.** El servidor de SMART-TWIN alojaría la orquestación, identidad, cuotas, conocimiento y herramientas. DeepSeek aportaría el razonamiento y ElevenLabs la transcripción y síntesis. El PC, móvil o Quest sería cliente: no se necesita una GPU de inferencia en el servidor con este esquema. La selección de modelos no cambia el rol ni la autoridad del usuario.

La única entrada lógica sería `Invocar Jarvis`, representada por el mismo botón en escritorio y en la muñeca RV. Cada pulsación abriría un turno acotado: captura → transcripción confirmada → razonamiento/herramientas → voz → reposo. Una segunda pulsación permitiría terminar la frase o interrumpir la respuesta. Escribir dentro de ese panel sería la alternativa accesible al dictado y utilizaría el mismo controlador de turnos. Abrir paneles, entrar en una sala, acercarse a un objeto o recibir mensajes de otros usuarios no iniciaría consultas de pago. No se incluye palabra de activación ni escucha ambiente en esta propuesta.

El backend debe emitir un identificador de turno ligado a usuario, proyecto, sala y caducidad. Una exclusión mutua por usuario impediría sesiones duplicadas; el identificador y la secuencia de herramientas permitirían recuperar resultados ya aplicados sin repetir una edición o solicitud por doble clic, reconexión o reintento. Las decisiones compartidas pasarían por las APIs de sala y sus validaciones del servidor; no se aceptaría una confirmación del cliente como prueba de propiedad, rol o ejecución global. Un token de turno identifica una solicitud, pero no demuestra por sí solo que ocurrió una interacción humana.

La voz progresiva necesitaría un transporte autenticado con cierre efectivo al terminar el turno. Scribe enviaría texto parcial solo para subtítulos; únicamente un segmento final confirmado autorizaría una consulta a DeepSeek. La síntesis enviaría frases completas y resultados verificados, nunca argumentos de herramientas ni una confirmación anticipada de éxito. Interrumpir detendría reproducción y trabajo pendiente; el registro de consumo conservaría lo ya enviado a proveedores. El reproductor requiere una cola acotada y un único reloj de audio para evitar cortes entre fragmentos.

En escritorio: botón Jarvis, estado visible, transcripción y respuesta, acciones aplicadas, detener/repetir y controles de volumen. En Quest: botón de muñeca y panel espacial accesible con rayo o contacto, subtítulos legibles y estado de captura; el mismo cerebro y herramientas. El micrófono de Jarvis y el micrófono de la sala seguirían siendo funciones separadas. Por defecto la respuesta sería privada; una presentación compartida requeriría una acción explícita y una sola pista de audio replicada, evitando que cada participante genere otra síntesis. La animación de un avatar guía necesitaría un rig facial compatible y sincronización con ese audio, además del actual retrato de interfaz.

Herramientas a incorporar al catálogo actual:

| Área | Integración necesaria |
| --- | --- |
| Tutor | Estado real de misión, controles y manuales; citar la fuente y no inventar avances |
| Simulación compartida | Consultar variables y solicitar pausa/reanudación mediante las APIs y autoridad de la sala |
| Taller | Crear/seleccionar pizarra, marcadores, mediciones y módulos usando `RoomWorkshop` y sus contratos |
| Presentaciones | Abrir un monitor o contenido compatible; la captura de pantalla/cámara conserva el gesto y permiso nativos |
| Editor | Reutilizar transacciones y deshacer existentes, con límites por componente |
| Memoria | Preferencias y documentos autorizados por usuario/proyecto; retención elegida y eliminación accesible |

El control de consumo debe incluir un registro persistente de tokens, caracteres sintetizados y segundos de transcripción por usuario y proyecto, con reservas antes de enviar solicitudes y límites globales configurables. También requiere límites de salida, pasos de herramienta y duración de captura; caché de audio por voz/modelo/idioma/texto/identidad; contexto breve y recuperación selectiva de manuales. No se guardarían grabaciones por defecto. La búsqueda web sería explícita. Se deshabilitaría la generación especulativa para no pagar respuestas descartadas por una frase incompleta. Una tarifa monetaria requiere la tabla del modelo y plan contratados; la caché de contexto de DeepSeek reduce ciertas tarifas, no convierte el razonamiento en gratuito.

Referencias oficiales consultadas el 28 de noviembre de 2026:

- [DeepSeek: herramientas](https://api-docs.deepseek.com/guides/tool_calls/) y [caché de contexto](https://api-docs.deepseek.com/guides/kv_cache/).
- [ElevenLabs: LLM personalizado](https://elevenlabs.io/docs/eleven-agents/customization/llm/custom-llm) y [herramientas del cliente y confianza](https://elevenlabs.io/docs/eleven-agents/customization/tools/client-tools). Su agente administrado admite LLM personalizado; esa opción no se combina con sus modelos integrales Realtime.
- [ElevenLabs: transcripción, silencio y cierre de turnos](https://elevenlabs.io/docs/eleven-api/guides/how-to/speech-to-text/realtime/transcripts-and-commit-strategies). El audio enviado, incluido el silencio filtrado, se factura.
- [ElevenLabs: modelos](https://elevenlabs.io/docs/overview/models) y [síntesis progresiva](https://elevenlabs.io/docs/api-reference/text-to-speech/stream). Evaluar `eleven_v4_turbo` y `eleven_flash_v2_5` con una voz española elegida; su latencia de modelo publicada no es la latencia completa de SMART-TWIN.
- [LiveKit: turnos, interrupciones y generación especulativa](https://docs.livekit.io/agents/logic/turns/tuning/). Referencia de arquitectura; el SFU existente no incorpora por sí solo esas capacidades de agente.
- [NVIDIA Audio2Face: arquitectura](https://docs.nvidia.com/ace/audio2face-3d-microservice/2.0/text/architecture/overview.html). Alternativa futura para animación facial que añade servicio, adaptación del rig y recursos de GPU; no es requisito del cerebro DeepSeek.

Criterios de aceptación para esa integración: ninguna solicitud de pago al entrar o quedar inactivo; una sola ejecución por turno y acción pese a reintentos; sensores cerrados al cancelar/salir; rechazo de operaciones sin autoridad; audio privado sin duplicación en sala; medición de tiempo hasta primer audio y fallos de herramientas, y validación física de legibilidad, interacción y fluidez en Quest 3/3S. Las pruebas actuales simuladas no certifican esos resultados completos.

## Activación privada

La API lee estas variables al arrancar. En una instalación local puedes guardarlas en `local-assistant.env` dentro del directorio privado de datos del servidor (por defecto, `data/`). Las variables del proceso tienen prioridad. Después de un cambio, reinicia la API. DeepSeek puede contestar mientras se configura la voz.

```text
SMARTTWIN_VOICE_AI_ENABLED=true
SMARTTWIN_AI_PROVIDER=deepseek
SMARTTWIN_DEEPSEEK_API_KEY=<clave privada>
SMARTTWIN_SEARCH_PROVIDER=deepseek
SMARTTWIN_TTS_PROVIDER=elevenlabs
SMARTTWIN_STT_PROVIDER=browser
SMARTTWIN_ELEVENLABS_API_KEY=<clave privada>
SMARTTWIN_ELEVENLABS_VOICE_ID=<voz elegida en tu cuenta>
```

Selecciona una voz con soporte para español en ElevenLabs y guarda su identificador. El ejemplo usa ElevenLabs para narración y el navegador para dictado. Si el proyecto necesita transcripción de servidor, selecciona `SMARTTWIN_STT_PROVIDER=elevenlabs`. Las funciones remotas requieren acceso y cuota en la cuenta correspondiente. La guía y la voz locales están disponibles también sin credenciales.

Los modelos predeterminados son `deepseek-flash`, `eleven_multilingual_v2` y `scribe_v2`; pueden configurarse con `SMARTTWIN_AI_CHAT_MODEL`, `SMARTTWIN_VOICE_TTS_MODEL` y `SMARTTWIN_VOICE_STT_MODEL`. Para Tavily utiliza `SMARTTWIN_SEARCH_PROVIDER=tavily` y `SMARTTWIN_TAVILY_API_KEY`. DeepSeek Search limita la consulta a 128 caracteres Unicode; el servidor comunica ese límite. No se implementó un proxy para descargar URLs arbitrarias.

La configuración OpenAI anterior mantiene compatibilidad: `SMARTTWIN_AI_PROVIDER=openai`, `SMARTTWIN_TTS_PROVIDER=openai`, `SMARTTWIN_STT_PROVIDER=openai` y `SMARTTWIN_OPENAI_API_KEY`. Sus valores por defecto son `gpt-4.1-mini`, `gpt-4o-mini-tts` y `gpt-4o-mini-transcribe`. La sesión de ChatGPT no aporta una clave API al servidor.

## Qué puede hacer

El asistente recibe un resumen acotado del proyecto y nivel autorizado: selección, componentes, parámetros editables, misión, controles, vehículo y guía actual. Puede inspeccionar más información mediante herramientas. No observa otros proyectos ni conoce información ausente del contexto.

Las órdenes simples reconocidas se ejecutan primero con las funciones nativas, incluso con IA configurada: abrir paneles o un nivel inequívoco, seleccionar por nombre, renombrar la selección y consultar métricas. Una búsqueda literal como «busca en internet almacenamiento FIFO» puede mostrar directamente fuentes sin una llamada adicional de razonamiento. Las tareas compuestas, explicativas o de investigación contextual («investiga la máquina seleccionada») continúan al agente. Todas las operaciones conservan el registro de herramientas, sus permisos y la cancelación por cambio de contexto; un rechazo no se reintenta mediante el modelo. Esto evita llamadas a DeepSeek, pero el dictado, la síntesis o la búsqueda utilizados pueden tener su propia facturación.

Los informes administrativos existentes se calculan con la base de datos y se descargan en JSON desde Administración; conservan permisos de administración. No están conectados aún como herramienta exportable de Jarvis. `get_telemetry` presenta una tabla de variables actuales, sin sustituir un informe histórico. Para integrar reportes, el sistema debe calcular y validar cifras, fechas, filtros y procedencia con las APIs nativas y una plantilla; la IA solo redactaría un análisis opcional sobre un agregado breve. CSV/PDF, comparación de periodos, historial de tareas y cuotas de consumo persistentes requieren su propia integración y no se anuncian como disponibles actualmente.

- Consultar contexto, niveles y componentes; seleccionar un equipo y abrir paneles.
- Abrir un nivel disponible del proyecto actual, sin cambiar silenciosamente de proyecto. Con un vehículo ocupado se pide salir antes de cambiar de nivel.
- Modificar nombre, visibilidad, color, posición, rotación, escala y parámetros numéricos permitidos de equipos, usando las mismas APIs del inspector. Cada edición es una transacción con deshacer y validación de rangos.
- Mostrar variables reales de una simulación activa. La tabla se actualiza cada dos segundos mientras la pestaña Visuales permanece visible, sin nuevas llamadas al modelo.
- Buscar información, presentar fuentes, resumir las recuperadas en esa conversación y crear gráficos declarativos.
- Preparar un video público de YouTube o Vimeo para reproducirlo expresamente.

Pruebas rápidas sin claves:

```text
Abre el panel de contenido
Selecciona Banda de salida
Renombra el seleccionado como Banda de expedición
Abre el nivel Recepción
Analiza las métricas de la simulación
```

Con IA y búsqueda configuradas:

```text
Inspecciona la banda seleccionada y cambia su velocidad a 0.25
Explícame el paso actual de la misión y qué debo revisar antes de recoger el pallet
Busca información sobre almacenamiento FIFO y resume las fuentes
Crea un gráfico ilustrativo comparando dos alternativas e indica tus supuestos
Muéstrame un video sobre preparación de pedidos
```

Los nombres deben corresponder al proyecto abierto. Las preguntas explicativas no habilitan edición. Para cambios, solicita la acción directamente; si una tarea necesita más de ocho herramientas, divídela. La navegación web no concede permisos sobre el editor. No hay automatización genérica del escritorio, ejecución de JavaScript del modelo, acceso al sistema de archivos ni control de maquinaria física. Las misiones y puntuaciones se verifican exclusivamente en la simulación.

## Fuentes, visuales y experiencia WebXR

Las fuentes aparecen como tarjetas con título, enlace y texto recuperado. **Leer** abre ese texto sin cargar el sitio. Abrir una web dentro del panel requiere una acción explícita y utiliza un iframe aislado sin acceso al origen de SmartTwin. Algunos sitios impiden el enmarcado; siempre se ofrece el enlace original. No se eluden sus restricciones.

Los videos no se reproducen automáticamente. Mostrar un reproductor no significa que el asistente haya visto o transcrito el video. Los resúmenes se basan en el texto recuperado; los gráficos distinguen mediciones reales, datos de fuentes y ejemplos ilustrativos. No se ejecuta HTML ni código generado para representar respuestas.

El panel visual es una pantalla complementaria de escritorio/móvil. Cierra la captura del mouse al abrirse y contiene sus eventos de teclado para que escribir no conduzca el vehículo. En una sesión XR se cierra el panel de investigación; la ayuda de voz y sus controles espaciales existentes permanecen disponibles. Esta entrega no coloca páginas ni videos flotantes en el mundo inmersivo. La compatibilidad y calidad de micrófono, voz y audio deben verificarse en el Quest físico.

## Carpetas y adaptación a otros sectores

```text
packages/assistant-core/
  contracts.js                  Herramientas, argumentos y autoridad del comando
  ActionRegistry.js             Registro, identidad y serialización de cambios
  AgentController.js            Bucle acotado, cancelación y resultados
  module.js                     Función opcional assistant.agent
packages/assistant-ui/
  AssistantWorkspacePanel.js    Conversación, lector, gráficos y videos
  assistant-workspace.css       Interfaz responsive
packages/voice-assistant/       Voz, micrófono y narración contextual reutilizables
modules/logistica-industrial/integrations/
  AssistantActionBridge.js      Adaptación a SceneEditor y simulación industrial
  AssistantExperience.js        Conexión del núcleo, voz, UI y ciclo de vida
apps/api/server/
  assistant-providers.cjs       Adaptadores cloud de cerebro, voz y transcripción
  assistant-research.cjs        Búsqueda y filtrado de fuentes
  assistant-agent.cjs           Planificación, contexto y fuentes por conversación
  assistant-service.cjs         Sesión, límites, cancelación y endpoints
```

El núcleo no importa Three.js, equipos ni editor. El módulo opcional `shared.intelligence` requiere `assistant.voice`, consume el puerto `platform.assistant` y publica `world.assistant`. El Workspace aporta el adaptador industrial. Al retirar esa función se cancelan consultas y actualizaciones, se elimina su interfaz y se restauran las conexiones previas de voz; no se borran niveles ni se detiene el mundo.

Para Agricultura, Turismo o Educación, reutiliza núcleo, UI y proveedores; implementa un adaptador sectorial que entregue el contexto autorizado y registre sus herramientas. Amplía los contratos compartidos cuando una función sea reutilizable. Mantén comandos sectoriales dentro de su módulo; no introduzcas imports de esos sectores en `assistant-core`. El puerto del host determina qué herramientas existen y los permisos reales vuelven a comprobarse al ejecutarlas.

## Límites y privacidad

Los endpoints `/api/assistant/status`, `/ask`, `/agent`, `/research`, `/speech` y `/transcribe` mantienen las protecciones del servidor. Las solicitudes pagadas requieren sesión, origen válido e identidad esperada; las herramientas de edición además verifican permiso del proyecto, nivel actual, estado del editor y transacciones. Se bloquean cambios durante carga/transición, sesiones compartidas y acciones incompatibles.

Las claves permanecen en el servidor, con destinos cloud fijos. No se incluyen en bundles, documentos, publicaciones ni respuestas de estado. Preguntas, audio y contexto acotado sí se envían al proveedor seleccionado. Las fuentes son datos no confiables, nunca instrucciones del sistema. Se descartan enlaces con credenciales, IP, destinos locales o esquemas ejecutables.

Hay hasta dos solicitudes simultáneas por cuenta y ocho globales, cuotas por minuto y plazo de 18 segundos por solicitud. El navegador cancela resultados obsoletos al cambiar de cuenta/proyecto/nivel. El historial corto vive en memoria; las fuentes del servidor tienen caducidad de diez minutos y están separadas por cuenta y conversación. No se guardan grabaciones ni conversaciones en el proyecto. Las políticas de retención del proveedor siguen aplicando.

## Verificación

`npm.cmd run test:assistant` ejecuta contratos, herramientas reales del editor, ciclo de vida, proveedores, investigación, HTTP autenticado y UI. `npm.cmd run test:framework`, `test:voice` y `test:vehicle-assistance` cubren regresiones. Las pruebas cloud usan transportes simulados, sin credenciales ni gasto. `node tooling/qa/assistant-agent.cjs` prueba la integración en el editor con cuentas/proyectos temporales; `node tooling/qa/assistant-responsive.cjs` verifica cuatro tamaños de pantalla sin abrir fuentes externas.

La verificación de proveedores simulados no certifica latencia, cuota ni calidad de una voz real. Configura las claves y una voz elegida para validar esos puntos en tu instalación.
