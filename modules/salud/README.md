# Salud y medicina

El módulo `sector.health` añade el proyecto **Laboratorio de salud** en `#proyectos/salud`. Se puede entrar por la sala inicial o abrir directamente una actividad habilitada. La mesa 3D está en la pared posterior. También se puede llegar desde el menú de la sala y las maquetas.

## Uso en clase

- **Cuerpo por sistemas** reúne en una figura el esqueleto, músculos, órganos, vasos y estructuras nerviosas. Activa capas y usa **Trasluz** para comparar su posición. El **Índice** abre una lista por sistema. Al seleccionar una pieza se amplía y **Conjunto** la devuelve a su posición. Las estructuras agrupadas y simplificadas representan una selección anatómica.
- **Corazón en movimiento** permite estudiar diez grupos anatómicos. Combina **Corte**, **Aislar**, **Flujo** y **Entrar**. Desde el interior se puede cambiar de ventrículo. El color del flujo codifica el recorrido. Los grandes vasos añadidos, las ramas de la superficie, la contracción, las valvas móviles y el interior ampliado son recreaciones educativas. La animación no calcula presiones, caudal ni deformación fisiológica. Consulta el [recorrido de la sangre y las válvulas en el NHLBI](https://www.nhlbi.nih.gov/health/heart/blood-flow).
- **Habitación de hospital** incluye una cama con respaldo móvil, monitor de constantes simuladas, soporte y bomba de infusión, cabecera, zona de acompañante y cortina. El botón **Ver monitor** acerca el punto de vista. **Vista general** vuelve a la entrada. En los tres entornos, **Sala** regresa al vestíbulo. Usa el ratón, la pantalla táctil o el rayo de cualquiera de los mandos. En VR la consola se sitúa en el espacio, delante del punto de observación.

- **Atlas anatómico**. Elige un órgano. Arrastra el modelo para girarlo en pantalla, o apunta y selecciona las flechas en WebXR. Usa los botones + y − para cambiar el tamaño. Toca una región o usa **Ver estructuras** para acceder a las internas. **Separar** desplaza las piezas, **Aislar** centra y amplía la elegida e **Inicio** restaura la vista.
- **Comparar** fija un modelo a la izquierda. Elige el de la derecha en la lista. Los dos giran juntos y se ajustan de forma independiente al espacio disponible. Las proporciones entre órganos y las distancias de la vista separada no representan medidas reales.
- **Reto de identificación** aísla una estructura y presenta tres nombres. La respuesta aparece tras la selección.
- **Cirugía**. Localiza el colon transverso y ensaya la comunicación del equipo en tres momentos de una intervención simulada. El ejercicio se basa en la [lista OMS de verificación de la seguridad de la cirugía](https://www.who.int/teams/integrated-health-services/patient-safety/research/safe-surgery/tool-and-resources).
  Based on the WHO Surgical Safety Checklist, © World Health Organization 2009. All rights reserved.
- **Enfermería**. Identifica los bronquios y clasifica cuatro frases de un relevo ficticio mediante [SBAR de AHRQ](https://www.ahrq.gov/teamstepps-program/curriculum/communication/tools/sbar.html). Consulta también la [guía de la OMS sobre relevos](https://www.who.int/docs/default-source/patient-safety/patient-safety-solutions/ps-solution3-communication-during-patient-handovers.pdf).
- En ambos casos puedes pedir que el laboratorio te muestre la estructura y avanzar a las preguntas. Cada respuesta tiene una explicación. Al repetir se reinicia el puntaje. El progreso y la manipulación de los órganos son individuales, incluso en la sala compartida.

Material educativo para observar anatomía y practicar comunicación. Los ejercicios son parciales y requieren supervisión docente para uso curricular. No sirven para diagnóstico, tratamiento, planificación quirúrgica o acreditación de competencias clínicas.

## Modelos y procedencia

El cuerpo femenino interno procede de [open-anatomy-3d](https://github.com/MervinR07/open-anatomy-3d) 0.1.0, con geometría de BodyParts3D © The Database Center for Life Science y HuBMAP. Se mantienen los [créditos y las modificaciones](assets/body-source.md) bajo CC BY 4.0. Para regenerarlo ejecuta `node tooling/assets/prepare-human.mjs ruta/al/paquete` con el paquete extraído. El visor solo descarga este GLB al entrar en la actividad.

Las once piezas proceden del [Human Reference Atlas de HuBMAP](https://humanatlas.io/3d-reference-library), por Kristen Browne y Heidi Schlehlein, bajo [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). [Créditos individuales](assets/credits.json) incluye la versión, el archivo de origen y la autoría de cada modelo. Se han optimizado las mallas para la web y agrupado las estructuras con nombres en español y colores didácticos. Las imágenes del módulo se renderizan a partir de estos recursos. Son referencias anatómicas concretas y no cubren todas las variaciones humanas.

El [proyecto compartido por el usuario](https://github.com/jceronch1/Cuerpo-humano_3D) sirvió de referencia de interacción. El código y los archivos 3D se obtuvieron de manera independiente.

## Integración y pruebas

El catálogo español y los ejercicios viven en `functions/anatomia/catalog.js`. La función portable `health.anatomy` se selecciona en `projects/demo/project.json`. Las aplicaciones integran el panel WebXR y sirven los recursos locales declarados en `public-assets.cjs`. El atlas conserva un modelo activo y un segundo al comparar. Las maquetas y los tres nuevos entornos se gestionan por separado. Al salir se cancelan cargas y se liberan las mallas, materiales y texturas.

Los GLB ya están incluidos. Para regenerarlos, guarda en `data/build/atlas` los metadatos JSON de cada versión y el GLB indicado en los créditos. Usa nombres como `heart-female.json` y `heart-female.glb`, con sufijo `-left` para ojo y riñón. Ejecuta en la raíz del proyecto.

```sh
node tooling/assets/prepare-health.mjs
node --test tests/framework/health.test.mjs modules/salud/functions/anatomia/contract.test.mjs
npm run build:apps
node tooling/qa/health.cjs
```

La prueba de navegador usa Chrome con ratón, emulación táctil y un rayo de selección para el manejador de WebXR. En un visor físico se debe comprobar la distancia de lectura, el apuntado con cada mano, la entrada y salida de la sesión, el regreso al lobby y la fluidez con dos modelos.
