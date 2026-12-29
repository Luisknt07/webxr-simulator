# Taller compartido y reloj de herramientas RV

El taller está en **Mi espacio → Taller: pizarra, metro y construcción**.
Funciona con el visor 3D de escritorio y con mandos o pinza de manos en RV.

## Sketch y metro por nivel

En el editor, elige el nivel y abre **Escenario → Configurar entorno y funciones…**.
En **Funciones del escenario**, ajusta **Sketch** y **Metro y cotas** por separado.
Selecciona **Activar**, **Desactivar** o **Heredar**, pulsa **Aplicar entorno** y
guarda el proyecto. El administrador define qué se activa por defecto, qué requiere
activación y qué queda bloqueado. Desactivar una herramienta conserva sus datos.

En la demo, abre **Taller** en la Sala principal o en cualquiera de sus nueve
destinos. **Pizarra** coloca el tablero frente a ti dentro del destino y
**Sketch · Lápiz 3D** permite dibujar en el aire. En **Metro y cotas** apunta
a una superficie y confirma cada punto. En un panorama de 360° el metro ofrece
un tablero virtual de referencia. La foto carece de profundidad medible.

En **Mis herramientas en esta sala** puedes ocultar o recuperar cada herramienta
en este navegador. Esta preferencia se aplica solo a la sala actual y respeta
la configuración del autor. Finaliza la herramienta para volver a seleccionar
portales. **Guardar** conserva en una sola copia los dibujos, medidas y posiciones
de los paneles de las salas visitadas.

## Estación lista dentro del escenario

En la fábrica de despacho, la pizarra, los marcadores y el monitor se preparan
en la pared lateral al abrir la demostración pública o el modo individual. Cada
navegador guarda su propio taller. En una sala, el creador prepara la estación y
el servidor la sincroniza para los participantes. **Preparar espacio de trabajo**
permite reponer los elementos que falten. **Ir al espacio de trabajo** acerca la
cámara de escritorio. En RV se conserva el teletransporte del usuario.

## Pizarra y monitor en proyectos propios

En el editor, abre **Biblioteca → Recursos comunes → Interfaz y monitores**.
La **Pizarra interactiva** y el **Monitor web y presentaciones** se pueden añadir
como objetos del nivel. También puedes seleccionar una pared, mesa u otro objeto
y pulsar **Vincular al objeto seleccionado** en la ficha del recurso.

En **Funciones / Componentes** del inspector, puedes cambiar el título, el ancho,
la posición relativa y la orientación. La pizarra tiene un color inicial de
marcador. El monitor admite una dirección HTTPS de inicio. Guarda el proyecto y
entra en **Probar** para usar los controles del panel. El nivel guarda los paneles
y sus ajustes. Los trazos y la navegación durante el uso se guardan en el taller
personal o en la sala compartida.

Pulsa **Pizarra** o **Lápiz 3D** en la bandeja. Los seis colores de acceso rápido
y los modelos de los útiles permiten empezar a dibujar directamente. **Sketch**
abre la paleta completa. **Borrador**, **Deshacer**, **Limpiar** y **Terminar**
están junto a la pizarra.

**Usar monitor** abre un documento web real alineado con la pantalla 3D en
escritorio. Tiene dirección HTTPS, inicio, recarga, cierre y enlace para abrir
fuera. Cada participante navega e interactúa por su cuenta; las nuevas
direcciones se comparten, pero una página externa no se carga automáticamente
en el navegador de los demás. Si ya tienen el monitor abierto, pueden aceptar
la nueva dirección con **Ver dirección compartida**. Las páginas quedan aisladas
en un iframe sin permisos de cámara o micrófono. Los sitios que prohíben
integración mediante sus cabeceras deben abrirse en otra pestaña.

**Video guía** reproduce el tutorial incluido al entrar con una cuenta. En la
demostración pública, **Guía** abre las instrucciones del escenario.
**Compartir PC** utiliza la presentación de la sala. El monitor en inicio
reutiliza esa textura, sin capturar otra vez ni abrir otro
decodificador. Para mostrar una página web o YouTube a todos, incluido un visor,
abre y comparte esa pestaña desde un PC. HTML externo interactivo no se convierte
en textura WebXR. El documento se proyecta sobre las cuatro esquinas del monitor;
se cierra al entrar en RV, alejarse más de siete metros o editar el escenario, y
se oculta cuando una pared impide ver el centro del monitor.

## Reloj

En RV aparece en la muñeca contraria a la mano preferida. Apunta con el otro
mando y pulsa, o toca la pantalla con el índice de la otra mano. Al disponer de
una sola mano o mando aparece un acceso frente al cuerpo, al alcance de ese
mismo dispositivo. Se oculta si se pierde el seguimiento, cambia la visibilidad
de la sesión, se abre un menú modal o se sale de RV.

El reloj funciona como acceso: al tocarlo abre una ventana a 1,05 m que permanece
fija en el espacio, aunque muevas la muñeca o la cabeza. Cualquiera de las manos
puede seleccionar sus controles; solo la otra mano pulsa la esfera del reloj.
Cerrar y volver a abrir coloca de nuevo la ventana frente a ti.

Al abrirlo puedes activar el micrófono, cambiar la escucha, elegir herramientas
y consultar el monitor. **Pantalla sala → Ver selección → Ocultar pantalla**
alterna entre la presentación compartida y la pizarra o video seleccionado.
**Mover / girar** ofrece desplazamientos por eje y rotaciones de 15° sobre el
elemento seleccionado. **Taller / módulos** abre el panel completo, que también
se conserva en los botones físicos de menú. No abre cámara ni micrófono por sí
solo y reutiliza las texturas existentes, sin otro decodificador de video.

## Paneles flotantes dentro del escenario

La navegación conserva la barra de micrófono, cámara y sala, y los accesos
circulares con sus etiquetas a la derecha. El rediseño visual se aplica a las
interfaces del mundo 3D: dashboard de producción, navegador, presentación y
pizarra. Se eliminan las patas, las bases y las carcasas opacas. Las superficies
son redondeadas, con cristal translúcido, tarjetas suaves y controles legibles.

El dashboard mantiene todas sus pestañas, m?tricas y acciones. La carcasa del
primitivo se oculta solo mediante un material temporal; se conserva el objeto
editable, su posición, su colisión y sus identificadores. Al retirar el componente
se restaura el material original. Las superficies nuevas mantienen las mismas
UV para los clics de ratón y los rayos de mandos o manos.

Los sitios web y los videos conservan su imagen original. La transparencia se
aplica al marco de navegación y a los fondos. La pizarra y el lápiz 3D comparten
los puntos y el estilo de cada dibujo entre los participantes.

`tooling/qa/floating-panels.cjs` verifica el dashboard, las superficies sin patas,
la barra anterior, las etiquetas a la derecha, las pestañas mediante rayos y la
estación compartida entre Chrome y Edge. Incluye trazos, video y navegación real
en el monitor. Guarda capturas e informe en `data/qa-studio/floating-panels`.
La interacción con poses controladas no sustituye una prueba física en Quest.

### Señalética y carcasas finas

La receta y el escenario publicado ya no incluyen los cuatro tirantes y anclajes
del dashboard. Los snapshots antiguos ocultan únicamente esas piezas generadas
por nombre, sin modificar el archivo del usuario; tampoco conservan su colisión.
Al retirar el componente se restauran sus materiales y propiedades originales.

Las señales de ruta flotan sin postes, conservan lectura independiente por ambos
lados y comparten un atlas. Los destinos usan acento menta y los avisos de
precaución conservan el ámbar. En las puertas queda un único rótulo fijo por lado,
sin repetirlo en la hoja móvil. Las tarjetas de información usan el mismo fondo.

