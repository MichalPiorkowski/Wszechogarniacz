// Postanowienia: termin od-do, kategoria i cykliczna weryfikacja.
const GOAL_CATEGORIES = { finance: 'Finanse', health: 'Zdrowie', growth: 'Rozwój', daily: 'Codzienność' };
const FREQUENCIES = { week: { name: 'tygodniowo', days: 7 }, month: { name: 'miesięcznie', months: 1 }, quarter: { name: 'kwartalnie', months: 3 }, year: { name: 'rocznie', months: 12 } };
// 1 = poniedziałek … 7 = niedziela
const WEEKDAYS = ['poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota', 'niedziela'];
let goals, goalCategory = 'all', editingGoal = null;

const persistGoals = () => save('wsz.goals', goals);
// wszystkie wiersze wysyłane razem muszą mieć te same pola
function upgradeGoal(g) { g.check_day ??= null; g.goal_count ??= null; g.progress ??= []; g.source ??= null; g.items ??= null; return g; }

function addPeriod(date, frequency) {
  const { days, months } = FREQUENCIES[frequency];
  if (days) return plus(days, parse(date));
  const d = parse(date);
  // 31 stycznia + miesiąc = ostatni dzień lutego, nie początek marca
  const last = new Date(d.getFullYear(), d.getMonth() + months + 1, 0).getDate();
  return iso(new Date(d.getFullYear(), d.getMonth() + months, Math.min(d.getDate(), last)));
}

// pierwszy wybrany dzień tygodnia w dniu `date` lub po nim
const onWeekday = (date, day) => plus((day - (parse(date).getDay() || 7) + 7) % 7, parse(date));

// data następnej weryfikacji; ostatnia wypada najpóźniej w dniu zakończenia, null = wszystko sprawdzone
function nextCheck(g) {
  const last = g.checks.at(-1)?.date;
  if (last && last >= g.date_to) return null;
  const from = last ?? g.date_from;
  let next;
  if (!g.check_day) next = addPeriod(from, g.frequency);
  // co tydzień: najbliższy wybrany dzień po ostatniej ocenie, żeby spóźnienie nie przesuwało o dwa tygodnie
  else if (g.frequency === 'week') next = onWeekday(plus(1, parse(from)), g.check_day);
  else next = onWeekday(addPeriod(from, g.frequency), g.check_day);
  return next < g.date_to ? next : g.date_to;
}
const isDue = g => { const n = nextCheck(g); return n !== null && n <= plus(0); };
const shortDate = d => parse(d).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short', year: 'numeric' });

function changeGoal(g, patch) {
  g = goals.find(x => x.id === g.id) ?? g; // synchronizacja mogła podmienić obiekt
  Object.assign(g, patch, { updated_at: new Date().toISOString(), dirty: true });
  persistGoals(); render(); sync();
}

function verify(g, ok) {
  changeGoal(g, { checks: [...g.checks.filter(c => c.date !== plus(0)), { date: plus(0), ok }] });
}

// postanowienia ilościowe: liczą się wpisy z datą w terminie postanowienia
const counted = g => g.progress.filter(e => !e.hidden && e.date >= g.date_from && e.date <= g.date_to).length;
const days = (a, b) => Math.round((parse(b) - parse(a)) / 864e5) + 1;

// ile powinno być zrobione do dziś przy równym tempie
function expected(g) {
  const passed = Math.min(Math.max(days(g.date_from, plus(0)), 0), days(g.date_from, g.date_to));
  return Math.floor(g.goal_count * passed / days(g.date_from, g.date_to));
}

