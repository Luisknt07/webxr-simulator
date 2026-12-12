import signs from '../../../render-three/src/SafetySigns.cjs';

export const presetText = (text, previous, next) => {
  const trimmed = String(text || '').trim();
  return !trimmed || trimmed === 'NUEVO TEXTO' || trimmed === signs.catalog[previous]?.text ?
    signs.catalog[next]?.text || trimmed : trimmed;
};

export function addSignOptions(select) {
  for (const [id, label] of signs.families) {
    const group = document.createElement('optgroup');
    group.label = label;
    for (const {family, kind, label: name} of signs.catalog) {
      if (family !== id) continue;
      const option = document.createElement('option');
      option.value = kind;
      option.textContent = name;
      group.appendChild(option);
    }
    select.appendChild(group);
  }
}

const searchText = text => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export default class FloorSignLibrary {
  constructor(parent, pick) {
    const root = this.node = document.createElement('div');
    root.className = 'ed-sign-library';
    parent.appendChild(root);
    const filter = document.createElement('div');
    filter.className = 'ed-sign-library-filter';
    root.appendChild(filter);
    const field = (text, tag) => {
      const label = document.createElement('label'), control = document.createElement(tag);
      label.textContent = text;
      label.appendChild(control);
      filter.appendChild(label);
      return control;
    };
    this.query = field('Buscar diseño', 'input');
    this.query.type = 'search';
    this.query.placeholder = 'Casco, alto, extintor…';
    this.category = field('Categoría', 'select');
    for (const [id, name] of [['all', 'Todas'], ...signs.families]) {
      const option = document.createElement('option');
      option.value = id;
      option.textContent = name;
      this.category.appendChild(option);
    }
    this.list = document.createElement('div');
    this.list.className = 'ed-sign-library-list';
    this.list.setAttribute('role', 'group');
    this.list.setAttribute('aria-label', 'Diseños de señales');
    this.empty = document.createElement('p');
    this.empty.className = 'ed-hint';
    this.empty.textContent = 'No hay diseños con esos filtros.';
    root.append(this.list, this.empty);
    this.cards = new Map();
    this.pick = pick;
    this.query.addEventListener('input', () => this.render());
    this.category.addEventListener('change', () => this.render());
  }

  select(kind) {
    if (this.kind === kind && this.cards.size) return;
    this.kind = kind;
    if (!this.cards.size) this.render();
    else this.sync();
  }

  sync() {
    for (const [id, card] of this.cards) card.setAttribute('aria-pressed', String(id === this.kind));
  }

  card(preset) {
    if (this.cards.has(preset.kind)) return this.cards.get(preset.kind);
    const card = document.createElement('button'), icon = document.createElement('canvas'), label = document.createElement('span');
    card.className = 'ed-button ed-sign-library-card';
    card.type = 'button';
    card.dataset.signKind = preset.kind;
    icon.width = icon.height = 64;
    icon.setAttribute('aria-hidden', 'true');
    const drawing = icon.getContext('2d');
    if (drawing) signs.paintIcon(drawing, 64, preset.kind);
    label.textContent = preset.label;
    card.append(icon, label);
    card.addEventListener('click', () => { this.select(preset.kind); this.pick(preset.kind); });
    this.cards.set(preset.kind, card);
    return card;
  }

  render() {
    const query = searchText(this.query.value.trim()), family = this.category.value;
    const matching = signs.catalog.filter(item => (family === 'all' || item.family === family) &&
      (!query || searchText(item.label).includes(query)));
    this.list.replaceChildren(...matching.map(item => this.card(item)));
    this.empty.hidden = Boolean(matching.length);
    this.sync();
  }
}