El panel PLC conserva los actores, IDs, mandos y planos de operación. La carcasa
tiene esquinas suaves y un espesor visual separado del marco funcional: la consola
de banda pasa de 32 a 8,5 cm; compacta, terminal y armario usan 7,5, 6,5 y 11 cm.
Los muebles de celda mantienen su diseño estructural propio.

`tooling/qa/modern-scene-presentation.cjs` revisa el espesor, los rótulos, los rayos
de los pulsadores y la misma escena entre Chrome y Edge, más la vista pública.
La ejecución final pasó con dos cuentas en la misma sala: nueve mandos, carcasa
de 8,5 cm, cero tirantes y cuatro rótulos de puerta redondeados. No registró
excepciones, errores de consola ni solicitudes fallidas; WebGL devolvió cero.
Las capturas y resultados están en `data/qa-studio/modern-scene-presentation/`.
Las pruebas de ergonomía RV, diseños guardados, señales, puertas y circulación
complementan esa revisión. La batería histórica completa de undo/redo de paneles
reproduce un `RangeError: Array buffer allocation failed` también al retirar estos
cambios; no se utiliza como evidencia de esta validación.

## Pizarra y marcadores

### Dibujar con Sketch

En la **Sala principal**, abre **Taller → Pizarra**. En la **Bodega**, abre
**Menú → Pizarra · Sketch**. Pulsa **Sketch** para cambiar de útil y minimiza
la paleta para dejar la superficie libre. En RV, apunta a los útiles o abre
**Sketch** en la bandeja y pulsa una opción para recorrer sus valores.

- Elige marcador, lápiz, pincel, resaltador o aerosol. En pantalla hay 16
  colores, un selector personalizado y una muestra del trazo. Ajusta el grosor
  entre 1 y 40 mm y la opacidad entre el 10 y el 100 %. El resaltador es
  translúcido. El trazo libre admite presión si el dispositivo la comunica.
- Dibuja a mano alzada o arrastra para colocar una recta, una flecha, un
  rectángulo, una elipse o un triángulo. Usa línea continua, guiones, puntos
  o trazo y punto. **Ampliar pizarra** abre el mismo dibujo hasta el 400 %.
  Activa **Desplazar papel** para mover la vista y desactívalo para escribir.
- En la pizarra, elige **Nota adhesiva**, escribe hasta 100 caracteres,
  selecciona un papel y toca donde quieras colocarla. Con la misma herramienta,
  arrastra la nota para moverla o tócala para editarla con **Aplicar**.
  **Nueva** prepara otra etiqueta. En RV, usa **Editar nota** y el teclado.
  El autor y el anfitrión pueden modificar o eliminar una nota.
- **Lápiz 3D** usa los mismos útiles y formas en el espacio. En pantalla,
  **Distancia** fija el plano de dibujo entre 0,25 y 5 m delante de la cámara.
  En RV, mantén pulsado y mueve la mano para dibujar con la punta del útil.
- En **Pintar muro**, pulsa **Sketch** para afinar el color, tamaño e intensidad
  del aerosol. En una sala de Studio las pasadas se registran sobre la malla
  del muro y se comparten con el grupo. La textura del taller individual se
  conserva en el dispositivo y vuelve a mostrarse al salir de la sala.

Los trazos y las notas siguen a su pizarra cuando se mueve o gira. El autor de
la pizarra y el anfitrión pueden limpiarla. Al escribir a mano alzada, los
puntos se envían por lotes de hasta 128 muestras o cada 400 ms mientras hay
movimiento. **Deshacer** (Ctrl + Z) y **Rehacer** (Ctrl + Y o Ctrl + Mayús + Z)
recorren los gestos completos, incluidos todos sus lotes. En Mac también se
puede usar Cmd. Los botones están en Sketch, la vista ampliada y la paleta de RV.
Cada pizarra y lienzo tiene su propio historial. La pintura en superficies y
el dibujo en el aire se administran por separado. Un trazo nuevo descarta los
pasos pendientes de rehacer en ese espacio. Guarda copias para conservar
versiones de la obra al salir. Las copias contienen las marcas, no el historial
de cambios. En la sala, el servidor conserva en memoria hasta 60 operaciones
recientes por participante y espacio de dibujo.

### Retoques y composición

Pulsa **B** para alternar entre la herramienta y el borrador. Si estás en **Lápiz 3D → Superficie**, **Borrar** trabaja sobre la escultura. Para usarlo en papel, selecciona el lienzo o la pizarra antes de pulsar **Borrar**. En RV puedes seleccionar el borrador y regularlo desde Sketch.

- **Frotar** aclara únicamente la zona de contacto. Elige **Suave** para levantar luces poco a poco, **Detalle** para corregir contornos o **Amplio** para limpiar superficies. Ajusta el diámetro con **1** y **2**. La intensidad controla cuánto retiras y la dureza define el borde. Puedes deshacer la pasada y volver a pintar encima.
- **Trazo completo** quita la línea o la nota tocada. Deshacer la devuelve a su posición en el orden de pintura. En una sala compartida solo puedes borrar tus trazos salvo que seas el anfitrión.
- **Cuentagotas** toma el color del siguiente punto que toques en el lienzo o la pizarra. En **Mezcla** usa **Sombras** para oscurecer, **Luces** para iluminar y **Veladura** para modular el contraste. En la vista ampliada puedes elegir tercios, guía de retrato o cuadrícula y ampliar hasta el 800 %. Las guías quedan fuera del PNG.
- **Acabado** aplica tinte, mate, satinado, metal o pátina a la próxima pincelada sobre una superficie. Sube **Textura original** para conservar matices de la foto y bájala para cubrir manchas. El visor simula reflejos de estudio. El GLB integra color, rugosidad y metalizado y conserva los mapas de normales y oclusión si el original los incluye. La iluminación del programa de destino cambia el brillo.

### Pintura con pigmentos en lienzo y pizarra

1. Abre **Sketch → Obras**, crea un lienzo y elige **Medio**. También puedes trabajar sobre la pizarra. Al elegir un medio se activa la línea continua a mano alzada. **Trazo clásico** permite volver a la herramienta básica. Para las figuras geométricas, guiones y difumino se conserva el método de dibujo anterior.
2. Abre **Paleta**. **Carga** determina cuánto color hay al comenzar cada pasada. El pigmento se agota a lo largo del trazo. **Recargar** fija la carga al máximo para los siguientes trazos. **Humedad** afecta a la extensión y la recogida de color. **Cuerpo** cambia la cobertura y el relieve visual. **Fricción** acentúa la textura y el desgaste del trazo. Los mandos visibles dependen del medio.
3. Prueba un fondo amarillo al óleo y crúzalo con acuarela azul. Con **Mezclar en húmedo** activo, la punta arrastra parte del amarillo. Desactívalo y haz otro cruce para comparar. El secado se calcula al pintar encima. El tiempo mostrado es orientativo y la mezcla depende de la carga, la opacidad y la zona de contacto. La hora y los ajustes de cada pasada se conservan al reabrir la obra.
4. Para preparar un color, toca los dos recuadros o usa **Actual → A** y **Actual → B** con dos colores distintos. Mueve **Mezcla B** y pulsa **Usar mezcla**. **Limpiar paleta** deja las dos muestras blancas y mantiene la obra intacta.
5. Para bocetar, prueba grafito 4H y luego 4B para las sombras. Elegir una dureza selecciona un gris de grafito y ajusta grosor, carga y fricción. Puedes cambiar el color después. Para fondos, prueba carboncillo o pastel. La pluma responde a la dirección, la esponja deja poros y la espátula marca el borde de la pasada.
6. **Guías** amplía el papel. En pantallas estrechas, abre Sketch para hacer ajustes y minimízalo para volver a pintar. En RV, abre **Sketch → Pintura** con una pizarra o un lienzo disponible. Usa **−** y **+** para ajustar y toca el valor central para restablecerlo. Elige **Pintar** para cerrar la paleta.

