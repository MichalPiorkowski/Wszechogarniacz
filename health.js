// Zdrowie: leki i suplementy do odhaczenia, wizyty u lekarza oraz pomiary z wykresem.
// Korzysta z funkcji z app.js, wywoływanych dopiero po ich załadowaniu.
// Jeden wiersz = lek (log: dni, w których wzięty), wizyta albo pojedynczy pomiar.
const HEALTH_TABS = { med: 'Leki', visit: 'Wizyty', measure: 'Pomiary' };
const HEALTH_ADD = { med: '+ Dodaj lek lub suplement', visit: '+ Dodaj wizytę', measure: '+ Dodaj pomiar' };
const MEASURES = { 'Waga': 'kg', 'Talia': 'cm', 'Ciśnienie': 'mmHg', 'Tętno': 'ud./min' };
let health, healthTab = 'med', measureShown = null, editingHealth = null;

const persistHealth = () => save('wsz.health', health);
const healthRows = kind => health.filter(r => !r.deleted && r.kind === kind);
const takenToday = m => (m.log ?? []).includes(plus(0));
const medsSorted = () => manualSort('health', healthRows('med').sort((a, b) => a.title.localeCompare(b.title, 'pl')));
const medsLeft = () => medsSorted().filter(m => !takenToday(m));
const visitOrder = (a, b) => a.date.localeCompare(b.date) || (a.at_time ?? '').localeCompare(b.at_time ?? '');
const visitsSoon = () => healthRows('visit').filter(v => v.date >= plus(0) && v.date <= plus(1)).sort(visitOrder);
const visitWhen = v => [label(v.date), v.at_time].filter(Boolean).join(' ');
const number = n => Number(n).toLocaleString('pl-PL', { maximumFractionDigits: 2 });
const measureText = r => `${number(r.value)}${r.value2 != null ? ` / ${number(r.value2)}` : ''} ${r.unit ?? ''}`.trim();

function healthTile() {
  const visit = visitsSoon()[0];
  if (visit) return { text: `Wizyta: ${visitWhen(visit)}`, alert: true };
  const all = healthRows('med').length, left = medsLeft().length;
  if (all) return { text: left ? `Leki: ${all - left} z ${all}` : 'Leki na dziś wzięte ✓' };
  return { text: '' };
}

function changeHealth(row, patch) {
  row = health.find(x => x.id === row.id) ?? row; // synchronizacja mogła podmienić obiekt
  Object.assign(row, patch, { updated_at: new Date().toISOString(), dirty: true });
  persistHealth(); render(); sync();
}

function healthName(row, title, ...lines) {
  const b = el('button', { type: 'button', className: 'name', onclick: () => openHealth(row.kind, row) });
  b.append(el('span', { textContent: title }), ...lines.filter(Boolean).map(textContent => el('small', { textContent })));
  return b;
}

// odhaczenie (lub cofnięcie) dzisiejszej dawki; historia z ostatniego roku wystarczy
function setTaken(m, taken) {
  const now = health.find(x => x.id === m.id), log = (now.log ?? []).filter(d => d !== plus(0));
  changeHealth(now, { log: taken ? [...log, plus(0)].sort().slice(-366) : log });
}

function medItem(m) {
  const li = draggable(el('li', { className: takenToday(m) ? 'done' : '' }), m.id);
  const check = el('input', { type: 'checkbox', checked: takenToday(m), ariaLabel: `Wzięte dziś: ${m.title}`, onchange: () => setTaken(m, check.checked) });
  const week = Array.from({ length: 7 }, (_, i) => plus(-i)).filter(d => (m.log ?? []).includes(d)).length;
  li.append(check, healthName(m, m.title, m.note, `Ostatnie 7 dni: ${week} / 7`));
  return li;
}

function visitItem(v) {
  const li = el('li', { className: v.date < plus(0) ? 'finished' : v.date <= plus(1) ? 'soon' : '' });
  li.append(healthName(v, v.title, visitWhen(v), v.note));
  return li;
}

