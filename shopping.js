// Lista zakupów: produkt, kategoria, sklep i ilość.
// Korzysta z funkcji z app.js i stock.js, wywoływanych dopiero po ich załadowaniu.
// Kolejność kategorii = kolejność na liście.
const SHOP_CATEGORIES = { produce: 'Warzywa i owoce', bakery: 'Pieczywo', dairy: 'Nabiał', meat: 'Mięso i ryby', frozen: 'Mrożonki', grocery: 'Spożywcze', drinks: 'Napoje', sweets: 'Słodycze i przekąski', household: 'Chemia', hygiene: 'Higiena', other: 'Inne' };
const SHOPS = ['Biedronka', 'Lidl'];
let shopping, shopFilter = '', editingShopItem = null;

const persistShopping = () => save('wsz.shopping', shopping);
const toBuy = () => shopping.filter(i => !i.deleted && !i.done);
const sameText = (a, b) => (a ?? '').toLocaleLowerCase('pl') === (b ?? '').toLocaleLowerCase('pl');

function shoppingTile() {
  const n = toBuy().length;
  return { text: n ? `${n} ${plural(n, 'produkt', 'produkty', 'produktów')} do kupienia` : 'Lista pusta' };
}

function changeShopItem(item, patch) {
  item = shopping.find(x => x.id === item.id) ?? item; // synchronizacja mogła podmienić obiekt
  Object.assign(item, patch, { updated_at: new Date().toISOString(), dirty: true });
  persistShopping(); render(); sync();
}

// sklepy: stałe plus wpisane wcześniej
function shopNames() {
  const names = [...SHOPS, ...shopping.filter(i => !i.deleted && i.shop).map(i => i.shop)];
  return names.filter((n, i) => names.findIndex(x => sameText(x, n)) === i);
}

function shopRow(item) {
  const li = draggable(el('li', { className: item.done ? 'done' : '' }), item.id, item.done);
  const check = el('input', { type: 'checkbox', checked: item.done, ariaLabel: `Kupione: ${item.title}`, onchange: () => changeShopItem(item, { done: check.checked }) });
  const name = el('button', { type: 'button', className: 'name', onclick: () => openShopItem(item) });
  name.append(el('span', { textContent: item.title }), el('small', { textContent: [item.shop, item.done && SHOP_CATEGORIES[item.category]].filter(Boolean).join(' · ') }));
  li.append(check, name, el('b', { textContent: `${Number(item.qty).toLocaleString('pl-PL')} ${item.unit}` }));
  return li;
}

function renderShopping() {
  const all = shopping.filter(i => !i.deleted);
  const shops = shopNames().filter(s => all.some(i => !i.done && sameText(i.shop, s)));
  if (shopFilter && !shops.some(s => sameText(s, shopFilter))) shopFilter = '';
  const chips = document.querySelector('#shop-filter');
  chips.hidden = !shops.length;
  chips.replaceChildren(...['', ...shops].map(shop => {
    const b = el('button', { type: 'button', textContent: shop || 'Wszystkie', onclick: () => {
      shopFilter = shop;
      document.querySelector('#shop-add').elements.shop.value = shop; // nowe pozycje trafiają do oglądanego sklepu
      render();
    } });
    b.setAttribute('aria-pressed', shop === shopFilter);
    return b;
  }));
  document.querySelector('#shop-names').replaceChildren(...shopNames().map(value => el('option', { value })));

  // pozycje bez sklepu można kupić wszędzie, więc widać je przy każdym filtrze
  const visible = all.filter(i => !shopFilter || !i.shop || sameText(i.shop, shopFilter))
    .sort((a, b) => a.title.localeCompare(b.title, 'pl'));
  manualSort('shopping', visible);
  const open = visible.filter(i => !i.done), bought = visible.filter(i => i.done);
  document.querySelector('#shop-empty').hidden = open.length > 0;
  document.querySelector('#shop-list').replaceChildren(...Object.entries(SHOP_CATEGORIES).flatMap(([id, label]) => {
    const items = open.filter(i => (Object.hasOwn(SHOP_CATEGORIES, i.category) ? i.category : 'other') === id);
    if (!items.length) return [];
    const list = el('ul', {});
    list.dataset.order = 'shopping';
    list.append(...items.map(shopRow));
    return [el('h2', { textContent: label }), list];
  }));
  const box = document.querySelector('#shop-done');
  box.hidden = !bought.length;
  box.querySelector('summary').textContent = `Kupione (${bought.length})`;
  box.querySelector('ul').replaceChildren(...bought.map(shopRow));
}

function openShopItem(item) {
  editingShopItem = item;
  const f = document.querySelector('#shop-form').elements;
  for (const k of ['title', 'category', 'shop', 'qty', 'unit']) f[k].value = item[k] ?? '';
  document.querySelector('#shop-item').showModal();
}

function initShopping() {
  const add = document.querySelector('#shop-add'), dialog = document.querySelector('#shop-item'), form = document.querySelector('#shop-form');
  const read = f => ({ title: f.title.value.trim(), category: f.category.value, shop: f.shop.value.trim() || null, qty: Number(f.qty.value) || 1, unit: f.unit.value });
  for (const f of [add, form]) f.elements.category.append(...Object.entries(SHOP_CATEGORIES).map(([value, textContent]) => el('option', { value, textContent })));
  add.elements.category.value = 'grocery';

  // znany produkt: podpowiadamy kategorię, sklep i jednostkę z ostatniego razu
  add.elements.title.onchange = () => {
    const f = add.elements;
    const last = shopping.filter(i => sameText(i.title, f.title.value.trim())).sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))[0];
    if (!last) return;
    f.category.value = last.category; f.unit.value = last.unit;
    if (!shopFilter) f.shop.value = last.shop ?? '';
  };
  add.onsubmit = e => {
    e.preventDefault();
    const data = read(add.elements);
    if (!data.title) return;
    const item = { id: crypto.randomUUID(), done: false, deleted: false, created_at: new Date().toISOString() };
    shopping.push(item);
    // kategoria i sklep zostają, żeby szybko dopisać kolejne
    add.elements.title.value = ''; add.elements.qty.value = 1;
    changeShopItem(item, data);
  };

  form.onsubmit = () => {
    const data = read(form.elements);
    if (data.title) changeShopItem(editingShopItem, data);
  };
  document.querySelector('#shop-cancel').onclick = () => dialog.close();
  document.querySelector('#shop-delete').onclick = () => { dialog.close(); changeShopItem(editingShopItem, { deleted: true }); };
  document.querySelector('#shop-clear').onclick = () => {
    const bought = shopping.filter(i => !i.deleted && i.done && (!shopFilter || !i.shop || sameText(i.shop, shopFilter)));
    if (!bought.length || !confirm(`Usunąć kupione pozycje (${bought.length})?`)) return;
    const updated_at = new Date().toISOString();
    bought.forEach(i => Object.assign(i, { deleted: true, updated_at, dirty: true }));
    persistShopping(); render(); sync();
  };
}