La mezcla de colores es una aproximación con primarios rojo, amarillo y azul. El secado, la absorción y el relieve se simulan en el color del lienzo. El archivo PNG se vuelve a dibujar con 4096 píxeles en el lado mayor. Las esculturas conservan sus herramientas propias en **Lápiz 3D → Superficie**.

### Técnicas de pintura y acabado

En **Sketch → Lienzo → Medio** elige la herramienta y prueba los dos ajustes rápidos que aparecen debajo. Cada ajuste prepara el grosor y el material del próximo trazo y mantiene tu color. Abre **Paleta** para modificarlo y ver la muestra en directo. La tira de siete colores permite usar una proporción de los pigmentos A y B con un toque.

| Medio | Prueba en el lienzo |
| --- | --- |
| Espátula | Usa **Filo** en ramas y cornisas y **Extender** para cubrir una zona. Con el mismo ángulo, pinta en horizontal y en vertical. El ancho cambia al cruzar el canto. |
| Óleo | Aplica **Veladura** para teñir el fondo y **Empaste** para acentuar las luces. El cuerpo y el relieve controlan el aspecto de las crestas de pintura. |
| Acuarela | Pasa **Lavado ligero** sobre una zona recién pintada. **Difusión** regula la expansión y **Arrastre** la recogida del pigmento. Usa **Borde definido** en los detalles. |
| Carboncillo | Marca los ejes con **Punta fina** y modela las sombras **De lado**. Baja el grano para suavizar el depósito. |
| Pastel | Cruza dos colores con **Tiza seca**. Repite con **Fundido** para recoger parte del pigmento seco anterior. El arrastre en seco funciona entre pastel y carboncillo de la misma capa. |

En **Guías** la marca de contacto indica el tamaño y orientación de la punta antes de aplicar el pigmento. Ajusta **Canto** para pasar de una huella estrecha a redonda. Con espátula, carboncillo y pastel, pulsa **Mayús + 3** o **Mayús + 4** entre trazos para girar 5° en cada dirección. Las teclas **1** y **2** siguen cambiando el tamaño mientras pintas. En RV, abre **Sketch → Pintura**, selecciona el medio y toca **Técnica**. Usa **−** y **+** o pulsa el valor para restablecerlo.

El relieve es una simulación de luces y sombras en el color del cuadro. La acuarela estima la expansión al pintar según la humedad local. La pintura guardada permanece estable al reabrirla o imprimirla. Las pinceladas anteriores a esta versión conservan su textura original.

### Capas y máscaras de un lienzo

Para probarlo, abre **Sketch → Obras → Practicar con paisaje · 10 capas**. Se crea un cuadro independiente de 80 × 60 cm. Prueba a ocultar **Aves**, cambia la opacidad de **Ladera lejana** y selecciona **Reflejos** para recuperar la luz en el agua con la máscara. Cada vez que abras la práctica recibirás otra copia del paisaje inicial.

En **Sketch → Obras** crea un lienzo o abre una copia. En una sala, el anfitrión puede compartir una copia guardada. En **Lienzo → Capas**, la primera fila de la lista corresponde a la capa superior. Las obras anteriores comienzan con una única **Capa 1**. El tejido del lienzo sigue debajo de la composición.

1. Pinta el fondo y pulsa **+** para añadir una capa encima de la seleccionada. Pulsa el nombre para seleccionar una capa. El ojo cambia su visibilidad y el candado protege los trazos. Puedes cambiar el nombre, duplicar, subir, bajar o eliminar una capa. Los ajustes y las pinceladas se pueden deshacer y rehacer en el orden de edición del lienzo.
2. Para un retrato, separa **Boceto**, **Color**, **Sombras** y **Luces**. Baja la opacidad del boceto, usa **Multiplicar** para las sombras y **Trama** para las luces. La opacidad de capa afecta al conjunto de las pinceladas. El pigmento húmedo se mezcla con el color de su propia capa.
3. Para suavizar el borde de una sombra, selecciona su capa, pulsa **Ocultar** y frota con una punta suave. Usa **Recuperar** para devolver parte del color. Regula tamaño, dureza e intensidad. **Pintar** vuelve al pincel. La máscara afecta también a trazos posteriores de esa capa.
4. **Aplicar máscara** permite comparar la pintura con la máscara activa o en pausa. **Invertir** intercambia las zonas visibles y ocultas. **Restablecer máscara** retira la máscara y deja intacto el color. El borrador normal actúa sobre los trazos de la capa seleccionada.
5. En realidad virtual abre **Sketch → Capas**. Cambia de capa con **Anterior** y **Siguiente**. Toca el modo de fusión para pasar al siguiente y usa **− 10 %** y **+ 10 %** para ajustar la opacidad. El botón central la devuelve al 100 %. Selecciona la operación de máscara y pulsa **Usar** para pintar.

**Obras → Guardar copia** conserva las capas, los trazos y las máscaras en este navegador. **Descargar** genera un PNG con la composición visible. Usa **Descargar editable** para conservar los trazos y las capas.

#### Pintar en grupo

1. En Studio abre **Sala grupal**, crea una sesión y comparte su invitación. Para trabajar en la misma obra cada artista entra como participante. Los observadores ven los cambios. La sala necesita el cliente y el servidor de Studio actualizados.
2. En **Taller → Sketch → Obras**, crea un lienzo. Otra opción para el anfitrión es **Compartir paisaje**, **Compartir copia en la sala** o **Importar y compartir**. Se crea otro cuadro. Una escultura solo se puede importar en su malla original si aún no tiene trabajo compartido. Guarda una copia antes de finalizar la sala.
3. Los participantes pueden elegir el mismo lienzo en **Obra en esta sala**, añadir capas y pintar a la vez. Cada uno conserva su herramienta y su selección. El autor del lienzo y el anfitrión gestionan el orden, la visibilidad, los bloqueos y las máscaras. Solo el anfitrión puede limpiar una obra de varios autores. Si otra persona ha cambiado las capas, revisa su estado antes de repetir la operación.
4. Para trabajar en una figura elige **Lápiz 3D → Superficie**. Hay ocho capas de color por malla. La capa 8 se pinta encima de las demás. El borrador se aplica a la capa elegida. **Aislar** y las guías son ayudas personales. El relieve es común a toda la figura. Los golpes de modelado y las figuras geométricas se confirman al soltar.
5. Deshacer y rehacer actúan en la obra elegida y por cuenta. El borrador de un participante afecta a su propia pintura. El anfitrión puede borrar pintura de todos. Un gesto continuo se deshace en una operación aunque llegue en varios envíos. El historial de sala es temporal y limitado. El servidor guarda la obra confirmada hasta que finalice la sala.
6. En el menú de muñeca abre **Guías y punta** para elegir la punta, el encaje de rostro, las proporciones, las sombras, la perspectiva, los tercios o la cuadrícula. **Espejo** duplica pintura real. La referencia cargada mediante **Usar en RV** queda en tu dispositivo. En superficies, **Capa 3D** permite cambiar de capa sin soltar el útil.

