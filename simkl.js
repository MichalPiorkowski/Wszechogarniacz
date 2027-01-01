// Simkl: pobiera ukończone anime i zalicza je w postanowieniach ze źródłem „Simkl”.
// Logowanie kodem (device flow), bez client secret i tylko z prawem do odczytu (media:read).
// Korzysta z funkcji z app.js i goals.js, wywoływanych dopiero po ich załadowaniu.
const SIMKL_ID = window.CONFIG.simkl || '';
const SIMKL_API = 'https://api.simkl.com';
const SIMKL_SOURCES = { simkl_series: 'Simkl: serie anime', simkl_all: 'Simkl: serie, filmy i OVA' };
const NOT_SERIES = ['movie', 'ova', 'special', 'music video'];
const SIMKL_PAUSE = 15 * 60 * 1000; // zasady API: sprawdzać nie częściej niż co 15 minut

// { access, refresh, expires, checked, snapshot, items: { id: { title, type, date } } }
let simkl = null, simklBusy = false, simklAgain = false, simklNote = '', simklLogin = 0;

const saveSimkl = () => save('wsz.simkl', simkl);

async function simklApi(path, { form, token, query } = {}) {
  const params = new URLSearchParams({ client_id: SIMKL_ID, 'app-name': 'wszechogarniacz', 'app-version': window.APP_VERSION.split(' ')[0], ...query });
  const res = await fetch(`${SIMKL_API}${path}?${params}`, {
    ...(form && { method: 'POST', body: new URLSearchParams({ client_id: SIMKL_ID, ...form }) }),
    ...(token && { headers: { Authorization: `Bearer ${token}` } })
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(body?.error_description || body?.error || `HTTP ${res.status}`), { http: res.status, code: body?.error });
  return body;
}

const simklTokens = r => ({ access: r.access_token, refresh: r.refresh_token, expires: Date.now() + r.expires_in * 1000 });

async function connectSimkl() {
  const attempt = ++simklLogin; // zamknięcie okna lub nowa próba przerywa czekanie
  const dialog = document.querySelector('#simkl-dialog');
  const info = document.querySelector('#simkl-info');
  const link = document.querySelector('#simkl-link');
  document.querySelector('#simkl-code').textContent = '…';
  link.hidden = true;
  info.textContent = 'Pobieram kod…';
  dialog.showModal();
  try {
    const d = await simklApi('/oauth2/device', { form: { scope: 'media:read' } });
    if (attempt !== simklLogin) return;
    document.querySelector('#simkl-code').textContent = d.user_code;
    link.href = `https://simkl.com/pin?user_code=${encodeURIComponent(d.user_code)}`;
    link.hidden = false;
    info.textContent = 'Otwórz Simkl, sprawdź, czy kod jest ten sam, i zatwierdź. Potem wróć tutaj.';
    const end = Date.now() + d.expires_in * 1000;
    let wait = d.interval || 5;
    while (Date.now() < end) {
      await new Promise(r => setTimeout(r, wait * 1000));
      if (attempt !== simklLogin) return;
      try {
        const r = await simklApi('/oauth2/token', { form: { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: d.device_code } });
        if (attempt !== simklLogin) return;
        simkl = { ...simklTokens(r), checked: 0, snapshot: null, items: {} };
        saveSimkl();
        dialog.close();
        return simklSync(true);
      } catch (e) {
        if (e.code === 'slow_down') wait += 5;
        else if (e.code === 'expired_token') break;
        // brak sieci podczas przełączania aplikacji nie przerywa logowania
        else if (e.http && e.code !== 'authorization_pending') throw e;
      }
    }
    link.hidden = true;
    info.textContent = 'Kod wygasł. Zamknij okno i spróbuj ponownie.';
  } catch (e) {
    if (attempt === simklLogin) info.textContent = e.http ? `Simkl odrzucił połączenie: ${e.message}` : 'Brak połączenia z Simkl.';
  }
}

function disconnectSimkl() {
  if (simkl) simklApi('/oauth2/revoke', { form: { token: simkl.refresh } }).catch(() => {});
  simkl = null; simklNote = '';
  localStorage.removeItem('wsz.simkl');
}

function applySimkl(items, entries) {
  for (const e of entries) {
    const media = e.show ?? e.anime ?? {};
    const id = media.ids?.simkl;
    if (!id) continue;
    if (e.status && e.status !== 'completed') { delete items[id]; continue; }
    items[id] = {
      title: media.title || 'bez tytułu',
      type: e.anime_type ?? media.anime_type ?? null,
      date: e.last_watched_at ? iso(new Date(e.last_watched_at)) : null
    };
  }
}

// dopisuje ukończone anime z terminu postanowienia i usuwa te cofnięte w Simkl; wpisy ręczne zostają
function creditSimkl(g) {
  const fits = i => g.source === 'simkl_all' || !NOT_SERIES.includes(i.type);
  const inRange = d => d && d >= g.date_from && d <= g.date_to;
  const kept = g.progress.filter(e => !e.simkl || (simkl.items[e.simkl] && fits(simkl.items[e.simkl]) && inRange(e.date)));
  const known = new Set(kept.map(e => e.simkl && String(e.simkl)));
  const manual = new Set(kept.filter(e => !e.simkl).map(e => e.title.toLowerCase()));
  const added = Object.entries(simkl.items)
    .filter(([id, i]) => !known.has(id) && fits(i) && inRange(i.date) && !manual.has(i.title.toLowerCase()))
    .map(([id, i]) => ({ id: `simkl-${id}`, simkl: id, date: i.date, title: i.title }));
  if (added.length || kept.length !== g.progress.length) changeGoal(g, { progress: [...kept, ...added] });
}

// --- odcinki przy pozycjach listy w postanowieniach ---
const wantsSimkl = g => !g.deleted && Boolean(g.source || g.items?.length);
const sameTitle = text => String(text).toLocaleLowerCase('pl').normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '');