function progressBlock(g) {
  const done = counted(g), diff = done - expected(g);
  const pace = done >= g.goal_count ? 'Cel osiągnięty 🎉'
    : plus(0) < g.date_from ? 'Jeszcze się nie zaczęło'
    : plus(0) > g.date_to ? `Zabrakło ${g.goal_count - done}`
    : diff < 0 ? `${-diff} za planem` : diff > 0 ? `${diff} przed planem` : 'Zgodnie z planem';
  const box = el('div', { className: 'progress' });
  const bar = el('progress', { max: g.goal_count, value: Math.min(done, g.goal_count) });
  const row = el('div', { className: 'row' });
  row.append(el('small', { textContent: `${done} / ${g.goal_count} · ${pace}`, className: diff < 0 && done < g.goal_count ? 'behind' : '' }),
    el('button', { type: 'button', textContent: '+ Zalicz', onclick: () => openLog(g) }));
  box.append(bar, row);
  if (g.source) box.append(el('small', { textContent: `Zalicza się automatycznie · ${SIMKL_SOURCES[g.source]}` }));
  return box;
}

// lista rzeczy do odhaczenia: postęp to liczba zaznaczonych pozycji
const openLists = new Set(); // rozwinięte listy zostają otwarte po odświeżeniu widoku
const linkingLists = new Set(); // listy, w których właśnie wybieramy tytuły z Simkl
function simklPicker(g, item) {
  const select = el('select', { ariaLabel: `Tytuł w Simkl: ${item.title}` });
  select.append(el('option', { value: 'none', textContent: 'bez powiązania' }),
    ...Object.entries(simkl.library).sort((a, b) => a[1].title.localeCompare(b[1].title, 'pl')).map(([value, x]) => el('option', { value, textContent: x.title })));
  select.value = item.simkl && simkl.library[item.simkl] ? item.simkl : 'none';
  select.onchange = () => {
    const now = goals.find(x => x.id === g.id);
    changeGoal(now, { items: now.items.map(x => x.id !== item.id ? x
      : select.value === 'none' ? { id: x.id, title: x.title, done: x.done, simkl: 'none' } : linkedItem(x, select.value)) });
  };
  return select;
}

// kolejność pozycji listy zapisuje się w samym postanowieniu
function reorderGoalItems(goalId, ids) {
  const g = goals.find(x => x.id === goalId);
  if (g) changeGoal(g, { items: ids.map(id => g.items.find(i => i.id === id)).filter(Boolean) });
}

function listBlock(g) {
  const done = g.items.filter(i => i.done).length, total = g.items.length;
  const box = el('div', { className: 'progress' });
  const details = el('details', { open: openLists.has(g.id) });
  details.ontoggle = () => { openLists[details.open ? 'add' : 'delete'](g.id); };
  const list = el('ul', { className: 'items' });
  list.dataset.order = `goal:${g.id}`;
  list.append(...g.items.map(item => {
    const li = draggable(el('li', { className: item.done ? 'done' : '' }), item.id), label = el('label', {});
    const check = el('input', { type: 'checkbox', checked: item.done, onchange: () => {
      const now = goals.find(x => x.id === g.id);
      changeGoal(now, { items: now.items.map(x => x.id === item.id ? { ...x, done: check.checked } : x) });
    } });
    const name = el('span', { textContent: item.title });
    if (item.simkl && item.simkl !== 'none') name.append(el('small', { textContent: `Odcinki: ${item.watched} / ${item.total || '?'}` }));
    label.append(check, name);
    li.append(label);
    if (linkingLists.has(g.id)) li.append(simklPicker(g, item));
    return li;
  }));
  details.append(el('summary', { textContent: `Lista: ${done} / ${total} · ${Math.round(done / total * 100)}%` + (done === total ? ' 🎉' : '') }), list);
  // ręczne powiązanie, gdy nazwa na liście różni się od tytułu w Simkl
  if (simkl?.library) details.append(el('button', { type: 'button', className: 'link-simkl', textContent: linkingLists.has(g.id) ? 'Gotowe' : '🔗 Powiąż z Simkl', onclick: () => {
    linkingLists[linkingLists.has(g.id) ? 'delete' : 'add'](g.id); render();
  } }));
  box.append(el('progress', { max: total, value: done }), details);
  return box;
}

