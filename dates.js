// Ważne daty: własne (urodziny, rocznice), najbliższe mecze FC Barcelony i terminarz LEC.
// Korzysta z funkcji z app.js, wywoływanych dopiero po ich załadowaniu.
const DATE_KINDS = { birthday: ['🎂', 'Urodziny'], anniversary: ['💍', 'Rocznica'], other: ['📌', 'Inne'] };
const DATE_TABS = { own: 'Moje daty', barca: 'Barça', lec: 'LEC', cal: '📅' };
const FEED_MAX_AGE = 60 * 60 * 1000, FEED_RETRY = 5 * 60 * 1000, FEED_SHOWN = 3;
// nieoficjalne, publiczne źródła (te same, z których korzystają strony ESPN i lolesports.com)
const BARCA_URL = 'https://site.api.espn.com/apis/site/v2/sports/soccer/all/teams/83/schedule?fixture=true';
const LEC_URL = 'https://esports-api.lolesports.com/persisted/gw/getSchedule?hl=pl-PL&leagueId=98767991302996019';
const LEC_KEY = '0TvQnueqKa5mxJntVWt0w4LpLfEkrV1Ta8rQBb9Z'; // klucz strony lolesports.com, nie nasz sekret

let dates, dateTab = 'own', editingDate = null;
let calMonth = null, calDay = null; // pokazywany miesiąc i wybrany dzień w kalendarzu
const feeds = { barca: { busy: false, failed: 0 }, lec: { busy: false, failed: 0 } };

const persistDates = () => save('wsz.dates', dates);
const feedCache = name => load('wsz.feeds', {})[name] ?? { at: 0, items: [] };

// najbliższe wystąpienie; 29 lutego w zwykłym roku wypada 1 marca
function nextDate(d) {
  if (!d.yearly) return d.date;
  const [y, m, day] = d.date.split('-').map(Number), now = new Date().getFullYear();
  const inYear = year => iso(new Date(year, m - 1, day));
  const year = Math.max(y, inYear(now) >= plus(0) ? now : now + 1);
  return inYear(year);
}
const daysTo = date => Math.round((parse(date) - parse(plus(0))) / 864e5);
const inDays = n => n === 0 ? 'dziś' : n === 1 ? 'jutro' : `za ${n} dni`;
const upcomingDates = () => dates.filter(d => !d.deleted).map(d => ({ ...d, next: nextDate(d) }))
  .filter(d => d.next >= plus(0)).sort((a, b) => a.next.localeCompare(b.next) || a.title.localeCompare(b.title, 'pl'));

function dateAge(d) {
  const years = Number(d.next.slice(0, 4)) - Number(d.date.slice(0, 4));
  if (!d.yearly || years < 1) return '';
  return d.kind === 'birthday' ? `kończy ${years}` : `${years}. rocznica`;
}

const matchDay = at => iso(new Date(at));
const matchTime = at => new Date(at).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
const matchDate = at => new Date(at).toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' });

// mecz trwający (do 2 godzin od rozpoczęcia) nadal pokazujemy
const barcaNext = () => feedCache('barca').items.filter(m => Date.parse(m.at) > Date.now() - 2 * 3600e3).slice(0, FEED_SHOWN);
function lecDays() {
  const days = new Map();
  for (const m of feedCache('lec').items.filter(m => matchDay(m.at) >= plus(0))) {
    const day = matchDay(m.at);
    if (!days.has(day)) { if (days.size === FEED_SHOWN) break; days.set(day, []); }
    days.get(day).push(m);
  }
  return [...days.values()];
}

async function getJson(url, headers) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

