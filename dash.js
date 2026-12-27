// Pulpit: cele tygodnia (treningi, kroki, kalorie) i to, co faktycznie zrobione.
// Jeden wiersz na dzień (id = data) i jeden z celami (id = 'goals').
// Korzysta z funkcji z app.js, wywoływanych dopiero po ich załadowaniu.
const FIT_DEBT_START = '2027-01-01'; // wcześniejszych dni nie liczymy do zaległych kroków
const FIT_DEFAULTS = { steps: 15000, debtFrom: FIT_DEBT_START, kcal: 2200, activities: [{ name: 'Bieganie', n: 3 }, { name: 'Siłownia', n: 2 }] };
const FIT_ROWS = 5; // ile rodzajów treningu można zaplanować
let fitness, fitWeek = 0, fitDay = null, fitNote = '', fitBusy = false;

const persistFitness = () => save('wsz.fitness', fitness);
const fitRow = id => fitness.find(r => r.id === id && !r.deleted);
const fitGoals = () => {
  const g = { ...FIT_DEFAULTS, ...fitRow('goals')?.goals };
  if (g.debtFrom < FIT_DEBT_START) g.debtFrom = FIT_DEBT_START;
  return g;
};
const fitKcal = r => r?.kcal ?? r?.kcal_fitatu ?? null; // ręczny wpis wygrywa z Fitatu
const fitNumber = n => Math.round(n).toLocaleString('pl-PL');

// dni od poniedziałku do niedzieli, offset w tygodniach od bieżącego
function fitDates(offset = fitWeek) {
  const back = (new Date().getDay() + 6) % 7;
  return Array.from({ length: 7 }, (_, i) => plus(i - back + offset * 7));
}

function changeFit(id, patch) {
  let r = fitness.find(x => x.id === id);
  if (!r) fitness.push(r = { id, steps: null, kcal: null, kcal_fitatu: null, activities: [], goals: null, deleted: false, created_at: new Date().toISOString() });
  Object.assign(r, patch, { deleted: false, updated_at: new Date().toISOString(), dirty: true });
  persistFitness();
}
function saveFit(id, patch) { changeFit(id, patch); render(); sync(); }

// Zaległe kroki to kolejka od najstarszych. Dzień poniżej celu dopisuje brakującą liczbę.
// Jeden dzien kasuje najwyzej jedna pozycje: najstarsza, i tylko gdy nadwyzka pokrywa ja w calosci.
// Dzisiejszy brak doliczamy dopiero jutro; dni bez danych o krokach pomijamy.
function fitDebt() {
  const { steps: goal, debtFrom } = fitGoals(), today = plus(0), queue = [];
  const days = fitness.filter(r => !r.deleted && r.steps > 0 && r.id >= debtFrom && r.id <= today)
    .sort((a, b) => a.id.localeCompare(b.id));
  for (const r of days) {
    let extra = r.steps - goal;
    if (extra < 0) { if (r.id < today) queue.push({ date: r.id, steps: -extra }); continue; }
    if (queue.length && extra >= queue[0].steps) queue.shift(); // jednego dnia najwyzej jedna pozycja
  }
  return queue;
}

function renderDebt() {
  const queue = fitDebt(), goal = fitGoals().steps;
  const box = document.querySelector('#fit-debt');
  const head = el('div', { className: 'fit-head' });
  head.append(el('b', { textContent: 'Kroki do odrobienia' }), el('span', queue.length
    ? { textContent: fitNumber(queue.reduce((a, q) => a + q.steps, 0)), className: 'behind' }
    : { textContent: 'nic ✓', className: 'good' }));
  if (!queue.length) return box.replaceChildren(head);
  const list = el('ol', {});
  list.append(...queue.map(q => el('li', { textContent: `${parse(q.date).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' })}: ${fitNumber(q.steps)}` })));
  box.replaceChildren(head, el('small', { textContent: `Najstarszą pozycję skasuje dzień z wynikiem ${fitNumber(goal + queue[0].steps)} kroków.` }), list);
}

function pulpitTile() {
  const r = fitRow(plus(0)), kcal = fitKcal(r), g = fitGoals();
  const parts = [r?.steps != null && `${fitNumber(r.steps)} kroków`, kcal != null && `${fitNumber(kcal)} kcal`].filter(Boolean);
  return { text: parts.length ? `Dziś: ${parts.join(' · ')}` : 'Cele tygodnia', alert: kcal != null && kcal > g.kcal };
}

