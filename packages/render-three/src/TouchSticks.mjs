// Pointer coordinates are CSS pixels. Keep the same turning distance on high-DPI
// screens and use the short edge so rotating a phone does not change sensitivity.
export function touchRadians(view) {
  const edge = Math.min(view?.innerWidth || 400, view?.innerHeight || 400);
  return Math.min(.007, Math.max(.0035, 2.4 / edge));
}

const stop = event => {
  event.preventDefault?.();
  event.stopPropagation?.();
};

/** Shared by the player and the workspace. The owning adapter registers and
 * disposes listeners, and remains responsible for collisions and interaction. */
export class TouchSticks {
  constructor({view, canvas, move, look, listen, allowed, onMove, onLook, onLookCancel, onTap, pointers, canRun}) {
    this.view = view;
    this.pads = {move, look};
    this.allowed = allowed;
    this.onMove = onMove;
    this.onLook = onLook;
    this.onLookCancel = onLookCancel;
    this.onTap = onTap;
    this.canRun = canRun;
    this.pointers = pointers;
    this.owners = new Map();
    for (const [kind, pad] of Object.entries(this.pads)) {
      listen(pad, 'pointerdown', event => this.start(kind, pad, event));
    }
    for (const element of [move, look, canvas]) {
      listen(element, 'pointermove', event => this.update(event));
      for (const type of ['pointerup','pointercancel','lostpointercapture']) {
        listen(element, type, event => this.end(event, type !== 'pointerup'));
      }
      listen(element, 'contextmenu', event => {
        if (this.owners.size) event.preventDefault?.();
      });
    }
    // Some embedded browsers lose capture when a system gesture takes over.
    for (const type of ['pointerup','pointercancel']) listen(view, type, event => this.end(event, type !== 'pointerup'));
    for (const type of ['resize','orientationchange','pagehide']) listen(view, type, () => this.reset());
  }

  start(kind, element, event) {
    if (event.pointerType === 'mouse' || !this.allowed() || event.button > 0) return false;
    stop(event);
    const id = event.pointerId;
    if (this.owners.has(kind) || this.pointers.has(id)) return true;
    const pad = this.pads[kind], floating = element !== pad;
    const rect = pad.getBoundingClientRect(), radius = Math.max(24, Math.min(rect.width, rect.height) * .38);
    const cx = (rect.left ?? rect.x) + rect.width / 2, cy = (rect.top ?? rect.y) + rect.height / 2;
    const x = event.clientX, y = event.clientY;
    const row = {kind, element, pad, floating, radius, x, y, startX:x, startY:y,
      cx: floating ? x : cx, cy: floating ? y : cy, moved:false};
    this.pointers.set(id, row);
    this.owners.set(kind, id);
    try { element.setPointerCapture?.(id); } catch (_) { /* Global release remains available. */ }
    pad.setAttribute('data-active', 'true');
    if (kind === 'move') {
      if (floating && pad.style) {
        pad.style.transform = `translate(${x-cx}px,${y-cy}px)`;
        pad.style.pointerEvents = 'none';
      }
      this.update(event);
    }
    return true;
  }

  canvasDown(canvas, event, reserveLook = false) {
    if (event.pointerType !== 'touch') return false;
    // The open lower-left corner also accepts a joystick centred on first
    // contact. Anywhere else is a free-look swipe with no edge of travel.
    const left = event.clientX < this.view.innerWidth * .4 && event.clientY > this.view.innerHeight * .53;
    if (!left && reserveLook) return false;
    return this.start(left ? 'move' : 'look', canvas, event);
  }

  update(event) {
    const row = this.pointers.get(event.pointerId);
    if (!row?.pad) return;
    if (!this.allowed()) { this.reset(); return; }
    const {clientX:x, clientY:y} = event;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    stop(event);
    const {kind, radius, pad} = row;
    if (Math.hypot(x - row.startX, y - row.startY) >= 5) row.moved = true;
    let dx, dy;
    if (kind === 'move') {
      dx = (x - row.cx) / radius;
      dy = (y - row.cy) / radius;
      const length = Math.hypot(dx, dy);
      const travel = Math.min(1, Math.max(0, (length - .11) / .89));
      const factor = travel * (.55 + .45 * travel) / (length || 1);
      dx *= factor; dy *= factor;
      // Push beyond the rim to run forward. A small hysteresis band avoids
      // alternating between speeds while a thumb rests on the threshold.
      const run = dy < -.64 && length > (row.running ? 1.19 : 1.4) && this.canRun();
      if (row.running !== run) pad.setAttribute('data-running', String(run));
      row.running = run;
      this.onMove(dx, -dy, run);
    } else {
      if (!row.moved) return;
      this.onLook(x - row.x, y - row.y);
      row.x = x; row.y = y;
      dx = (x - row.startX) / radius; dy = (y - row.startY) / radius;
    }
    const scale = .78 * radius / Math.max(1, Math.hypot(dx, dy));
    this.knob(pad, `translate(${Math.round(dx*scale)}px,${Math.round(dy*scale)}px)`);
  }

  knob(pad, transform) {
    const knob = pad.firstElementChild;
    if (knob?.style) knob.style.transform = transform;
  }

  end(event, cancelled = false) {
    const id = event.pointerId, row = this.pointers.get(id);
    if (!row?.pad) return false;
    stop(event);
    this.pointers.delete(id);
    this.owners.delete(row.kind);
    row.pad.setAttribute('data-active', 'false');
    this.knob(row.pad, '');
    if (row.kind === 'move') {
      if (row.floating && row.pad.style) {
        row.pad.style.transform = '';
        row.pad.style.pointerEvents = '';
      }
      row.pad.setAttribute('data-running', 'false');
      this.onMove(0, 0, false);
    } else if (cancelled) this.onLookCancel?.();
    try { row.element.releasePointerCapture?.(id); } catch (_) { /* Already released. */ }
    const tap = !row.moved && Math.hypot(event.clientX - row.startX, event.clientY - row.startY) < 5;
    if (!cancelled && row.floating && row.kind === 'look' && tap && this.allowed()) this.onTap(event);
    return true;
  }

  reset() {
    for (const pointerId of [...this.owners.values()]) this.end({pointerId}, true);
  }
}