**Descargar editable** genera un archivo `.sketch.json` con los trazos y su soporte, sin las cuentas, el historial de deshacer ni la foto de referencia. Para esculturas conserva el modelo del proyecto. El archivo editable contiene los cambios que se aplican sobre esa malla. Para llevar el resultado a otra aplicación usa GLB.

Para repetir la prueba en Windows tras compilar, ejecuta en PowerShell

```powershell
$env:SMARTTWIN_QA_ART_ONLY='1'
node tooling/qa/workshop.cjs
```

El ensayo crea dos perfiles aislados, compara el color de los píxeles, verifica un trazo antes de levantar el pincel y comprueba el historial y la copia compartida. Las pruebas de la API también usan un observador.

### Práctica de retrato y paisaje

1. Crea un lienzo vertical en **Sketch → Obras**. En la pestaña **Lienzo**, pulsa **Guías** para ampliar el papel. En el selector superior comienza con **1 · Proporción**. Marca el eje, la mandíbula y la altura de los ojos.
2. Cambia a **2 · Rostro** y activa **Espejo**. Dibuja una ceja y observa cómo se repite en el otro lado. El espejo actúa sobre trazos nuevos y pasadas del borrador. Desactívalo antes de diferenciar la expresión o la iluminación de cada lado.
3. Abre **Referencia** para superponer una foto local PNG, JPEG o WebP. Combina la escala y el desplazamiento con la guía, ajusta la opacidad o activa **Blanco y negro** para estudiar los valores. Al cerrar la vista se retira la foto. La referencia y las guías quedan fuera de las copias, la sala y el PNG.
4. En **3 · Sombras** ensaya una luz lateral. Elige un color antes de aplicar **Técnica → Sombra suave**. Usa **Sfumato · difuminar** sobre los bordes pintados para mezclar tonos cercanos. Regula la intensidad con Opacidad. Cambia de pincel o vuelve a **Mezcla → Normal** para depositar color. Puedes aplicar veladuras y añadir luces con el pincel de detalle.
5. Para un paisaje prueba **Perspectiva** y dirige los bordes de caminos y edificios al punto de fuga. Usa **Tercios** para componer el horizonte y **Cuadrícula** para comparar proporciones.

### Lienzos y esculturas

En **Taller → Lienzos y esculturas** o **Sketch → Obras**, selecciona un tamaño en centímetros y pulsa **Crear lienzo**. Los formatos son 30 × 40, 50 × 50, 80 × 60, 60 × 80 y 120 × 60. En el taller individual solo se carga la textura del lienzo activo. Para volver a otro, selecciónalo en **Obra en esta sala** y pulsa **Editar**. La vista ampliada conserva la proporción del cuadro.

Para retocar una figura elige **Lápiz 3D → Superficie**. En RV abre **Obras** en el menú de Sketch. Acerca la punta del pincel al relieve y levántala para terminar. La anchura del óleo, el pincel y el lápiz responde a una estimación del contacto de la punta. Para el aerosol usa el gatillo o el gesto de selección. El modo **En el aire** conserva los trazos espaciales por separado.

#### Esculpir en el taller

Acércate al Ángel y abre **Taller → Sketch → Lápiz 3D → Esculpir**. Cada pasada mueve los vértices de una copia de trabajo. La pintura y los borrados siguen la superficie. Para probarlo, pinta una franja sobre un ala, elige **Moldear** y arrastra esa zona.

| Herramienta | Uso |
| --- | --- |
| Volumen | Añade relieve. Repite la pasada para aumentarlo. |
| Tallar | Hunde la zona que tocas. |
| Suavizar | Integra el relieve con los vértices vecinos. |
| Moldear | Sujeta y tira del contorno. El movimiento sigue la superficie conectada. |
| Restituir | Recupera progresivamente la forma de origen en la zona que tocas. Conserva la pintura. |
| Refinar | Toca una vez y levanta la punta. Subdivide la zona sin cambiar su forma. Reduce el diámetro y usa Volumen o Tallar para añadir detalles. |

Usa **1 / 2** para reducir o ampliar el diámetro y **3 / 4** para bajar o subir la fuerza. **5** restablece 100 mm y 35 %. Ajusta antes de iniciar la pasada. **Ctrl + Z** deshace y **Ctrl + Y** rehace. En pantallas pequeñas minimiza Sketch para disponer de más espacio. En RV elige la herramienta en la muñeca, pulsa **Usar**, toca con la punta y sepárala para terminar.

Activa **Arcilla** para revisar los volúmenes con luz lateral. Mantén pulsado **Ver original** para comparar la geometría y el color. Vuelve a **Pintar** para retocar. En **Obras**, **Guardar copia** conserva la versión editable en este navegador. **Descargar** exporta la forma actual y el material a GLB, incluso si estás inspeccionando la vista de arcilla.

Trabaja sobre una malla estática. **Refinar** divide las caras de la zona conectada y ajusta los bordes vecinos. Interpola las coordenadas de textura por separado a cada lado de las costuras. **Restituir** recupera la forma y **Deshacer** permite revertir una subdivisión. Para abrir la copia editable necesitas la misma malla de origen.

El refinado admite mallas completas sin grupos o con un solo grupo completo. Cada toque divide hasta 12.000 aristas de más de 0,8 mm y la copia resultante admite hasta 160.000 caras y 240.000 vértices. Si alcanzas el límite de una pasada, reduce el diámetro. Puedes seguir modelando la malla existente. Los movimientos que podrían invertir caras se reducen automáticamente. Revisa los pliegues finos desde varios ángulos porque aún pueden cruzarse superficies cercanas.

#### Acabados y retoques del Ángel

En **Taller → Sketch → Lápiz 3D → Superficie**, elige el pincel y prueba un material. **Oro** simula un dorado pulido, **Bronce** añade pátina en las zonas oscuras, **Esmalte** da un brillo cerámico y **Piedra** incluye poros y vetas. **Libre** conserva el color actual y recupera el acabado de tinte. Cada ajuste afecta a las próximas pinceladas.

Para suavizar una mancha sin perder el modelado de la figura, prueba este flujo.

1. Elige **Retoque**, pulsa **Tomar tono** y toca una zona sana cercana. Se muestrea el color de la textura original, incluso bajo una pincelada. El contacto de muestreo no deja pintura.
2. Abre **Material**. Baja **Textura original** para cubrir el defecto y usa poca opacidad para corregirlo en varias pasadas. La geometría conserva su forma. Para quitar tu pintura por zonas, elige **Borrar → Frotar**.
3. Ajusta **Rugosidad** para difundir los reflejos, **Metalizado** para teñirlos, **Relieve** para marcar la textura y **Desgaste** para dejar ver la base o intensificar la pátina del bronce. Cambiar **Acabado** vuelve a **Libre**. Mantén pulsado **Ver original** para comparar y suelta para continuar.
4. En **Obras** selecciona la escultura y pulsa **Guardar copia** para volver a editarla en ese navegador. **Descargar** crea un GLB de la malla seleccionada con color y acabado. Si aplicaste relieve se incorpora un mapa de normales, incluso en modelos que solo tenían color. Las normales cambian la respuesta a la luz, sin añadir vértices. Para apreciar el brillo del metal usa iluminación ambiental en el visor de destino.

En RV abre **Sketch → Lápiz 3D → Material**. Ajusta cada valor con **−** o **+** en pasos de cinco puntos y pulsa el valor central para recuperar el ajuste del material. **Tomar tono** cierra el menú. Toca la zona de referencia y separa la punta antes de pintar.

El GLB requiere una malla estática con un material y coordenadas UV. Las caras que compartan el mismo espacio UV compartirán pintura al exportar. La resolución de las texturas depende de la fuente y del dispositivo, hasta 4096 píxeles por lado. El archivo conserva el resultado visible de la pintura. El historial de pinceladas pertenece a la copia editable.