function measureChart(rows) {
  const svgEl = (tag, attrs, text) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const data = rows.slice(-60), series = data.some(r => r.value2 != null) ? ['value', 'value2'] : ['value'];
  const all = data.flatMap(r => series.map(s => r[s]).filter(v => v != null).map(Number));
  let min = Math.min(...all), max = Math.max(...all);
  const pad = (max - min) * 0.1 || 1; min -= pad; max += pad;
  const W = 320, H = 170, left = 40, right = 10, top = 10, bottom = 22;
  const first = parse(data[0].date), span = parse(data.at(-1).date) - first;
  const x = r => left + (span ? (parse(r.date) - first) / span : 0.5) * (W - left - right);
  const y = v => top + (max - v) / (max - min) * (H - top - bottom);
  const day = d => parse(d).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' });
  const readout = el('small', { textContent: `Ostatnio: ${measureText(data.at(-1))} (${day(data.at(-1).date)})` });
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Wykres: ${data[0].title}` });
  for (const v of [max - pad, (min + max) / 2, min + pad]) {
    svg.append(svgEl('line', { x1: left, x2: W - right, y1: y(v), y2: y(v), class: 'grid' }),
      svgEl('text', { x: left - 4, y: y(v) + 3, 'text-anchor': 'end' }, number(Math.round(v * 10) / 10)));
  }
  svg.append(svgEl('text', { x: left, y: H - 6 }, day(data[0].date)));
  if (span) svg.append(svgEl('text', { x: W - right, y: H - 6, 'text-anchor': 'end' }, day(data.at(-1).date)));
  series.forEach((s, i) => {
    const points = data.filter(r => r[s] != null);
    svg.append(svgEl('polyline', { points: points.map(r => `${x(r)},${y(r[s])}`).join(' '), class: `line s${i}` }),
      ...points.map(r => svgEl('circle', { cx: x(r), cy: y(r[s]), r: 4, class: `dot s${i}` })));
  });
  // dotknięcie lub najechanie pokazuje pomiar najbliższy w poziomie
  const show = e => {
    const box = svg.getBoundingClientRect(), at = (e.clientX - box.left) / box.width * W;
    const r = data.reduce((a, b) => Math.abs(x(b) - at) < Math.abs(x(a) - at) ? b : a);
    readout.textContent = `${day(r.date)}: ${measureText(r)}`;
  };
  svg.onpointerdown = show; svg.onpointermove = show;
  const box = el('div', { className: 'card chart' });
  if (series.length > 1) {
    const legend = el('div', { className: 'legend' });
    ['górna', 'dolna'].forEach((name, i) => legend.append(el('i', { className: `s${i}` }), el('small', { textContent: name })));
    box.append(legend);
  }
  box.append(svg, readout);
  return box;
}

function renderHealth() {
  document.querySelector('#health-tabs').replaceChildren(...Object.entries(HEALTH_TABS).map(([id, name]) => {
    const b = el('button', { type: 'button', textContent: name, onclick: () => { healthTab = id; render(); } });
    b.setAttribute('aria-pressed', healthTab === id);
    return b;
  }));
  document.querySelector('#new-health').textContent = HEALTH_ADD[healthTab];
  const rows = healthRows(healthTab), list = [], past = [];
  const types = healthTab === 'measure' ? [...new Set(rows.map(r => r.title))].sort((a, b) => a.localeCompare(b, 'pl')) : [];
  if (!types.includes(measureShown)) measureShown = types.includes('Waga') ? 'Waga' : types[0] ?? null;
  const chips = document.querySelector('#measure-types');
  chips.hidden = types.length < 2;
  chips.replaceChildren(...types.map(t => {
    const b = el('button', { type: 'button', textContent: t, onclick: () => { measureShown = t; render(); } });
    b.setAttribute('aria-pressed', measureShown === t);
    return b;
  }));
  const chart = document.querySelector('#health-chart');
  chart.replaceChildren();

  if (healthTab === 'med') list.push(...medsSorted().map(medItem));
  document.querySelector('#health-list').dataset.order = healthTab === 'med' ? 'health' : '';
  document.querySelector('.reset-order[data-list=health]').classList.toggle('off', healthTab !== 'med');
  if (healthTab === 'visit') {
    const sorted = rows.sort(visitOrder);
    list.push(...sorted.filter(v => v.date >= plus(0)).map(visitItem));
    past.push(...sorted.filter(v => v.date < plus(0)).reverse().map(visitItem));
  }
  if (measureShown && healthTab === 'measure') {
    const shown = rows.filter(r => r.title === measureShown).sort((a, b) => a.date.localeCompare(b.date) || a.created_at.localeCompare(b.created_at));
    chart.append(measureChart(shown));
    list.push(...shown.reverse().map(r => {
      const li = el('li', {});
      li.append(healthName(r, measureText(r), label(r.date), r.note));
      return li;
    }));
  }
  document.querySelector('#health-empty').hidden = list.length > 0 || past.length > 0;
  document.querySelector('#health-list').replaceChildren(...list);
  const box = document.querySelector('#health-past');
  box.hidden = !past.length;
  box.querySelector('summary').textContent = `Minione (${past.length})`;
  box.querySelector('ul').replaceChildren(...past);
}

// które pola ma dany rodzaj wpisu
function healthFields() {
  const f = document.querySelector('#health-form').elements, kind = f.kind.value;
  const show = (name, on) => { f[name].closest('label').hidden = !on; f[name].disabled = !on; };
  show('date', kind !== 'med');
  show('at_time', kind === 'visit');
  show('value', kind === 'measure');
  show('value2', kind === 'measure' && f.title.value.trim() === 'Ciśnienie');
  show('unit', kind === 'measure');
  f.date.required = f.value.required = kind !== 'med';
  if (kind !== 'measure') f.value.required = false;
  f.title.setAttribute('list', kind === 'measure' ? 'measure-names' : '');
  f.title.placeholder = { med: 'np. Witamina D', visit: 'np. Dentysta', measure: 'np. Waga' }[kind];
  f.note.placeholder = { med: 'np. 1 tabletka rano', visit: 'np. adres, co zabrać', measure: '' }[kind];
}

function openHealth(kind, row) {
  editingHealth = row;
  const f = document.querySelector('#health-form').elements;
  f.kind.value = kind;
  const title = row?.title ?? (kind === 'measure' ? measureShown ?? 'Waga' : '');
  f.title.value = title;
  for (const k of ['note', 'at_time', 'value', 'value2']) f[k].value = row?.[k] ?? '';
  f.date.value = row?.date ?? plus(0);
  f.unit.value = row?.unit ?? MEASURES[title] ?? healthRows('measure').find(r => r.title === title)?.unit ?? '';
  const names = [...new Set([...Object.keys(MEASURES), ...healthRows('measure').map(r => r.title)])];
  document.querySelector('#measure-names').replaceChildren(...names.map(value => el('option', { value })));
  document.querySelector('#health-delete').hidden = !row;
  healthFields();
  document.querySelector('#health-item').showModal();
}

function initHealth() {
  const dialog = document.querySelector('#health-item'), form = document.querySelector('#health-form'), f = form.elements;
  document.querySelector('#new-health').onclick = () => openHealth(healthTab, null);
  document.querySelector('#health-cancel').onclick = () => dialog.close();
  f.title.oninput = () => {
    const title = f.title.value.trim();
    if (MEASURES[title]) f.unit.value = MEASURES[title];
    healthFields();
  };
  document.querySelector('#health-delete').onclick = () => {
    if (!confirm(`Usunąć „${editingHealth.title}”?`)) return;
    dialog.close(); changeHealth(editingHealth, { deleted: true });
  };
  form.onsubmit = () => {
    const kind = f.kind.value, title = f.title.value.trim();
    if (!title) return;
    let row = editingHealth && health.find(x => x.id === editingHealth.id);
    if (!row) { row = { id: crypto.randomUUID(), log: [], deleted: false, created_at: new Date().toISOString() }; health.push(row); }
    const num = input => input.disabled || input.value === '' ? null : Number(input.value);
    if (kind === 'measure') measureShown = title;
    changeHealth(row, {
      kind, title, note: f.note.value.trim() || null, date: kind === 'med' ? null : f.date.value,
      at_time: kind === 'visit' ? f.at_time.value || null : null, value: num(f.value), value2: num(f.value2),
      unit: kind === 'measure' ? f.unit.value.trim() || null : null
    });
  };
}
