// Each observer reads its own native component. The coordinator ranks simultaneous
// findings by operational impact and never writes to the simulation.
const format = value => Number(value || 0).toLocaleString('es', {maximumFractionDigits: 2});

function robotics(record) {
  const robot = record.components.robot;
  if (!robot) return;
  if (robot.fault) return {priority: 3, text: robot.fault};
  if (robot.emergency) return {priority: 3, text: 'Parada de emergencia activa.'};
  return {priority: 0, text: format(robot.completed) + ' ciclos completados · ' + format(robot.deliveredUnits) + ' unidades entregadas.'};
}

function storage(record) {
  const queue = record.components.palletQueue;
  if (!queue?.rack) return;
  const occupied = new Set(queue.items.map(item => item.palletIndex)).size;
  const total = queue.rack.layout.cells.length;
  if (queue.rack.blocked) return {priority: 2, text: queue.rack.status || 'Movimiento de almacenamiento bloqueado.'};
  return {priority: total > 0 && occupied >= total ? 1 : 0, text: occupied + ' de ' + total + ' posiciones ocupadas.'};
}

function transport(record) {
  const vehicle = record.components.vehicle;
  if (!vehicle) return;
  if (vehicle.missionObstacle) return {priority: 2, text: vehicle.missionStatus || 'Ruta obstruida.'};
  return {priority: 0, text: 'Velocidad real ' + format(vehicle.actualSpeed) + ' m/s · ' + (vehicle.entry ? 'con carga.' : 'sin carga.')};
}

function flow(record, row) {
  if (row?.blocked || row?.state === 'blocked')
    return {priority: 2, text: row.blockReason || 'Flujo bloqueado. Comprueba la entrada y el destino.'};
}

const observers = [robotics, storage, transport, flow];

export function equipmentFinding(record, row) {
  if (!record) return;
  let selected;
  for (const observe of observers) {
    const result = observe(record, row);
    if (result && (!selected || result.priority > selected.priority)) selected = result;
  }
  return selected;
}

export function processFinding(runtime, ids) {
  let highest;
  for (const id of ids) {
    const record = runtime.records.get(id);
    const finding = equipmentFinding(record, runtime.productionAnalytics.entries.get(id)?.row);
    if (finding?.priority && (!highest || finding.priority > highest.priority))
      highest = {...finding, id, name: record.object.name};
  }
  return highest;
}
