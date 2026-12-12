import * as THREE from 'three';

class ShellGeometry {
  constructor(scale, side, horizontal = false) {
    this.scale = scale;
    this.side = side;
    this.horizontal = horizontal;
    this.positions = [];
    this.uvs = [];
  }

  face(a, b, c, d) {
    const u = b.map((value, axis) => (value - a[axis]) * this.scale[axis]);
    const v = c.map((value, axis) => (value - a[axis]) * this.scale[axis]);
    const normal = [Math.abs(u[1] * v[2] - u[2] * v[1]), Math.abs(u[2] * v[0] - u[0] * v[2]), Math.abs(u[0] * v[1] - u[1] * v[0])];
    const facing = normal.indexOf(Math.max(...normal));
    const [i, j] = [[2, 1], [0, 2], [0, 1]][facing];
    for (const [x, y, z] of [a, b, c, a, c, d]) {
      const at = [x, y, z];
      const [u, v, w] = this.horizontal ? [-y, x, z] : at;
      this.positions.push(...(this.side ? [w, v, -u] : [u, v, w]));
      this.uvs.push(at[i] + .5, at[j] + .5);
    }
  }

  box(x0, y0, z0, x1, y1, z1) {
    this.prism([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], z0, z1);
  }

  prism(points, z0, z1) {
    const [a, b, c, d] = points;
    this.face([...a, z1], [...b, z1], [...c, z1], [...d, z1]);
    this.face([...d, z0], [...c, z0], [...b, z0], [...a, z0]);
    points.forEach((point, index) => {
      const next = points[(index + 1) % points.length];
      this.face([...point, z0], [...next, z0], [...next, z1], [...point, z1]);
    });
  }

  build(name) {
    const geometry = new THREE.BufferGeometry();
    geometry.name = name;
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return geometry;
  }
}

function panels(shell, span, height) {
  const columns = Math.min(16, Math.ceil(span / 2.5)), rows = Math.min(4, Math.ceil(height / 2.6));
  const gapX = Math.min(.01 / span, .06 / columns), gapY = Math.min(.01 / height, .06 / rows);
  shell.box(-.5, -.5, -.28, .5, .5, .28);
  for (let x = 0; x < columns; x++) for (let y = 0; y < rows; y++) {
    const left = x / columns - .5 + (x ? gapX : 0), right = (x + 1) / columns - .5 - (x < columns - 1 ? gapX : 0);
    const bottom = y / rows - .5 + (y ? gapY : 0), top = (y + 1) / rows - .5 - (y < rows - 1 ? gapY : 0);
    shell.box(left, bottom, -.5, right, top, -.28);
    shell.box(left, bottom, .28, right, top, .5);
  }
}

function ribbed(shell, span, pitch = .76) {
  const ribs = Math.min(36, Math.ceil(span / pitch)), profile = [[-.5, .29]];
  for (let index = 0; index < ribs; index++) {
    for (const [part, thickness] of [[.23, .29], [.37, .5], [.63, .5], [.77, .29], [1, .29]]) {
      profile.push([(index + part) / ribs - .5, thickness]);
    }
  }
  for (let index = 1; index < profile.length; index++) {
    const [a, p] = profile[index - 1], [b, q] = profile[index];
    shell.face([a, -.5, p], [b, -.5, q], [b, .5, q], [a, .5, p]);
    shell.face([b, -.5, -q], [a, -.5, -p], [a, .5, -p], [b, .5, -q]);
    shell.face([a, .5, p], [b, .5, q], [b, .5, -q], [a, .5, -p]);
    shell.face([a, -.5, -p], [b, -.5, -q], [b, -.5, q], [a, -.5, p]);
  }
  shell.face([-.5, -.5, -.29], [-.5, -.5, .29], [-.5, .5, .29], [-.5, .5, -.29]);
  shell.face([.5, -.5, .29], [.5, -.5, -.29], [.5, .5, -.29], [.5, .5, .29]);
}

function roof(shell, type, span, thickness) {
  const segments = type === 'shed' ? 1 : type === 'gable' ? 2 : 18;
  const rise = THREE.Math.clamp(span * .12, .35, 3.6) / thickness;
  const slope = type === 'shed' ? .55 * rise : rise;
  const profile = Array.from({length: segments + 1}, (_, index) => {
    const t = index / segments;
    const height = type === 'shed' ? t : type === 'gable' ? 1 - Math.abs(2 * t - 1) : Math.sin(Math.PI * t);
    return [t - .5, slope * height];
  });
  for (let index = 1; index < profile.length; index++) {
    const [a, p] = profile[index - 1], [b, q] = profile[index];
    shell.face([a, p + .5, .5], [b, q + .5, .5], [b, q + .5, -.5], [a, p + .5, -.5]);
    shell.face([a, p - .5, -.5], [b, q - .5, -.5], [b, q - .5, .5], [a, p - .5, .5]);
    shell.face([a, -.5, .5], [b, -.5, .5], [b, q + .5, .5], [a, p + .5, .5]);
    shell.face([b, -.5, -.5], [a, -.5, -.5], [a, p + .5, -.5], [b, q + .5, -.5]);
  }
  shell.face([-.5, -.5, -.5], [-.5, -.5, .5], [-.5, .5, .5], [-.5, .5, -.5]);
  const highEdge = profile.at(-1)[1] + .5;
  shell.face([.5, -.5, .5], [.5, -.5, -.5], [.5, highEdge, -.5], [.5, highEdge, .5]);
}

