# Salas de demostración de SMART-TWIN

En Inicio, elige una sala por módulo. En Hello puedes apuntar y pulsar un portal, tocarlo en la pantalla o abrir el selector superior. El botón de regreso te lleva al vestíbulo del módulo. Elige **Sala principal** en el selector para recuperar las esferas y los carteles originales.

| Entrada del visor | Actividades |
| --- | --- |
| `#demostracion/artes` | Retrato en grafito de 30 × 40 cm, óleo en la superficie de El Ángel y estudio de paisaje por capas. El selector también ofrece el muro de aerosol. |
| `#demostracion/turismo` | Panoramas, plaza y visita interior. El selector añade las tres muestras de escaneo en pantalla. Usa Salir en la visita panorámica para regresar. |
| `#demostracion/industria` | Simulación de bodega, mesa de medición y monitor web. Baja del vehículo para volver desde la bodega. |
| `#demostracion` | Sala principal con sus elementos originales. |

En Artes, abre **Guías** sobre el lienzo de retrato para practicar proporciones, rostro y sombras. El paisaje es un estudio editable. El acceso recupera cada lienzo por su nombre y formato. Para conservar una variante, usa **Obras** y guarda una copia. La pintura del Ángel se guarda en su sala. La demostración utiliza el almacenamiento del navegador. Guarda o exporta lo que quieras conservar antes de borrar sus datos o cambiar de dispositivo.

En RV, usa el rayo del mando o la selección con las manos. El menú del recorrido también lista las actividades. El salto a la bodega o de vuelta a Hello cambia el motor activo y cierra la sesión inmersiva. Vuelve a pulsar **Realidad virtual** en el destino. Las visitas de nube de puntos se ofrecen en pantalla.

## Qué se comparte

- Hello conserva su geometría, iluminación, colisiones, cámaras y puertas. Cada perfil sustituye las esferas panorámicas y los carteles de entrada por portales de actividad. Al salir, restaura los originales.
- El monitor web, la pizarra, la medición, la navegación, los controles de RV y la captura se apoyan en los servicios existentes. Las preferencias del taller y los permisos de la instalación condicionan la disponibilidad. El selector cambia la presentación. Los permisos se comprueban en la herramienta o el servicio correspondiente.
- Los perfiles usan la misma sesión de Hello. Los dibujos del vestíbulo siguen en ese nivel cuando cambias de módulo. El monitor comparte implementación y controles. Cada escenario conserva su propio estado.
- Las salas públicas son demostraciones locales. La colaboración autenticada y la edición de proyectos requieren Studio y su servidor. Un enlace de demostración no transporta obras ni participantes a una sala grupal.

## Añadir otra sala

1. Registra el sector y sus funciones según [Proyectos y módulos reutilizables](modular-projects.md). El proyecto `projects/artes/project.json` declara los ejercicios que resuelve `arts.atelier`. La función proporciona las actividades y el taller se ocupa del dibujo y los datos.
2. Declara un perfil en `modules/<sector>/lobby.js` y añádelo a `modules/lobbies.js`. Define un identificador único, el sector, el título, la función necesaria y los destinos. Los tres primeros disponibles se muestran en 3D. El selector reúne todos y deduplica las estaciones comunes por identificador.
3. Para una acción nueva, incorpora un adaptador en `apps/public-viewer/HallModules.js`. Usa los identificadores de sala existentes o una escena autorizada del catálogo. Mantén los cargadores pesados fuera del registro. El fragmento de la URL solo selecciona perfiles conocidos.
4. Añade el acceso en `apps/public-viewer/index.html` y su enlace en `main.js`. Revisa el icono en `packages/navigation-ui/LobbyPortals.js`, el retorno, la entrada por RV y la conducta al desactivar la función.
5. Comprueba el contrato y el visor con los siguientes comandos.

```sh
node apps/sector-demo/index.mjs artes
node --test tests/framework/module-lobbies.test.mjs tests/framework/welcome-navigation.test.mjs modules/artes/functions/atelier/contract.test.mjs
node tooling/build/build.cjs --apps
node tooling/qa/public-module-lobbies.cjs
node tooling/qa/public-welcome-layout.cjs
```

Las pruebas de Chrome usan perfiles temporales. Para validar un visor físico, entra en cada módulo, selecciona un portal con cada mano, comprueba que la obra queda delante, pinta, regresa y comprueba que los trazos persisten.