const FEED_LOADERS = {
  async barca() {
    const data = await getJson(BARCA_URL);
    return (data.events ?? []).map(e => {
      const teams = e.competitions?.[0]?.competitors ?? [];
      const side = s => teams.find(t => t.homeAway === s)?.team?.displayName ?? '?';
      return { at: e.date, timeKnown: e.timeValid !== false, home: side('home'), away: side('away'), league: e.league?.name ?? '' };
    }).sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).slice(0, 10);
  },
  async lec() {
    const headers = { 'x-api-key': LEC_KEY }, found = [];
    let token = '';
    // terminarz jest podzielony na strony: dobieramy następne, aż będą 3 dni rozgrywek
    for (let page = 0; page < 3; page++) {
      const { schedule } = (await getJson(LEC_URL + (token && `&pageToken=${encodeURIComponent(token)}`), headers)).data;
      found.push(...schedule.events.filter(e => e.type === 'match' && e.state !== 'completed' && matchDay(e.startTime) >= plus(0))
        .map(e => ({ at: e.startTime, stage: e.blockName ?? '', teams: e.match.teams.map(t => t.name || t.code || '?') })));
      token = schedule.pages?.newer;
      if (!token || new Set(found.map(m => matchDay(m.at))).size > FEED_SHOWN) break;
    }
    return found.sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).slice(0, 30);
  }
};

async function loadFeed(name, force = false) {
  const state = feeds[name];
  if (state.busy || !navigator.onLine) return;
  if (!force && (Date.now() - feedCache(name).at < FEED_MAX_AGE || Date.now() - state.failed < FEED_RETRY)) return;
  state.busy = true;
  if (force) render();
  try {
    const items = await FEED_LOADERS[name]();
    save('wsz.feeds', { ...load('wsz.feeds', {}), [name]: { at: Date.now(), items } });
    state.failed = 0;
  } catch { state.failed = Date.now(); }
  state.busy = false;
  render();
}

function changeDate(row, patch) {
  row = dates.find(x => x.id === row.id) ?? row; // synchronizacja mogła podmienić obiekt
  Object.assign(row, patch, { updated_at: new Date().toISOString(), dirty: true });
  persistDates(); render(); sync();
}

function datesTile() {
  const next = upcomingDates()[0], match = barcaNext()[0];
  if (next && daysTo(next.next) <= 7) return { text: `${next.title}: ${inDays(daysTo(next.next))}`, alert: daysTo(next.next) === 0 };
  if (match && daysTo(matchDay(match.at)) === 0) return { text: `Barça gra dziś ${match.timeKnown ? matchTime(match.at) : ''}`.trim() };
  return { text: next ? `${next.title}: ${label(next.next)}` : '' };
}

// do karty „Dziś”: własne daty z 3 dni i dzisiejszy mecz
function datesToday() {
  const own = upcomingDates().filter(d => daysTo(d.next) <= 3)
    .map(d => ({ icon: DATE_KINDS[d.kind]?.[0] ?? '📌', module: 'dates', title: d.title, note: inDays(daysTo(d.next)) }));
  const match = barcaNext().filter(m => matchDay(m.at) === plus(0))
    .map(m => ({ icon: '⚽', module: 'dates', title: `${m.home} – ${m.away}`, note: m.timeKnown ? matchTime(m.at) : 'dziś' }));
  return [...own, ...match];
}

