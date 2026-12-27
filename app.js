const BUCKETS = { today: 'Dziś', week: 'Ten tydzień', backlog: 'Backlog' };
const $ = s => document.querySelector(s);
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const { url, key } = window.CONFIG;

let tasks = load('wsz.tasks', []);
let session = load('wsz.session', null);
let tab = 'today', syncing = false, again = false;

const status = t => { $('#status').textContent = t; };
const persist = () => save('wsz.tasks', tasks);

function change(task, patch) {
  Object.assign(task, patch, { updated_at: new Date().toISOString(), dirty: true });
  persist(); render(); sync();
}

function el(tag, props) { return Object.assign(document.createElement(tag), props); }

function render() {
  $('#tabs').replaceChildren(...Object.entries(BUCKETS).map(([id, name]) => {
    const n = tasks.filter(t => !t.deleted && !t.done && t.bucket === id).length;
    const b = el('button', { textContent: `${name} (${n})`, onclick: () => { tab = id; render(); } });
    b.setAttribute('aria-pressed', tab === id);
    return b;
  }));
  const visible = tasks.filter(t => !t.deleted && t.bucket === tab)
    .sort((a, b) => a.done - b.done || Date.parse(a.created_at) - Date.parse(b.created_at));
  $('#list').replaceChildren(...visible.map(t => {
    const li = el('li', { className: t.done ? 'done' : '' });
    const check = el('input', { type: 'checkbox', checked: t.done, ariaLabel: 'Zrobione', onchange: () => change(t, { done: check.checked }) });
    const move = el('select', { ariaLabel: 'Przenieś', onchange: () => change(t, { bucket: move.value }) });
    move.append(...Object.entries(BUCKETS).map(([v, n]) => el('option', { value: v, textContent: n, selected: v === t.bucket })));
    const del = el('button', { textContent: '✕', ariaLabel: 'Usuń', onclick: () => change(t, { deleted: true }) });
    li.append(check, el('span', { textContent: t.title }), move, del);
    return li;
  }));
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

async function sync() {
  if (!key) return status('Tryb lokalny: dane tylko na tym urządzeniu.');
  if (!session) return status('Niezalogowany: dane tylko na tym urządzeniu.');
  if (syncing) { again = true; return; }
  syncing = true;
  try {
    if (session.expires < Date.now() + 60000) await auth('refresh_token', { refresh_token: session.refresh });
    const dirty = tasks.filter(t => t.dirty).map(t => ({ ...t }));
    if (dirty.length) {
      await api('/rest/v1/tasks?on_conflict=id', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify(dirty.map(({ dirty, ...t }) => ({ ...t, user_id: session.user })))
      }, session.access);
      for (const sent of dirty) {
        const now = tasks.find(t => t.id === sent.id);
        if (now && now.updated_at === sent.updated_at) delete now.dirty;
      }
    }
    const remote = [];
    for (let offset = 0; ; offset += 500) {
      const page = await api(`/rest/v1/tasks?select=id,title,bucket,done,deleted,created_at,updated_at&order=id&limit=500&offset=${offset}`, {}, session.access);
      remote.push(...page);
      if (page.length < 500) break;
    }
    const pending = new Map(tasks.filter(t => t.dirty).map(t => [t.id, t]));
    const ids = new Set(remote.map(t => t.id));
    tasks = remote.map(t => pending.get(t.id) || t).concat([...pending.values()].filter(t => !ids.has(t.id)));
    persist(); render();
    status('Zsynchronizowano.');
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
  const t = { id: crypto.randomUUID(), title: title.value.trim(), bucket: tab, done: false, deleted: false, created_at: new Date().toISOString() };
  tasks.push(t); title.value = '';
  change(t, {});
};
$('#account').onclick = () => {
  if (!session) { $('#login').hidden = !$('#login').hidden; return; }
  if (tasks.some(t => t.dirty)) return status('Są niezsynchronizowane zmiany. Wyloguj po synchronizacji.');
  session = null; tasks = []; save('wsz.session', null); persist(); render(); sync();
};
$('#login').onsubmit = async e => {
  e.preventDefault();
  try {
    await auth('password', Object.fromEntries(new FormData(e.target)));
    e.target.reset(); e.target.hidden = true; render(); sync();
  } catch (err) { status(`Nie udało się zalogować: ${err.message}`); }
};
addEventListener('online', sync);
document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
render(); sync();
