const title = 'Reto de empaque';
const actionArea = {x: 24, y: 378, width: 852, height: 57};
export const productActionArea = {x: 280, y: 218, width: 455, height: 48};

function clock(seconds) {
  const total = Math.max(0, Math.floor(seconds || 0));
  return Math.floor(total / 60) + ':' + String(total % 60).padStart(2, '0');
}

export function addPackingPage(sections, state) {
  if (!state?.available) return sections;
  const heading = state.phase === 'completed' ? 'Completado' : state.phase === 'running' ? 'En curso' : 'Por iniciar';
  const lines = [
    heading + ' · ' + clock(state.elapsed) + ' / objetivo ' + clock(state.targetSeconds),
    state.requiredBoxes + ' cajas de ' + state.unitsPerBox + ' unidades · ' + state.scanned + ' unidades registradas',
    state.sealed + ' cajas precintadas · ' + state.palletized + ' en el pallet',
    state.instruction
  ];
  if (state.phase === 'running' && state.readyBoxId) lines.push('Escanea la etiqueta de la caja llena para precintarla.');
  return [sections[0], {name:title, lines}, ...sections.slice(1)];
}

export function selectedFullBox(terminal, state) {
  const product = terminal.selection?.product;
  const id = product?.record?.id || product?.sourceEntry?.id;
  return !!id && state?.phase === 'running' && !terminal.selection.box &&
    state.boxProgress.some(box => box.id === id && !box.sealed && box.count === state.unitsPerBox);
}

function actionText(terminal, state) {
  if (!terminal.canOperate()) return '';
  if (state.phase === 'ready') return 'Iniciar reto';
  if (state.phase === 'running' && selectedFullBox(terminal, state)) return 'Precintar caja escaneada';
  return '';
}

function perform(terminal) {
  const challenge = terminal.runtime.packingChallenge;
  const state = challenge?.status();
  if (!state?.available || !actionText(terminal, state)) return;
  try {
    if (state.phase === 'ready') challenge.start();
    else challenge.seal(terminal.selection.product);
  } catch (error) { terminal.message = error.message; }
  terminal.lastSignature = '';
  terminal.refresh();
}

export function showPackingAction(terminal, page, state) {
  const reading = page.name === 'Lectura' && page.part === 1;
  if (!state?.available || (page.name !== title && !(reading && selectedFullBox(terminal, state)))) return;
  const text = actionText(terminal, state);
  if (!terminal.ctx.vrMode && terminal.list) {
    let row = terminal.list.querySelector('[data-wms-packing-row]');
    if (!text) { row?.remove(); return; }
    if (!row) {
      row = terminal.dom.createElement('li');
      row.setAttribute('data-wms-packing-row', '');
      const button = terminal.dom.createElement('button');
      button.type = 'button';
      button.setAttribute('data-wms-packing-action', '');
      button.addEventListener('click', () => perform(terminal));
      row.appendChild(button);
      const card = reading && terminal.list.querySelector('.st-wms-product-card');
      if (card) card.after(row);
      else terminal.list.appendChild(row);
    }
    row.firstChild.textContent = text;
  } else if (text && terminal.screenSurface) {
    const {ctx, texture} = terminal.screenSurface;
    const {x, y, width, height} = reading ? productActionArea : actionArea;
    ctx.fillStyle = '#79dcc0'; ctx.fillRect(x, y, width, height);
    ctx.fillStyle = '#0f302d'; ctx.font = 'bold 27px sans-serif';
    ctx.fillText(text, x + 18, y + 38, width - 36);
    texture.needsUpdate = true;
  }
}

export function pressPackingAction(terminal, x, y) {
  const page = terminal.pages?.[terminal.page];
  const reading = page?.name === 'Lectura' && page.part === 1;
  if (page?.name !== title && !(reading && selectedFullBox(terminal, terminal.runtime.packingChallenge?.status()))) return false;
  const area = reading ? productActionArea : actionArea;
  if (x < area.x || x > area.x + area.width || y < area.y || y > area.y + area.height) return false;
  perform(terminal);
  return true;
}
