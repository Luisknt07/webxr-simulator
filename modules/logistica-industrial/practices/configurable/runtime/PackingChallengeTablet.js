import boxPhysics from '../../../../../packages/physics/shared/packing-box.cjs';

const title = 'Reto de empaque';
const actionArea = {x: 24, y: 378, width: 852, height: 57};
export const productActionArea = {x: 280, y: 218, width: 455, height: 48};

export function clock(seconds) {
  const total = Math.max(0, Math.floor(seconds || 0));
  return Math.floor(total / 60) + ':' + String(total % 60).padStart(2, '0');
}

export function addPackingPage(sections, state) {
  if (!state?.available) return sections;
  const heading = state.phase === 'completed' ? 'Completado' : state.phase === 'running' ? 'En curso' : 'Por iniciar';
  const lines = [
    heading + ' · ' + clock(state.elapsed) + ' / objetivo ' + clock(state.targetSeconds),
    state.requiredBoxes + ' cajas de ' + state.unitsPerBox + ' unidades · ' + state.scanned + ' unidades registradas',
    state.sealed + ' cajas precintadas · ' + state.palletized + ' en el pallet' +
      (state.tapeRemaining === undefined ? '' : ' · Cinta para ' + state.tapeRemaining + ' cierres'),
    state.instruction
  ];
  return [sections[0], {name:title, lines}, ...sections.slice(1)];
}

const labels = {
  startPackingChallenge:'Iniciar reto', closePackingBox:'Cerrar solapas', tapePackingBox:'Aplicar cinta',
  openPackingBox:'Abrir solapas', untapePackingBox:'Retirar cinta'
};

export function packingControls(terminal, page, state) {
  if (page?.part !== 1 || (page.name !== title && page.name !== 'Lectura')) return null;
  const challenge = terminal.runtime.packingChallenge;
  if (!challenge) return null;
  const operate = terminal.canOperate();
  if (page.name === title && state?.phase === 'ready') {
    return {id:null, status:'Empieza con las cajas abiertas y vacías.', actions:operate ? ['startPackingChallenge'] : []};
  }
  const selection = terminal.selection;
  let product = !selection?.box && selection?.product?.packing && challenge.product(challenge.idOf(selection.product));
  if (page.name === title && state?.phase === 'running' && !challenge.boxes.has(challenge.idOf(product))) {
    product = challenge.product(state.readyBoxId);
  }
  if (!product?.packing) return null;
  const {packing} = product, id = challenge.idOf(product);
  const count = packing.items.size;
  let status, actions;
  if (packing.sealed) {
    status = 'Precintada · lista para trasladar';
    actions = ['untapePackingBox'];
  } else if (boxPhysics.isClosed(packing)) {
    status = 'Solapas cerradas · falta la cinta';
    actions = ['tapePackingBox', 'openPackingBox'];
  } else {
    status = 'Abierta · ' + count + (count === 1 ? ' unidad' : ' unidades');
    actions = ['closePackingBox'];
    if (state?.phase === 'running' && challenge.boxes.has(id) && count < state.unitsPerBox) {
      status += ' de ' + state.unitsPerBox + ' para el reto';
      actions = [];
    }
  }
  if (page.name === title) status = (terminal.runtime.productMetadata(product).sku || id) + ' · ' + status;
  return {id, status, actions:operate ? actions : []};
}

function perform(terminal, controls, action) {
  const challenge = terminal.runtime.packingChallenge;
  if (!terminal.canOperate() || !challenge) return;
  terminal.handNotice = '';
  try {
    if (action === 'startPackingChallenge') challenge.start();
    else challenge.requestBox(challenge.product(controls.id), action);
  } catch (error) { terminal.message = error.message; }
  terminal.lastSignature = '';
  terminal.refresh();
}

function rect(index, count) {
  const {x, y, width, height} = actionArea;
  const buttonWidth = (width - (count - 1) * 12) / count;
  return {x:x + index * (buttonWidth + 12), y, width:buttonWidth, height};
}

export function showPackingAction(terminal, controls) {
  if (!controls) return;
  if (!terminal.ctx.vrMode) {
    const row = terminal.dom.createElement('li');
    row.setAttribute('data-wms-packing-row', '');
    const status = terminal.dom.createElement('strong');
    status.textContent = controls.status;
    row.appendChild(status);
    for (const action of controls.actions) {
      const button = terminal.dom.createElement('button');
      button.type = 'button';
      button.setAttribute('data-wms-packing-action', action);
      button.textContent = labels[action];
      button.addEventListener('click', () => perform(terminal, controls, action));
      row.appendChild(button);
    }
    terminal.list.appendChild(row);
  } else {
    const {ctx} = terminal.screenSurface;
    ctx.fillStyle = '#cde7df'; ctx.font = 'bold 25px sans-serif';
    ctx.fillText(controls.status, 24, 362, 852);
    controls.actions.forEach((action, i) => {
      const {x,y,width,height} = rect(i,controls.actions.length);
      ctx.fillStyle = '#79dcc0'; ctx.fillRect(x,y,width,height);
      ctx.fillStyle = '#0f302d'; ctx.font = 'bold 27px sans-serif';
      ctx.fillText(labels[action],x+18,y+38,width-36);
    });
  }
}

export function pressPackingAction(terminal, x, y) {
  const controls = terminal.packingButtons;
  if (!controls) return false;
  const index = controls.actions.findIndex((_,i) => {
    const area = rect(i,controls.actions.length);
    return x >= area.x && x <= area.x+area.width && y >= area.y && y <= area.y+area.height;
  });
  if (index < 0) return false;
  perform(terminal, controls, controls.actions[index]);
  return true;
}