#### Control de la pincelada

Elige **Libre** en la pizarra o el lienzo. Para pintar una escultura usa **Lápiz 3D → Superficie**. El grosor indica el ancho máximo de la herramienta.

- **Teclado.** Pulsa **1** para afinar y **2** para ensanchar. **3** inclina la herramienta y **4** la endereza entre 0°, 30°, 45°, 60° y 75°. **5** recupera el tamaño inicial y la posición vertical. También sirve **0**. Puedes usar los números superiores o el teclado numérico, incluso con Sketch minimizado. Mantén una tecla para repetir el ajuste mientras arrastras. El indicador junto a la punta muestra el ancho de contacto y el ángulo. Los cambios se guardan por punto en los trazos libres. Las formas tienen un único grosor.
- **Punta.** Natural responde al gesto, Afinada acentúa la entrada y la salida y Uniforme mantiene el ancho. El aerosol regula su abanico. En el lienzo y sobre esculturas las herramientas de contacto bajan hasta 0,2 mm y el aerosol hasta 1 mm. El detalle visible depende de la resolución de la textura, del zoom y de la escala del objeto.
- **Escultura.** Elige un acabado base y regula **Rugosidad** y **Metalizado** para la próxima pincelada. Elige otro acabado para recuperar sus valores predeterminados. Los dos parámetros quedan en las copias editables y se aplican al generar el material del GLB.
- **Ratón y dedo.** Un movimiento lento ensancha el trazo y uno rápido lo afina cuando el dispositivo no mide presión. El pincel y el óleo afinan la salida al levantar. Con el botón izquierdo pulsado gira la rueda hacia arriba para presionar más o hacia abajo para aligerar. Al soltar se restablece la respuesta automática.
- **Lápiz digital.** Si el dispositivo comunica presión e inclinación, aumenta la presión para abrir las cerdas y tumba el lápiz para afinar la huella.
- **RV.** La compresión y el ángulo de la punta regulan el ancho por contacto. A distancia se usa el gatillo analógico cuando el mando lo proporciona.
- **Aerosol.** Ajusta **Abanico** hasta 240 mm. Una pasada rápida deja una veladura y las pasadas lentas o mantener la boquilla quieta acumulan color. Con el botón pulsado, la rueda regula la apertura. En RV acerca la boquilla para concentrar el chorro y aléjala para cubrir más superficie. El gatillo regula el caudal si es analógico.

- **Guardar copia** crea una versión editable en este navegador para la sala y el proyecto actuales. Abre las versiones en modo individual desde **Mis copias**. Al recuperar una escultura se guarda primero la pintura que tenga en ese momento.
- **Guardar y volver al original** guarda el modelado y la pintura de la superficie seleccionada antes de restaurar la figura. El archivo original permanece intacto.
- **Descargar PNG** genera una imagen plana de 2048, 4096 u 8192 píxeles por el lado largo. Usa 4096 como punto de partida. La opción de 8192 requiere memoria adicional. **Descargar escultura** genera un GLB de la malla elegida con el color y la pintura integrados. Utiliza una malla estática con un material y coordenadas UV sin solapamientos. La resolución depende de la textura y del dispositivo, hasta 4096 por lado. El GLB no incluye los objetos vecinos, los trazos en el aire ni el historial de edición.
- Los trazos ya no consumen plazas de objetos. Los borradores grandes pasan a IndexedDB. Siguen aplicando el espacio del dispositivo, la memoria gráfica y, en salas compartidas, las cuotas del servidor. Descarga las obras antes de borrar los datos del sitio.

### Dibujar en ordenador y móvil

Al mover el ratón o tocar la pizarra, el útil de Sketch seleccionado sustituye
a la mirilla. La punta coincide con el lugar donde se registra el trazo. Al
acercarse al borde, el mango cambia de lado. También funciona al ampliar la
pizarra. El modo **Desplazar papel** oculta el útil mientras desplazas la hoja.

### Usar la mano en realidad virtual

En **Sketch → Mano**, elige **Izquierda**, **Derecha** o **Automática**. Pulsa **Listo**. Puedes manejar el menú con la otra mano. Si la mano elegida pierde el seguimiento, el trazo en curso se cancela. Vuelve a mostrar los dedos o elige **Automática** para cambiar de mano.

| Modo | Cómo usarlo |
| --- | --- |
| Mixto | Toca de cerca o apunta y pulsa desde lejos. Es el ajuste inicial. |
| Solo punta | Toca el lienzo, la pizarra o la escultura. Levanta la punta entre trazos. Resulta útil para ojos, contornos y retoques. |
| Solo rayo | Apunta y usa el gatillo o la pinza. Puedes acercar la mano sin pintar por contacto. |

El aerosol funciona a distancia. El dibujo en el aire sigue la punta libre. En una superficie, el anillo indica el diámetro nominal sobre el plano de contacto. La huella final varía con la técnica, la presión simulada y la inclinación.

Con mandos, el guante coloca pulgar, índice y medio alrededor del mango según su grosor. Con seguimiento de manos, el visor aporta las articulaciones. Sujeta el útil con la pinza del pulgar y el índice y apoya el dedo medio para orientar el canto. **Estabilizar la pinza** filtra las pequeñas oscilaciones. Abre los dedos para levantar el pincel. La presión se estima a partir del contacto y del gatillo cuando está disponible.

En el taller individual, abre **Obras → Guardar copia**. Para recuperarla en la misma sala usa **Obras → Mis copias** y selecciona el nombre y la fecha. Las copias se guardan en el navegador del dispositivo. Una copia local del PC no aparece automáticamente en otro visor.

Acerca el pulgar y el índice al mango de la bandeja. Haz pinza o aprieta el
agarre del mando. También puedes apuntar al útil y seleccionarlo. La herramienta
permanece en esa mano para que puedas relajar la pinza. **Soltar** la devuelve
a la bandeja. El mando usa una postura de dedos según el mango y la mano
rastreada conserva las articulaciones que proporciona el visor.

- En **Lápiz 3D → En el aire** mantén el gatillo o la pinza mientras mueves la punta.
  Si se pierde el seguimiento, se cancela el tramo en curso.
- Abre **Sketch** en la bandeja o usa el acceso que aparece junto a la otra
  muñeca o frente a ti. En la Bodega también figura **Sketch y metro** en el menú
  del recorrido. En el espacio de trabajo, elige **Taller → Sketch y cotas**.
  Elige la mano, el útil, el color, la forma, la línea, el grosor y la opacidad.
  Pulsa **Usar** para volver a la escena.

## Metro y cotas

En las dos demos, **Menú → Mesa de medición** te lleva junto a la pizarra.
Mirando de frente, la mesa queda a la izquierda en la Sala y a la derecha en
la Bodega. En RV, acerca la mano al metro amarillo y haz pinza o usa el agarre
del mando. En móvil y ordenador, toca el metro o pulsa **Tomar metro**.

1. En **Distancia**, toca la marca 0 de la regla. Desliza sobre **Ajuste fino**
   para mover la punta amarilla sin taparla con el dedo. Pulsa **Fijar A**.
2. Apunta a los 50 cm y pulsa **Fijar B**. Repite a los 100 cm con **Fijar C**.
   El panel muestra dos tramos de 50 cm y un total de 1 m.
3. Abre **Opciones**, elige **Objeto**, toca el bloque verde y pulsa **Medir
   objeto**. Sus dimensiones son 30 × 15 × 20 cm. El cubo naranja mide 16 cm
   de lado. Usa **Deshacer** para quitar la última cota.
