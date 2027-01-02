// Ekran główny z kafelkami i przechodzenie między modułami (adres: #todo, #shopping, #stock, #budget, #specials, #coupons, #goals, #pulpit, #health, #dates, #big).
// Nowy moduł = kolejny wpis tutaj i sekcja o tym samym id w index.html.
const MODULES = {
  pulpit: { name: 'Pulpit', icon: '📊', info: () => pulpitTile() },
  health: { name: 'Zdrowie', icon: '❤️', info: () => healthTile() },
  dates: { name: 'Ważne daty', icon: '📅', info: () => datesTile() },
  todo: {
    name: 'To-do', icon: '✅',
    info: () => {
      const n = tasks.filter(t => !t.deleted && !t.done && inTab(t, 'today')).length;
      return n ? { text: `Na dziś: ${n} ${plural(n, 'zadanie', 'zadania', 'zadań')}` } : { text: 'Na dziś nic do zrobienia' };
    }
  },
  shopping: { name: 'Zakupy', icon: '🛒', info: () => shoppingTile() },
  big: { name: 'Większe zakupy', icon: '🛍️', info: () => bigTile() },
  stock: {
    name: 'Magazyn', icon: '📦',
    info: () => {
      const n = stock.filter(p => !p.deleted && toOrder(p)).length;
      return n ? { text: `${n} ${plural(n, 'produkt', 'produkty', 'produktów')} do uzupełnienia`, alert: true } : { text: 'Zapasy uzupełnione' };
    }
  },
  budget: { name: 'Budżet', icon: '💰', info: () => budgetTile() },
  specials: { name: 'Wydatki specjalne', icon: '🗓️', info: () => specialsTile() },
  coupons: { name: 'Kupony', icon: '🎟️', info: () => couponsTile() },
  goals: {
    name: 'Postanowienia', icon: '🎯',
    info: () => {
      const all = goals.filter(g => !g.deleted);
      const due = all.filter(isDue).length;
      if (due) return { text: `${due} do weryfikacji`, alert: true };
      const active = all.filter(g => nextCheck(g)).length;
      return { text: active ? `${active} ${plural(active, 'aktywne', 'aktywne', 'aktywnych')}` : 'Brak aktywnych' };
    }
  }
};

// kolejność i widoczność kafelków: osobne dla każdego urządzenia
const tileLayout = () => load('wsz.tiles', { order: [], hidden: [] });
function moduleOrder() {
  const all = Object.keys(MODULES), saved = tileLayout().order.filter(id => all.includes(id));
  return [...saved, ...all.filter(id => !saved.includes(id))]; // nowe moduły trafiają na koniec
}
const shownModules = () => moduleOrder().filter(id => !tileLayout().hidden.includes(id));

function drawTileList() {
  const order = moduleOrder(), { hidden } = tileLayout();
  const store = patch => { save('wsz.tiles', { order, hidden, ...patch }); drawTileList(); renderHome(); };
  const move = (from, step) => {
    const next = [...order];
    [next[from], next[from + step]] = [next[from + step], next[from]];
    store({ order: next });
  };
  document.querySelector('#tile-list').replaceChildren(...order.map((id, i) => {
    const { name, icon } = MODULES[id], li = el('li', {}), label = el('label', {});
    const check = el('input', { type: 'checkbox', checked: !hidden.includes(id), onchange: () => store({ hidden: check.checked ? hidden.filter(x => x !== id) : [...hidden, id] }) });
    label.append(check, el('span', { textContent: `${icon} ${name}` }));
    const arrow = (text, step, title) => el('button', { type: 'button', textContent: text, ariaLabel: `${title}: ${name}`, disabled: !order[i + step], onclick: () => move(i, step) });
    li.append(label, arrow('▲', -1, 'Wyżej'), arrow('▼', 1, 'Niżej'));
    return li;
  }));
}

let openedFromHome = false;
const currentModule = () => { const id = location.hash.slice(1); return Object.hasOwn(MODULES, id) ? id : null; };

