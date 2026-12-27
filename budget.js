// Budżet: kategorie z planem na każdy miesiąc, wpisy (wydatki i przychody) oraz płatności z terminem.
// Kategorie i kwoty są tylko w bazie użytkownika. Nie wpisuj ich tutaj: repozytorium jest publiczne.
const BUDGET_KINDS = { expense: 'Koszt', income: 'Przychód' };
const INCOME_GROUP = 'Przychody';
const DUE_DAYS = { 5: 'do 5.', 10: 'do 10.', 31: 'do końca miesiąca' };
let budgetCategories, budgetEntries, budgetMonth = null, editingCategoryId = null, editingEntryId = null;
const openBudgetGroups = new Set();

const persistBudgetCategories = () => save('wsz.budgetCategories', budgetCategories);
const persistBudgetEntries = () => save('wsz.budgetEntries', budgetEntries);
function upgradeBudgetEntry(e) { e.receipt ??= null; e.items ??= null; return e; }
function upgradeBudgetCategory(c) { c.plan ??= {}; c.due_day ??= null; return c; }

const money = n => Number(n).toLocaleString('pl-PL', { style: 'currency', currency: 'PLN' });
const total = numbers => Math.round(numbers.reduce((a, b) => a + Number(b), 0) * 100) / 100;
const thisMonth = () => plus(0).slice(0, 7);
const shownMonth = () => budgetMonth ?? thisMonth();
const moveMonth = (m, n) => { const d = parse(`${m}-01`); return iso(new Date(d.getFullYear(), d.getMonth() + n, 1)).slice(0, 7); };
const lastDay = m => { const d = parse(`${m}-01`); return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); };
const dueDate = (c, m) => `${m}-${String(Math.min(c.due_day, lastDay(m))).padStart(2, '0')}`;

const liveCategories = kind => budgetCategories.filter(c => !c.deleted && (!kind || c.kind === kind)).sort((a, b) => a.position - b.position);
const entriesIn = m => budgetEntries.filter(e => !e.deleted && e.date.startsWith(m));
const planned = (c, m) => Number(c.plan[m] ?? 0);

function budgetTotals(m) {
  const kinds = new Map(budgetCategories.map(c => [c.id, c.kind]));
  const actual = kind => total(entriesIn(m).filter(e => (kinds.get(e.category_id) ?? 'expense') === kind).map(e => e.amount));
  const plan = kind => total(liveCategories(kind).map(c => planned(c, m)));
  return { incomePlan: plan('income'), expensePlan: plan('expense'), income: actual('income'), expense: actual('expense') };
}

// zapłacone = w danym miesiącu jest wpis w tej kategorii
function unpaid(m) {
  const paid = new Set(entriesIn(m).map(e => e.category_id));
  return liveCategories('expense').filter(c => c.due_day && planned(c, m) > 0 && !paid.has(c.id))
    .sort((a, b) => a.due_day - b.due_day || a.position - b.position);
}

const touchBudget = (item, patch) => Object.assign(item, patch, { updated_at: new Date().toISOString(), dirty: true });
const newBudgetItem = () => ({ id: crypto.randomUUID(), deleted: false, created_at: new Date().toISOString() });
function commitBudget() { persistBudgetCategories(); persistBudgetEntries(); persistBudgetProducts(); render(); sync(); }

function budgetTile() {
  const m = thisMonth(), soon = unpaid(m).filter(c => dueDate(c, m) <= plus(3)).length;
  if (soon) return { text: `${soon} ${plural(soon, 'płatność', 'płatności', 'płatności')} do zrobienia`, alert: true };
  const t = budgetTotals(m);
  return { text: t.expensePlan ? `Wydano ${money(t.expense)} z ${money(t.expensePlan)}` : `Wydano ${money(t.expense)}` };
}