function toggleActivity(date, name) {
  const done = fitRow(date)?.activities ?? [];
  saveFit(date, { activities: done.includes(name) ? done.filter(x => x !== name) : [...done, name] });
}

function renderPulpit() {
  const g = fitGoals(), dates = fitDates(), today = plus(0);
  const short = d => parse(d).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' });
  const weekday = d => parse(d).toLocaleDateString('pl-PL', { weekday: 'short' });
  document.querySelector('#fit-week').textContent = `${short(dates[0])} – ${short(dates[6])}`;

  renderDebt();
  const plan = fitPlan();
  const cards = fitActivities().map(a => {
    const planned = dates.map(d => (plan[d] ?? []).filter(a.has));
    const fromPlan = planned.filter(p => p.length).length, n = fromPlan || a.n;
    const done = dates.filter(d => fitRow(d)?.activities?.includes(a.name)).length;
    if (!n && !done) return null; // trening tylko z planu innego tygodnia
    const box = el('div', { className: 'card fit-activity' });
    const head = el('div', { className: 'fit-head' });
    head.append(el('b', { textContent: a.name }), el('span', { textContent: `${done} / ${n}${done >= n ? ' ✓' : ''}${fromPlan ? ' (plan)' : ''}`, className: done >= n ? 'good' : '' }));
    const days = el('div', { className: 'fit-days' });
    days.append(...dates.map((d, i) => {
      const b = el('button', { type: 'button', textContent: weekday(d), className: planned[i].length ? 'planned' : '',
        ariaLabel: `${a.name}, ${short(d)}${planned[i].length ? ', zaplanowany' : ''}`, disabled: d > today, onclick: () => toggleActivity(d, a.name) });
      b.setAttribute('aria-pressed', Boolean(fitRow(d)?.activities?.includes(a.name)));
      return b;
    }));
    box.append(head, el('progress', { max: n || 1, value: Math.min(done, n || 1), ariaLabel: `${a.name}: ${done} z ${n}` }), days);
    const names = dates.flatMap((d, i) => planned[i].map(p => `${weekday(d)} ${p.name || p.type}`));
    if (names.length) box.append(el('small', { textContent: `Plan: ${names.join(' · ')}` }));
    return box;
  });
  document.querySelector('#fit-activities').replaceChildren(...cards.filter(Boolean));

  const rows = dates.map(d => fitRow(d));
  const steps = rows.reduce((a, r) => a + (r?.steps ?? 0), 0);
  const eaten = rows.map(fitKcal).filter(k => k != null);
  document.querySelector('#fit-goal').textContent = `Cel dzienny: ${fitNumber(g.steps)} kroków, do ${fitNumber(g.kcal)} kcal`;
  document.querySelector('#fit-total').textContent = [`Tydzień: ${fitNumber(steps)} z ${fitNumber(g.steps * 7)} kroków`,
    eaten.length && `średnio ${fitNumber(eaten.reduce((a, b) => a + Number(b), 0) / eaten.length)} kcal`].filter(Boolean).join(' · ');

  document.querySelector('#fit-list').replaceChildren(...dates.map((d, i) => {
    const r = rows[i], kcal = fitKcal(r);
    const li = el('li', {});
    const b = el('button', { type: 'button', className: d === today ? 'fit-row today' : 'fit-row', disabled: d > today, onclick: () => openFitDay(d) });
    b.append(el('span', { textContent: `${weekday(d)} ${short(d)}` }),
      el('span', { textContent: r?.steps != null ? `${fitNumber(r.steps)} kr.` : '–', className: r?.steps >= g.steps ? 'good' : '' }),
      el('span', { textContent: kcal != null ? `${fitNumber(kcal)} kcal` : '–', className: kcal == null ? '' : kcal > g.kcal ? 'behind' : 'good' }));
    li.append(b);
    return li;
  }));
  document.querySelector('#fit-fitatu').hidden = !(key && session);
  document.querySelector('#fit-fitatu').disabled = fitBusy;
  document.querySelector('#fit-note').textContent = fitNote;
}

function openFitDay(date) {
  fitDay = date;
  const r = fitRow(date), f = document.querySelector('#fit-day-form').elements;
  document.querySelector('#fit-day-title').textContent = label(date);
  f.steps.value = r?.steps ?? '';
  f.kcal.value = r?.kcal ?? '';
  f.kcal.placeholder = r?.kcal_fitatu != null ? `z Fitatu: ${Math.round(r.kcal_fitatu)}` : '';
  document.querySelector('#fit-day').showModal();
}

