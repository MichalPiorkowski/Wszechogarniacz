const TABS = { today: 'Dziś', week: '7 dni', backlog: 'Backlog', later: 'Później' };
const $ = s => document.querySelector(s);
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const { url, key } = window.CONFIG;

let tasks = load('wsz.tasks', []);
let stock = load('wsz.stock', []);
goals = load('wsz.goals', []);
budgetCategories = load('wsz.budgetCategories', []);
budgetEntries = load('wsz.budgetEntries', []);
budgetProducts = load('wsz.budgetProducts', []);
coupons = load('wsz.coupons', []);
health = load('wsz.health', []);
purchases = load('wsz.big', []);
dates = load('wsz.dates', []);
orders = load('wsz.orders', []);
shopping = load('wsz.shopping', []);
specials = load('wsz.specials', []);
fitness = load('wsz.fitness', []);
let session = load('wsz.session', null);
let tab = 'today', syncing = false, again = false;
let draft = null; // data i backlog dla nowego zadania; null = domyślne dla zakładki
let picking = null; // otwarty kalendarz

const status = t => { $('#status').textContent = t; };
const persist = () => save('wsz.tasks', tasks);

// daty jako lokalne 'RRRR-MM-DD', dzięki temu można je porównywać jak teksty
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const plus = (n, from = new Date()) => iso(new Date(from.getFullYear(), from.getMonth(), from.getDate() + n));

// zadania zapisane przed wprowadzeniem dat
function upgrade(t) {
  if (t.due === undefined) t.due = null;
  t.repeat_every ??= null;
  if (!t.due && t.bucket !== 'backlog') t.due = plus(t.bucket === 'week' ? 6 : 0, new Date(t.created_at));
  return t;
}
tasks.forEach(upgrade);

function inTab(t, id) {
  if (t.bucket === 'backlog') return id === 'backlog';
  const today = plus(0), end = plus(7);
  if (t.due < today) return id === 'today' && (!t.done || iso(new Date(t.updated_at)) === today);
  if (id === 'today') return t.due === today;
  if (id === 'week') return t.due > today && t.due <= end; // bez dzisiejszych i zaległych
  return id === 'later' && t.due > end;
}

const REPEATS = { day: 'codziennie', '2days': 'co 2 dni', week: 'co tydzień', month: 'co miesiąc' };
// „co X dni” zapisujemy jako 'd' + liczba dni, np. 'd5'
const customDays = every => /^d[1-9]\d{0,2}$/.test(every ?? '') ? Number(every.slice(1)) : null;
const repeatName = every => customDays(every) ? `co ${customDays(every)} dni` : REPEATS[every];
const nextDue = every => every === 'month' ? addPeriod(plus(0), 'month') : plus(customDays(every) ?? { day: 1, '2days': 2, week: 7 }[every]);
// id następnego zadania wynika z poprzedniego, więc dwa urządzenia offline nie utworzą duplikatu
const nextId = id => id.slice(0, 24) + ((parseInt(id.slice(24), 16) + 1) % 2 ** 48).toString(16).padStart(12, '0');

function setDone(t, done) {
  if (t.repeat_every) {
    const id = nextId(t.id);
    let next = tasks.find(x => x.id === id);
    if (done && (!next || next.deleted)) {
      if (!next) tasks.push(next = { id, created_at: new Date().toISOString() });
      Object.assign(next, { title: t.title, bucket: 'week', due: nextDue(t.repeat_every), repeat_every: t.repeat_every, done: false, deleted: false, updated_at: new Date().toISOString(), dirty: true });
    } else if (!done && next && !next.done && !next.deleted) {
      // cofnięte odhaczenie usuwa też utworzone przez nie zadanie
      Object.assign(next, { deleted: true, updated_at: new Date().toISOString(), dirty: true });
    }
  }
  change(t, { done });
}

function label(due, backlog) {
  const date = !due ? '' : due === plus(0) ? 'Dziś' : due === plus(1) ? 'Jutro'
    : parse(due).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short', ...(due.slice(0, 4) !== plus(0).slice(0, 4) && { year: 'numeric' }) });
  return backlog ? (date ? `Backlog · ${date}` : 'Backlog') : date;
}

const fresh = () => draft ?? (tab === 'backlog' ? { due: null, backlog: true } : { due: plus({ week: 1, later: 8 }[tab] ?? 0), backlog: false });

function openPicker(value, apply) {
  picking = { ...value, custom: Boolean(customDays(value.repeat)), month: parse(value.due || plus(0)), apply };
  drawPicker();
  $('#picker').showModal();
}

