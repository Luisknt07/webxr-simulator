'use strict';

const clamp = value => Math.max(0, Math.min(1, value));
const smooth = value => { const t = clamp(value); return t * t * (3 - 2 * t); };
const towards = (value, target, step) => value + Math.sign(target - value) * Math.min(Math.abs(target - value), step);

// All dimensions and hinges are in carton space, including after a handoff.
class PackingBoxLid {
  constructor(T, product) {
    const {min, max} = product.bounds;
    const size = product.bounds.getSize(new T.Vector3());
    const center = product.bounds.getCenter(new T.Vector3());
    const thick = Math.min(size.x, size.z) * .009;
    this.group = new T.Group();
    this.group.name = 'Tapas y cinta de embalaje';
    this.group.userData.editorRuntimeHelper = true;
    this.group.userData.packingBoxLid = true;
    this.geometry = new T.BoxBufferGeometry(1, 1, 1);
    this.board = new T.MeshStandardMaterial({color:0xb99b73, roughness:.92});
    this.adhesive = new T.MeshStandardMaterial({color:0xa96831, roughness:.32});
    const piece = (parent, material, x, y, z, width, height, depth) => {
      const mesh = new T.Mesh(this.geometry, material);
      mesh.position.set(x, y, z);
      mesh.scale.set(width, height, depth);
      parent.add(mesh);
      return mesh;
    };
    this.flaps = [];
    for (const side of [-1, 1]) {
      const end = new T.Group(), cover = new T.Group();
      end.position.set(side < 0 ? min.x : max.x, max.y + thick, center.z);
      const endLength = Math.min(size.z * .45, size.x * .46);
      piece(end, this.board, -side * endLength / 2, 0, 0, endLength, thick, size.z * .98);
      cover.position.set(center.x, max.y + 2.2 * thick, side < 0 ? min.z : max.z);
      const coverLength = (size.z - thick) / 2;
      piece(cover, this.board, 0, 0, -side * coverLength / 2, size.x, thick, coverLength);
      this.group.add(end, cover);
      this.flaps.push({side, end, cover});
    }
    this.tapeWidth = Math.min(size.x * .15, size.z * .18);
    this.run = size.x;
    this.drop = size.y * .24;
    this.tapeY = max.y + 3 * thick;
    this.left = min.x;
    this.strip = piece(this.group, this.adhesive, center.x, this.tapeY, center.z, size.x, thick * .4, this.tapeWidth);
    this.ends = [-1, 1].map(side => piece(this.group, this.adhesive,
      (side < 0 ? min.x : max.x) + side * thick * .2, this.tapeY, center.z, thick * .4, this.drop, this.tapeWidth));
    this.fold = this.tape = 0;
    this.draw();
    product.object.add(this.group);
  }

  draw() {
    const angle = Math.PI * (105 / 180);
    for (const {side, end, cover} of this.flaps) {
      end.rotation.z = -side * angle * (1 - smooth(this.fold / .57));
      cover.rotation.x = side * angle * (1 - smooth((this.fold - .43) / .57));
    }
    const travel = this.tape * (this.run + 2 * this.drop);
    const length = Math.min(this.run, Math.max(0, travel - this.drop));
    this.strip.visible = length > 0;
    this.strip.scale.x = length;
    this.strip.position.x = this.left + length / 2;
    this.ends.forEach((end, i) => {
      const height = Math.min(this.drop, Math.max(0, travel - i * (this.drop + this.run)));
      end.visible = height > 0;
      end.scale.y = height;
      end.position.y = this.tapeY - (i ? height / 2 : this.drop - height / 2);
    });
  }

  step(closed, sealed, seconds) {
    // Tape is removed before the flaps lift and laid after they meet.
    if (!sealed || this.fold === 1) this.tape = towards(this.tape, Number(sealed), seconds / .55);
    if (closed || this.tape === 0) this.fold = towards(this.fold, Number(closed), seconds / .7);
    this.draw();
    return this.fold === Number(closed) && this.tape === Number(sealed);
  }

  snap(closed, sealed) {
    this.fold = Number(closed); this.tape = Number(sealed);
    this.draw();
  }

  dispose() {
    this.group.parent?.remove(this.group);
    this.geometry.dispose(); this.board.dispose(); this.adhesive.dispose();
  }
}
module.exports = PackingBoxLid;