function openFitGoals() {
  const g = fitGoals(), f = document.querySelector('#fit-goals-form').elements;
  f.steps.value = g.steps;
  f.debtFrom.value = g.debtFrom;
  f.debtFrom.min = [plus(-90), FIT_DEBT_START].sort().pop();
  f.kcal.value = g.kcal;
  for (let i = 0; i < FIT_ROWS; i++) {
    f[`name${i}`].value = g.activities[i]?.name ?? '';
    f[`n${i}`].value = g.activities[i]?.n ?? '';
  }
  document.querySelector('#fit-goals').showModal();
}

// Dane z zewnątrz pobierają funkcje w Supabase (supabase/functions), bo tylko one znają hasła i klucze.
// „slug” to końcówka adresu funkcji: Fitatu jest wdrożone pod quick-function.
const FIT_SPORTS = [
  { label: 'Bieganie', goal: /bieg|run/i, garmin: /running/, plan: /run$/i },
  { label: 'Siłownia', goal: /siłow|silow|gym/i, garmin: /strength/, plan: /^weighttraining$/i },
  { label: 'Rower', goal: /rower|kolar/i, garmin: /cycling|biking/, plan: /ride$/i },
  { label: 'Pływanie', goal: /pływ|plyw|basen/i, garmin: /swimming/, plan: /swim$/i },
  { label: 'Spacer', goal: /spacer|marsz|chod/i, garmin: /walking/, plan: /^walk$/i },
  { label: 'Wędrówka', goal: /wędr|wedr|góry|gory/i, garmin: /hiking/, plan: /^hike$/i }
];
// plan z Intervals.icu trzymamy tylko na urządzeniu; każde pobiera go sobie samo
const fitPlan = () => load('wsz.fitPlan', {});
const fitSport = name => FIT_SPORTS.find(s => s.goal.test(name));

// treningi z celów i z planu; „has” mówi, czy dany wpis planu należy do tego treningu
function fitActivities() {
  const list = fitGoals().activities.map(a => {
    const sport = fitSport(a.name);
    return { ...a, sport, has: p => sport ? sport.plan.test(p.type) : p.type.toLowerCase() === a.name.toLowerCase() };
  });
  for (const p of Object.values(fitPlan()).flat()) {
    if (list.some(a => a.has(p))) continue;
    const sport = FIT_SPORTS.find(s => s.plan.test(p.type));
    list.push({ name: sport?.label ?? p.type, n: 0, sport, has: x => sport ? sport.plan.test(x.type) : x.type === p.type });
  }
  return list;
}
const fitDoneByGarmin = types => fitActivities()
  .filter(a => a.sport && types.some(t => a.sport.garmin.test(t)))
  .map(a => a.name);

const FIT_SOURCES = {
  Intervals: {
    slug: 'intervals',
    store: (days, dates) => save('wsz.fitPlan', { ...fitPlan(), ...Object.fromEntries(dates.map(d => [d, days[d] ?? []])) })
  },
  Fitatu: {
    slug: 'quick-function',
    // liczy się wszystko dodane do dnia: w Fitatu nie trzeba nic odhaczać jako zjedzone
    patch: (day, row) => {
      const kcal = day.all ? Math.round(day.all) : null;
      return kcal === (row?.kcal_fitatu ?? null) ? null : { kcal_fitatu: kcal };
    }
  },
  Garmin: {
    slug: 'garmin',
    // kroki z Garmina zastępują wpisane ręcznie; treningi tylko dopisujemy, nigdy nie odznaczamy
    patch: (day, row) => {
      const patch = {}, done = row?.activities ?? [];
      if (day.steps != null && day.steps !== row?.steps) patch.steps = day.steps;
      const added = fitDoneByGarmin(day.types ?? []).filter(n => !done.includes(n));
      if (added.length) patch.activities = [...done, ...added];
      return Object.keys(patch).length ? patch : null;
    }
  }
};

// Zaległości liczą się z zakończonych dni, więc Garmina dopytujemy od ostatniego udanego pobrania
// (co najmniej tydzień wstecz), żeby niepełny wynik z popołudnia nie został w historii.
function fitCatchUp() {
  const through = load('wsz.garminThrough', null), week = plus(-6);
  let day = !through ? '' : through < week ? through : week;
  // start zaległych może być w przyszłości, a bieżący tydzień i tak pobieramy
  const first = [[fitGoals().debtFrom, plus(-90)].sort().pop(), week].sort()[0], days = [];
  for (day = day < first ? first : day; day <= plus(0); day = plus(1, parse(day))) days.push(day);
  return days;
}

