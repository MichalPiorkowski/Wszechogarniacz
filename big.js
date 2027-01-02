// Większe zakupy: rzeczy do kupienia kiedyś, z priorytetem i przybliżoną ceną.
// Korzysta z funkcji z app.js, budget.js (money, total) i specials.js, wywoływanych po ich załadowaniu.
const PRIORITIES = { 1: 'Pilne', 2: 'Ważne', 3: 'Kiedyś' };
let purchases, editingPurchase = null;

const persistPurchases = () => save('wsz.big', purchases);
const wanted = () => purchases.filter(p => !p.deleted && !p.bought);
const webLink = url => /^https?:\/\//i.test(url ?? '') ? url : null;

function bigTile() {
  const all = wanted(), urgent = all.filter(p => p.priority === 1).length;
  if (!all.length) return { text: 'Lista pusta' };
  return { text: urgent ? `${urgent} ${plural(urgent, 'pilny', 'pilne', 'pilnych')}` : `${all.length} na liście` }; // bez kwot na ekranie głównym
}

function changePurchase(p, patch) {
  p = purchases.find(x => x.id === p.id) ?? p; // synchronizacja mogła podmienić obiekt
  Object.assign(p, patch, { updated_at: new Date().toISOString(), dirty: true });
  persistPurchases(); render(); sync();
}

function buyPurchase(p) {
  const answer = prompt(`Ile kosztowało „${p.title}”? (można zostawić puste)`, p.price == null ? '' : String(p.price).replace('.', ','));
  if (answer === null) return;
  const sum = Number(answer.replace(/\s/g, '').replace(',', '.'));
  changePurchase(p, { bought: true, bought_at: plus(0), bought_price: answer.trim() && Number.isFinite(sum) ? sum : null });
}

// przenosi nazwę i cenę do Wydatków specjalnych; termin wybiera użytkownik
function planPurchase(p) {
  addEventListener('hashchange', () => {
    openSpecial(null);
    const dialog = document.querySelector('#special'), form = document.querySelector('#special-form');
    form.elements.title.value = p.title;
    form.elements.amount.value = p.price ?? '';
    const mark = () => changePurchase(p, { planned: true });
    form.addEventListener('submit', mark, { once: true });
    dialog.addEventListener('close', () => form.removeEventListener('submit', mark), { once: true });
  }, { once: true });
  location.hash = '#specials';
}

function purchaseItem(p) {
  const li = p.bought ? el('li', { className: 'finished' }) : draggable(el('li', {}), p.id, p.priority);
  const name = el('button', { type: 'button', className: 'name', onclick: () => openPurchase(purchases.find(x => x.id === p.id)) });
  const price = p.bought ? p.bought_price : p.price;
  name.append(el('span', { textContent: [p.title, price != null && money(price)].filter(Boolean).join(' · ') }));
  for (const line of [p.bought && `Kupione ${label(p.bought_at)}`, p.note, !p.bought && p.planned && 'Zaplanowane w Wydatkach specjalnych'])
    if (line) name.append(el('small', { textContent: line }));
  const actions = el('div', { className: 'verify' });
  const button = (textContent, onclick) => actions.append(el('button', { type: 'button', textContent, onclick }));
  if (p.bought) button('Cofnij', () => changePurchase(p, { bought: false, bought_at: null, bought_price: null }));
  else {
    button('Kupione', () => buyPurchase(p));
    if (!p.planned) button('Zaplanuj', () => planPurchase(p));
  }
  if (webLink(p.link)) actions.append(el('a', { textContent: 'Sklep ↗', href: p.link, target: '_blank', rel: 'noopener noreferrer' }));
  li.append(name, actions);
  return li;
}

function renderBig() {
  const all = manualSort('big', wanted().sort((a, b) => a.priority - b.priority || Date.parse(a.created_at) - Date.parse(b.created_at)), p => p.priority);
  const list = [];
  for (const [priority, title] of Object.entries(PRIORITIES)) {
    const group = all.filter(p => p.priority === Number(priority));
    if (!group.length) continue;
    const sum = total(group.map(p => p.price ?? 0));
    list.push(el('li', { className: 'day', textContent: [title, sum && money(sum)].filter(Boolean).join(' · ') }), ...group.map(purchaseItem));
  }
  document.querySelector('#big-list').replaceChildren(...list);
  document.querySelector('#big-empty').hidden = all.length > 0;
  const bought = purchases.filter(p => !p.deleted && p.bought).sort((a, b) => b.bought_at.localeCompare(a.bought_at));
  const box = document.querySelector('#big-done');
  box.hidden = !bought.length;
  box.querySelector('summary').textContent = `Kupione (${bought.length})`;
  box.querySelector('ul').replaceChildren(...bought.map(purchaseItem));
}

function openPurchase(p) {
  editingPurchase = p;
  const f = document.querySelector('#big-form').elements;
  for (const k of ['title', 'price', 'link', 'note']) f[k].value = p?.[k] ?? '';
  f.priority.value = p?.priority ?? 2;
  document.querySelector('#big-delete').hidden = !p;
  document.querySelector('#big-item').showModal();
}

function initBig() {
  const dialog = document.querySelector('#big-item'), form = document.querySelector('#big-form'), f = form.elements;
  f.priority.append(...Object.entries(PRIORITIES).map(([value, textContent]) => el('option', { value, textContent })));
  document.querySelector('#new-big').onclick = () => openPurchase(null);
  document.querySelector('#big-cancel').onclick = () => dialog.close();
  document.querySelector('#big-delete').onclick = () => {
    if (!confirm(`Usunąć „${editingPurchase.title}”?`)) return;
    dialog.close(); changePurchase(editingPurchase, { deleted: true });
  };
  form.onsubmit = () => {
    const title = f.title.value.trim();
    if (!title) return;
    let p = editingPurchase && purchases.find(x => x.id === editingPurchase.id);
    if (!p) { p = { id: crypto.randomUUID(), bought: false, planned: false, deleted: false, created_at: new Date().toISOString() }; purchases.push(p); }
    changePurchase(p, { title, price: f.price.value === '' ? null : Number(f.price.value), priority: Number(f.priority.value), link: f.link.value.trim() || null, note: f.note.value.trim() || null });
  };
}