function boxGirder(shell) {
  const outer = [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]];
  const inner = outer.map(([y, z]) => [y * .64, z * .64]);
  for (let i = 0; i < outer.length; i++) {
    const next = (i + 1) % outer.length;
    const a = outer[i], b = outer[next], c = inner[next], d = inner[i];
    shell.face([-.5, ...a], [-.5, ...b], [.5, ...b], [.5, ...a]);
    shell.face([-.5, ...c], [-.5, ...d], [.5, ...d], [.5, ...c]);
    shell.face([.5, ...a], [.5, ...b], [.5, ...c], [.5, ...d]);
    shell.face([-.5, ...d], [-.5, ...c], [-.5, ...b], [-.5, ...a]);
  }
}

function beam(shell, type, span, height) {
  shell.box(-.5, -.5, -.5, .5, -.36, .5);
  shell.box(-.5, .36, -.5, .5, .5, .5);
  if (type === 'i-beam') {
    shell.box(-.5, -.36, -.16, .5, .36, .16);
    return;
  }
  const bays = Math.min(18, Math.max(3, Math.ceil(span / 1.65)));
  const end = Math.min(.04, .14 / span);
  shell.box(-.5, -.36, -.27, -.5 + end, .36, .27);
  shell.box(.5 - end, -.36, -.27, .5, .36, .27);
  for (let index = 0; index < bays; index++) {
    const a = index / bays - .5, b = (index + 1) / bays - .5;
    const y = index % 2 ? .32 : -.32, length = Math.hypot((b - a) * span, 2 * y * height);
    const du = y * height * height * .12 / (span * length), dv = (b - a) * span * .06 / length;
    shell.prism([[a - du, y - dv], [b - du, -y - dv], [b + du, -y + dv], [a + du, y + dv]], -.23, .23);
  }
}

export function facilityComponentGeometry({type, role, size}) {
  const side = role === 'side', span = side ? size.z : size.x;
  const horizontal = type === 'horizontal-panels', depth = side ? size.x : size.z;
  const shell = new ShellGeometry(horizontal ? [size.y, span, depth] : [span, size.y, depth], side, horizontal);
  if (type === 'panels') panels(shell, span, size.y);
  else if (type === 'ribbed') ribbed(shell, span);
  else if (horizontal) ribbed(shell, size.y, .54);
  else if (type === 'gable' || type === 'barrel' || type === 'shed') roof(shell, type, span, size.y);
  else if (type === 'box-girder') boxGirder(shell);
  else beam(shell, type, span, size.y);
  return shell.build(type);
}

/** Render the new native profile over the same authored footing. The existing
 * collision surface and object identity remain available to the simulation. */
export default class FacilityComponents {
  constructor() { this.entries = new Map(); this.models = null; }

  sync(models) {
    if (this.models !== models) {
      for (const [source, entry] of this.entries) {
        if (models?.get(source)?.key !== entry.key) this.remove(source, entry);
      }
      models?.forEach((model, source) => {
        if (this.entries.has(source)) return;
        const visual = new THREE.Mesh(facilityComponentGeometry(model), source.material);
        visual.name = model.label;
        Object.assign(visual.userData, {editorRuntimeHelper: true, editorNonCollidable: true, facilityComponent: model.type});
        visual.raycast = () => {};
        const mask = source.layers.mask;
        visual.layers.mask = mask;
        source.layers.mask = 0;
        source.add(visual);
        this.entries.set(source, {key: model.key, mask, visual});
      });
      this.models = models;
    }
    this.entries.forEach(({visual}, source) => {
      visual.material = source.material;
      visual.castShadow = source.castShadow;
      visual.receiveShadow = source.receiveShadow;
      visual.renderOrder = source.renderOrder;
    });
  }

  remove(source, {mask, visual}) {
    if (source.layers.mask === 0) source.layers.mask = mask;
    source.remove(visual);
    visual.geometry.dispose();
    this.entries.delete(source);
  }

  dispose() { this.sync(null); }
}
