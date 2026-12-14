import * as THREE from 'three';
import schema from '../../../../modules/logistica-industrial/contracts/behaviors.js';

const placements = [
  {value: 'front', label: 'Frente', direction: [0, 0, 1]},
  {value: 'left', label: 'Izquierda', direction: [-1, 0, 0]},
  {value: 'right', label: 'Derecha', direction: [1, 0, 0]},
  {value: 'back', label: 'Atrás', direction: [0, 0, -1]}
];

function isEquipment(document, object, roomId) {
  return object?.userData?.editorRoom === String(roomId) &&
    document.getBehaviors(object).some(value => schema.monitorEquipmentTypes.includes(value.type));
}

export function monitorTarget(document, object, roomId) {
  const root = document.getRoot(roomId);
  for (let node = object; node && node !== root; node = node.parent) {
    if (isEquipment(document, node, roomId)) return node;
    const control = document.getBehaviors(node).find(value => ['lineMonitor', 'control'].includes(value.type));
    const linked = control?.targetId && document.getObject(control.targetId);
    if (isEquipment(document, linked, roomId)) return linked;
  }
  return null;
}

function placementNear(parent, equipment, side) {
  const {direction} = placements.find(option => option.value === side);
  equipment.updateWorldMatrix(true, true);
  const facing = new THREE.Vector3(...direction).transformDirection(equipment.matrixWorld);
  facing.y = 0;
  if (facing.lengthSq() < 1e-8) facing.set(...direction);
  facing.normalize();

  const bounds = new THREE.Box3().setFromObject(equipment);
  const point = bounds.isEmpty() ? equipment.getWorldPosition(new THREE.Vector3()) : bounds.getCenter(new THREE.Vector3());
  const size = bounds.getSize(new THREE.Vector3());
  point.y = (bounds.isEmpty() ? point.y : bounds.min.y) + 1.55;
  const clearance = (Math.abs(facing.x) * size.x + Math.abs(facing.z) * size.z) / 2 + .55;
  point.addScaledVector(facing, clearance);

  const rotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(facing.x, facing.z));
  const localRotation = parent.getWorldQuaternion(new THREE.Quaternion()).normalize().conjugate().multiply(rotation);
  return {position: parent.worldToLocal(point).toArray(), quaternion: localRotation.toArray()};
}

export function createLineMonitor(document, roomId, target, options = {}) {
  const equipment = monitorTarget(document, target, roomId);
  const monitor = document.addPrimitive(roomId, 'box', '#142433');
  document.setProperty(monitor, 'name', options.name || 'Monitor de producción');
  document.setTransform(monitor, {
    position: options.position || [0, 1.9, 2], quaternion: options.quaternion, scale: options.scale || [3, 1.6875, .09]
  });
  const config = Object.assign(schema.defaultBehavior('lineMonitor'), {
    targetId: equipment?.userData.editorId || '',
    scope: options.scope || 'line',
    title: String(options.title || options.name || 'Monitor de producción').slice(0, 120)
  });
  if (options.stationView) config.stationView = options.stationView;
  document.setBehaviors(monitor, [config]);
  return monitor;
}

export default class MonitorWidgetTools {
  constructor(editor) {
    this.editor = editor;
    this.placements = placements;
  }

  config(object) { return object && this.editor.document.getBehaviors(object).find(value => value.type === 'lineMonitor'); }

  equipment(object) {
    const {document, roomId} = this.editor;
    return monitorTarget(document, object, roomId);
  }

  bindingOptions(object, targetId, field = 'targetId', view = 'general') {
    const {document, roomId} = this.editor;
    const eligible = item => document.getBehaviors(item).some(config => {
      if (config.enabled === false) return false;
      if (['receivingDockId', 'dispatchId'].includes(field)) return config.type === 'palletQueue' && config.acceptsPallets && !schema.warehouseRacks.isRack(config);
      if (field === 'receivingRackId') return config.type === 'palletQueue' && schema.warehouseRacks.isRack(config);
      if (view === 'receiving' || view === 'packing') return config.type === 'source';
      return schema.monitorEquipmentTypes.includes(config.type);
    });
    const equipment = document.getObjects(roomId).filter(item => item !== object && eligible(item));
    const options = [{label: 'Sin vínculo', value: ''}];
    if (field === 'targetId' && (eligible(object) || targetId === 'self')) options.push({label: 'Este equipo', value: 'self'});
    for (const item of equipment) options.push({label: item.name || item.userData.editorId, value: item.userData.editorId});
    if (targetId && !options.some(option => option.value === targetId)) {
      const name = document.getObject(targetId)?.name || targetId;
      options.push({label: 'Vínculo actual · ' + name, value: targetId});
    }
    return options;
  }

  placementTarget(object) {
    const {document, roomId} = this.editor;
    if (isEquipment(document, object, roomId)) return null;
    const target = document.getObject(this.config(object)?.targetId);
    return isEquipment(document, target, roomId) ? target : null;
  }

  place(object, side) {
    const e = this.editor, target = this.placementTarget(object);
    if (!e.active || !e.canEditDocument() || !target || !placements.some(option => option.value === side)) return;
    return e.perform(() => e.document.setTransform(object, placementNear(object.parent, target, side)));
  }

  add(selection = this.editor.selected, stationView) {
    const e = this.editor;
    if (!e.active || e.ctx.vrMode || !e.canEditDocument()) return;
    return e.perform(() => {
      const {document, roomId} = e, root = document.getRoot(roomId);
      let target = this.equipment(selection);
      if (target && ['packing', 'receiving'].includes(stationView) && !document.getBehaviors(target).some(config => config.type === 'source' && config.enabled !== false)) target = null;
      const position = root.worldToLocal(e.orbit.target.clone()); position.y = 1.6;
      const options = target ? {
        ...placementNear(root, target, 'front'), scale: [1.8, 1.0125, .07], scope: 'module', stationView: 'station',
        title: target.name || 'Monitor de producción', name: ('Monitor · ' + (target.name || target.userData.editorId)).slice(0, 120)
      } : {position: position.toArray()};
      if (stationView) {
        options.stationView = stationView;
        options.scope = stationView === 'receiving' ? 'line' : 'module';
        if (!target) options.name = {receiving: 'Monitor de recepción', packing: 'Monitor de abastecimiento', station: 'Monitor de equipo'}[stationView];
      }
      const own = !document.transaction;
      if (own) document.begin();
      let object;
      try {
        object = createLineMonitor(document, roomId, target, options);
        if (own) document.commit();
      } catch (error) {
        if (own) document.cancel();
        throw error;
      }
      this.openBinding(object);
      return object;
    });
  }

  openBinding(object = this.editor.selected) {
    const e = this.editor;
    if (!e.active || e.ctx.vrMode || !e.canEditDocument() || !this.config(object)) return;
    e.select(object);
    e.showInspectorTab('object');
    e.inspector.scrollTop = 0;
  }
}