function renderBudget() {
  const m = shownMonth(), t = budgetTotals(m), entries = entriesIn(m);
  document.querySelector('#budget-month').textContent = parse(`${m}-01`).toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' });

  const card = (name, value, note, bad) => {
    const box = el('div', { className: bad ? 'card behind' : 'card' });
    box.append(el('small', { textContent: name }), el('b', { textContent: value }), el('small', { textContent: note }));
    return box;
  };
  const left = total([t.income, -t.expense]);
  const daysLeft = m === thisMonth() ? lastDay(m) - new Date().getDate() + 1 : 0;
  const free = total([t.incomePlan, -t.expensePlan]);
  document.querySelector('#budget-cards').replaceChildren(
    card('Wpłynęło', money(t.income), `plan ${money(t.incomePlan)}`),
    card('Wydano', money(t.expense), `plan ${money(t.expensePlan)}`, t.expensePlan > 0 && t.expense > t.expensePlan),
    card('Zostało', money(left), daysLeft && left > 0 ? `${money(left / daysLeft)} dziennie` : 'wpłynęło − wydano', left < 0),
    card('Do rozdysponowania', money(free), 'w planie, cel: 0 zł', free < 0));

  const list = budgetCategories.some(c => !c.deleted);
  document.querySelector('#budget-empty').hidden = list;
  document.querySelector('#new-entry').hidden = document.querySelector('#new-receipt').hidden = !list;
  const before = moveMonth(m, -1);
  document.querySelector('#copy-plan').hidden = !list || liveCategories().some(c => planned(c, m)) || !liveCategories().some(c => planned(c, before));

  const due = unpaid(m);
  const late = due.filter(c => dueDate(c, m) < plus(0)).length;
  document.querySelector('#budget-due').hidden = !due.length;
  document.querySelector('#budget-due summary b').textContent = `Do zapłaty (${due.length})`;
  document.querySelector('#budget-due summary small').textContent = money(total(due.map(c => planned(c, m)))) + (late ? ` · po terminie: ${late}` : '');
  document.querySelector('#budget-due summary small').className = late ? 'behind' : '';
  document.querySelector('#budget-due ul').replaceChildren(...due.map(c => {
    const date = dueDate(c, m), li = el('li', { className: date < plus(0) ? 'late-payment' : '' });
    li.append(el('span', { textContent: c.name }), el('small', { textContent: `${money(planned(c, m))} · do ${shortDate(date)}` }),
      el('button', { type: 'button', textContent: 'Zapłać', onclick: () => openEntry(null, { category_id: c.id, amount: planned(c, m) }) }));
    return li;
  }));

  const spent = id => total(entries.filter(e => e.category_id === id).map(e => e.amount));
  const groups = new Map();
  for (const c of [...liveCategories('expense'), ...liveCategories('income')]) {
    if (!groups.has(c.group_name)) groups.set(c.group_name, []);
    groups.get(c.group_name).push(c);
  }
  document.querySelector('#budget-groups').replaceChildren(...[...groups].map(([name, items]) => {
    const income = items[0].kind === 'income';
    const plan = total(items.map(c => planned(c, m))), done = total(items.map(c => spent(c.id)));
    const box = el('details', { open: openBudgetGroups.has(name) });
    box.ontoggle = () => { if (box.open) openBudgetGroups.add(name); else openBudgetGroups.delete(name); };
    const head = el('summary', {}), row = el('div', { className: 'row' });
    row.append(el('b', { textContent: name }), el('small', { textContent: `${money(done)} / ${money(plan)}`, className: !income && done > plan ? 'behind' : '' }));
    head.append(row, el('progress', { max: plan || 1, value: Math.max(0, Math.min(done, plan || 1)), ariaLabel: name }));
    box.append(head, ...items.map(c => {
      const now = spent(c.id), p = planned(c, m);
      const b = el('button', { type: 'button', className: now || p ? 'line' : 'line unused', onclick: () => openCategory(c) });
      b.append(el('span', { textContent: c.name + (c.due_day ? ' ⏰' : '') }), el('small', { textContent: `${money(now)} / ${money(p)}`, className: !income && now > p ? 'behind' : '' }));
      return b;
    }));
    return box;
  }));

  const byId = new Map(budgetCategories.map(c => [c.id, c]));
  document.querySelector('#budget-entries-title').hidden = !entries.length;
  document.querySelector('#budget-entries').replaceChildren(...[...entries]
    .sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at)).map(e => {
      const c = byId.get(e.category_id), li = el('li', {});
      const b = el('button', { type: 'button', className: 'line', onclick: () => openEntry(e) });
      const name = el('span', { textContent: e.note || c?.name || 'bez kategorii' });
      name.append(el('small', { textContent: `${shortDate(e.date)} · ${c ? `${c.group_name}: ${c.name}` : 'bez kategorii'}` }));
      b.append(name, el('b', { textContent: (c?.kind === 'income' ? '+' : '') + money(e.amount) }));
      li.append(b);
      return li;
    }));
}

