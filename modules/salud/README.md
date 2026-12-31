# Salud y medicina

El módulo `sector.health` añade el proyecto **Laboratorio de salud** en `#proyectos/salud`. Se puede entrar por la sala inicial o abrir directamente una actividad habilitada. La mesa 3D está en la pared posterior. También se puede llegar desde el menú de la sala y las maquetas.

## Uso en clase

- **Atlas anatómico**. Elige un órgano. Arrastra el modelo para girarlo en pantalla, o apunta y selecciona las flechas en WebXR. Usa los botones + y − para cambiar el tamaño. Toca una región o usa **Ver estructuras** para acceder a las internas. **Separar** desplaza las piezas, **Aislar** centra y amplía la elegida e **Inicio** restaura la vista.
- **Comparar** fija un modelo a la izquierda. Elige el de la derecha en la lista. Los dos giran juntos y se ajustan de forma independiente al espacio disponible. Las proporciones entre órganos y las distancias de la vista separada no representan medidas reales.
- **Reto de identificación** aísla una estructura y presenta tres nombres. La respuesta aparece tras la selección.
- **Cirugía**. Localiza el colon transverso y ensaya la comunicación del equipo en tres momentos de una intervención simulada. El ejercicio se basa en la [lista OMS de verificación de la seguridad de la cirugía](https://www.who.int/teams/integrated-health-services/patient-safety/research/safe-surgery/tool-and-resources).
  Based on the WHO Surgical Safety Checklist, © World Health Organization 2009. All rights reserved.
- **Enfermería**. Identifica los bronquios y clasifica cuatro frases de un relevo ficticio mediante [SBAR de AHRQ](https://www.ahrq.gov/teamstepps-program/curriculum/communication/tools/sbar.html). Consulta también la [guía de la OMS sobre relevos](https://www.who.int/docs/default-source/patient-safety/patient-safety-solutions/ps-solution3-communication-during-patient-handovers.pdf).
- En ambos casos puedes pedir que el laboratorio te muestre la estructura y avanzar a las preguntas. Cada respuesta tiene una explicación. Al repetir se reinicia el puntaje. El progreso y la manipulación de los órganos son individuales, incluso en la sala compartida.

Material educativo para observar anatomía y practicar comunicación. Los ejercicios son parciales y requieren supervisión docente para uso curricular. No sirven para diagnóstico, tratamiento, planificación quirúrgica o acreditación de competencias clínicas.

## Modelos y procedencia

Las once piezas proceden del [Human Reference Atlas de HuBMAP](https://humanatlas.io/3d-reference-library), por Kristen Browne y Heidi Schlehlein, bajo [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). [Créditos individuales](assets/credits.json) incluye la versión, el archivo de origen y la autoría de cada modelo. Se han optimizado las mallas para la web y agrupado las estructuras con nombres en español y colores didácticos. Las imágenes del módulo se renderizan a partir de estos recursos. Son referencias anatómicas concretas y no cubren todas las variaciones humanas.

El [proyecto compartido por el usuario](https://github.com/jceronch1/Cuerpo-humano_3D) sirvió de referencia de interacción. El código y los archivos 3D se obtuvieron de manera independiente.

## Integración y pruebas

El catálogo español y los ejercicios viven en `functions/anatomia/catalog.js`. La función portable `health.anatomy` se selecciona en `projects/demo/project.json`. Las aplicaciones integran el panel WebXR y sirven los recursos locales declarados en `public-assets.cjs`. El laboratorio carga un modelo al iniciar y solo necesita un segundo durante la comparación. Al salir se cancelan cargas y se liberan las mallas, materiales y texturas.

Los GLB ya están incluidos. Para regenerarlos, guarda en `data/build/atlas` los metadatos JSON de cada versión y el GLB indicado en los créditos. Usa nombres como `heart-female.json` y `heart-female.glb`, con sufijo `-left` para ojo y riñón. Ejecuta en la raíz del proyecto.

```sh
node tooling/assets/prepare-health.mjs
node --test tests/framework/health.test.mjs modules/salud/functions/anatomia/contract.test.mjs
npm run build:apps
node tooling/qa/health.cjs
```

La prueba de navegador usa Chrome con ratón, emulación táctil y un rayo de selección para el manejador de WebXR. En un visor físico se debe comprobar la distancia de lectura, el apuntado con cada mano, la entrada y salida de la sesión, el regreso al lobby y la fluidez con dos modelos.