function plural(n, one, few, many) {
  if (n === 1) return one;
  return n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many;
}

function toggleMenu(show) {
  document.body.classList.toggle('menu-open', show);
  document.querySelector('#menu').setAttribute('aria-expanded', show);
}
document.querySelector('#menu').onclick = () => toggleMenu(!document.body.classList.contains('menu-open'));
document.querySelector('#shade').onclick = () => toggleMenu(false);
addEventListener('keydown', e => { if (e.key === 'Escape') toggleMenu(false); });

// pasek po lewej: przełączanie modułów bez wracania na ekran główny
function renderSide(open) {
  $('#side').hidden = !open;
  $('#menu').hidden = !open;
  // kropka na ☰, gdy inny moduł wymaga uwagi
  $('#menu').className = shownModules().some(id => id !== open && MODULES[id].info().alert) ? 'alert' : '';
  if (!open) toggleMenu(false);
  if (!open) return;
  $('#side').replaceChildren(...moduleOrder().filter(id => id === open || shownModules().includes(id)).map(id => {
    const m = MODULES[id];
    const { text, alert } = m.info();
    const link = el('a', { href: `#${id}`, className: alert ? 'alert' : '', title: text, onclick: e => {
      // zamiana wpisu w historii: „Wstecz” nadal prowadzi na ekran główny
      e.preventDefault(); toggleMenu(false); location.replace(`#${id}`);
    } });
    if (id === open) link.setAttribute('aria-current', 'page');
    link.append(el('span', { textContent: m.icon, ariaHidden: 'true' }), el('small', { textContent: m.name }));
    return link;
  }));
}

// „Dziś”: w jednym miejscu to, co wymaga uwagi (celowo bez kwot)
const TODAY_LIMIT = 5; // tyle pozycji z jednej grupy, resztę zliczamy
function todayItems() {
  const today = plus(0), when = d => d < today ? `po terminie: ${label(d)}` : label(d);
  const tasksNow = tasks.filter(t => !t.deleted && !t.done && inTab(t, 'today'))
    .sort((a, b) => a.due.localeCompare(b.due));
  manualSort('tasks', tasksNow);
  const taskRows = tasksNow
    .map(t => ({ icon: '✅', module: 'todo', title: t.title, note: when(t.due), late: t.due < today, done: () => setDone(tasks.find(x => x.id === t.id) ?? t, true) }));
  const month = thisMonth();
  const payments = unpaid(month).map(c => ({ title: c.name, date: dueDate(c, month), module: 'budget' })).filter(p => p.date <= plus(3))
    // wydatki specjalne: tydzień przed terminem, a nieodłożone w całości już 30 dni przed
    .concat(openSpecials().filter(s => specialUrgent(s) || s.due <= plus(7)).map(s => ({ title: s.title, date: s.due, module: 'specials' })))
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(p => ({ icon: '💰', module: p.module, title: p.title, note: when(p.date), late: p.date < today }));
  const ending = coupons.filter(c => !c.deleted && endsSoon(c)).sort((a, b) => a.valid_until.localeCompare(b.valid_until))
    .map(c => ({ icon: '🎟️', module: 'coupons', title: c.title, note: couponDaysLeft(c) }));
  const verify = goals.filter(g => !g.deleted && isDue(g)).map(g => ({ icon: '🎯', module: 'goals', title: g.title, note: 'do weryfikacji' }));
  const visits = visitsSoon().map(v => ({ icon: '🩺', module: 'health', title: v.title, note: visitWhen(v) }));
  const meds = medsLeft().map(m => ({ icon: '💊', module: 'health', title: m.title, note: 'do wzięcia', done: () => setTaken(m, true) }));
  return [datesToday(), visits, meds, taskRows, payments, ending, verify];
}

