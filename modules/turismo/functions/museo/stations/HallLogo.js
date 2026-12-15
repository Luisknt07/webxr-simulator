import * as THREE from 'three';
import {BufferGeometryUtils} from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// The lettering is part of hall.glb. Its shadow is baked into one
// rectangular region of the back wall's lightmap.
const letteringVolume = new THREE.Box3(
  new THREE.Vector3(1.2, 1.3, -7.24),
  new THREE.Vector3(5.19, 4.03, -6.54)
);

class HallWallMaterial extends THREE.MeshBasicMaterial {
  constructor() {
    super();
    this.hideLogoShadow = {value: false};
  }

  copy(source) {
    super.copy(source);
    if (source.hideLogoShadow) this.hideLogoShadow = source.hideLogoShadow;
    return this;
  }

  onBeforeCompile(shader) {
    shader.uniforms.hideLogoShadow = this.hideLogoShadow;
    shader.fragmentShader = 'uniform bool hideLogoShadow;\n' + shader.fragmentShader.replace('#include <map_fragment>', `
      #ifdef USE_MAP
        vec4 texelColor = texture2D(map, vUv);
        const vec2 low = vec2(0.023, 0.727);
        const vec2 high = vec2(0.157, 0.917);
        if (hideLogoShadow && all(greaterThan(vUv, low)) && all(lessThan(vUv, high))) {
          // Interpolate the original wall shading from the four clean edges.
          vec2 t = (vUv - low) / (high - low);
          vec4 across = mix(texture2D(map, vec2(low.x, vUv.y)), texture2D(map, vec2(high.x, vUv.y)), t.x);
          vec4 down = mix(texture2D(map, vec2(vUv.x, low.y)), texture2D(map, vec2(vUv.x, high.y)), t.y);
          vec4 corners = mix(
            mix(texture2D(map, low), texture2D(map, vec2(high.x, low.y)), t.x),
            mix(texture2D(map, vec2(low.x, high.y)), texture2D(map, high), t.x),
            t.y
          );
          texelColor = clamp(across + down - corners, 0.0, 1.0);
        }
        diffuseColor *= mapTexelToLinear(texelColor);
      #endif
    `);
  }
}

export function separateHallLogo(hall) {
  const wall = hall.getObjectByName('hall');
  const logo = hall.getObjectByName('foxr');
  const credit = hall.getObjectByName('mozillamr');
  if (!wall?.geometry?.index || !logo?.geometry?.index || !credit) return;

  wall.updateMatrix();
  logo.updateMatrix();
  const source = wall.geometry, positions = source.getAttribute('position');
  const point = new THREE.Vector3(), lettering = [], architecture = [];
  for (let i = 0; i < source.index.count; i += 3) {
    const triangle = [source.index.getX(i), source.index.getX(i + 1), source.index.getX(i + 2)];
    const isLetter = triangle.every(index => letteringVolume.containsPoint(
      point.fromBufferAttribute(positions, index).applyMatrix4(wall.matrix)
    ));
    (isLetter ? lettering : architecture).push(...triangle);
  }
  if (!lettering.length) return;

  const originalPose = logo.matrix.clone(), inversePose = new THREE.Matrix4().getInverse(originalPose);
  const extracted = source.clone();
  extracted.setIndex(lettering);
  const letters = extracted.toNonIndexed().applyMatrix(inversePose.clone().multiply(wall.matrix));
  const sign = BufferGeometryUtils.mergeBufferGeometries([logo.geometry.toNonIndexed(), letters], true);
  if (!sign) return;
  source.setIndex(architecture);
  logo.geometry = sign;
  logo.material = [logo.material, wall.material];
  logo.userData.editorDisplayName = 'Rótulo Hello WebXR';

  const material = new HallWallMaterial().copy(wall.material);
  wall.material = material;
  wall.onBeforeRender = () => {
    material.hideLogoShadow.value = !logo.visible || !logo.matrix.equals(originalPose);
  };

  // Keep the existing credit node at its saved native path. It follows the
  // sign, retaining its own authored transform and visibility.
  const creditMask = credit.layers.mask, updateCredit = credit.updateMatrix;
  const logoPose = new THREE.Matrix4();
  credit.updateMatrix = function () {
    updateCredit.call(this);
    this.matrix.premultiply(inversePose).premultiply(logoPose.compose(logo.position, logo.quaternion, logo.scale));
    this.layers.mask = logo.visible ? creditMask : 0;
  };
  const raycastCredit = credit.raycast;
  credit.raycast = function (ray, hits) {
    if (!logo.visible || !this.visible || !this.material.visible) return;
    const first = hits.length;
    raycastCredit.call(this, ray, hits);
    for (let i = first; i < hits.length; i++) hits[i].object = logo;
  };
}