function fillCategorySelect(select, kind) {
  const groups = new Map();
  for (const c of liveCategories(kind)) {
    if (!groups.has(c.group_name)) groups.set(c.group_name, el('optgroup', { label: c.group_name }));
    groups.get(c.group_name).append(el('option', { value: c.id, textContent: c.name }));
  }
  select.replaceChildren(el('option', { value: '', textContent: 'wybierz…' }), ...groups.values());
}

function openEntry(e, preset = {}) {
  editingEntryId = e?.id ?? null;
  const f = document.querySelector('#entry-form').elements, v = e ?? preset, m = shownMonth();
  f.kind.value = budgetCategories.find(c => c.id === v.category_id)?.kind ?? 'expense';
  fillCategorySelect(f.category, f.kind.value);
  f.amount.value = v.amount ?? '';
  f.category.value = v.category_id ?? '';
  f.date.value = v.date ?? (m === thisMonth() ? plus(0) : `${m}-01`);
  f.note.value = v.note ?? '';
  document.querySelector('#entry-items').hidden = !e?.items;
  document.querySelector('#entry-items ul').replaceChildren(...(e?.items ?? []).map(i => {
    const li = el('li', {});
    li.append(el('span', { textContent: i.name }), el('small', { textContent: money(i.amount) }));
    return li;
  }));
  document.querySelector('#entry-delete').hidden = !e;
  document.querySelector('#entry').showModal();
}

function openCategory(c) {
  editingCategoryId = c?.id ?? null;
  const f = document.querySelector('#category-form').elements, m = shownMonth();
  document.querySelector('#group-names').replaceChildren(...[...new Set(liveCategories('expense').map(x => x.group_name))].map(value => el('option', { value })));
  f.title.value = c?.name ?? '';
  f.kind.value = c?.kind ?? 'expense';
  f.group.value = c?.group_name ?? '';
  f.plan.value = c ? planned(c, m) : '';
  f.later.checked = false;
  f.due.value = c?.due_day ?? '';
  document.querySelector('#category-month').textContent = document.querySelector('#budget-month').textContent;
  f.kind.onchange();
  document.querySelector('#category-delete').hidden = !c;
  document.querySelector('#category').showModal();
}

// --- import z arkusza .xlsx (układ „Budżet domowy” z jakoszczedzacpieniadze.pl), w całości w przeglądarce ---
const MONTH_SHEETS = ['Styczeń', 'Luty', 'Marzec', 'Kwiecień', 'Maj', 'Czerwiec', 'Lipiec', 'Sierpień', 'Wrzesień', 'Październik', 'Listopad', 'Grudzień'];

