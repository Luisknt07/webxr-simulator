'use strict';

const VERSION = 1;
const safetySigns = require('../../../../../packages/render-three/src/SafetySigns.cjs');
const floorPaint = require('./floorPaint.cjs');
const LABELS = ['PRODUCCIÓN', 'CARGA', 'DESCARGA', 'INSPECCIÓN', 'PEATONES', 'ACOPIO', 'PRECAUCIÓN', 'MANTENER LIBRE'];
const MAX_TEXTS = 96;
const LIMITS = {walkways: 32, zones: 64, bays: 16, arrows: 96, labels: 48, signs: 64, crossings: 8, vehicleLanes:24,vehicleArrows:96,vehicleStops:16};
const point = (value, length) => {
  if (!Array.isArray(value) || value.length !== length || value.some(number => !Number.isFinite(number) || Math.abs(number) > 10000)) throw new Error('Coordenadas de señalización del piso inválidas.');
  return value.map(number => Object.is(number, -0) ? 0 : number);
};
function rectangle(value) { const result = point(value, 4); if (result[2] <= result[0] || result[3] <= result[1] || result[2] - result[0] > 500 || result[3] - result[1] > 500) throw new Error('Dimensiones de zona de piso inválidas.'); return result; }
function markingRectangle(value) {
  if (!Array.isArray(value) || value.length !== 5) return rectangle(value);
  const bounds = rectangle(value.slice(0, 4)), angle = value[4];
  if (![0, 90, 180, 270].includes(angle)) throw new Error('Las zonas rectangulares giran en pasos de 90°.');
  // Keep the world-aligned footprint used by circulation and facility sizing.
  return angle ? [...bounds, angle] : bounds;
}
function normalize(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || value.type !== 'industrialFloor' || value.version !== VERSION || Object.keys(value).some(key => !['type', 'version', 'bounds', 'floorY', 'texts', 'paintStrokes'].concat(Object.keys(LIMITS)).includes(key))) throw new Error('Presentación de piso no compatible.');
  if (!Number.isFinite(value.floorY) || Math.abs(value.floorY) > 1000) throw new Error('Altura del piso inválida.');
  const result = {type: 'industrialFloor', version: VERSION, bounds: rectangle(value.bounds), floorY: value.floorY};
  const texts = value.texts === undefined ? [] : value.texts;
  if (!Array.isArray(texts) || texts.length > MAX_TEXTS || texts.some(text => typeof text !== 'string' || !text.trim() || text.length > 64 || /[\u0000-\u001f\u007f]/.test(text))) throw new Error('Usa hasta ' + MAX_TEXTS + ' textos, de 1 a 64 caracteres cada uno.');
  if (texts.length) result.texts = texts.map(text => text.trim());
  if (value.paintStrokes !== undefined) {
    const strokes = floorPaint.normalize(value.paintStrokes);
    if (strokes.length) result.paintStrokes = strokes;
  }
  const labels = LABELS.concat(texts);
  Object.keys(LIMITS).forEach(key => {
    const entries = value[key] || []; if (!Array.isArray(entries) || entries.length > LIMITS[key]) throw new Error('Demasiadas marcas de piso: ' + key + '.');
    result[key] = entries.map(entry => {
      if (['walkways', 'zones', 'bays', 'crossings','vehicleLanes','vehicleStops'].includes(key)) return markingRectangle(entry);
      // Legacy five-value signs are floor decals. Seven-value signs append
      // [height above floorY, surface: 0 horizontal / 1 vertical]. Their
      // coordinates describe the supporting surface, not a floating centre.
      const arrow=key==='arrows'||key==='vehicleArrows',tuple = point(entry, arrow ? 3 : key === 'labels' ? 6 : Array.isArray(entry)&&entry.length===7 ? 7 : 5);
      const label = key === 'labels' ? tuple[5] : tuple[4];
      if (!arrow && (!Number.isInteger(label) || !labels[label])) throw new Error('Rótulo de piso desconocido.');
      if (key === 'labels' && (tuple[3] < .25 || tuple[3] > 8 || tuple[4] < .12 || tuple[4] > 3)) throw new Error('Tamaño del rótulo de piso inválido.');
      if (key === 'signs' && (!Number.isInteger(tuple[3]) || tuple[3] < 0 || tuple[3] >= safetySigns.TYPES.length)) throw new Error('Tipo de señal inválido.');
      if (key === 'signs' && tuple.length===7 && (tuple[5]<0||tuple[5]>1000||![0,1].includes(tuple[6]))) throw new Error('Superficie o altura del cartel inválida.');
      return tuple;
    });
  });
  return result;
}