// jedna linia = jedna pozycja; zaznaczenie zostaje przy pozycji o tej samej nazwie
function parseItems(text, old) {
  const left = [...(old ?? [])];
  return text.split('\n').map(line => line.trim()).filter(Boolean).map(title => {
    const at = left.findIndex(i => i.title === title);
    return at < 0 ? { id: crypto.randomUUID(), title, done: false } : left.splice(at, 1)[0];
  });
}

// lista zastępuje cel liczbowy, więc pokazujemy tylko jedno z nich
function toggleListFields() {
  const f = document.querySelector('#goal-form').elements, on = f.has_list.checked;
  f.items.closest('label').hidden = !on;
  f.goal_count.closest('label').hidden = on;
  f.source.closest('label').hidden = on || !SIMKL_ID;
  f.goal_count.required = !on && Boolean(f.source.value);
}

let loggingId = null;
function openLog(g) {
  loggingId = g.id;
  const f = document.querySelector('#log-form').elements;
  f.title.value = '';
  f.date.value = plus(0) > g.date_to ? g.date_to : plus(0);
  f.date.min = g.date_from; f.date.max = g.date_to;
  drawLog();
  document.querySelector('#log').showModal();
}

function drawLog() {
  const g = goals.find(x => x.id === loggingId);
  document.querySelector('#log-name').textContent = g.title;
  document.querySelector('#log-list').replaceChildren(...g.progress.filter(e => !e.hidden).sort((a, b) => b.date.localeCompare(a.date)).map(e => {
    const li = el('li', {});
    const name = el('span', { textContent: e.simkl ? '' : e.title || 'bez tytułu' });
    if (e.simkl) name.append(el('a', { textContent: e.title, href: `https://simkl.com/anime/${encodeURIComponent(e.simkl)}`, target: '_blank', rel: 'noopener noreferrer' }));
    li.append(name, el('small', { textContent: shortDate(e.date) }),
      el('button', { type: 'button', textContent: '✕', ariaLabel: 'Usuń wpis', onclick: () => {
        const now = goals.find(x => x.id === loggingId);
        // wpis z Simkl tylko ukrywamy, inaczej wróciłby przy następnym sprawdzeniu
        changeGoal(now, { progress: e.simkl ? now.progress.map(x => x.id === e.id ? { ...x, hidden: true } : x) : now.progress.filter(x => x.id !== e.id) }); drawLog();
      } }));
    return li;
  }));
}

function renderGoals() {
  document.querySelector('#goal-categories').replaceChildren(...Object.entries({ all: 'Wszystko', ...GOAL_CATEGORIES }).map(([id, name]) => {
    const b = el('button', { type: 'button', textContent: name, onclick: () => { goalCategory = id; render(); } });
    b.setAttribute('aria-pressed', goalCategory === id);
    return b;
  }));
  const rank = g => isDue(g) ? 0 : nextCheck(g) ? 1 : 2;
  const visible = goals.filter(g => !g.deleted && (goalCategory === 'all' || g.category === goalCategory))
    .sort((a, b) => rank(a) - rank(b) || (nextCheck(a) ?? a.date_to).localeCompare(nextCheck(b) ?? b.date_to));
  manualSort('goals', visible, rank);
  document.querySelector('#goal-list').replaceChildren(...visible.map(g => {
    const due = isDue(g), next = nextCheck(g), last = g.checks.at(-1);
    const li = draggable(el('li', { className: due ? 'due' : next ? '' : 'finished' }), g.id, rank(g));
    const name = el('button', { type: 'button', className: 'name', onclick: () => openGoal(g) });
    name.append(el('span', { textContent: g.title }),
      el('small', { textContent: `${GOAL_CATEGORIES[g.category]} · ${FREQUENCIES[g.frequency].name}${g.check_day ? ` (${WEEKDAYS[g.check_day - 1]})` : ''} · ${shortDate(g.date_from)} – ${shortDate(g.date_to)}` }),
      el('small', { textContent: due ? 'Czas na weryfikację' : next ? `Następna weryfikacja: ${shortDate(next)}` : 'Zakończone' }));
    if (last) name.append(el('small', { textContent: `Ostatnio (${shortDate(last.date)}): ${last.ok ? 'dobrze' : 'słabo'} · dobrze ${g.checks.filter(c => c.ok).length} z ${g.checks.length}` }));
    li.append(name);
    if (g.items?.length) li.append(listBlock(g));
    else if (g.goal_count) li.append(progressBlock(g));
    if (due) {
      const row = el('div', { className: 'verify' });
      row.append(el('button', { type: 'button', textContent: '✓ Idzie dobrze', onclick: () => verify(g, true) }),
        el('button', { type: 'button', textContent: '✗ Słabo', onclick: () => verify(g, false) }));
      li.append(row);
    }
    return li;
  }));
}

