// Kupony: rabaty i vouchery do wykorzystania, z kodem i terminem ważności.
// Korzysta z funkcji z app.js i stock.js, wywoływanych dopiero po ich załadowaniu.
const COUPON_TABS = { active: 'Do wykorzystania', used: 'Wykorzystane', expired: 'Po terminie' };
const COUPON_SOON = 7; // ile dni przed końcem ważności ostrzegać
let coupons, couponTab = 'active', editingCoupon = null;

const persistCoupons = () => save('wsz.coupons', coupons);
const couponState = c => c.used ? 'used' : c.valid_until && c.valid_until < plus(0) ? 'expired' : 'active';
const endsSoon = c => couponState(c) === 'active' && Boolean(c.valid_until) && c.valid_until <= plus(COUPON_SOON);

// round, bo przy zmianie czasu doba ma 23 lub 25 godzin
function couponDaysLeft(c) {
  const days = Math.round((parse(c.valid_until) - parse(plus(0))) / 864e5);
  return days === 0 ? 'Ostatni dzień!' : days === 1 ? 'Został 1 dzień' : `${days < 5 ? 'Zostały' : 'Zostało'} ${days} dni`;
}

function couponsTile() {
  const active = coupons.filter(c => !c.deleted && couponState(c) === 'active');
  const soon = active.filter(endsSoon).length;
  if (soon) return { text: `${soon} ${plural(soon, 'kupon kończy', 'kupony kończą', 'kuponów kończy')} się wkrótce`, alert: true };
  return { text: active.length ? `${active.length} do wykorzystania` : 'Brak kuponów' };
}

function changeCoupon(c, patch) {
  c = coupons.find(x => x.id === c.id) ?? c; // synchronizacja mogła podmienić obiekt
  Object.assign(c, patch, { updated_at: new Date().toISOString(), dirty: true });
  persistCoupons(); render(); sync();
}

function couponDate(c) {
  if (!c.valid_until) return 'bez terminu';
  const date = label(c.valid_until);
  if (couponState(c) === 'expired') return `ważny był do ${date}`;
  return `ważny do ${date === 'Dziś' ? 'dziś' : date === 'Jutro' ? 'jutra' : date}`;
}

async function copyCode(button, code) {
  try { await navigator.clipboard.writeText(code); button.textContent = 'Skopiowano ✓'; }
  catch { prompt('Skopiuj kod:', code); return; }
  setTimeout(() => { button.textContent = `📋 ${code}`; }, 1500);
}

function renderCoupons() {
  const all = coupons.filter(c => !c.deleted);
  document.querySelector('#coupon-tabs').replaceChildren(...Object.entries(COUPON_TABS).map(([id, name]) => {
    const b = el('button', { type: 'button', textContent: `${name} (${all.filter(c => couponState(c) === id).length})`, onclick: () => { couponTab = id; render(); } });
    b.setAttribute('aria-pressed', couponTab === id);
    return b;
  }));
  // do wykorzystania: najpierw te, które kończą się najszybciej; pozostałe: od najnowszych
  const visible = all.filter(c => couponState(c) === couponTab).sort(couponTab === 'active'
    ? (a, b) => (a.valid_until || '9999').localeCompare(b.valid_until || '9999') || a.title.localeCompare(b.title, 'pl')
    : (a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
  document.querySelector('#coupon-empty').hidden = visible.length > 0;
  manualSort('coupons', visible);
  document.querySelector('#coupon-list').replaceChildren(...visible.map(c => {
    const li = draggable(el('li', { className: endsSoon(c) ? 'soon' : couponTab === 'active' ? '' : 'finished' }), c.id);
    const name = el('button', { type: 'button', className: 'name', onclick: () => openCoupon(c) });
    if (endsSoon(c)) name.append(el('b', { className: 'badge', textContent: `⏰ ${couponDaysLeft(c)}` }));
    name.append(el('span', { textContent: c.title }), el('small', { textContent: [c.shop, couponDate(c)].filter(Boolean).join(' · ') }));
    if (c.note) name.append(el('small', { textContent: c.note }));
    li.append(name);
    if (couponTab !== 'expired') li.append(el('button', { type: 'button', textContent: c.used ? 'Przywróć' : 'Wykorzystany', onclick: () => changeCoupon(c, { used: !c.used }) }));
    const links = el('div', { className: 'links' }), url = safeUrl(c.link);
    if (c.code) {
      const copy = el('button', { type: 'button', className: 'code', textContent: `📋 ${c.code}`, title: 'Skopiuj kod', onclick: () => copyCode(copy, c.code) });
      links.append(copy);
    }
    if (url) links.append(extLink('Otwórz stronę ↗', url));
    if (links.childElementCount) li.append(links);
    return li;
  }));
}

function openCoupon(c) {
  editingCoupon = c;
  const f = document.querySelector('#coupon-form').elements;
  for (const k of ['title', 'shop', 'code', 'valid_until', 'link', 'note']) f[k].value = c?.[k] ?? '';
  // podpowiedzi sklepów z wcześniejszych kuponów
  const shops = [...new Set(coupons.filter(x => !x.deleted && x.shop).map(x => x.shop))].sort((a, b) => a.localeCompare(b, 'pl'));
  document.querySelector('#coupon-shops').replaceChildren(...shops.map(value => el('option', { value })));
  document.querySelector('#coupon-delete').hidden = !c;
  document.querySelector('#coupon').showModal();
}

function initCoupons() {
  const dialog = document.querySelector('#coupon'), form = document.querySelector('#coupon-form');
  document.querySelector('#new-coupon').onclick = () => openCoupon(null);
  document.querySelector('#coupon-cancel').onclick = () => dialog.close();
  document.querySelector('#coupon-delete').onclick = () => {
    if (!confirm(`Usunąć kupon „${editingCoupon.title}”?`)) return;
    dialog.close(); changeCoupon(editingCoupon, { deleted: true });
  };
  form.onsubmit = () => {
    const f = form.elements, text = k => f[k].value.trim() || null;
    if (!text('title')) return;
    let c = editingCoupon && coupons.find(x => x.id === editingCoupon.id);
    if (!c) { c = { id: crypto.randomUUID(), used: false, deleted: false, created_at: new Date().toISOString() }; coupons.push(c); }
    changeCoupon(c, { title: text('title'), shop: text('shop'), code: text('code'), valid_until: f.valid_until.value || null, link: safeUrl(f.link.value), note: text('note') });
  };
}
