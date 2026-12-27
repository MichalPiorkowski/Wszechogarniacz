// Magazyn: produkty z aktualną ilością i oczekiwanym zapasem.
// Korzysta z funkcji z app.js (load, save, el, sync), wywoływanych dopiero po jego załadowaniu.
const CATEGORIES = { chemia: 'Chemia', food: 'Spożywcze', other: 'Inne' };
let category = 'all', editing = null, module_ = 'todo';

const persistStock = () => save('wsz.stock', stock);
const missing = p => Number(p.qty) < Number(p.target);
const round = n => Math.round(n * 1000) / 1000;

function changeProduct(p, patch) {
  Object.assign(p, patch, { updated_at: new Date().toISOString(), dirty: true });
  persistStock(); render(); sync();
}

function renderStock() {
  const all = stock.filter(p => !p.deleted);
  const count = all.filter(missing).length;
  document.querySelectorAll('#modules button').forEach(b => {
    b.setAttribute('aria-pressed', b.dataset.module === module_);
    if (b.dataset.module === 'stock') b.textContent = count ? `Magazyn (${count} ⚠)` : 'Magazyn';
  });
  document.querySelector('#todo').hidden = module_ !== 'todo';
  document.querySelector('#stock').hidden = module_ !== 'stock';

  document.querySelector('#categories').replaceChildren(...Object.entries({ all: 'Wszystko', ...CATEGORIES }).map(([id, name]) => {
    const b = el('button', { type: 'button', textContent: name, onclick: () => { category = id; render(); } });
    b.setAttribute('aria-pressed', category === id);
    return b;
  }));
  const visible = all.filter(p => category === 'all' || p.category === category)
    .sort((a, b) => missing(b) - missing(a) || a.name.localeCompare(b.name, 'pl'));
  document.querySelector('#products').replaceChildren(...visible.map(p => {
    const li = el('li', { className: missing(p) ? 'missing' : '' });
    const name = el('button', { type: 'button', className: 'name', onclick: () => openProduct(p) });
    name.append(el('span', { textContent: p.name }),
      el('small', { textContent: `${round(p.qty)} / ${round(p.target)} ${p.unit}` + (missing(p) ? ` · brakuje ${round(p.target - p.qty)}` : '') }));
    const step = d => changeProduct(p, { qty: Math.max(0, round(Number(p.qty) + d)) });
    li.append(name,
      el('button', { type: 'button', textContent: '−', ariaLabel: 'Zmniejsz ilość', onclick: () => step(-1) }),
      el('button', { type: 'button', textContent: '+', ariaLabel: 'Zwiększ ilość', onclick: () => step(1) }));
    return li;
  }));
}

function openProduct(p) {
  editing = p;
  const f = document.querySelector('#product-form').elements;
  f.title.value = p?.name ?? '';
  f.category.value = p?.category ?? (category === 'all' ? 'chemia' : category);
  f.qty.value = p?.qty ?? '';
  f.target.value = p?.target ?? '';
  f.unit.value = p?.unit ?? 'szt.';
  document.querySelector('#product-delete').hidden = !p;
  document.querySelector('#product').showModal();
}

function initStock() {
  const dialog = document.querySelector('#product');
  const form = document.querySelector('#product-form');
  form.elements.category.append(...Object.entries(CATEGORIES).map(([v, n]) => el('option', { value: v, textContent: n })));
  document.querySelectorAll('#modules button').forEach(b => { b.onclick = () => { module_ = b.dataset.module; render(); }; });
  document.querySelector('#new-product').onclick = () => openProduct(null);
  document.querySelector('#product-cancel').onclick = () => dialog.close();
  document.querySelector('#product-delete').onclick = () => {
    if (!confirm(`Usunąć „${editing.name}” z magazynu?`)) return;
    dialog.close(); changeProduct(editing, { deleted: true });
  };
  form.onsubmit = () => {
    const f = form.elements;
    const name = f.title.value.trim();
    if (!name) return;
    let p = editing && stock.find(x => x.id === editing.id);
    if (!p) { p = { id: crypto.randomUUID(), deleted: false, created_at: new Date().toISOString() }; stock.push(p); }
    changeProduct(p, { name, category: f.category.value, unit: f.unit.value, qty: Number(f.qty.value), target: Number(f.target.value) });
  };
}

