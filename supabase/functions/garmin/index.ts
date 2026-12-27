// Funkcja Supabase „garmin”: kroki i rodzaje treningów z podanych dni. Tylko odczyt, tylko dla właściciela.
// Oficjalne Garmin Connect Personal API (developer.garmin.com/gc-developer-program/personal/).
// Sekrety (Supabase → Edge Functions → Secrets): GARMIN_API_KEY, OWNER_EMAIL.
const GARMIN = 'https://personal.connectapi.garmin.com';
const CORS = {
  'Access-Control-Allow-Origin': '*', // i tak wymagane jest zalogowanie właściciela
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const fail = (status, msg) => Object.assign(new Error(msg), { status });

async function checkOwner(req) {
  const owner = Deno.env.get('OWNER_EMAIL')?.trim().toLowerCase();
  if (!owner) throw fail(500, 'Brak sekretu OWNER_EMAIL.');
  const res = await fetch(`${Deno.env.get('SUPABASE_URL')}/auth/v1/user`, {
    headers: { apikey: req.headers.get('apikey') ?? '', Authorization: req.headers.get('Authorization') ?? '' }
  });
  const user = res.ok ? await res.json() : null;
  if (user?.email?.toLowerCase() !== owner) throw fail(403, 'Brak dostępu.');
}

// klucz osobisty wymieniamy na token ważny dobę; odpowiedź to sam token jako tekst
async function getToken() {
  const key = Deno.env.get('GARMIN_API_KEY')?.trim();
  if (!key) throw fail(500, 'Brak sekretu GARMIN_API_KEY.');
  const res = await fetch(`${GARMIN}/personalapitoken-service/personal-api/personal-api-key/token`, { method: 'POST', headers: { Accept: '*/*', Authorization: `ApiKey ${key}` } });
  if (!res.ok) throw fail(502, `Garmin odrzucił klucz (${res.status}). Sprawdź, czy nie wygasł.`);
  let token = (await res.text()).trim();
  if (token.startsWith('{')) token = JSON.parse(token).access_token;
  if (!token) throw fail(502, 'Garmin nie zwrócił tokenu.');
  return token;
}

async function read(token, path) {
  const res = await fetch(GARMIN + path, { headers: { Accept: 'application/json', Authorization: `Bearer ${token}` } });
  if (res.status === 204) return [];
  if (!res.ok) throw fail(502, `Błąd odczytu z Garmina (${res.status}).`);
  return res.json();
}

// Garmin nie opisuje publicznie pól odpowiedzi, więc przy nieznanym układzie podajemy same nazwy pól (bez wartości)
function records(data, what) {
  const list = Array.isArray(data) ? data : data?.activities ?? data?.activityList ?? data?.values ?? data?.dailyStats;
  if (!Array.isArray(list)) throw fail(502, `Nieznany format (${what}): ${Object.keys(data ?? {}).join(', ')}`);
  return list;
}
const unknown = (what, record) => fail(502, `Nieznany format (${what}): ${Object.keys(record ?? {}).join(', ')}`);

async function readDays(token, dates) {
  const sorted = [...dates].sort(), from = sorted[0], to = sorted[sorted.length - 1];
  const days = Object.fromEntries(dates.map(d => [d, { steps: null, types: [] }]));
  for (const r of records(await read(token, `/usersummary-service/stats/steps/daily/${from}/${to}`), 'kroki')) {
    const date = r?.calendarDate ?? r?.date;
    // dzień bez zegarka ma totalSteps: null i to nie jest błąd
    const steps = r && 'totalSteps' in r ? r.totalSteps : r?.steps ?? r?.values?.totalSteps;
    if (!date || steps === undefined) throw unknown('kroki', r);
    if (days[date] && steps !== null) days[date].steps = Number(steps);
  }
  for (const a of records(await read(token, `/activitylist-service/activities/search/activities?start=0&limit=50&startDate=${from}&endDate=${to}`), 'treningi')) {
    const date = String(a?.startTimeLocal ?? '').slice(0, 10);
    const type = a?.activityType?.typeKey ?? a?.activityType?.key ?? a?.activityTypeKey ?? (typeof a?.activityType === 'string' ? a.activityType : null);
    if (!date || !type) throw unknown('treningi', a);
    if (days[date] && !days[date].types.includes(type)) days[date].types.push(type);
  }
  return days;
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    if (req.method !== 'POST') throw fail(405, 'Tylko POST.');
    await checkOwner(req);
    const { dates } = await req.json();
    if (!Array.isArray(dates) || !dates.length || dates.length > 7 || !dates.every(d => /^\d{4}-\d{2}-\d{2}$/.test(d))) throw fail(400, 'Nieprawidłowe daty.');
    return reply({ days: await readDays(await getToken(), dates) });
  } catch (e) {
    // nieznanych błędów nie pokazujemy, żeby nie wyciekły szczegóły
    return reply({ msg: e.status ? e.message : 'Błąd funkcji Garmina.' }, e.status ?? 500);
  }
});
