'use strict';

const THREE = require('three');
const {style, resolve} = require('../schema/info-messages.cjs');
const {material, outline, paint, round} = require('./SpatialPanel.cjs');

const ratio = .625;
const logicalWidth = 480;
const cornerRadius = 18;
const horizontalPadding = 25;
const lineWidth = logicalWidth - 2 * horizontalPadding;
const fontFamily = 'system-ui, sans-serif';

function signature(config) {
  return JSON.stringify([
    config.title, config.text, config.fontSize, config.color,
    config.messageType, config.backgroundColor, config.accentColor, config.backgroundOpacity
  ]);
}

function rgba(hex, alpha) {
  const value = parseInt(hex.slice(1), 16);
  return `rgba(${value >> 16},${value >> 8 & 255},${value & 255},${alpha})`;
}

function blend(background, accent) {
  const base = parseInt(background.slice(1), 16), tint = parseInt(accent.slice(1), 16);
  const channels = [16, 8, 0].map(shift => Math.round((base >> shift & 255) * .82 + (tint >> shift & 255) * .18));
  return '#' + channels.map(channel => channel.toString(16).padStart(2, '0')).join('');
}

function wrappedLines(context, text) {
  return String(text || '').split('\n').flatMap(paragraph => {
    const lines = [];
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const next = line ? line + ' ' + word : word;
      if (line && context.measureText(next).width > lineWidth) {
        lines.push(line);
        line = word;
      } else line = next;
      // Also wrap long identifiers and URLs with no word breaks.
      while (line.length > 1 && context.measureText(line).width > lineWidth) {
        let cut = line.length - 1;
        while (cut > 1 && context.measureText(line.slice(0, cut)).width > lineWidth) cut--;
        lines.push(line.slice(0, cut));
        line = line.slice(cut);
      }
    }
    lines.push(line);
    return lines;
  });
}

function fitLines(context, lines, capacity, draw) {
  lines.slice(0, capacity).forEach((line, index) => {
    if (index === capacity - 1 && lines.length > capacity) {
      while (line && context.measureText(line + '…').width > lineWidth) line = line.slice(0, -1);
      line += '…';
    }
    draw(line, index);
  });
}

function draw(canvas, config) {
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No se pudo preparar la tarjeta de información.');
  const height = logicalWidth * canvas.height / canvas.width;
  const scale = canvas.width / logicalWidth;
  const colors = style(config);
  if (context.setTransform) context.setTransform(scale, 0, 0, scale, 0, 0);
  let background = rgba(colors.backgroundColor, colors.backgroundOpacity);
  const gradient = context.createLinearGradient?.(0, 0, logicalWidth, height);
  if (gradient?.addColorStop) {
    gradient.addColorStop(0, rgba(blend(colors.backgroundColor, colors.accentColor), colors.backgroundOpacity));
    gradient.addColorStop(.65, background);
    gradient.addColorStop(1, background);
    background = gradient;
  }
  paint(context, logicalWidth, height, {radius: cornerRadius, fill: background, stroke: rgba(colors.accentColor, .62)});

  const top = height < 240 ? 15 : 21;
  const label = colors.label.toUpperCase();
  context.textBaseline = 'middle';
  context.textAlign = 'left';
  context.font = `700 12px ${fontFamily}`;
  round(context, horizontalPadding, top, context.measureText(label).width + 41, 25, 8,
    rgba(colors.accentColor, .13), rgba(colors.accentColor, .55));
  context.fillStyle = colors.accentColor;
  context.fillText(label, horizontalPadding + 30, top + 12.5);
  context.font = `800 16px ${fontFamily}`;
  context.fillText(colors.symbol, horizontalPadding + 9, top + 12.5);

  context.textBaseline = 'top';
  context.fillStyle = colors.color;
  const titleStart = top + 40;
  const titleSize = height < 240 ? 22 : 26;
  const titleLine = titleSize * 1.15;
  context.font = `750 ${titleSize}px ${fontFamily}`;
  const titles = config.title ? wrappedLines(context, config.title) : [];
  fitLines(context, titles, 2, (line, index) => context.fillText(line, horizontalPadding, titleStart + index * titleLine));
  const bodyStart = titleStart + Math.min(titles.length, 2) * titleLine + (titles.length ? 11 : 0);
  const available = height - bodyStart - 18;
  const preferredSize = Math.round(Math.max(14, Math.min(24, (config.fontSize || .05) * 400)));
  let size = preferredSize, lines;
  for (; size >= 11; size--) {
    context.font = `${size}px ${fontFamily}`;
    lines = wrappedLines(context, config.text);
    if (lines.length * size * 1.32 <= available || size === 11) break;
  }
  const capacity = Math.max(1, Math.floor(available / (size * 1.32)));
  fitLines(context, lines, capacity, (line, index) =>
    context.fillText(line, horizontalPadding, bodyStart + index * size * 1.32));
}

function hideMaterials(object, predicate) {
  const hidden = new Map();
  object.traverse(mesh => {
    if (!mesh.material || !predicate(mesh)) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    materials.forEach(surface => {
      if (!surface || hidden.has(surface)) return;
      hidden.set(surface, surface.visible);
      surface.visible = false;
    });
  });
  return () => hidden.forEach((visible, surface) => { surface.visible = visible; });
}