function renderToday() {
  const rows = todayItems().flatMap(group => {
    const links = group.slice(0, TODAY_LIMIT).map(item => {
      // zadania i leki można odhaczyć od razu; u reszty puste miejsce, żeby ikony były w jednej kolumnie
      const row = el('div', { className: item.late ? 'today-row late-item' : 'today-row' });
      const mark = item.done
        ? el('input', { type: 'checkbox', ariaLabel: `Zrobione: ${item.title}`, onchange: () => item.done() })
        : el('span', { ariaHidden: 'true' });
      const a = el('a', { href: `#${item.module}`, onclick: () => { openedFromHome = true; } });
      a.append(el('span', { textContent: item.icon, ariaHidden: 'true' }), el('b', { textContent: item.title }), el('small', { textContent: item.note }));
      row.append(mark, a);
      return row;
    });
    const more = group.length - links.length;
    if (more > 0) links.push(el('a', { href: `#${group[0].module}`, className: 'more', textContent: `+ jeszcze ${more}`, onclick: () => { openedFromHome = true; } }));
    return links;
  });
  const count = todayItems().reduce((n, group) => n + group.length, 0);
  const summary = document.querySelector('#today summary');
  summary.textContent = count ? `Dziś (${count})` : 'Dziś: nic pilnego ✓';
  // czerwono, gdy coś jest po terminie: widać to także po zwinięciu
  summary.className = todayItems().flat().some(item => item.late) ? 'behind' : '';
  document.querySelector('#today div').replaceChildren(...rows);
}

// kopia wszystkich danych do pliku na urządzeniu; nic nie wysyłamy
function downloadBackup() {
  const data = Object.fromEntries(COLLECTIONS.map(c => [c.table, c.get().filter(r => !r.deleted).map(({ dirty, ...r }) => r)]));
  const file = new Blob([JSON.stringify({ app: 'Wszechogarniacz', version: window.APP_VERSION, saved_at: new Date().toISOString(), data }, null, 2)], { type: 'application/json' });
  const link = el('a', { href: URL.createObjectURL(file), download: `wszechogarniacz-kopia-${plus(0)}.json` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}
document.querySelector('#backup').onclick = downloadBackup;
// „Dziś” domyślnie zwinięte; zapamiętujemy wybór (wywoływane z app.js, gdy load i save już są)
function initHome() {
  const box = document.querySelector('#today');
  box.open = load('wsz.todayOpen', false);
  box.ontoggle = () => save('wsz.todayOpen', box.open);
  document.querySelector('#tiles-edit').onclick = () => { drawTileList(); document.querySelector('#tiles').showModal(); };
  document.querySelector('#tiles-close').onclick = () => document.querySelector('#tiles').close();
}

function renderHome() {
  const open = currentModule();
  renderSide(open);
  const searching = renderSearch(!open);
  $('#home').hidden = $('#today').hidden = $('#backup').hidden = $('#tiles-edit').hidden = Boolean(open) || searching;
  if (!open) renderToday();
  renderPushButton();
  if (searching) document.querySelector('#push').hidden = true;
  document.querySelector('#push-note').hidden = Boolean(open);
  $('#back').hidden = !open;
  $('#heading').textContent = open ? MODULES[open].name : 'Wszechogarniacz';
  for (const id of Object.keys(MODULES)) document.getElementById(id).hidden = id !== open;
  $('#home').replaceChildren(...shownModules().map(id => {
    const m = MODULES[id];
    const { text, alert } = m.info();
    const tile = el('a', { href: `#${id}`, className: alert ? 'tile alert' : 'tile', onclick: () => { openedFromHome = true; } });
    tile.append(el('span', { className: 'icon', textContent: m.icon, ariaHidden: 'true' }), el('b', { textContent: m.name }), el('span', { textContent: text }));
    return tile;
  }));
}

// „←” cofa w historii, więc działa tak samo jak przycisk Wstecz w telefonie
document.querySelector('#back').onclick = () => {
  if (openedFromHome) history.back();
  else { history.replaceState(null, '', location.pathname); render(); }
};
addEventListener('hashchange', () => {
  document.querySelectorAll('dialog[open]').forEach(d => d.close());
  toggleMenu(false);
  if (!currentModule()) openedFromHome = false;
  render(); scrollTo(0, 0); sync();
});
