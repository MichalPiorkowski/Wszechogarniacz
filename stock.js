// Magazyn: produkty z aktualną ilością i oczekiwanym zapasem.
// Korzysta z funkcji z app.js (load, save, el, sync), wywoływanych dopiero po jego załadowaniu.
const CATEGORIES = { chemia: 'Chemia', food: 'Spożywcze', other: 'Inne' };
let category = 'all', warehouse = 'all', editing = null;
const WAREHOUSES = { 1: 'Magazyn 1', 2: 'Magazyn 2', 3: 'Magazyn 3', 4: 'Piwnica' };

const persistStock = () => save('wsz.stock', stock);

const SEARCH = {
  Pepper: q => `https://www.pepper.pl/search?q=${encodeURIComponent(q)}`,
  Blix: q => `https://blix.pl/szukaj/?szukaj=${encodeURIComponent(q)}`,
  Ceneo: q => `https://www.ceneo.pl/;szukaj-${encodeURIComponent(q).replace(/%20/g, '+')}`
};

function upgradeProduct(p) {
  p.warehouse ??= null; p.promo_url ??= null; p.promo_price ??= null; p.promo_until ??= null;
  p.ordered ??= false;
  return p;
}
// tylko adresy http(s); wszystko inne (np. javascript:) odrzucamy
const safeUrl = s => { try { const u = new URL(s); return /^https?:$/.test(u.protocol) ? u.href : null; } catch { return null; } };
const hasPromo = p => Boolean(p.promo_url || p.promo_price != null || p.promo_until) && !(p.promo_until && p.promo_until < plus(0));
const extLink = (text, href, className = '') => el('a', { textContent: text, href, className, target: '_blank', rel: 'noopener noreferrer' });

function promoText(p) {
  return ['Promocja',
    p.promo_price != null && `${Number(p.promo_price).toLocaleString('pl-PL', { minimumFractionDigits: 2 })} zł`,
    p.promo_until && `do ${parse(p.promo_until).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' })}`
  ].filter(Boolean).join(' ');
}
const missing = p => Number(p.qty) < Number(p.target);
const toOrder = p => missing(p) && !p.ordered; // brakuje i jeszcze nie zamówione
// jaka część oczekiwanego zapasu jest na stanie; bez oczekiwanego zapasu produkt trafia na koniec
const level = p => Number(p.target) > 0 ? Number(p.qty) / Number(p.target) : Number.MAX_VALUE;
const round = n => Math.round(n * 1000) / 1000;

function changeProduct(p, patch) {
  p = stock.find(x => x.id === p.id) ?? p; // synchronizacja mogła podmienić obiekt
  // dostawa: gdy ilość rośnie i nic już nie brakuje, oznaczenie zamówienia znika
  const delivered = Number(patch.qty) > Number(p.qty) && Number(patch.qty) >= Number(patch.target ?? p.target);
  Object.assign(p, patch, delivered && { ordered: false }, { updated_at: new Date().toISOString(), dirty: true });
  persistStock(); render(); sync();
}

function renderStock() {
  const all = stock.filter(p => !p.deleted);
  document.querySelector('#categories').replaceChildren(...Object.entries({ all: 'Wszystko', ...CATEGORIES }).map(([id, name]) => {
    const b = el('button', { type: 'button', textContent: name, onclick: () => { category = id; render(); } });
    b.setAttribute('aria-pressed', category === id);
    return b;
  }));
  document.querySelector('#warehouses').replaceChildren(...[['all', 'Wszystkie'], ...Object.entries(WAREHOUSES)].map(([id, name]) => {
    const b = el('button', { type: 'button', textContent: name, onclick: () => { warehouse = id; render(); } });
    b.setAttribute('aria-pressed', warehouse === id);
    return b;
  }));
  const visible = all.filter(p => (category === 'all' || p.category === category) && (warehouse === 'all' || String(p.warehouse) === warehouse))
    .sort((a, b) => toOrder(b) - toOrder(a) || missing(b) - missing(a) || level(a) - level(b) || a.name.localeCompare(b.name, 'pl'));
  const group = p => toOrder(p) ? 0 : missing(p) ? 1 : 2;
  manualSort('stock', visible, group);
  document.querySelector('#products').replaceChildren(...visible.map(p => {
    const li = draggable(el('li', { className: p.ordered ? 'ordered' : missing(p) ? 'missing' : '' }), p.id, group(p));
    const name = el('button', { type: 'button', className: 'name', onclick: () => openProduct(p) });
    name.append(el('span', { textContent: p.name }),
      el('small', { textContent: WAREHOUSES[p.warehouse] ?? 'Bez magazynu' }),
      el('small', { textContent: `${round(p.qty)} / ${round(p.target)} ${p.unit}` + (missing(p) ? ` · brakuje ${round(p.target - p.qty)}` : '') + (p.ordered ? ' · zamówione' : '') }));
    const step = d => changeProduct(p, { qty: Math.max(0, round(Number(p.qty) + d)) });
    li.append(name,
      el('button', { type: 'button', textContent: '−', ariaLabel: 'Zmniejsz ilość', onclick: () => step(-1) }),
      el('button', { type: 'button', textContent: '+', ariaLabel: 'Zwiększ ilość', onclick: () => step(1) }));
    const links = el('div', { className: 'links' });
    const ordered = el('input', { type: 'checkbox', checked: p.ordered, onchange: () => changeProduct(p, { ordered: ordered.checked }) });
    const orderedLabel = el('label', { className: 'ordered-check' });
    orderedLabel.append(ordered, 'Zamówione');
    links.append(orderedLabel, toListButton(p));
    if (hasPromo(p)) {
      const url = safeUrl(p.promo_url);
      links.append(url ? extLink(`${promoText(p)} ↗`, url, 'promo') : el('span', { className: 'promo', textContent: promoText(p) }));
    }
    const search = el('div', { className: 'search' });
    search.append(...Object.entries(SEARCH).map(([n, make]) => extLink(n, make(p.name))));
    links.append(search);
    li.append(links);
    return li;
  }));
}