function drawPicker() {
  const { month, due } = picking;
  const y = month.getFullYear(), m = month.getMonth();
  $('#month').textContent = month.toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' });
  const cells = ['pn', 'wt', 'śr', 'cz', 'pt', 'so', 'nd'].map(d => el('small', { textContent: d }));
  for (let i = (new Date(y, m, 1).getDay() + 6) % 7; i > 0; i--) cells.push(el('span', {}));
  for (let d = 1; d <= new Date(y, m + 1, 0).getDate(); d++) {
    const day = iso(new Date(y, m, d));
    const b = el('button', { type: 'button', textContent: d, onclick: () => { picking.due = day; drawPicker(); } });
    b.className = [day === plus(0) && 'today', day > plus(0) && day <= plus(7) && 'soon'].filter(Boolean).join(' ');
    b.setAttribute('aria-pressed', day === due);
    cells.push(b);
  }
  $('#days').replaceChildren(...cells);
  $('#backlog').checked = picking.backlog;
  const days = customDays(picking.repeat);
  $('#repeat').value = days || picking.custom ? 'custom' : picking.repeat ?? '';
  $('#every').hidden = $('#repeat').value !== 'custom';
  if (document.activeElement !== $('#every-days')) $('#every-days').value = days ?? '';
  $('#nodate').hidden = !(picking.backlog && due);
  $('#ok').disabled = (!due && !picking.backlog) || (picking.custom && !customDays(picking.repeat));
}

function change(task, patch) {
  task = tasks.find(x => x.id === task.id) ?? task; // synchronizacja mogła podmienić obiekt
  Object.assign(task, patch, { updated_at: new Date().toISOString(), dirty: true });
  persist(); render(); sync();
}

function el(tag, props) { return Object.assign(document.createElement(tag), props); }

function render() {
  if (drag?.active) return; // odświeżenie nie może przerwać przeciągania
  const open = id => tasks.filter(t => !t.deleted && !t.done && inTab(t, id)).length;
  if (tab === 'later' && !tasks.some(t => !t.deleted && inTab(t, 'later'))) tab = 'week';
  $('#tabs').replaceChildren(...Object.entries(TABS)
    .filter(([id]) => id !== 'later' || tasks.some(t => !t.deleted && inTab(t, 'later')))
    .map(([id, name]) => {
      const b = el('button', { textContent: `${name} (${open(id)})`, onclick: () => { tab = id; draft = null; render(); } });
      b.setAttribute('aria-pressed', tab === id);
      return b;
    }));
  const visible = tasks.filter(t => !t.deleted && inTab(t, tab))
    .sort((a, b) => a.done - b.done || (a.due || '9999').localeCompare(b.due || '9999') || Date.parse(a.created_at) - Date.parse(b.created_at));
  manualSort('tasks', visible, t => t.done);
  $('#list').replaceChildren(...visible.map(t => {
    const li = draggable(el('li', { className: t.done ? 'done' : '' }), t.id, t.done);
    const check = el('input', { type: 'checkbox', checked: t.done, ariaLabel: 'Zrobione', onchange: () => setDone(t, check.checked) });
    const backlog = t.bucket === 'backlog';
    const date = el('button', {
      title: t.repeat_every ? repeatName(t.repeat_every) : '',
      textContent: (t.repeat_every ? (customDays(t.repeat_every) ? `🔁${customDays(t.repeat_every)}d ` : '🔁 ') : '') + (label(t.due, backlog) || 'Bez daty'), ariaLabel: 'Zmień datę',
      className: !t.done && !backlog && t.due < plus(0) ? 'date late' : 'date',
      onclick: () => openPicker({ due: t.due, backlog, repeat: t.repeat_every }, v => change(t, { due: v.due, bucket: v.backlog ? 'backlog' : 'week', repeat_every: v.repeat }))
    });
    const del = el('button', { textContent: '✕', ariaLabel: 'Usuń', onclick: () => change(t, { deleted: true }) });
    li.append(check, el('span', { textContent: t.title }), date, del);
    return li;
  }));
  const next = fresh();
  $('#when').textContent = '📅 ' + label(next.due, next.backlog) + (next.repeat ? ` · 🔁 ${repeatName(next.repeat)}` : '');
  renderStock();
  renderHealth();
  renderDates();
  renderShopping();
  renderGoals();
  renderSimkl();
  renderBudget();
  renderCoupons();
  renderSpecials();
  renderBig();
  renderPulpit();
  renderOrderButtons();
  renderHome();
  $('#account').hidden = !key;
  $('#account').textContent = session ? 'Wyloguj' : 'Zaloguj';
}

