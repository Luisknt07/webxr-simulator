# Física de carga del montacargas

La carga conserva su objeto, entrada de inventario, unidades y masa configurada.
Los contactos usan los patines, nueve tacos y tablas del pallet nativo, con sus
entradas abiertas. Las dos horquillas tienen cuerpos de contacto separados;
el espacio entre ellas no se convierte en un bloque macizo al agrupar el dibujo.

Un contacto desalineado con madera puede mover o hacer oscilar un pallet libre.
El impulso depende de la velocidad relativa, masa del vehículo, masa de la carga,
esfuerzo del motor y rozamiento. Los pallets accesibles apoyados en el piso de un
camión salen de su inventario original mediante la misma transferencia nativa.
Las posiciones de estantería conservan sus restricciones de retirada.

La toma de carga exige ambas entradas y suficiente profundidad de apoyo.
Sobre las horquillas se calcula fricción estática/cinética, deslizamiento y margen
de apoyo con gravedad e inercia. El talón limita el desplazamiento hacia atrás.
Una carga que pierde apoyo pasa al motor rígido y puede caer, girar y soltar sus
cajas originales. El centro de masa de un conjunto editable pondera sus miembros
y la masa restante del pallet, sin cambiar el origen del modelo.

`vehicleMassKg` separa masa operativa y capacidad nominal. El contrabalanceado
genérico usa 3.200 kg, editables; las demás familias tienen valores educativos
propios. La aceleración y fuerza de frenado responden a la masa total, los
hidráulicos a la carga/capacidad disponible y el límite lateral a la altura del
centro de masa combinado. Los 33 kg de la demostración producen un efecto pequeño
frente a la masa del vehículo; no se exagera artificialmente ese peso.

Referencias para los principios de centro de carga y estabilidad dinámica:
[OSHA: composición de carga](https://www.osha.gov/etools/powered-industrial-trucks/load-handling/load-composition/)
y [OSHA: estabilidad de vehículos industriales](https://www.osha.gov/laws-regs/regulations/standardnumber/1910/1910.178AppA).
Las masas genéricas, coeficientes y límites son parámetros de simulación, no la
curva certificada de un fabricante. El chasis sigue limitado al plano del piso.

## Validación

- 12 pruebas de carga: adquisición, caída, recuperación, peso, frenado, giro,
  contacto con stock del camión y conservación del inventario.
- 28 regresiones: física rígida, manipulación, muelles, controles físicos y
  arranque progresivo entre 30 y 120 Hz.
- Con el perfil genérico, 33/1.700 kg: velocidad al primer segundo de avance
  0,450/0,309 m/s; frenado desde 2 m/s en 1,066/1,275 m a 60 Hz.
- Aplicación compilada: teclado y mandos RV simulados a 72 Hz; recogida real de
  pallet de 33 kg y conservación de la orientación de cabeza. Visor público:
  recogida y depósito del mismo pallet en escritorio y perfil Quest simulado,
  sin errores de JavaScript/WebGL. Sin prueba con visor físico ni medición de FPS.

Los informes e imágenes locales se escriben en `data/qa-studio/`.