// produkt z Magazynu na listę zakupów: brakująca ilość, a gdy nic nie brakuje, to 1
function toListButton(p) {
  const listed = toBuy().some(i => sameText(i.title, p.name));
  return el('button', { type: 'button', className: 'to-list', disabled: listed, textContent: listed ? '✓ Na liście' : '🛒 Na listę', onclick: () => {
    // kategoria i sklep z poprzednich zakupów tego produktu
    const last = shopping.filter(i => sameText(i.title, p.name)).sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))[0];
    const item = { id: crypto.randomUUID(), done: false, deleted: false, created_at: new Date().toISOString() };
    shopping.push(item);
    changeShopItem(item, {
      title: p.name, category: last?.category ?? { food: 'grocery', chemia: 'household' }[p.category] ?? 'other',
      shop: last?.shop ?? null, qty: missing(p) ? round(p.target - p.qty) : 1, unit: p.unit
    });
  } });
}

function openProduct(p, sharedUrl) {
  editing = p;
  const f = document.querySelector('#product-form').elements;
  f.title.value = p?.name ?? '';
  f.category.value = p?.category ?? (category === 'all' ? 'chemia' : category);
  f.warehouse.value = p ? p.warehouse ?? '' : (warehouse === 'all' ? '1' : warehouse);
  f.qty.value = p?.qty ?? '';
  f.target.value = p?.target ?? '';
  f.unit.value = p?.unit ?? 'szt.';
  // nieaktualnej promocji nie pokazujemy też w formularzu
  const promo = p && hasPromo(p) && !sharedUrl;
  f.promo_url.value = sharedUrl ?? (promo ? p.promo_url ?? '' : '');
  f.promo_price.value = promo ? p.promo_price ?? '' : '';
  f.promo_until.value = promo ? p.promo_until ?? '' : '';
  document.querySelector('#product-delete').hidden = !p;
  document.querySelector('#product').showModal();
}

// link wysłany do aplikacji przez androidowe „Udostępnij”
async function receiveShare() {
  let q = new URLSearchParams(location.search);
  if (!['title', 'text', 'url', 'share'].some(k => q.has(k))) return;
  history.replaceState(null, '', location.pathname);
  if (q.has('share')) {
    // treść odłożył service worker (sw.js)
    const inbox = await caches.open('share-inbox'), saved = await inbox.match('share');
    await inbox.delete('share');
    if (!saved) return;
    const data = await saved.json();
    if (data.file || /^Suma PLN\s/m.test(data.text)) {
      history.replaceState(null, '', '#budget');
      render();
      openReceipt();
      if (!data.file) return readReceipt(data.text);
      if (data.file.text.trim()) return readReceipt(data.file.text, data.file.name);
      return receiptInfo(`Udostępniony plik ${data.file.name} dotarł bez treści. W aplikacji Pliki przenieś go do innego folderu, np. Dokumenty, i wybierz go tutaj. Możesz też otworzyć plik i wkleić tu jego treść.`, true);
    }
    q = new URLSearchParams({ title: data.title, text: data.text, url: data.url });
  }
  const found = [q.get('url'), q.get('text'), q.get('title')].join(' ').match(/https?:\/\/\S+/);
  const url = found && safeUrl(found[0]);
  history.replaceState(null, '', '#stock'); render(); // bez zdarzenia hashchange, które zamknęłoby okno
  const products = stock.filter(p => !p.deleted).sort((a, b) => a.name.localeCompare(b.name, 'pl'));
  if (!url || !products.length) return alert(url ? 'Najpierw dodaj produkt w Magazynie.' : 'W udostępnionej treści nie ma linku.');
  const dialog = document.querySelector('#share');
  document.querySelector('#share-url').textContent = url;
  document.querySelector('#share-list').replaceChildren(...products.map(p =>
    el('button', { type: 'button', textContent: p.name, onclick: () => { dialog.close(); openProduct(p, url); } })));
  dialog.showModal();
}

function initStock() {
  stock.forEach(upgradeProduct);
  document.querySelector('#share-cancel').onclick = () => document.querySelector('#share').close();
  const dialog = document.querySelector('#product');
  const form = document.querySelector('#product-form');
  form.elements.category.append(...Object.entries(CATEGORIES).map(([v, n]) => el('option', { value: v, textContent: n })));
  form.elements.warehouse.append(...Object.entries(WAREHOUSES).map(([v, n]) => el('option', { value: v, textContent: n })));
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
    changeProduct(p, { name, category: f.category.value, warehouse: Number(f.warehouse.value), unit: f.unit.value, qty: Number(f.qty.value), target: Number(f.target.value),
      promo_url: safeUrl(f.promo_url.value), promo_price: f.promo_price.value === '' ? null : Number(f.promo_price.value), promo_until: f.promo_until.value || null });
  };
}