async function loadSources(force) {
  if (!key || !session || fitBusy) return;
  // najpierw synchronizacja: inaczej świeże urządzenie nadpisałoby wiersze z serwera
  if (syncing) return void setTimeout(() => loadSources(force), 800);
  const week = fitDates().filter(d => d <= plus(0));
  const seen = load('wsz.fitLoadedAt', {});
  const mark = name => `${name} ${fitDates()[0]} ${plus(0)}`;
  const due = Object.entries(FIT_SOURCES).filter(([name]) => force || Date.now() - (seen[mark(name)] ?? 0) >= 3600e3);
  if (!due.length) return;
  fitBusy = true; fitNote = 'Pobieram…'; renderPulpit();
  const notes = [], keys = Object.fromEntries(due.map(([name]) => [name, mark(name)]));
  let changed = false;
  for (const [name, source] of due) {
    // plan dotyczy też przyszłych dni, pozostałe dane tylko minionych
    const dates = source.store ? fitDates() : [...new Set(name === 'Garmin' ? [...fitCatchUp(), ...week] : week)].sort();
    if (!dates.length) continue;
    try {
      for (let i = 0; i < dates.length; i += 7) {
        const part = dates.slice(i, i + 7);
        if (session.expires < Date.now() + 60000) await auth('refresh_token', { refresh_token: session.refresh });
        const { days } = await api(`/functions/v1/${source.slug}`, { method: 'POST', body: JSON.stringify({ dates: part }) }, session.access);
        source.store?.(days, part);
        for (const d of source.store ? [] : part) {
          const patch = days[d] && source.patch(days[d], fitRow(d));
          if (patch) { changeFit(d, patch); changed = true; }
        }
      }
      seen[keys[name]] = Date.now();
      if (name === 'Garmin') save('wsz.garminThrough', plus(0));
      notes.push(`${name}: pobrano.`);
    } catch (e) {
      notes.push(e.http && e.http !== 404 ? `${name}: ${e.message}` : `${name}: nie udało się połączyć. Sprawdź, czy funkcja w Supabase jest wdrożona.`);
    }
  }
  save('wsz.fitLoadedAt', seen);
  fitNote = notes.join(' ');
  fitBusy = false;
  if (changed) sync();
  render();
}

function initPulpit() {
  const q = s => document.querySelector(s);
  const move = n => { fitWeek += n; fitNote = ''; render(); loadSources(); };
  q('#fit-prev').onclick = () => move(-1);
  q('#fit-next').onclick = () => move(1);
  q('#fit-set-goals').onclick = openFitGoals;
  q('#fit-today').onclick = () => openFitDay(plus(0));
  q('#fit-fitatu').onclick = () => loadSources(true);
  q('#fit-day-cancel').onclick = () => q('#fit-day').close();
  q('#fit-goals-cancel').onclick = () => q('#fit-goals').close();
  q('#fit-day-form').onsubmit = e => {
    const f = e.target.elements, number = v => v.value === '' ? null : Math.round(Number(v.value));
    saveFit(fitDay, { steps: number(f.steps), kcal: number(f.kcal) });
  };
  for (let i = 0; i < FIT_ROWS; i++) {
    const row = el('div', { className: 'fit-plan' });
    row.append(el('input', { name: `name${i}`, maxLength: 40, placeholder: 'Trening', ariaLabel: `Nazwa treningu ${i + 1}`, autocomplete: 'off' }),
      el('input', { name: `n${i}`, type: 'number', min: 1, max: 7, inputMode: 'numeric', placeholder: 'x / tydz.', ariaLabel: `Ile razy w tygodniu, trening ${i + 1}` }));
    q('#fit-plans').append(row);
  }
  q('#fit-goals-form').onsubmit = e => {
    const f = e.target.elements, activities = [];
    for (let i = 0; i < FIT_ROWS; i++) {
      const name = f[`name${i}`].value.trim();
      if (name && !activities.some(a => a.name === name)) activities.push({ name, n: Number(f[`n${i}`].value) || 1 });
    }
    saveFit('goals', { goals: { steps: Number(f.steps.value), kcal: Number(f.kcal.value), debtFrom: f.debtFrom.value || plus(0), activities } });
  };
  addEventListener('hashchange', () => { if (location.hash === '#pulpit') loadSources(); });
}