function openGoal(g) {
  editingGoal = g;
  const f = document.querySelector('#goal-form').elements;
  f.title.value = g?.title ?? '';
  f.category.value = g?.category ?? (goalCategory === 'all' ? 'finance' : goalCategory);
  f.frequency.value = g?.frequency ?? 'month';
  f.goal_count.value = g?.goal_count ?? '';
  f.source.value = g?.source ?? '';
  f.has_list.checked = Boolean(g?.items?.length);
  f.items.value = (g?.items ?? []).map(i => i.title).join('\n');
  toggleListFields();
  f.check_day.value = g ? g.check_day ?? '' : 6;
  f.date_from.value = g?.date_from ?? plus(0);
  f.date_to.value = g?.date_to ?? `${plus(31).slice(0, 4)}-12-31`;
  f.date_to.min = f.date_from.value;
  document.querySelector('#goal-delete').hidden = !g;
  document.querySelector('#goal').showModal();
}

function initGoals() {
  goals.forEach(upgradeGoal);
  const dialog = document.querySelector('#goal');
  const form = document.querySelector('#goal-form');
  const f = form.elements;
  const options = entries => entries.map(([v, n]) => el('option', { value: v, textContent: n }));
  f.category.append(...options(Object.entries(GOAL_CATEGORIES)));
  f.frequency.append(...options(Object.entries(FREQUENCIES).map(([v, x]) => [v, x.name])));
  f.check_day.append(...options([['', 'dowolny'], ...WEEKDAYS.map((n, i) => [i + 1, n])]));
  f.source.append(...options([['', 'ręcznie'], ...Object.entries(SIMKL_SOURCES)]));
  f.source.onchange = toggleListFields;
  f.has_list.onchange = toggleListFields;
  f.date_from.onchange = () => { f.date_to.min = f.date_from.value; };
  document.querySelector('#log-close').onclick = () => document.querySelector('#log').close();
  document.querySelector('#log-form').onsubmit = e => {
    e.preventDefault();
    const g = goals.find(x => x.id === loggingId), lf = e.target.elements;
    changeGoal(g, { progress: [...g.progress, { id: crypto.randomUUID(), date: lf.date.value, title: lf.title.value.trim() }] });
    lf.title.value = '';
    drawLog();
  };
  document.querySelector('#new-goal').onclick = () => openGoal(null);
  document.querySelector('#goal-cancel').onclick = () => dialog.close();
  document.querySelector('#goal-delete').onclick = () => {
    if (!confirm(`Usunąć postanowienie „${editingGoal.title}”?`)) return;
    dialog.close(); changeGoal(editingGoal, { deleted: true });
  };
  form.onsubmit = () => {
    const title = f.title.value.trim();
    if (!title) return;
    let g = editingGoal && goals.find(x => x.id === editingGoal.id);
    if (!g) { g = { id: crypto.randomUUID(), checks: [], progress: [], deleted: false, created_at: new Date().toISOString() }; goals.push(g); }
    const items = f.has_list.checked ? parseItems(f.items.value, g.items) : [];
    const list = items.length > 0;
    changeGoal(g, { title, items: list ? items : null, category: f.category.value, goal_count: list ? null : Number(f.goal_count.value) || null, source: list ? null : f.source.value || null, frequency: f.frequency.value, check_day: Number(f.check_day.value) || null, date_from: f.date_from.value, date_to: f.date_to.value });
    if (list || f.source.value) simklSync(true);
  };
}