// cała biblioteka anime, wszystkie statusy: tytuł i liczba odcinków
function simklLibrary(entries) {
  const library = {};
  for (const e of entries) {
    const media = e.show ?? e.anime ?? {}, id = media.ids?.simkl;
    if (!id) continue;
    library[id] = { title: media.title || 'bez tytułu', status: e.status ?? null, watched: e.watched_episodes_count ?? 0, total: e.total_episodes_count ?? 0 };
  }
  return library;
}

// pozycja listy + wpis z Simkl; ukończone anime odhacza się samo (nigdy nie odznaczamy)
function linkedItem(item, id) {
  const found = simkl?.library?.[id];
  if (!found) return item;
  const done = found.status === 'completed';
  return { ...item, simkl: String(id), watched: done ? found.total : found.watched, total: found.total, done: item.done || done };
}

function trackLists() {
  if (!simkl?.library) return;
  const byTitle = new Map(Object.entries(simkl.library).map(([id, x]) => [sameTitle(x.title), id]));
  for (const g of goals.filter(g => !g.deleted && g.items?.length)) {
    // 'none' = świadomie bez powiązania
    const items = g.items.map(i => i.simkl === 'none' ? i : linkedItem(i, i.simkl ?? byTitle.get(sameTitle(i.title))));
    if (JSON.stringify(items) !== JSON.stringify(g.items)) changeGoal(g, { items });
  }
}

async function simklSync(force = false) {
  if (!SIMKL_ID) return;
  if (simklBusy) { simklAgain ||= force; return; }
  simkl = load('wsz.simkl', null); // inna karta mogła odświeżyć token
  if (!simkl || !goals.some(wantsSimkl)) return renderSimkl();
  if (!force && Date.now() - simkl.checked < SIMKL_PAUSE) return;
  simklBusy = true; simklNote = 'Sprawdzam…'; renderSimkl();
  // odłączenie lub wylogowanie w trakcie pobierania unieważnia wynik
  const mine = simkl, active = () => simkl === mine;
  try {
    if (mine.expires < Date.now() + 60000) {
      const fresh = simklTokens(await simklApi('/oauth2/token', { form: { grant_type: 'refresh_token', refresh_token: mine.refresh } }));
      if (!active()) return;
      Object.assign(mine, fresh, { refresh: fresh.refresh ?? mine.refresh });
      saveSimkl();
    }
    const now = await simklApi('/sync/activities', { token: mine.access });
    const old = mine.snapshot;
    const snapshot = { all: now.all, anime: now.anime?.all ?? null, removed: now.anime?.removed_from_list ?? null };
    let items = mine.items;
    if (!old || old.removed !== snapshot.removed) {
      const r = await simklApi('/sync/all-items/anime/completed', { token: mine.access });
      items = {};
      applySimkl(items, r?.anime ?? []);
    } else if (old.anime !== snapshot.anime) {
      const r = await simklApi('/sync/all-items/anime', { token: mine.access, query: { date_from: old.all } });
      items = { ...items };
      applySimkl(items, r?.anime ?? []);
    }
    let { library, libraryAt } = mine;
    if (goals.some(g => !g.deleted && g.items?.length) && (!library || libraryAt !== snapshot.all)) {
      const r = await simklApi('/sync/all-items/anime', { token: mine.access });
      library = simklLibrary(r?.anime ?? []);
      libraryAt = snapshot.all;
    }
    if (!active()) return;
    Object.assign(mine, { items, snapshot, library, libraryAt, checked: Date.now() });
    saveSimkl();
    simklNote = '';
    goals.filter(g => !g.deleted && g.source).forEach(creditSimkl);
    trackLists();
    if (document.querySelector('#log').open) drawLog();
  } catch (e) {
    if (!active()) return;
    if (e.http === 401 || e.code === 'invalid_grant') {
      simkl = null; localStorage.removeItem('wsz.simkl');
      simklNote = 'Połączenie z Simkl wygasło. Połącz ponownie.';
    } else simklNote = e.http ? `Błąd Simkl: ${e.message}` : 'Brak połączenia z Simkl.';
  } finally {
    simklBusy = false;
    renderSimkl();
    if (simklAgain) { simklAgain = false; simklSync(true); }
  }
}

function renderSimkl() {
  const box = document.querySelector('#simkl');
  box.hidden = !SIMKL_ID;
  if (!SIMKL_ID) return;
  const button = (textContent, onclick) => el('button', { type: 'button', textContent, onclick });
  const text = simklNote || (!simkl ? 'Połącz Simkl, żeby ukończone anime zaliczały się same.'
    : !goals.some(wantsSimkl) ? 'Połączono. W postanowieniu wybierz „Zaliczanie: Simkl” albo dodaj listę z tytułami anime.'
    : `Połączono · sprawdzono ${new Date(simkl.checked).toLocaleString('pl-PL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`);
  const row = el('div', { className: 'row' });
  if (simkl) row.append(button('Sprawdź teraz', () => simklSync(true)), button('Odłącz', () => { disconnectSimkl(); render(); }));
  else row.append(button('Połącz z Simkl', connectSimkl));
  box.replaceChildren(el('small', { textContent: text }), row,
    el('a', { textContent: 'Dane o anime: Simkl', href: 'https://simkl.com', target: '_blank', rel: 'noopener noreferrer' }));
}

function initSimkl() {
  simkl = load('wsz.simkl', null);
  const dialog = document.querySelector('#simkl-dialog');
  dialog.addEventListener('close', () => { simklLogin++; });
  document.querySelector('#simkl-close').onclick = () => dialog.close();
}
