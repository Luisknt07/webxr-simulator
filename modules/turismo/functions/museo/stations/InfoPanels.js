import * as THREE from 'three';
import {declareNativeBehaviors} from '../../../../../packages/tools/editor/src/NativeBehaviorAdapters.js';
import INFO_DATA from './InfoPanelsData.js';

export function setup(hall) {
  INFO_DATA.forEach(({title, description, offsety = 0, messageType = 'information'}, index) => {
    const panel = hall.getObjectByName('infopanel0' + String(index).padStart(2, '0'));
    if (!panel) return;
    // The shared behavior runtime draws the card and handles presentation.
    declareNativeBehaviors(panel, [{
      type: 'info', title, text: description, messageType, fontSize: .05, color: '#ffffff',
      presentation: 'nearby', revealDistance: 4, fadeDistance: 1
    }, {type: 'billboard'}], []);
    panel.material = new THREE.MeshBasicMaterial({visible: false});

    // Preserve the legacy native child path for documents referencing textMesh.
    // It no longer requires a second text renderer or an ECS entity.
    panel.geometry.computeBoundingBox();
    const size = panel.geometry.boundingBox.getSize(new THREE.Vector3());
    const anchor = new THREE.Object3D();
    anchor.name = 'textMesh';
    anchor.position.set(-size.x * .41, size.y * .325 + offsety, .01);
    panel.add(anchor);
  });
}