async function openXlsx(file) {
  const bytes = new Uint8Array(await file.arrayBuffer()), view = new DataView(bytes.buffer), text = new TextDecoder();
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('To nie jest plik .xlsx.');
  const files = new Map();
  for (let i = 0, at = view.getUint32(end + 16, true); i < view.getUint16(end + 10, true); i++) {
    const nameLength = view.getUint16(at + 28, true);
    files.set(text.decode(bytes.subarray(at + 46, at + 46 + nameLength)), { method: view.getUint16(at + 10, true), size: view.getUint32(at + 20, true), start: view.getUint32(at + 42, true) });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  const xml = async name => {
    const f = files.get(name);
    if (!f) return null;
    const from = f.start + 30 + view.getUint16(f.start + 26, true) + view.getUint16(f.start + 28, true);
    const raw = new Blob([bytes.subarray(from, from + f.size)]);
    const content = f.method ? await new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).text() : await raw.text();
    return new DOMParser().parseFromString(content, 'application/xml');
  };
  const all = (node, tag) => [...node.getElementsByTagNameNS('*', tag)];
  const strings = await xml('xl/sharedStrings.xml');
  const shared = strings ? all(strings, 'si').map(si => all(si, 't').map(t => t.textContent).join('')) : [];
  const targets = new Map(all(await xml('xl/_rels/workbook.xml.rels'), 'Relationship').map(r => [r.getAttribute('Id'), r.getAttribute('Target')]));
  const sheets = new Map(all(await xml('xl/workbook.xml'), 'sheet').map(s => {
    const target = targets.get(s.getAttribute('r:id')).replace(/^\//, '');
    return [s.getAttribute('name').trim(), target.startsWith('xl/') ? target : `xl/${target}`];
  }));
  return {
    // wiersze arkusza jako [{ B: 'tekst', C: '12.5', … }]
    async rows(name) {
      if (!sheets.has(name)) return null;
      return all(await xml(sheets.get(name)), 'row').map(row => Object.fromEntries(all(row, 'c').map(c => {
        const value = all(c, c.getAttribute('t') === 'inlineStr' ? 't' : 'v')[0]?.textContent ?? '';
        return [c.getAttribute('r').replace(/\d+/, ''), (c.getAttribute('t') === 's' ? shared[Number(value)] ?? '' : value).trim()];
      })));
    }
  };
}

function readBudgetSheet(rows) {
  const at = (text, from = 0) => rows.findIndex((r, i) => i >= from && r.B === text);
  const head = at('STOPIEŃ REALIZACJI BUDŻETU W KATEGORIACH'), collected = at('Dane zbiorcze');
  const income = at('Przychody', collected), expense = at('Wydatki', income);
  if ([head, collected, income, expense].includes(-1)) return null;
  const year = rows.find(r => r.B === 'MIESIĄC BUDŻETOWY')?.D?.match(/\d{4}/)?.[0];
  if (!year) return null;
  // nazwy grup są wypisane u góry arkusza, w tej samej kolejności co niżej
  const groups = rows.slice(head + 1, collected).map(r => r.B).filter(Boolean);
  const items = [], real = n => n && !/^\.+$/.test(n), sums = {};
  let skipped = 0;
  const take = (kind, group, r) => {
    const amount = Math.round((Number(r.C) || 0) * 100) / 100;
    if (real(r.B)) items.push({ kind, group, name: r.B, amount });
    else skipped += amount;
  };
  for (const r of rows.slice(income + 1, expense)) {
    if (r.B === 'SUMA:') sums.income = Number(r.C);
    else if (r.B !== 'Kategoria' && r.B !== 'Całkowite przychody') take('income', INCOME_GROUP, r);
  }
  let g = -1;
  for (const r of rows.slice(expense + 1)) {
    if (r.C === 'Planowane wydatki' && !r.B) break; // podsumowanie na dole
    if (r.B === 'SUMA:') sums.expense = Number(r.C);
    else if (r.B && r.B === groups[g + 1]) g++;
    else if (g >= 0) take('expense', groups[g], r);
  }
  const sum = kind => total(items.filter(i => i.kind === kind).map(i => i.amount));
  return { year, items, skipped, ok: Math.abs(sum('income') - sums.income) < 0.01 && Math.abs(sum('expense') - sums.expense) < 0.01 };
}

async function importBudget(file) {
  const book = await openXlsx(file), months = [], wrong = [];
  for (const [i, name] of MONTH_SHEETS.entries()) {
    const rows = await book.rows(name), sheet = rows && readBudgetSheet(rows);
    if (!sheet) continue;
    months.push({ month: `${sheet.year}-${String(i + 1).padStart(2, '0')}`, items: sheet.items });
    if (!sheet.ok) wrong.push(name);
  }
  if (!months.length) throw new Error('Nie znalazłem w pliku arkuszy z miesiącami (Styczeń, Luty…).');
  const names = `${months[0].month} – ${months.at(-1).month}`;
  if (liveCategories().some(c => months.some(x => x.month in c.plan))
    && !confirm(`Plan na ${names} już istnieje. Zastąpić go kwotami z pliku? Wpisy zostaną.`)) return null;
  const id = x => JSON.stringify([x.kind, x.group ?? x.group_name, x.name]);
  const known = new Map(liveCategories().map(c => [id(c), c]));
  let position = Math.max(0, ...budgetCategories.map(c => c.position)), added = 0;
  const plans = new Map();
  for (const { month, items } of months) for (const i of items) {
    if (!known.has(id(i))) {
      const c = { ...newBudgetItem(), kind: i.kind, group_name: i.group, name: i.name, position: ++position, plan: {}, due_day: null };
      budgetCategories.push(c); known.set(id(i), c); added++;
    }
    const c = known.get(id(i));
    if (!plans.has(c)) plans.set(c, { ...c.plan });
    plans.get(c)[month] = i.amount;
  }
  for (const [c, plan] of plans) touchBudget(c, { plan });
  if (!months.some(x => x.month === shownMonth())) budgetMonth = months[0].month;
  commitBudget();
  return `Wczytano plan ${names}, nowych kategorii: ${added}.` + (wrong.length ? ` Uwaga: suma nie zgadza się z arkuszem w: ${wrong.join(', ')}.` : '');
}

function initBudget() {
  budgetCategories.forEach(upgradeBudgetCategory);
  budgetEntries.forEach(upgradeBudgetEntry);
  const q = s => document.querySelector(s);
  const step = n => { budgetMonth = moveMonth(shownMonth(), n); render(); };
  // zwinięte lub rozwinięte: zapamiętane na tym urządzeniu
  q('#budget-due').open = load('wsz.budgetDueOpen', false);
  q('#budget-due').ontoggle = () => save('wsz.budgetDueOpen', q('#budget-due').open);
  q('#budget-prev').onclick = () => step(-1);
  q('#budget-next').onclick = () => step(1);
  q('#new-entry').onclick = () => openEntry(null);
  q('#new-category').onclick = () => openCategory(null);
  q('#copy-plan').onclick = () => {
    const m = shownMonth(), before = moveMonth(m, -1);
    liveCategories().filter(c => before in c.plan).forEach(c => touchBudget(c, { plan: { ...c.plan, [m]: c.plan[before] } }));
    commitBudget();
  };
  q('#budget-import').onclick = () => q('#budget-file').click();
  q('#budget-file').onchange = async e => {
    const file = e.target.files[0], note = q('#budget-note');
    if (!file) return;
    note.textContent = 'Wczytuję…';
    try { note.textContent = await importBudget(file) ?? ''; }
    catch (err) { note.textContent = `Nie udało się wczytać pliku: ${err.message}`; }
    e.target.value = '';
  };

  const ef = q('#entry-form').elements;
  ef.kind.append(...Object.entries(BUDGET_KINDS).map(([value, textContent]) => el('option', { value, textContent })));
  ef.kind.onchange = () => fillCategorySelect(ef.category, ef.kind.value);
  q('#entry-cancel').onclick = () => q('#entry').close();
  q('#entry-delete').onclick = () => {
    if (!confirm('Usunąć ten wpis?')) return;
    q('#entry').close();
    touchBudget(budgetEntries.find(e => e.id === editingEntryId), { deleted: true }); commitBudget();
  };
  q('#entry-form').onsubmit = () => {
    const f = q('#entry-form').elements;
    let e = editingEntryId && budgetEntries.find(x => x.id === editingEntryId);
    if (!e) budgetEntries.push(e = upgradeBudgetEntry(newBudgetItem()));
    touchBudget(e, { category_id: f.category.value, amount: Number(f.amount.value), date: f.date.value, note: f.note.value.trim() });
    commitBudget();
  };

  const cf = q('#category-form').elements;
  cf.kind.append(...Object.entries(BUDGET_KINDS).map(([value, textContent]) => el('option', { value, textContent })));
  cf.due.append(el('option', { value: '', textContent: 'bez terminu' }), ...Object.entries(DUE_DAYS).map(([value, textContent]) => el('option', { value, textContent })));
  cf.kind.onchange = () => {
    const income = cf.kind.value === 'income';
    cf.group.required = !income;
    cf.group.closest('label').hidden = cf.due.closest('label').hidden = income;
  };
  q('#category-cancel').onclick = () => q('#category').close();
  q('#category-delete').onclick = () => {
    const c = budgetCategories.find(x => x.id === editingCategoryId);
    if (budgetEntries.some(e => !e.deleted && e.category_id === c.id)) return alert('Ta kategoria ma wpisy. Najpierw przenieś je lub usuń.');
    if (!confirm(`Usunąć kategorię „${c.name}” razem z planem na wszystkie miesiące?`)) return;
    q('#category').close();
    touchBudget(c, { deleted: true }); commitBudget();
  };
  q('#category-form').onsubmit = () => {
    const name = cf.title.value.trim(), income = cf.kind.value === 'income', m = shownMonth();
    if (!name) return;
    let c = editingCategoryId && budgetCategories.find(x => x.id === editingCategoryId);
    if (!c) budgetCategories.push(c = { ...newBudgetItem(), plan: {}, position: Math.max(0, ...budgetCategories.map(x => x.position)) + 1 });
    const plan = { ...c.plan }, amount = Number(cf.plan.value) || 0;
    plan[m] = amount;
    if (cf.later.checked) for (let x = moveMonth(m, 1); x.startsWith(m.slice(0, 4)); x = moveMonth(x, 1)) plan[x] = amount;
    touchBudget(c, { name, kind: cf.kind.value, group_name: income ? INCOME_GROUP : cf.group.value.trim() || 'Inne wydatki', due_day: income ? null : Number(cf.due.value) || null, plan });
    commitBudget();
  };
}