function hideBacking(object) {
  const data = object.userData;
  const behaviors = data.editorBehaviors || data.editorDefaultBehaviors || [];
  const panelFunctions = ['info', 'billboard', 'collision', 'sound', 'surfaceMaterial', 'surfaceWear'];
  if (!['box', 'plane'].includes(data.editorDescriptor?.type) ||
      behaviors.some(config => !panelFunctions.includes(config.type))) return () => {};
  // Conceal the board for a standalone message. A visual replacement or
  // equipment carrying an info component retains its own physical surfaces.
  return hideMaterials(object, mesh => mesh.name !== 'textMesh' &&
    !mesh.userData.editorRuntimeHelper && !mesh.userData.editorVisualOwnerId && !mesh.userData.editorGeometryReplaced);
}

function geometry(width, height, canvasAspect = ratio) {
  const plane = new THREE.PlaneBufferGeometry(width, height);
  const x = width / logicalWidth, y = height / (logicalWidth * canvasAspect);
  // Match the inset and rounded corners painted into the rectangular texture.
  plane.userData.spatialPanelOutline = outline(width - 2 * x, height - 2 * y, cornerRadius * x, cornerRadius * y);
  return plane;
}

function mount(object, authored, document, camera) {
  const config = authored.type === 'info' ? resolve(object, authored) : authored;
  object.updateWorldMatrix(true, true);
  const inverse = new THREE.Matrix4().getInverse(object.matrixWorld), bounds = new THREE.Box3();
  object.traverse(mesh => {
    if (!mesh.geometry || mesh.name === 'textMesh' || mesh.userData.editorRuntimeHelper || mesh.userData.editorGeometryReplaced) return;
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    bounds.union(mesh.geometry.boundingBox.clone().applyMatrix4(inverse.clone().multiply(mesh.matrixWorld)));
  });
  const span = bounds.getSize(new THREE.Vector3()), axis = new THREE.Vector3();
  const scaleX = Math.max(1e-6, axis.setFromMatrixColumn(object.matrixWorld, 0).length());
  const scaleY = Math.max(1e-6, axis.setFromMatrixColumn(object.matrixWorld, 1).length());
  const scaleZ = Math.max(1e-6, axis.setFromMatrixColumn(object.matrixWorld, 2).length());
  const contextual = config.presentation === 'contextual';
  const width = contextual ? (config.width || 1) / scaleX : span.x || 1;
  const height = contextual ? width * scaleX * ratio / scaleY : span.y || width * ratio;

  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = Math.round(canvas.width * THREE.Math.clamp(height * scaleY / (width * scaleX), .4, 1.25));
  draw(canvas, config);
  const texture = new THREE.CanvasTexture(canvas);
  texture.encoding = THREE.sRGBEncoding;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  const card = new THREE.Mesh(geometry(width, height, canvas.height / canvas.width), material(texture, {
    side: THREE.DoubleSide, alphaTest: .01, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2
  }));
  card.name = 'Mensaje · ' + (config.title || object.name);
  Object.assign(card.userData, {editorRuntimeHelper: true, editorNonCollidable: true});
  const front = bounds.isEmpty() ? 0 : bounds.max.z;
  bounds.getCenter(card.position);
  // Keep at least two millimetres of clearance on a thin authored board.
  card.position.z = front + Math.max(.015, .002 / scaleZ);
  const restoreText = hideMaterials(object, mesh => mesh.name === 'textMesh');
  const restoreBacking = config.type === 'info' ? hideBacking(object) : null;
  object.add(card);
  let disposed = false;
  const target = new THREE.Vector3();
  return {
    card,
    execute() {
      if (contextual) {
        // The editor keeps the preview at the same world width as the
        // floating card, including when the user resizes its anchor.
        const matrix = object.matrixWorld;
        card.scale.x = scaleX / Math.max(1e-6, axis.setFromMatrixColumn(matrix, 0).length());
        card.scale.y = scaleY / Math.max(1e-6, axis.setFromMatrixColumn(matrix, 1).length());
        card.position.z = front + Math.max(.015, .002 / Math.max(1e-6, axis.setFromMatrixColumn(matrix, 2).length()));
      }
      if (camera) card.lookAt(camera.getWorldPosition(target));
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      card.parent?.remove(card);
      restoreText();
      restoreBacking?.();
      texture.dispose();
      card.material.dispose();
      card.geometry.dispose();
    }
  };
}

function create(context, object, config, document) {
  if (config.presentation !== 'nearby') return mount(object, config, document);
  const restoreBacking = hideBacking(object);
  const point = new THREE.Vector3(), eye = new THREE.Vector3();
  const distance = config.revealDistance ?? 5, fade = config.fadeDistance ?? .75;
  let mounted;
  return {
    execute() {
      const xr = context.renderer?.xr;
      const camera = context.vrMode && xr?.getCamera ? xr.getCamera(context.camera) : context.camera;
      if (!camera) return;
      const gap = object.getWorldPosition(point).distanceTo(camera.getWorldPosition(eye));
      const opacity = THREE.Math.clamp((distance - gap) / fade, 0, 1);
      if (opacity > 0) {
        mounted = mounted || mount(object, config, document);
        mounted.card.visible = true;
        mounted.card.material.opacity = opacity;
      } else if (mounted) {
        mounted.card.visible = false;
        if (gap > distance + fade) {
          mounted.dispose();
          mounted = null;
        }
      }
    },
    dispose() {
      mounted?.dispose();
      restoreBacking();
    }
  };
}

module.exports = {ratio, geometry, draw, signature, hideBacking, mount, create};
