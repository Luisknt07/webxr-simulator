# Muelles de la demostración pública

La escena `vr-robot-dispatch` conserva la célula nativa de robot y bandas. Sus
dos accesos de mercancía son muelles alineados con el pasillo derecho:

- **REC-01**, al fondo: caja de carga con dos pallets originales de cuatro
  cajas y 33 kg cada uno, disponibles para descargar con el montacargas.
- **DES-01**, al frente: caja de carga con tres posiciones en una fila, que se
  ocupan desde el fondo hacia la boca del camión.
- **Preparación de despacho**, a un lado del pasillo: conserva las bahías para
  estacionar pallets antes de cargar. A01/R01 mantiene doce ubicaciones en tres
  niveles y el banco de embalaje queda junto a la producción.
- El recorrido peatonal llega a una salida propia, separado de los portales de
  camiones. Los rótulos de los muelles son información de mercancías; la salida
  peatonal mantiene su señal verde.

Se modela únicamente el interior posterior de cada caja: piso, paredes,
mamparo, techo, guías y puerta seccional elevada. Son vehículos estáticos ya
acoplados. La placa niveladora une físicamente la nave y el vehículo; no hay
cabina ni patio exterior. Los apoyos y los pallets usan los mismos sistemas de
colisión, custodia, horquillas e inventario que las estanterías.

La caja es una aproximación genérica de 2,48 m de ancho interior, 2,90 m de alto
y 6,20 m de profundidad representada. El ancho y el rango de alturas toman como
referencia la ficha oficial [Schmitz Cargobull S.BO EXPRESS](https://www.cargobull.com/en/products/box-body/box-semi-trailer/s-bo-express-smart).
La profundidad está recortada para esta escena; no se afirma una réplica del
vehículo completo.

`palletBayColumns: 1` permite una fila longitudinal de posiciones sin girar los
pallets de lado. El valor predeterminado sigue siendo dos columnas para los
almacenes existentes. El camión de salida gira esa fila para ofrecer primero la
posición más profunda.

Verificación: `node --test tests/framework/public-demo-docks.test.mjs` comprueba
los huecos, continuidad de apoyos, entrada por conducción real, recogida y
depósito del mismo pallet con las horquillas, validación de datos y presupuesto
de menos de 2.000 triángulos y hasta 20 lotes para la geometría de ambos muelles.
La prueba de transferencia prepara las poses de aproximación; no acredita un
recorrido completo conducido entre los dos extremos ni una medición con visor.
`tooling/qa/industrial-signage.cjs` guarda vistas de los muelles, del interior y
de la distribución desde la aplicación compilada en Chrome y Edge.
