function element(parent, tag, value, className) {
  const node = document.createElement(tag);
  if (value != null) node.textContent = value;
  if (className) node.className = className;
  parent.append(node);
  return node;
}

function button(parent, text, handler, className) {
  const node = element(parent, 'button', text, className);
  node.type = 'button';
  node.addEventListener('click', handler);
  return node;
}

function nameField(parent, caption, initial = '') {
  const label = element(parent, 'label', caption);
  const input = element(label, 'input');
  input.type = 'text';
  input.maxLength = 80;
  input.value = initial;
  return input;
}

export default class SceneSavesPanel {
  constructor(progress) { this.progress = progress; }

  open() {
    if (this.dialog?.open) return;
    const dialog = this.dialog = element(document.fullscreenElement || document.body, 'dialog', null, 'st-scene-saves');
    const {ctx} = this.progress, studio = ctx.studio;
    const room = studio?.room;
    const opener = document.activeElement;
    const head = element(dialog, 'header');
    const title = element(head, 'h2', 'Escenas guardadas');
    title.id = 'st-scene-saves-title';
    dialog.setAttribute('aria-labelledby', title.id);
    button(head, 'Cerrar', () => this.close());
    this.status = element(dialog, 'p');
    this.status.setAttribute('role', 'status');
    if (room) {
      element(dialog, 'p', 'El progreso de esta sala se guarda en el servidor y se abre desde Mis sesiones recientes.');
      if (room.role === 'host') button(dialog, 'Guardar sala', () => this.act('save'), 'primary');
      button(dialog, 'Mis sesiones recientes', () => { this.close(); studio.open('rooms'); });
    } else {
      element(dialog, 'p', this.progress.description);
      const form = element(dialog, 'form');
      this.name = nameField(form, 'Nombre de la escena');
      this.name.placeholder = 'Opcional';
      const actions = element(form, 'div', null, 'st-save-actions');
      const save = element(actions, 'button', 'Guardar copia', 'primary');
      save.type = 'submit';
      form.addEventListener('submit', event => { event.preventDefault(); this.act('save', null, this.name.value); });
      button(actions, 'Nueva desde la original', () => this.act('new', null, this.name.value));
      this.list = element(dialog, 'ul');
      this.list.setAttribute('aria-label', 'Partidas de este escenario');
    }
    dialog.addEventListener('keydown', event => event.stopPropagation());
    dialog.addEventListener('keyup', event => event.stopPropagation());
    dialog.addEventListener('close', () => {
      dialog.remove();
      if (this.dialog === dialog) this.dialog = null;
      if (!studio) {
        ctx.publicDialogOpen = !!document.querySelector('dialog[open]');
        ctx.input?.reset();
      }
      if (opener?.isConnected) opener.focus({preventScroll:true});
    }, {once:true});
    if (document.pointerLockElement) document.exitPointerLock();
    dialog.showModal();
    if (!studio) ctx.publicDialogOpen = true;
    if (!room) this.act('status');
  }

  close() { if (this.dialog?.open) this.dialog.close(); }

  async act(action, id, name) {
    const dialog = this.dialog;
    if (!dialog?.open || this.progress.busy) return;
    dialog.querySelectorAll('button, input').forEach(node => { node.disabled = true; });
    try {
      const ok = await this.progress.run(action, id, name);
      if (dialog !== this.dialog || !dialog.open) return;
      if (action === 'resume' && ok) { this.close(); return; }
      this.status.textContent = this.progress.message;
      if (!this.progress.ctx.studio?.room) {
        if (ok && ['save','new'].includes(action)) this.name.value = '';
        this.renderList();
      }
    } finally {
      dialog.querySelectorAll('button, input').forEach(node => { node.disabled = false; });
    }
  }

  renderList() {
    this.list.replaceChildren();
    if (!this.progress.saves.length) element(this.list, 'li', 'Todavía no hay escenas guardadas.');
    for (const save of this.progress.saves) {
      const date = new Date(save.savedAt).toLocaleString();
      const name = save.name || 'Partida · ' + date;
      const row = element(this.list, 'li');
      element(row, 'strong', name);
      element(row, 'small', date);
      const actions = element(row, 'div', null, 'st-save-actions');
      button(actions, 'Abrir', () => this.act('resume', save.id));
      button(actions, 'Renombrar', () => {
        actions.replaceChildren();
        const field = nameField(actions, 'Nuevo nombre', name);
        const apply = () => {
          if (field.value.trim()) this.act('rename', save.id, field.value);
          else { field.setCustomValidity('Escribe un nombre.'); field.reportValidity(); }
        };
        field.addEventListener('input', () => field.setCustomValidity(''));
        field.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); apply(); } });
        button(actions, 'Guardar nombre', apply);
        button(actions, 'Cancelar', () => this.renderList());
        field.focus(); field.select();
      });
      button(actions, 'Duplicar', () => this.act('duplicate', save.id, name + ' (copia)'));
      button(actions, 'Eliminar', () => {
        actions.replaceChildren();
        element(actions, 'span', '¿Eliminar esta escena guardada?');
        button(actions, 'Cancelar', () => this.renderList()).focus();
        button(actions, 'Confirmar eliminación', () => this.act('delete', save.id), 'danger');
      });
    }
  }
}