function ownDateItem(d) {
  const days = daysTo(d.next);
  const li = el('li', { className: days < 0 ? 'finished' : days <= 3 ? 'soon' : '' });
  const b = el('button', { type: 'button', className: 'name', onclick: () => openDate(dates.find(x => x.id === d.id)) });
  const when = [parse(d.next).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long', year: 'numeric' }), days >= 0 && inDays(days)];
  b.append(el('span', { textContent: `${DATE_KINDS[d.kind]?.[0] ?? '📌'} ${d.title}` }), el('small', { textContent: when.filter(Boolean).join(' · ') }));
  for (const line of [dateAge(d), d.note]) if (line) b.append(el('small', { textContent: line }));
  li.append(b);
  return li;
}

function feedItem(title, ...lines) {
  const li = el('li', {}), box = el('div', {});
  box.append(el('span', { textContent: title }), ...lines.filter(Boolean).map(textContent => el('small', { textContent })));
  li.append(box);
  return li;
}

// wszystko, co wypada w danym miesiącu: { dzień: [wydarzenia] }
function monthEvents(y, m) {
  const days = {};
  const add = (day, event) => { if (day.startsWith(iso(new Date(y, m, 1)).slice(0, 7))) (days[day] ??= []).push(event); };
  for (const d of dates.filter(d => !d.deleted)) {
    const [, month, day] = d.date.split('-').map(Number);
    // powtarzane co roku pokazujemy od roku wpisanej daty
    const at = d.yearly ? iso(new Date(y, month - 1, day)) : d.date;
    if (at >= d.date) add(at, { icon: DATE_KINDS[d.kind]?.[0] ?? '📌', title: d.title, note: d.note, open: () => openDate(dates.find(x => x.id === d.id)) });
  }
  for (const v of healthRows('visit')) add(v.date, { icon: '🩺', title: v.title, note: v.at_time, open: () => openHealth('visit', v) });
  for (const match of feedCache('barca').items) add(matchDay(match.at), { icon: '⚽', title: `${match.home} – ${match.away}`, note: [match.timeKnown && matchTime(match.at), match.league].filter(Boolean).join(' · ') });
  for (const match of feedCache('lec').items) add(matchDay(match.at), { icon: '🎮', title: match.teams.join(' vs '), note: `${matchTime(match.at)} · LEC` });
  return days;
}

// rysuje siatkę miesiąca, zwraca listę wydarzeń wybranego dnia
function drawCalendar(box) {
  calDay ??= plus(0);
  calMonth ??= parse(calDay);
  const y = calMonth.getFullYear(), m = calMonth.getMonth(), events = monthEvents(y, m);
  const step = n => () => {
    calMonth = new Date(y, m + n, 1);
    calDay = iso(calMonth).slice(0, 7) === plus(0).slice(0, 7) ? plus(0) : iso(calMonth);
    render();
  };
  const head = el('div', { className: 'head' });
  head.append(el('button', { type: 'button', textContent: '‹', ariaLabel: 'Poprzedni miesiąc', onclick: step(-1) }),
    el('b', { textContent: calMonth.toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' }) }),
    el('button', { type: 'button', textContent: '›', ariaLabel: 'Następny miesiąc', onclick: step(1) }));
  const grid = el('div', { className: 'grid' });
  grid.append(...['pn', 'wt', 'śr', 'cz', 'pt', 'so', 'nd'].map(d => el('small', { textContent: d })));
  for (let i = (new Date(y, m, 1).getDay() + 6) % 7; i > 0; i--) grid.append(el('span', {}));
  for (let d = 1; d <= new Date(y, m + 1, 0).getDate(); d++) {
    const day = iso(new Date(y, m, d)), found = events[day] ?? [];
    const b = el('button', { type: 'button', className: day === plus(0) ? 'today' : '', ariaLabel: `${d}, wydarzeń: ${found.length}`, onclick: () => { calDay = day; render(); } });
    b.append(el('span', { textContent: d }), el('small', { textContent: [...new Set(found.map(e => e.icon))].slice(0, 2).join('') }));
    b.setAttribute('aria-pressed', day === calDay);
    grid.append(b);
  }
  box.replaceChildren(head, grid);

  const chosen = events[calDay] ?? [];
  return [el('li', { className: 'day', textContent: parse(calDay).toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' }) }),
    ...(chosen.length ? chosen.map(e => {
      if (!e.open) return feedItem(`${e.icon} ${e.title}`, e.note);
      const li = el('li', {}), b = el('button', { type: 'button', className: 'name', onclick: e.open });
      b.append(el('span', { textContent: `${e.icon} ${e.title}` }), ...(e.note ? [el('small', { textContent: e.note })] : []));
      li.append(b);
      return li;
    }) : [el('li', { className: 'none', textContent: 'Brak wydarzeń.' })])];
}

function renderDates() {
  document.querySelector('#date-tabs').replaceChildren(...Object.entries(DATE_TABS).map(([id, name]) => {
    const b = el('button', { type: 'button', textContent: name, onclick: () => { dateTab = id; render(); } });
    b.setAttribute('aria-pressed', dateTab === id);
    if (id === 'cal') b.ariaLabel = 'Kalendarz';
    return b;
  }));
  const own = dateTab === 'own', cal = dateTab === 'cal', list = [], past = [];
  const calendar = document.querySelector('#date-cal');
  calendar.hidden = !cal;
  if (!cal) calendar.replaceChildren();
  const empty = document.querySelector('#date-empty'), status = document.querySelector('#date-status');
  document.querySelector('#new-date').hidden = !own && !cal;
  status.hidden = own || cal;

  if (own) {
    list.push(...upcomingDates().map(ownDateItem));
    past.push(...dates.filter(d => !d.deleted && !d.yearly && d.date < plus(0)).sort((a, b) => b.date.localeCompare(a.date))
      .map(d => ownDateItem({ ...d, next: d.date })));
    empty.textContent = 'Nic tu jeszcze nie ma.';
  } else if (cal) {
    list.push(...drawCalendar(calendar));
  } else {
    if (dateTab === 'barca') list.push(...barcaNext().map(m => feedItem(`${m.home} – ${m.away}`,
      `${matchDate(m.at)}, ${m.timeKnown ? matchTime(m.at) : 'godzina nieustalona'}`, m.league)));
    else for (const matches of lecDays()) {
      list.push(el('li', { className: 'day', textContent: [matchDate(matches[0].at), matches[0].stage].filter(Boolean).join(' · ') }));
      list.push(...matches.map(m => feedItem(m.teams.join(' vs '), matchTime(m.at))));
    }
    const state = feeds[dateTab], cache = feedCache(dateTab);
    const checked = cache.at ? `sprawdzono ${new Date(cache.at).toLocaleString('pl-PL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : '';
    status.replaceChildren(
      el('small', { textContent: state.busy ? 'Sprawdzam…' : [state.failed ? 'Nie udało się pobrać' : '', checked].filter(Boolean).join(' · ') }),
      el('button', { type: 'button', textContent: 'Odśwież', disabled: state.busy, onclick: () => loadFeed(dateTab, true) }));
    empty.textContent = state.busy ? 'Pobieram…' : cache.at ? 'Brak zaplanowanych meczów.' : 'Brak danych.';
  }
  empty.hidden = list.length > 0 || past.length > 0;
  document.querySelector('#date-list').replaceChildren(...list);
  const box = document.querySelector('#date-past');
  box.hidden = !past.length;
  box.querySelector('summary').textContent = `Minione (${past.length})`;
  box.querySelector('ul').replaceChildren(...past);
  // LEC pobieramy dopiero po wejściu w zakładkę
  if (currentModule() === 'dates') {
    if (cal) { loadFeed('barca'); loadFeed('lec'); }
    else if (!own) loadFeed(dateTab);
  }
}

function openDate(row) {
  editingDate = row;
  const f = document.querySelector('#date-form').elements;
  f.title.value = row?.title ?? '';
  f.kind.value = row?.kind ?? 'birthday';
  // nowa data z kalendarza dostaje wybrany dzień
  f.date.value = row?.date ?? (dateTab === 'cal' && calDay ? calDay : plus(0));
  f.yearly.checked = row?.yearly ?? true;
  f.note.value = row?.note ?? '';
  document.querySelector('#date-delete').hidden = !row;
  document.querySelector('#date-item').showModal();
}

function initDates() {
  const dialog = document.querySelector('#date-item'), form = document.querySelector('#date-form'), f = form.elements;
  f.kind.append(...Object.entries(DATE_KINDS).map(([value, [icon, name]]) => el('option', { value, textContent: `${icon} ${name}` })));
  document.querySelector('#new-date').onclick = () => openDate(null);
  document.querySelector('#date-cancel').onclick = () => dialog.close();
  document.querySelector('#date-delete').onclick = () => {
    if (!confirm(`Usunąć „${editingDate.title}”?`)) return;
    dialog.close(); changeDate(editingDate, { deleted: true });
  };
  form.onsubmit = () => {
    const title = f.title.value.trim();
    if (!title) return;
    let row = editingDate && dates.find(x => x.id === editingDate.id);
    if (!row) { row = { id: crypto.randomUUID(), deleted: false, created_at: new Date().toISOString() }; dates.push(row); }
    changeDate(row, { title, kind: f.kind.value, date: f.date.value, yearly: f.yearly.checked, note: f.note.value.trim() || null });
  };
  // mecz na karcie „Dziś” wymaga danych od razu po starcie i po powrocie do aplikacji
  loadFeed('barca');
  document.addEventListener('visibilitychange', () => { if (!document.hidden) loadFeed('barca'); });
}