4. Para devolver el metro, selecciona la base vacía, **Devolver** o **Soltar** en RV.

También puedes abrir **Menú → Metro y cotas** o la pestaña **Metro** de la
paleta de RV. En pantallas pequeñas, **Opciones** despliega los modos, las
unidades, el imán, el eje, **Nueva** y **Deshacer**.

**Colocar y confirmar**

- En pantalla, toca, haz clic o arrastra para previsualizar un solo punto.
  Puedes volver a apuntar cuantas veces necesites. **Ajuste fino** mueve la
  punta una quinta parte del desplazamiento del dedo o del ratón. **Cancelar**
  descarta la posición provisional y conserva las medidas confirmadas.
- Con teclado, usa las flechas para ajustar un píxel, **Mayús + flecha**
  para un cuarto de píxel, **Intro** para confirmar y **Esc** para cancelar.
- En RV, elige **Rayo** para superficies o **Punta en el aire** para el gancho.
  Haz pinza o pulsa el gatillo y suelta para previsualizar. Vuelve a pulsar
  en la misma posición para confirmar o usa los botones de la paleta **Metro**.
  Al apuntar a otro sitio cambias la vista previa.

**Recorridos y cotas**

- Cada punto confirmado continúa desde el anterior, hasta 64 por recorrido.
  Para corregir uno, arrastra su círculo, revisa la lectura y pulsa **Mover**.
  Se recalculan los tramos contiguos y el total. En una sala compartida
  cada participante puede ajustar sus propias medidas.
- Selecciona un extremo de la medida activa y pulsa **Seguir desde** para
  continuar por ese lado. Con un punto intermedio inicias otra medida desde él.
  Con el **Imán** y el eje **Libre**, toca la línea y pulsa **Dividir** para
  insertar un punto. Puedes seguir midiendo desde ahí.
- **Nueva** permite medir entre puntos existentes sin modificar el recorrido
  anterior. **Deshacer** descarta primero la vista previa, si la hay, o
  revierte el último ajuste o tramo.
- El **Imán** atrae el gancho a los vértices y a las marcas de centímetro
  de la regla. Desactívalo para marcar posiciones libres en la superficie.
  **X**, **Y** y **Z** proyectan la distancia sobre el eje seleccionado.
- **Objeto** o **Cotas de objeto**. Selecciona la geometría de la escena.
  **Conjunto** mide los extremos del objeto identificado y **Solo pieza** los
  de la malla seleccionada. Las cotas siguen los ejes locales del modelo al
  medirlo, incluso si está girado. Una superficie plana muestra dos dimensiones.
- **Área**. Confirma cada vértice en orden y pulsa **Cerrar área**. Se muestran el área y el perímetro. Se rechazan polígonos
  degenerados, cruzados o desviados más de un centímetro de su plano.
- Cambia entre m, cm y mm antes de medir.

Las medidas se conservan con la copia local del recorrido o con los datos de
la sala compartida. Son referencias de la posición y el tamaño en el momento
de medir. Si mueves o modificas el objeto, vuelve a tomar sus cotas.
La fidelidad depende de la escala y geometría del modelo y, al marcar puntos,
de la resolución del puntero y el seguimiento del dispositivo. Mostrar mm
como unidad no garantiza una precisión física de un milímetro.

## Visitas interiores y panoramas 360°

En la **Sala principal → Menú → Navegación** hay dos ejemplos.

- **Visita interior** recorre cinco puntos de la planta baja en tiempo real.
  Cada flecha se proyecta en la posición del suelo a la que te llevará.
- **Recorrido 360°** enlaza las seis fotografías turísticas de la colección.
  Son lugares diferentes. La flecha indica el destino de cada visita.

Arrastra para mirar y usa la rueda o dos dedos para ampliar. La brújula
recupera el encuadre inicial. Pulsa una flecha en la imagen para ir al lugar
indicado y la flecha superior izquierda para deshacer ese desplazamiento.
El nombre de la parada abre **Paradas** y **En esta vista**. Esta segunda
pestaña permite descubrir puntos que quedan detrás del visitante. Las
flechas de la barra inferior y las teclas de dirección recorren las fotos
por orden. La última vuelve a la primera. La × sale de la visita.

### Preparar una visita de un edificio

1. Toma fotos esféricas a la misma altura y coloca la cámara a ambos lados
   de las puertas y en los cruces. Evita saltos grandes entre fotos.
2. En el editor, ve a **Escenario → Configurar entorno y funciones…**.
   Activa **Recorrido 360°** en ese nivel. El administrador puede permitirlo,
   dejarlo opcional o bloquearlo globalmente.
3. Importa de 2 a 48 fotos equirectangulares 2:1 en JPG, PNG o WebP, por
   ejemplo de 4096 × 2048. También puedes reutilizar imágenes importadas.
   Pon nombre a las paradas. **Subir** y **Bajar** cambian la lista sin
   alterar los destinos.
4. Elige la foto del pasillo y abre **Editar puntos y vistas 360°**.
   Escribe la planta o zona, gira la foto y pulsa **Fijar vista inicial**.
   Pulsa sobre la puerta de la cocina. En **Destino**, elige Cocina.
   En **Elegir vista de llegada**, gira la foto de la cocina y pulsa **Usar
   esta llegada** o pulsa directamente donde quieres centrar la vista.
   Este encuadre pertenece al enlace que acabas de crear.
5. **Crear punto de regreso** abre la foto de la cocina con un enlace al
   pasillo. Se coloca inicialmente a espaldas del visitante. Muévelo a la
   puerta real y ajusta su llegada si es necesario. Cambia de foto en el
   selector superior y usa **+ Nuevo** para agregar más salidas.
6. Para mover un punto existente, selecciónalo por su número o en **Punto
   activo** y pulsa la nueva posición. Puedes afinar dirección, altura y
   rotación de la flecha en grados. Cada foto admite hasta 32 puntos.
7. Pulsa **Guardar puntos → Aplicar entorno → Guardar → Probar**. Cerrar
   la ventana con **Cancelar** descarta las ediciones de los puntos. Los
   archivos importados siguen en la biblioteca.
8. Desactivar la función conserva el recorrido. **Eliminar punto** borra
   únicamente el punto seleccionado. **Quitar** una parada retira también
   los enlaces que iban a ella y conserva los archivos originales.

### Información y audioguías

El tipo **Etiqueta** deja el nombre a la vista. **Ficha informativa** combina
texto, foto, dirección HTTPS, grabación y vídeo. También hay puntos de
**Fotografía**, **Sitio web**, **Vídeo** y **Audioguía**. Carga los archivos
en el punto o elígelos de la biblioteca. Se admiten MP4 y WebM para vídeo,
y MP3, WAV, OGG, AAC, M4A y FLAC para audio, según el códec del dispositivo.
La primera audioguía de cada foto tiene un acceso directo. Si escribes un
guion sin grabación, se puede leer con la voz disponible en el navegador.
Al cerrar la ficha o cambiar de parada se detiene la reproducción.

Las páginas externas se abren a petición del visitante. Si el sitio impide
la vista incrustada, usa el enlace para abrirlo en otra pestaña. En RV el
enlace **Navegador ↗** necesita un mando o una mano y depende del navegador
del visor. Cada visitante elige su vista. Las fotografías esféricas carecen
de escala y profundidad medible. Los enlaces se colocan manualmente.

### Configurar el sonido y el visor de cada parada

En **Editar puntos y vistas 360°**, elige una foto y abre **Ambiente y RV**.

