# Atlas anatómico

La función portable `health.anatomy` proporciona el catálogo y la corrección de las preguntas. El laboratorio 3D y los GLB pertenecen al módulo Salud y medicina. Los colores, el encuadre, el reto y los resultados de una sesión permanecen en el cliente.

- `catalog` devuelve los identificadores, nombres, especialidades y grupos en español. Un catálogo deshabilitado devuelve una lista vacía.
- `assess` recibe `{"track":"enfermeria","index":0,"answer":1}` y devuelve `correct` y `explanation`. Los índices empiezan en cero. Las actividades válidas son `cirugia` y `enfermeria`.
- `inspect` consulta la configuración guardada. `configure` valida y guarda `label` y `enabled`. El permiso de edición es `health.anatomy.write`.

Al cambiar los modelos comprueba que cada nombre anatómico mapee a un único grupo por orden de prioridad. Ejecuta `node --test tests/framework/health.test.mjs` para verificar las mallas, las atribuciones y los objetivos de las actividades. La configuración de la sala y la disponibilidad de niveles se administran con las herramientas del proyecto.