/** One private atlas and eight indexed material batches. THREE is explicit so
 * server validation remains geometry-free and Node authoring uses the same
 * factory without loading a browser renderer or constructing an AudioContext. */
function createVisual(THREE, input, canvasFactory) {
  const plan = normalize(input), root = new THREE.Group(), batches = new Map(); root.name = 'Señalización industrial del piso';
  const labels = LABELS.concat(plan.texts || []);
  const columns = labels.length > 32 ? 8 : 4, cellWidth = 1024 / columns, cellHeight = columns === 8 ? 64 : 128;
  const atlasHeight = Math.pow(2, Math.ceil(Math.log2(Math.max(256, Math.ceil(labels.length / columns) * cellHeight))));
  // Surface paint / wall vinyl adds no freestanding obstacle to a route.
  root.userData.industrialFloorObstacleBounds = [];
  const palette = {joint: '#252b30', walkway: '#147a4b', yellow: '#ffcc00', white: '#ffffff', paint: '#ffffff', atlasWhite: '#ffffff', atlasDark: '#111820', signFace:'#ffffff'};
  const canvas = plan.labels.length || plan.signs.length ?
    canvasFactory ? canvasFactory() : typeof document !== 'undefined' && document.createElement ? document.createElement('canvas') : null : null;
  let atlas = null;
  if (canvas && canvas.getContext) {
    canvas.width = 1024; canvas.height = atlasHeight; const drawing = canvas.getContext('2d');
    if (drawing && drawing.fillText) {
      drawing.clearRect(0, 0, 1024, atlasHeight); drawing.textAlign = 'center'; drawing.textBaseline = 'middle';
      drawing.font = 'bold ' + (columns === 8 ? 24 : 38) + 'px Arial, sans-serif'; drawing.fillStyle = '#ffffff';
      labels.forEach((label, index) => drawing.fillText(label, (index % columns + .5) * cellWidth, (Math.floor(index / columns) + .5) * cellHeight, cellWidth - 12));
      atlas = new THREE.CanvasTexture(canvas); atlas.encoding = THREE.sRGBEncoding; atlas.minFilter = THREE.LinearMipmapLinearFilter; atlas.magFilter = THREE.LinearFilter; atlas.generateMipmaps = true; atlas.needsUpdate = true;
      atlas.anisotropy = 4; atlas.userData = {industrialFloorAtlas: true};
    }
  }
  const get = key => { if (!batches.has(key)) batches.set(key, {positions: [], normals: [], uv: [], colors:[], index: [], marks: []}); return batches.get(key); };
  const signColors = new Map();
  let mark = null;
  const eachMark = (type, draw) => (plan[type] || []).forEach((values, index) => {
    mark = {type, index};
    draw(values);
    mark = null;
  });
  const polygon = (key, vertices, normal = [0, 1, 0], uv, color) => {
    const batch = get(key), start = batch.positions.length / 3;
    if(color&&!signColors.has(color))signColors.set(color,new THREE.Color(color).convertSRGBToLinear().toArray());
    vertices.forEach((vertex, index) => { batch.positions.push(...vertex); batch.normals.push(...normal); batch.uv.push(...(uv ? uv[index] : [index > 1 ? 1 : 0, index === 1 || index === 2 ? 1 : 0])); if(color)batch.colors.push(...signColors.get(color)); });
    const first = batch.index.length / 3;
    for (let index = 1; index + 1 < vertices.length; index++) batch.index.push(start, start + index, start + index + 1);
    if (mark && batch.index.length / 3 > first) {
      const last = batch.marks.at(-1), end = batch.index.length / 3;
      if (last?.mark === mark && last.end === first) last.end = end;
      else batch.marks.push({mark, first, end});
    }
  };
  const quad = (key, x, z, width, depth, y, yaw = 0, uv) => {
    const cosine = Math.cos(yaw), sine = Math.sin(yaw), rotate = (dx, dz) => [x + dx * cosine + dz * sine, y, z - dx * sine + dz * cosine];
    polygon(key, [rotate(-width / 2, -depth / 2), rotate(-width / 2, depth / 2), rotate(width / 2, depth / 2), rotate(width / 2, -depth / 2)], [0, 1, 0], uv);
  };
  const rect = (key, box, y) => quad(key, (box[0] + box[2]) / 2, (box[1] + box[3]) / 2, box[2] - box[0], box[3] - box[1], y);
  const border = (box, key, y, thickness = .08) => {
    const width = box[2] - box[0], depth = box[3] - box[1], x = (box[0] + box[2]) / 2, z = (box[1] + box[3]) / 2;
    for (const side of [-1, 1]) { quad(key, x + side * (width - thickness) / 2, z, thickness, depth, y); quad(key, x, z + side * (depth - thickness) / 2, width - thickness * 2, thickness, y); }
  };
  const orientedRectangles = (box, draw) => {
    const angle = box[4] || 0, yaw = angle * Math.PI / 180;
    const x = (box[0] + box[2]) / 2, z = (box[1] + box[3]) / 2;
    const [width, depth] = [box[2] - box[0], box[3] - box[1]];
    const dims = angle % 180 ? [depth, width] : [width, depth];
    const c = Math.cos(yaw), s = Math.sin(yaw);
    draw(...dims, (key, offset, w, d, height) => quad(key, x + offset * c, z - offset * s, w, d, height, yaw));
  };
  const y = plan.floorY;
  get('joint');
  // Road paint shares the existing indexed material batches. At a junction,
  // omit internal rectangle edges so a connected lane has no false barriers.
  eachMark('vehicleLanes', lane => {
    rect('joint',lane,y+.005);
    for(const [axis,fixed,from,to,normal]of [[0,lane[0],lane[1],lane[3],-1],[0,lane[2],lane[1],lane[3],1],[1,lane[1],lane[0],lane[2],-1],[1,lane[3],lane[0],lane[2],1]]){
      const breaks=[from,to];for(const other of plan.vehicleLanes)for(const value of axis===0?[other[1],other[3]]:[other[0],other[2]])if(value>from&&value<to)breaks.push(value);breaks.sort((a,b)=>a-b);
      for(let i=1;i<breaks.length;i++){const a=breaks[i-1],b=breaks[i];if(b-a<1e-5)continue;const x=axis===0?fixed+normal*.02:(a+b)/2,z=axis===0?(a+b)/2:fixed+normal*.02;
        if(plan.vehicleLanes.some(other=>other!==lane&&x>=other[0]&&x<=other[2]&&z>=other[1]&&z<=other[3]))continue;
        quad('yellow',axis===0?fixed:(a+b)/2,axis===0?(a+b)/2:fixed,axis===0?.075:b-a,axis===0?b-a:.075,y+.012);
      }
    }
  });
  eachMark('walkways', box => {
    rect('walkway', box, y + .006);
    // Omit internal lines where two pedestrian rectangles meet, just as for
    // vehicle lanes: a route must not appear to stop at its own junction.
    for(const [axis,fixed,from,to,normal]of [[0,box[0],box[1],box[3],-1],[0,box[2],box[1],box[3],1],[1,box[1],box[0],box[2],-1],[1,box[3],box[0],box[2],1]]){
      const cuts=[from,to];for(const other of plan.walkways)for(const v of axis===0?[other[1],other[3]]:[other[0],other[2]])if(v>from&&v<to)cuts.push(v);cuts.sort((a,b)=>a-b);
      for(let i=1;i<cuts.length;i++){const a=cuts[i-1],b=cuts[i],x=axis===0?fixed+normal*.02:(a+b)/2,z=axis===0?(a+b)/2:fixed+normal*.02;if(b-a<1e-5||plan.walkways.some(other=>other!==box&&x>=other[0]&&x<=other[2]&&z>=other[1]&&z<=other[3]))continue;quad('white',axis===0?fixed:(a+b)/2,axis===0?(a+b)/2:fixed,axis===0?.055:b-a,axis===0?b-a:.055,y+.010);}
    }
  });
  // 45-degree black/yellow bands, clipped to each equipment perimeter.
  const hazardBand = (x,z,length,width,yaw) => {
    quad('yellow',x,z,length,width,y+.012,yaw);
    const clip=(points,limit,greater)=>{const out=[];for(let i=0;i<points.length;i++){const a=points[i],b=points[(i+1)%points.length],insideA=greater?a[0]>=limit:a[0]<=limit,insideB=greater?b[0]>=limit:b[0]<=limit;if(insideA)out.push(a);if(insideA!==insideB){const t=(limit-a[0])/(b[0]-a[0]);out.push([limit,a[1]+(b[1]-a[1])*t]);}}return out;};
    // Keep a continuous yellow perimeter. Long zones mark the first/last
    // ten stripe repetitions at either end instead of stretching them
    // across a whole warehouse edge or adding thousands of paint triangles.
    const period=.24,markedSpan=period*10,spans=length<=markedSpan*2?[[-length/2,length/2]]:[[-length/2,-length/2+markedSpan],[length/2-markedSpan,length/2]];
    for(const [from,to]of spans)for(let u=from-width;u<to+width;u+=period){let points=[[u-width/2,-width/2],[u+period/2-width/2,-width/2],[u+period/2+width/2,width/2],[u+width/2,width/2]];points=clip(clip(points,from,true),to,false);if(points.length>2)polygon('joint',points.reverse().map(([dx,dz])=>[x+dx*Math.cos(yaw)+dz*Math.sin(yaw),y+.014,z-dx*Math.sin(yaw)+dz*Math.cos(yaw)]));}
  };
  eachMark('zones', box => {const w=box[2]-box[0],d=box[3]-box[1],t=Math.min(.12,w/3,d/3),x=(box[0]+box[2])/2,z=(box[1]+box[3])/2;for(const side of [-1,1]){hazardBand(x,z+side*(d-t)/2,w,t,0);hazardBand(x+side*(w-t)/2,z,d-2*t,t,Math.PI/2);}});
  eachMark('bays', box => {
    border(box, 'yellow', y + .013, .085);
    orientedRectangles(box, (width, depth, stripe) => {
      if (depth > .2) for (const side of [-1, 1]) stripe('yellow', side * width * .25, .045, depth - .2, y + .013);
    });
  });
  eachMark('crossings', box => orientedRectangles(box, (width, depth, stripe) => {
    const count = Math.max(3, Math.floor(width / .5));
    for (let i = 0; i < count; i++) stripe('white', width * ((i + .5) / count - .5), Math.min(.28, width / count * .58), depth, y + .016);
  }));
  for (const [key, type] of [['white', 'arrows'], ['yellow', 'vehicleArrows']]) eachMark(type, ([x, z, yaw]) => {
    quad(key, x + .12 * Math.sin(yaw), z + .12 * Math.cos(yaw), .14, .72, y + .019, yaw);
    const cosine = Math.cos(yaw), sine = Math.sin(yaw), rotate = (dx, dz) => [x + dx * cosine + dz * sine, y + .019, z - dx * sine + dz * cosine];
    polygon(key, [rotate(-.34, -.20), rotate(.34, -.20), rotate(0, -.70)]);
  });
  eachMark('vehicleStops', box => rect('white', box, y + .021));
  eachMark('paintStrokes', stroke => {
    for (const path of floorPaint.paths(stroke)) {
      const sides = floorPaint.edges(path.points, stroke.width);
      for (let index = 1; index < sides.length; index++) {
        const [left, right] = sides[index - 1], [nextLeft, nextRight] = sides[index];
        polygon('paint', [left, right, nextRight, nextLeft].map(([x, z]) => [x, y + .018, z]), [0, 1, 0], undefined, path.color);
      }
    }
  });
  const atlasUV = index => { const x = index % columns / columns, top = Math.floor(index / columns) * cellHeight / atlasHeight, height = cellHeight / atlasHeight; return [[x, 1 - top], [x, 1 - top - height], [x + 1 / columns, 1 - top - height], [x + 1 / columns, 1 - top]]; };
  eachMark('labels', ([x, z, yaw, width, depth, label]) => {
    if(/^(ALTO|STOP)$/.test(labels[label])){
      // A red field makes the stop instruction distinct from a route arrow.
      const c=Math.cos(yaw),s=Math.sin(yaw),w=Math.max(width,depth)/2+.08,d=w,r=w*(2-Math.SQRT2);
      polygon('signFace',[[-w+r,-d],[-w,-d+r],[-w,d-r],[-w+r,d],[w-r,d],[w,d-r],[w,-d+r],[w-r,-d]].map(([dx,dz])=>[x+dx*c+dz*s,y+.021,z-dx*s+dz*c]),[0,1,0],undefined,safetySigns.COLORS.red);
    }
    quad('atlasWhite', x, z, width, depth, y + .023, yaw, atlasUV(label));
  });
  eachMark('signs', ([x,z,yaw,kind,label,height=.026,surface=0])=>{
    const cosine=Math.cos(yaw),sine=Math.sin(yaw),art=safetySigns.artwork(labels[label],kind);
    const normal=surface===1?[sine,0,cosine]:[0,1,0];
    const point=(dx,dy,offset)=>surface===1
      ?[x+dx*cosine+offset*sine,y+height+dy,z-dx*sine+offset*cosine]
      :[x+dx*cosine-dy*sine,y+height+offset,z-dx*sine-dy*cosine];
    // One outward reading face, millimetres from the actual substrate.
    art.polygons.forEach(({color,points,layer})=>polygon('signFace',points.map(([dx,dy])=>point(dx,dy,.001+layer*.0005)),normal,undefined,color));
    const tile=atlasUV(label),uv=[tile[1],tile[2],tile[3],tile[0]];
    polygon(art.textColor==='white'?'atlasWhite':'atlasDark',[point(-.245,-.18,.004),point(.625,-.18,.004),point(.625,.18,.004),point(-.245,.18,.004)],normal,uv);
  });
  const names = {joint: 'Carriles y franjas oscuras', walkway: 'Ruta peatonal verde mate', yellow: 'Pintura de seguridad amarilla', white: 'Cebras y flechas blancas', paint: 'Líneas pintadas', atlasWhite: 'Rótulos de piso y peatones', atlasDark: 'Rótulos de precaución y carga',signFace:'Señales de seguridad · pictogramas y colores'};
  batches.forEach((batch, key) => {
    if (!batch.positions.length) return;
    const geometry = new THREE.BufferGeometry(); geometry.setAttribute('position', new THREE.Float32BufferAttribute(batch.positions, 3)); geometry.setAttribute('normal', new THREE.Float32BufferAttribute(batch.normals, 3)); geometry.setAttribute('uv', new THREE.Float32BufferAttribute(batch.uv, 2)); geometry.setIndex(batch.index); geometry.computeBoundingBox(); geometry.computeBoundingSphere();
    if(batch.colors.length)geometry.setAttribute('color',new THREE.Float32BufferAttribute(batch.colors,3));
    const lettering = key.startsWith('atlas'), settings = {color: palette[key], side: lettering||key==='signFace' ? THREE.FrontSide : THREE.DoubleSide, transparent: lettering,alphaTest:lettering?.05:0,depthWrite:!lettering};
    if(batch.colors.length)settings.vertexColors=THREE.VertexColors;
    const material = lettering||key.startsWith('sign') ? new THREE.MeshBasicMaterial(settings) : new THREE.MeshStandardMaterial(Object.assign(settings, {roughness: .98, metalness: 0}));
    if (lettering||key.startsWith('sign')) material.toneMapped = false;
    material.color.convertSRGBToLinear(); material.userData.studioColorSpace = 'linear'; material.name = names[key]; if (lettering) { material.map = atlas; material.visible = !!atlas; }
    material.polygonOffset = true; material.polygonOffsetFactor = -1; material.polygonOffsetUnits = lettering ? -5 : key === 'white' ? -4 : key === 'yellow' ? -3 : key === 'walkway' ? -2 : -1;
    const mesh = new THREE.Mesh(geometry, material); mesh.name = names[key]; mesh.receiveShadow = !lettering&&!key.startsWith('sign'); mesh.castShadow = false; mesh.userData.industrialFloorMarking = true;mesh.renderOrder=lettering?3:key==='signFace'?1:0; root.add(mesh);
    if (batch.marks.length) mesh.userData.industrialFloorMarks = batch.marks;
  });
  root.userData.editorDefaultBehaviors = [{type: 'collision', enabled: false, mode: 'solid'}]; return root;
}

module.exports = {VERSION, LABELS, LIMITS, MAX_TEXTS, SIGN_TYPES:safetySigns.TYPES, paint: floorPaint, normalize, createVisual};