- **Fondo de esta parada** conserva la mezcla del nivel por defecto.
  Puedes elegir silencio, una grabación incluida, un ambiente de la
  biblioteca industrial o un audio propio. Una pista de fondo importada
  admite hasta 24 MiB, 3 minutos y 64 MiB una vez decodificada.
- Ajusta volumen, velocidad y repetición. **Escuchar** permite comprobar
  el clip durante 12 segundos. Para situar una fuente de sonido, toca un
  punto de la imagen o encuádralo y pulsa **Situar sonido al centro**.
  El icono musical marca la dirección. **Quitar origen** recupera el
  fondo uniforme. El efecto espacial se aprecia mejor con auriculares.
- La distancia del panel admite de 45 a 150 cm. Prueba 50 cm para tocar
  con el índice y 100 cm para apuntar. Ajusta el tamaño de los puntos
  entre 75 y 150 % y muestra sus nombres siempre, al señalarlos o nunca.
- Puedes conservar el rumbo al entrar. Si el acceso define una vista
  de llegada, se respeta su dirección horizontal. La inclinación depende
  de la cabeza. La selección con la mirada está desactivada por defecto.
- Pulsa **Guardar puntos**, **Aplicar entorno** y guarda el proyecto.
  Desactivar el sonido ambiental del nivel o desde administración
  silencia sus fondos, incluidas las excepciones de las fotos.

### Recorrer con el visor

Desde la Sala principal abre **Menú RV** con X/A o con el acceso de mano.
Elige **Visita interior** o **Panoramas 360°**. Mira un poco hacia abajo
para encontrar la barra. Al pulsar el nombre de la parada se abre el panel.

- **Paradas** enlaza todas las vistas. **Puntos** permite abrir incluso
  fichas que están detrás de ti. **Regresar** vuelve a la vista anterior.
  Gira con el stick derecho. Para caminar libremente, sal de la visita.
- Usa el gatillo, haz pinza o toca los controles con la punta del índice.
  Retira la mano entre pulsaciones. Con la mirada activa, centra el aro
  del visor en el control hasta que se llene y mira fuera del botón para
  volver a seleccionar. No requiere seguimiento ocular. La mirada por sí
  sola no abre páginas externas ni cierra la visita.
- **Audio** controla el fondo y la audioguía de la parada. En las fichas
  puedes leer por páginas, ampliar una foto y avanzar o retroceder diez
  segundos. La música baja durante la narración y al reproducir medios.
  Si el navegador requiere interacción, activa el sonido desde el panel.
- Los ajustes de **RV** del visitante duran hasta que sale de la visita.
  El menú principal permite recuperar el panel si queda fuera de alcance.

Para combinar estas paradas con una captura de dron o escáner, consulta la [guía de fotogrametría y recorridos 3D](photogrammetry.md).

### Ubicar las fotos en el mapa

1. En el editor, entra en **Entorno → Recorrido 360°**, selecciona una
   parada y pulsa **Ubicar en mapa y GPS**. Introduce latitud y longitud
   decimales WGS84, pulsa el mapa o elige **Usar mi GPS** desde el lugar
   de la toma. Usa **Centrar** para revisar el punto a mayor escala.
2. Si conoces el rumbo del centro de la foto a 0°, escribe el ángulo en
   grados desde el norte, en sentido horario. El mapa dibujará un sector
   con la dirección de la vista. Deja el campo vacío si no lo conoces.
3. **Guardar ubicación** añade estas coordenadas a los datos visibles del
   proyecto. Para retirarlas usa **Quitar ubicación**. Confirma con
   **Aplicar entorno** y guarda el proyecto. Cambiar el orden de las fotos
   conserva sus coordenadas.

Durante la visita, pulsa el minimapa o **Mapa** en el panel RV. Elige
**Parada** para centrar la foto actual o **Ruta** para encuadrar las
ubicaciones disponibles. Un número indica una parada, un grupo con ×
se amplía al seleccionarlo. También puedes elegir por nombre en la lista.
Arrastra y usa la rueda, dos dedos o los botones de zoom. El plano de la
Sala principal usa metros del modelo. Los recorridos sin ubicaciones
muestran un esquema. Las distancias al GPS solo se calculan para fotos
georreferenciadas, en línea recta sobre la superficie terrestre.