async function api(path, options = {}, token) {
  const res = await fetch(url + path, {
    ...options,
    headers: { apikey: key, 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }), ...options.headers }
  });
  const text = await res.text();
  const body = text ? JSON.parse(text) : null;
  if (!res.ok) throw Object.assign(new Error(body?.msg || body?.message || body?.error_description || res.status), { http: res.status });
  return body;
}

async function auth(grant, data) {
  const r = await api(`/auth/v1/token?grant_type=${grant}`, { method: 'POST', body: JSON.stringify(data) });
  session = { access: r.access_token, refresh: r.refresh_token, expires: Date.now() + r.expires_in * 1000, user: r.user.id };
  save('wsz.session', session);
}

// jedna kolekcja = tabela w Supabase + jej lokalna kopia
const COLLECTIONS = [
  { table: 'tasks', columns: 'id,title,bucket,due,repeat_every,done,deleted,created_at,updated_at', get: () => tasks, set: v => { tasks = v; persist(); }, upgrade },
  { table: 'stock', columns: 'id,name,category,warehouse,unit,qty,target,promo_url,promo_price,promo_until,ordered,deleted,created_at,updated_at', get: () => stock, set: v => { stock = v; persistStock(); }, upgrade: upgradeProduct },
  { table: 'shopping', columns: 'id,title,category,shop,qty,unit,done,deleted,created_at,updated_at', get: () => shopping, set: v => { shopping = v; persistShopping(); }, upgrade: i => i },
  { table: 'health', columns: 'id,kind,title,note,date,at_time,value,value2,unit,log,deleted,created_at,updated_at', get: () => health, set: v => { health = v; persistHealth(); }, upgrade: r => r },
  { table: 'important_dates', columns: 'id,title,kind,date,yearly,note,deleted,created_at,updated_at', get: () => dates, set: v => { dates = v; persistDates(); }, upgrade: r => r },
  { table: 'big_purchases', columns: 'id,title,price,priority,link,note,planned,bought,bought_at,bought_price,deleted,created_at,updated_at', get: () => purchases, set: v => { purchases = v; persistPurchases(); }, upgrade: r => r },
  { table: 'list_order', conflict: 'user_id,id', columns: 'id,ids,deleted,created_at,updated_at', get: () => orders, set: v => { orders = v; persistOrders(); }, upgrade: o => o },
  { table: 'resolutions', columns: 'id,title,category,frequency,check_day,goal_count,progress,source,items,date_from,date_to,checks,deleted,created_at,updated_at', get: () => goals, set: v => { goals = v; persistGoals(); }, upgrade: upgradeGoal },
  { table: 'budget_categories', columns: 'id,kind,group_name,name,position,plan,due_day,deleted,created_at,updated_at', get: () => budgetCategories, set: v => { budgetCategories = v; persistBudgetCategories(); }, upgrade: upgradeBudgetCategory },
  { table: 'budget_entries', columns: 'id,category_id,amount,date,note,receipt,items,deleted,created_at,updated_at', get: () => budgetEntries, set: v => { budgetEntries = v; persistBudgetEntries(); }, upgrade: upgradeBudgetEntry },
  { table: 'budget_products', columns: 'id,name,category_id,deleted,created_at,updated_at', get: () => budgetProducts, set: v => { budgetProducts = v; persistBudgetProducts(); }, upgrade: p => p },
  { table: 'coupons', columns: 'id,title,shop,code,valid_until,link,note,used,deleted,created_at,updated_at', get: () => coupons, set: v => { coupons = v; persistCoupons(); }, upgrade: c => c },
  { table: 'specials', columns: 'id,title,amount,saved,due,repeat_every,done,deleted,created_at,updated_at', get: () => specials, set: v => { specials = v; persistSpecials(); }, upgrade: s => s },
  { table: 'fitness', conflict: 'user_id,id', columns: 'id,steps,kcal,kcal_fitatu,activities,goals,deleted,created_at,updated_at', get: () => fitness, set: v => { fitness = v; persistFitness(); }, upgrade: r => r }
];

async function syncTable({ table, columns, get, set, upgrade, conflict = 'id' }) {
  const dirty = get().filter(t => t.dirty).map(t => ({ ...t }));
  if (dirty.length) {
    await api(`/rest/v1/${table}?on_conflict=${conflict}`, {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify(dirty.map(({ dirty, ...t }) => ({ ...t, user_id: session.user })))
    }, session.access);
    for (const sent of dirty) {
      const now = get().find(t => t.id === sent.id);
      if (now && now.updated_at === sent.updated_at) delete now.dirty;
    }
  }
  const remote = [];
  for (let offset = 0; ; offset += 500) {
    const page = await api(`/rest/v1/${table}?select=${columns}&order=id&limit=500&offset=${offset}`, {}, session.access);
    remote.push(...page);
    if (page.length < 500) break;
  }
  const pending = new Map(get().filter(t => t.dirty).map(t => [t.id, t]));
  const ids = new Set(remote.map(t => t.id));
  set(remote.map(t => pending.get(t.id) || upgrade(t)).concat([...pending.values()].filter(t => !ids.has(t.id))));
}

