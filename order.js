// Ręczna kolejność na listach: przytrzymaj pozycję i przeciągnij.
// Korzysta z funkcji z app.js, wywoływanych dopiero po ich załadowaniu.
const HOLD_MS = 400, SLOP = 10; // jak długo trzymać i ile palec może drgnąć
let orders, drag = null;

const persistOrders = () => save('wsz.orders', orders);
const orderIds = list => orders.find(o => o.id === list && !o.deleted)?.ids ?? [];

function saveOrder(list, ids) {
  let row = orders.find(o => o.id === list);
  if (!row) { row = { id: list, created_at: new Date().toISOString() }; orders.push(row); }
  Object.assign(row, { ids, deleted: false, updated_at: new Date().toISOString(), dirty: true });
  persistOrders();
}

// `items` są już posortowane automatycznie; ręczna kolejność wygrywa w obrębie grupy,
// a pozycje, których nikt jeszcze nie przesuwał, zostają za nimi w kolejności automatycznej
function manualSort(list, items, group = () => 0) {
  const at = new Map(orderIds(list).map((id, i) => [id, i]));
  return items.sort((a, b) => group(a) - group(b) || (at.get(a.id) ?? 1e9) - (at.get(b.id) ?? 1e9));
}

// oznacza <li> jako przesuwalne
function draggable(li, id, group = 0) {
  li.dataset.id = id; li.dataset.group = Number(group);
  return li;
}

// widoczne pozycje zamieniają się miejscami, ukryte przez filtry zostają, gdzie były
function mergeOrder(old, shown) {
  const full = [...new Set([...old, ...shown])], set = new Set(shown);
  let next = 0;
  return full.map(id => set.has(id) ? shown[next++] : id);
}

// przycisk powrotu do sortowania automatycznego pod listą, którą ktoś przestawił
function renderOrderButtons() {
  for (const b of document.querySelectorAll('.reset-order')) b.hidden = !orderIds(b.dataset.list).length;
}

const ownItems = () => [...drag.li.parentElement.children].filter(li => li.dataset.group === drag.li.dataset.group);

function startDrag() {
  const d = drag;
  d.active = true;
  d.before = ownItems().map(li => li.dataset.id).join();
  d.li.classList.add('dragging');
  navigator.vibrate?.(30);
  // przy górnej i dolnej krawędzi ekranu strona przewija się sama
  d.scroller = setInterval(() => {
    const step = d.y < 80 ? -12 : d.y > innerHeight - 80 ? 12 : 0;
    if (step) { scrollBy(0, step); moveDrag(d.y); }
  }, 30);
}

function moveDrag(y) {
  drag.y = y;
  const others = ownItems().filter(li => li !== drag.li);
  if (!others.length) return;
  const after = others.find(li => { const r = li.getBoundingClientRect(); return y < r.top + r.height / 2; });
  const parent = drag.li.parentElement, target = after ?? others.at(-1).nextSibling;
  if (drag.li.nextSibling !== target && drag.li !== target) parent.insertBefore(drag.li, target);
}

function press(target, x, y) {
  endDrag(false);
  if (target.closest('input,select,textarea')) return;
  const li = target.closest('li[data-id]');
  if (!li?.parentElement.dataset.order) return;
  drag = { li, x, y, active: false, timer: setTimeout(startDrag, HOLD_MS) };
}

function endDrag(keep) {
  if (!drag) return;
  const d = drag;
  clearTimeout(d.timer); clearInterval(d.scroller);
  if (!d.active) { drag = null; return; }
  d.li.classList.remove('dragging');
  const ids = ownItems().map(li => li.dataset.id), list = d.li.parentElement.dataset.order;
  drag = null;
  // puszczenie po przeciągnięciu nie może otworzyć pozycji
  const swallow = e => { e.stopPropagation(); e.preventDefault(); };
  addEventListener('click', swallow, true);
  setTimeout(() => removeEventListener('click', swallow, true), 100);
  if (keep && ids.join() !== d.before) {
    if (list.startsWith('goal:')) reorderGoalItems(list.slice(5), ids);
    else saveOrder(list, mergeOrder(orderIds(list), ids));
    render(); sync();
  } else render();
}

function initOrder() {
  addEventListener('touchstart', e => { if (e.touches.length === 1) press(e.target, e.touches[0].clientX, e.touches[0].clientY); else endDrag(false); }, { passive: true });
  addEventListener('touchmove', e => {
    if (!drag) return;
    const t = e.touches[0];
    // ruch przed upływem czasu to zwykłe przewijanie
    if (!drag.active) { if (Math.hypot(t.clientX - drag.x, t.clientY - drag.y) > SLOP) endDrag(false); return; }
    e.preventDefault();
    moveDrag(t.clientY);
  }, { passive: false });
  addEventListener('touchend', () => endDrag(true));
  addEventListener('touchcancel', () => endDrag(false));
  addEventListener('mousedown', e => { if (e.button === 0) press(e.target, e.clientX, e.clientY); });
  addEventListener('mousemove', e => {
    if (!drag) return;
    if (!drag.active) { if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > SLOP) endDrag(false); return; }
    e.preventDefault();
    moveDrag(e.clientY);
  });
  addEventListener('mouseup', () => endDrag(true));
  // długie przytrzymanie nie otwiera menu telefonu
  addEventListener('contextmenu', e => { if (drag) e.preventDefault(); });
  document.querySelectorAll('.reset-order').forEach(b => b.onclick = () => {
    saveOrder(b.dataset.list, []); render(); sync();
  });
}