**Activar GPS** requiere [permiso de ubicación y HTTPS o localhost](https://developer.mozilla.org/en-US/docs/Web/API/Geolocation/watchPosition).
El círculo alrededor del punto azul representa la precisión estimada.
Con una señal débil o en interiores puede abarcar varios edificios.
**Mi ubicación** centra el dispositivo. **Más cercana** propone una foto
y espera tu confirmación para saltar a ella. **Detener GPS** o salir
de la visita descarta la lectura. La sala no recibe tu GPS.

La base de [Natural Earth, tierra 1:110 millones](https://www.naturalearthdata.com/downloads/110m-physical-vectors/110m-land/)
está integrada en el visor. **Calles** solicita las imágenes de la zona
visible a [OpenStreetMap](https://www.openstreetmap.org/copyright), incluso
al centrar tu GPS mientras la capa esté activa. Requiere conexión. Si se
adapta a un despliegue de alta demanda, revisa la [política de uso de la
cartografía](https://operations.osmfoundation.org/policies/tiles/).

Las coordenadas de la galería son referencias del lugar, con fuentes en
[Tiger & Turtle](https://commons.wikimedia.org/wiki/File%3ATiger_And_Turtle_Panorama.jpg),
[Lago Byllesby](https://commons.wikimedia.org/wiki/File%3ALake_Byllesby_Regional_Park_-_360%C2%B0_Equirectangular_Street_View_Photo_%2827332591527%29.jpg),
[Halde Zollern](https://commons.wikimedia.org/wiki/Category%3AHalde_Zollern_2/4?uselang=de),
[Zapporthorn](https://commons.wikimedia.org/wiki/File%3AZapporthorn_Spherical_Panorama.jpg),
[Paulinzella](https://commons.wikimedia.org/wiki/File%3AKloster_Paulinzella%2C_Th%C3%BCringen%2C_360x180%2C_170316%2C_ako_%281%29.jpg).
La primera panorámica estéreo carece de una referencia verificada.

### Visitar en grupo

- En Studio abre una sala grupal e invita a los participantes al mismo
  nivel y revisión. Abre **Recorrido 360°** en cada dispositivo. La ruta
  configurada en el nivel tiene prioridad. La galería de la Sala principal
  también está disponible cuando conserva sus seis portales habilitados.
- En **Mapa**, el anfitrión pulsa **Guiar al grupo**. Cada invitado puede
  **Seguir al guía** o explorar libremente. Elegir otra parada manualmente
  interrumpe el seguimiento. El distintivo de cada parada cuenta a los
  demás participantes que la están viendo.
- Al abrir una ficha, el guía permite consultarla desde el mapa. Cada
  persona controla la orientación de su vista, los audios y los enlaces
  externos. La presencia replica la ruta, la parada, la ficha y el estado
  de guía por la misma conexión de la sala. Los permisos de voz y chat
  siguen las opciones de Studio.
- La demostración estática en GitHub Pages funciona de manera individual.
  La visita compartida requiere el servidor de Studio con salas activas.

## Construcción modular

La paleta incluye bloque, pared, suelo, columna y viga. Define ancho, alto y fondo
en metros y coloca la pieza. Selecciona **Mover / rotar**, apunta, mantén el gatillo
o pinza, mueve el mando y suelta. Con rejilla se ajusta la posición a 10 o 25 cm y
el giro a 15°; sin rejilla conserva la orientación completa del mando.
También hay edición numérica, duplicado y desplazamientos por eje desde el reloj.
Las piezas son elementos de diseño visual, sin añadir física a la maquinaria.

Cada movimiento reserva el elemento durante seis segundos, renovados al moverlo.
La pose visual se replica por WebRTC hasta 15 Hz mientras está sujeto y se interpola
en los demás clientes; HTTP guarda y confirma la pose hasta cada 160 ms y al soltar.
Otra persona no puede moverlo simultáneamente. Si se pierde seguimiento o se
cancela la herramienta, se retira el gesto. La reserva se libera al soltar, salir,
perder la presencia o caducar. Los observadores consultan los elementos sin editar.

## Navegador, YouTube y videos

El monitor de la Bodega incluye el [tutorial de montacargas de VIRPROT](https://www.youtube.com/watch?v=SsH_qA09K_I).
La Sala principal conserva su video de prueba. Cada monitor se configura por separado.
Para cambiarlo, selecciona el monitor en el editor y elige **Tipo de pantalla → Video**.
Pega el enlace HTTPS en **Enlace del video** y guarda el proyecto. Puedes usar
YouTube o un archivo MP4, WebM u OGV. Para quitar el video, borra el enlace y
vuelve a guardar. El monitor vacío muestra la bienvenida. La configuración de
cada proyecto se conserva al abrirlo. La demo pública usa la copia publicada.

En la Sala principal, abre **Taller → Monitor web**. En la Bodega, elige
**Monitor web** en el menú. Usa los controles del reproductor para iniciar el
video y verlo en pantalla completa. Ambas demos tienen el buscador desactivado.

El **altavoz de la barra superior** silencia o reactiva las pistas ambientales
sin cambiar el volumen de los equipos, las voces o el video. El icono aparece cuando hay pistas habilitadas.
El silencio dura hasta que lo desactives o cambies de escenario. Al entrar en
otra sala se aplican sus propias pistas y niveles, incluso al volver a una sala anterior.
En **Menú → Sonido del escenario** puedes ajustar el volumen general del escenario.
Si el navegador lo requiere, toca o haz clic al entrar para activar
el audio. Al cambiar de sala termina el fondo anterior. El Ángel recupera la
pieza de Chopin. Las demás salas usan bosque, aves o viento y la Bodega usa
un ambiente industrial. Los ajustes de audio guardados en el editor tienen
prioridad sobre estos valores.

**Guardar** permite crear y abrir copias en el navegador actual. En ambas demos
se conservan la visita, la pizarra con sus notas, los trazos 3D y la posición de
los paneles. La Sala principal también guarda la pintura del muro.
Cada escenario tiene su propia lista. **Dron** alterna
entre vuelo y caminata. Usa Q y E o los botones táctiles Subir y Bajar.

Pega una dirección HTTPS o un enlace de YouTube para añadir una pantalla. La URL
se comparte y guarda; cada usuario decide cuándo abrir el contenido. YouTube
utiliza su [reproductor integrado oficial](https://developers.google.com/youtube/player_parameters)
con dominio de privacidad mejorada. La ventana integrada dispone de apertura en
otra pestaña. Los sitios que prohíben marcos o requieren otro contexto deben
abrirse así. La aplicación no convierte páginas HTML externas en texturas WebGL.

En RV, los sitios y YouTube se ven abriendo la página en un PC y compartiendo
esa pestaña mediante **Compartir pantalla**; la imagen aparece en el monitor y
en el reloj. La presentación actual transmite imagen, sin audio del sistema.
Los videos MP4/WebM directos que permitan reproducción y CORS sí se reproducen
con imagen y sonido en su pantalla 3D, tras una acción del usuario. En escritorio
usa **Reproducir video en 3D**; en RV selecciona la pantalla y pulsa **Abrir web /
reproducir video**. El inicio, pausa y sonido del contenido externo son locales,
no se fuerza la reproducción en los demás dispositivos.

Se usa una ventana aislada por `sandbox`, sin navegación de la página principal
ni acceso solicitado a cámara o micrófono. Solo se admiten HTTPS, sin usuario ni contraseña
incrustados en la URL; no se guarda HTML arbitrario ni se ejecuta código de un objeto.
La limitación entre contenido DOM y escenas inmersivas sigue el modelo de
[WebXR](https://www.w3.org/TR/webxr/) y sus
[DOM overlays](https://www.w3.org/TR/webxr-dom-overlays-1/).

## Estado y límites

Fuera de una sala, el estado es personal por cuenta, proyecto y escenario, guardado
en el navegador. Dentro de una sala se guarda en SQLite y se recupera al entrar
o recargar. La API comprueba miembro, rol, autor y reserva. Las revisiones evitan
sobrescribir movimientos recientes y las respuestas de una sala anterior se ignoran.

La sala admite hasta 160 objetos interactivos y 1,5 MB de datos de taller dentro
de la cuota del creador. Los trazos consumen espacio pero quedan fuera del recuento
de objetos. Se permiten hasta 12 pizarras o lienzos, 64 capas por lienzo compartido,
12 pantallas web y 40 medidas. Cada cliente reproduce hasta dos vídeos directos.
La API mantiene una espera de hasta 900 ms que termina al confirmar cambios.
En un trazo libre en movimiento el cliente envía muestras aproximadamente cada
145 ms si tiene suficientes puntos. El servidor puede responder con los últimos
64 envíos consecutivos de pintura. Al faltar una revisión, cambiar las capas,
deshacer o reiniciar el servidor, reconstruye la vista desde la obra guardada.
La latencia real también depende de la red y del tiempo de renderizado.

Las comprobaciones automatizadas incluyen unidades geométricas, permisos y reservas,
rayos sobre la pizarra real, giro y movimiento, cancelación por seguimiento, limpieza
de recursos y reloj con uno o dos dispositivos. La prueba de navegador utiliza
Chrome y Edge con datos temporales y video local incluido. El reloj se comprueba
con poses controladas: hace falta confirmar comodidad, tacto, lectura y rendimiento
en un visor físico. El informe se guarda en `data/qa-studio/workshop/report.json`.

La auditoría previa tiene SHA-256 `3d51d05160681ed33ad692bcbaa2dde2ba8d71e584e8965c9e083fedbf303c55`. Pasaron 99 pruebas
automatizadas y las comprobaciones de API, menús, agarres y salas. El taller se
verificó entre dos navegadores y, por separado, la misma versión conservó cámara,
avatares, voz y presentación con diez conexiones WebRTC. Los informes finales
no registraron excepciones ni errores de consola.

La [auditoría de RV y multiusuario](vr-audit-2026-11-28.md) detalla las correcciones,
los límites y la evidencia de esta versión.

## Comprobación de la estación · 29 de noviembre de 2026

Publicación de Workspace: `f294323b670b6572e3f13004e04f9f4a3f91fb123cae78a2ab6dfed080dd9fe8`.
Pasaron 36 pruebas de taller, API y proyección del monitor, más las dos suites
heredadas de experiencia y menú inmersivo. La prueba de producción en Chrome y
Edge utilizó cuentas, perfiles, datos y una página HTTPS temporales: verificó
preparación sin duplicados, controles físicos mediante rayos sobre sus mallas,
trazos de pizarra y de marcador 3D replicados, video incluido en el monitor,
alineación del documento web, navegación y un clic real dentro de su iframe,
cierre y reapertura, controles a 390 × 844 y recuperación al reconectar.

La prueba final registró cero excepciones, errores de consola y solicitudes
fallidas; ambos contextos WebGL devolvieron cero. El informe está en
`data/qa-studio/workshop/report-station-final.json`, con capturas de la estación
y de la página interactiva. Los mandos y manos usan las rutas existentes, pero
esta comprobación no constituye una prueba en un visor físico.
