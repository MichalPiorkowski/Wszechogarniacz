// Wyszukiwarka na ekranie głównym: jedno pole po wszystkich modułach. Wyniki bez kwot.
// Korzysta z funkcji z pozostałych plików, wywoływanych dopiero po ich załadowaniu.
const SEARCH_LIMIT = 30;
// bez wielkości liter i polskich znaków: „zarowka” znajdzie „Żarówkę”
const plain = text => String(text ?? '').toLocaleLowerCase('pl').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l');

// każdy wpis: gdzie prowadzi, co pokazać i w czym szukać
function searchEntries() {
  const live = list => list.filter(x => !x.deleted);
  const entry = (module, icon, title, note, extra, open) => ({ module, icon, title, note, text: plain([title, note, ...extra].join(' ')), open });
  const categoryName = id => budgetCategories.find(c => c.id === id)?.name ?? '';
  return [
    ...live(tasks).map(t => entry('todo', '✅', t.title, t.done ? 'zrobione' : label(t.due, t.bucket === 'backlog') || 'bez daty', [],
      () => { tab = Object.keys(TABS).find(id => inTab(t, id)) ?? tab; render(); })),
    ...live(shopping).map(i => entry('shopping', '🛒', i.title, [i.done ? 'kupione' : 'do kupienia', i.shop].filter(Boolean).join(' · '), [SHOP_CATEGORIES[i.category]],
      () => openShopItem(i))),
    ...live(purchases).map(p => entry('big', '🛍️', p.title, p.bought ? 'kupione' : PRIORITIES[p.priority], [p.note],
      () => openPurchase(p))),
    ...live(stock).map(p => entry('stock', '📦', p.name, `${WAREHOUSES[p.warehouse] ?? 'Bez magazynu'} · ${round(p.qty)} ${p.unit}`, [CATEGORIES[p.category]],
      () => openProduct(p))),
    ...live(budgetEntries).sort((a, b) => b.date.localeCompare(a.date)).map(e => entry('budget', '💰', e.note || categoryName(e.category_id) || 'Wpis',
      `${categoryName(e.category_id)} · ${shortDate(e.date)}`, (e.items ?? []).map(i => i.name),
      () => { budgetMonth = e.date.slice(0, 7); render(); openEntry(e); })),
    ...live(specials).map(s => entry('specials', '🗓️', s.title, s.done ? 'zapłacone' : label(s.due), [], () => openSpecial(s))),
    ...live(coupons).map(c => entry('coupons', '🎟️', c.title, [c.shop, COUPON_TABS[couponState(c)]].filter(Boolean).join(' · '), [c.code, c.note],
      () => { couponTab = couponState(c); render(); openCoupon(c); })),
    ...live(goals).map(g => entry('goals', '🎯', g.title, GOAL_CATEGORIES[g.category] ?? '', (g.items ?? []).map(i => i.title),
      () => openGoal(g))),
    ...live(dates).map(d => entry('dates', '📅', d.title, label(nextDate(d)), [d.note, DATE_KINDS[d.kind]?.[1]],
      () => { dateTab = 'own'; render(); openDate(d); })),
    ...live(health).map(r => entry('health', '❤️', r.title,
      r.kind === 'measure' ? `${measureText(r)} · ${label(r.date)}` : r.kind === 'visit' ? visitWhen(r) : 'lek', [r.note, HEALTH_TABS[r.kind]],
      () => { healthTab = r.kind; if (r.kind === 'measure') measureShown = r.title; render(); openHealth(r.kind, r); }))
  ];
}

function searchResult(item) {
  const a = el('a', { href: `#${item.module}`, onclick: () => {
    openedFromHome = true;
    // okno otwieramy po przejściu do modułu (zmiana adresu zamyka otwarte okna)
    addEventListener('hashchange', () => item.open(), { once: true });
  } });
  a.append(el('span', { textContent: item.icon, ariaHidden: 'true' }), el('b', { textContent: item.title }), el('small', { textContent: item.note }));
  return a;
}

// zwraca true, gdy coś jest wpisane: wtedy wyniki zastępują ekran główny
function renderSearch(home) {
  const input = document.querySelector('#search'), box = document.querySelector('#search-results');
  input.hidden = !home;
  const words = plain(input.value).split(/\s+/).filter(Boolean);
  const active = home && words.length > 0;
  box.hidden = !active;
  if (!active) return false;
  const found = searchEntries().filter(e => words.every(w => e.text.includes(w)));
  box.replaceChildren(...found.slice(0, SEARCH_LIMIT).map(searchResult));
  if (!found.length) box.append(el('small', { textContent: 'Nic nie znaleziono.' }));
  if (found.length > SEARCH_LIMIT) box.append(el('small', { textContent: `+ jeszcze ${found.length - SEARCH_LIMIT}. Wpisz coś dokładniej.` }));
  return true;
}
document.querySelector('#search').oninput = () => renderHome();