async function sync() {
  if (!key || !session) {
    status(`${key ? 'Niezalogowany' : 'Tryb lokalny'}: dane tylko na tym urządzeniu.`);
    return simklSync();
  }
  if (syncing) { again = true; return; }
  syncing = true;
  try {
    if (session.expires < Date.now() + 60000) await auth('refresh_token', { refresh_token: session.refresh });
    // błąd jednej tabeli nie blokuje pozostałych
    let failure = null;
    for (const c of COLLECTIONS) {
      try { await syncTable(c); } catch (e) { failure ??= e; }
    }
    render();
    if (failure) throw failure;
    status('Zsynchronizowano.');
    simklSync(); // dopiero teraz mamy aktualne postanowienia z innych urządzeń
  } catch (e) {
    if (e.http === 400 && /refresh/i.test(e.message)) { session = null; save('wsz.session', null); render(); }
    status(e.http ? `Błąd synchronizacji: ${e.message}` : 'Offline: zmiany zapisane na urządzeniu.');
  } finally {
    syncing = false;
    if (again) { again = false; sync(); }
  }
}

$('#add').onsubmit = e => {
  e.preventDefault();
  const title = e.target.elements.title;
  if (!title.value.trim()) return;
  const { due, backlog, repeat = null } = fresh();
  const t = { id: crypto.randomUUID(), title: title.value.trim(), bucket: backlog ? 'backlog' : 'week', due, repeat_every: repeat, done: false, deleted: false, created_at: new Date().toISOString() };
  tasks.push(t); title.value = ''; draft = null;
  change(t, {});
};
$('#when').onclick = () => openPicker(fresh(), v => { draft = v; render(); });
$('#prev').onclick = () => { picking.month = new Date(picking.month.getFullYear(), picking.month.getMonth() - 1, 1); drawPicker(); };
$('#next').onclick = () => { picking.month = new Date(picking.month.getFullYear(), picking.month.getMonth() + 1, 1); drawPicker(); };
$('#backlog').onchange = e => { picking.backlog = e.target.checked; drawPicker(); };
$('#repeat').append(el('option', { value: '', textContent: 'nie powtarzaj' }), ...Object.entries(REPEATS).map(([v, n]) => el('option', { value: v, textContent: n })), el('option', { value: 'custom', textContent: 'co X dni' }));
$('#repeat').onchange = e => {
  picking.custom = e.target.value === 'custom';
  picking.repeat = picking.custom ? null : e.target.value || null;
  drawPicker();
  if (picking.custom) $('#every-days').focus();
};
$('#every-days').oninput = e => {
  const every = `d${e.target.value}`;
  picking.repeat = customDays(every) ? every : null;
  drawPicker();
};
$('#nodate').onclick = () => { picking.due = null; drawPicker(); };
$('#cancel').onclick = () => $('#picker').close();
$('#ok').onclick = () => { $('#picker').close(); picking.apply({ due: picking.due, backlog: picking.backlog, repeat: picking.repeat || null }); };
$('#account').onclick = () => {
  if (!session) { $('#login').hidden = !$('#login').hidden; return; }
  if (COLLECTIONS.some(c => c.get().some(t => t.dirty))) return status('Są niezsynchronizowane zmiany. Wyloguj po synchronizacji.');
  disconnectSimkl(); session = null; COLLECTIONS.forEach(c => c.set([])); save('wsz.session', null); render(); sync();
};
$('#login').onsubmit = async e => {
  e.preventDefault();
  try {
    await auth('password', Object.fromEntries(new FormData(e.target)));
    e.target.reset(); e.target.hidden = true; render(); sync();
  } catch (err) { status(`Nie udało się zalogować: ${err.message}`); }
};
addEventListener('online', sync);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { render(); sync(); } });
$('#version').textContent = window.APP_VERSION;
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
initStock();
initHealth();
initDates();
initShopping();
initGoals();
initSimkl();
initBudget();
initReceipts();
initCoupons();
initSpecials();
initBig();
initPulpit();
initHome();
initOrder();
receiveShare();
render(); sync();
if (location.hash === '#pulpit') loadSources();
