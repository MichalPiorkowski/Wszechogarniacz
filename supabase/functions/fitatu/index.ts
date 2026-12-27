// Funkcja Supabase „fitatu”: zwraca sumy zjedzonych kcal z podanych dni. Tylko odczyt, tylko dla właściciela.
// Korzysta z nieoficjalnego dostępu (jak github.com/AndekQR/fitatu-mcp-unofficial), więc może przestać działać.
// Sekrety (Supabase → Edge Functions → Secrets): FITATU_EMAIL, FITATU_PASSWORD, FITATU_API_SECRET, OWNER_EMAIL.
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

function fitatuHeaders(extra = {}) {
  return {
    'content-type': 'application/json;charset=UTF-8',
    'api-key': 'FITATU-MOBILE-APP',
    'api-secret': Deno.env.get('FITATU_API_SECRET') ?? '',
    'app-uuid': '64c2d1b0-c8ad-11e8-8956-0242ac120008',
    'app-os': 'ANDROID',
    'app-version': '4.14.4',
    'user-agent': 'Dart/3.10 (dart:io)',
    'app-timezone': 'Europe/Warsaw',
    'app-locale': 'pl_PL',
    'app-searchlocale': 'pl_PL',
    'app-storagelocale': 'pl_PL',
    ...extra
  };
}

async function login() {
  const username = Deno.env.get('FITATU_EMAIL'), password = Deno.env.get('FITATU_PASSWORD');
  if (!username || !password || !Deno.env.get('FITATU_API_SECRET')) throw fail(500, 'Brak sekretów Fitatu w Supabase.');
  const res = await fetch('https://fitatu.com/api/login', { method: 'POST', headers: fitatuHeaders(), body: JSON.stringify({ _username: username, _password: password }) });
  if (!res.ok) throw fail(502, `Logowanie do Fitatu nieudane (${res.status}).`);
  const data = await res.json();
  const token = data.token || data.access_token;
  if (!token) throw fail(502, 'Fitatu nie zwróciło tokenu.');
  const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
  const claims = JSON.parse(atob(part.padEnd(Math.ceil(part.length / 4) * 4, '=')));
  const id = claims.user_id || claims.uid || claims.id || claims.sub;
  if (!id) throw fail(502, 'Brak identyfikatora użytkownika Fitatu.');
  return { token, id: String(id) };
}

// eaten = tylko oznaczone jako zjedzone, all = wszystko z planu dnia
function sumDay(plan) {
  if (!plan?.dietPlan) throw fail(502, 'Fitatu zwróciło nieznany format danych.');
  let eaten = 0, all = 0;
  for (const meal of Object.values(plan.dietPlan)) {
    for (const item of meal?.items ?? []) {
      if (!item || item.deletedAt) continue;
      const energy = Number(item.energy) || 0;
      all += energy;
      if (item.eaten === true) eaten += energy;
    }
  }
  return { eaten, all };
}

async function readDay({ token, id }, date) {
  const headers = fitatuHeaders({ authorization: `Bearer ${token}`, 'api-cluster': `dart-pl-pl${id}` });
  let res;
  for (const base of ['https://pl-pl.fitatu.com/api', 'https://fitatu.com/api']) {
    res = await fetch(`${base}/diet-and-activity-plan/${encodeURIComponent(id)}/day/${date}`, { headers }).catch(() => null);
    if (res?.ok) return sumDay(await res.json());
  }
  if (res?.status === 404) return { eaten: 0, all: 0 };
  throw fail(502, `Nie udało się odczytać dnia z Fitatu (${res?.status ?? 'brak połączenia'}).`);
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    if (req.method !== 'POST') throw fail(405, 'Tylko POST.');
    await checkOwner(req);
    const { dates } = await req.json();
    if (!Array.isArray(dates) || !dates.length || dates.length > 7 || !dates.every(d => /^\d{4}-\d{2}-\d{2}$/.test(d))) throw fail(400, 'Nieprawidłowe daty.');
    const user = await login(), days = {};
    for (const date of dates) days[date] = await readDay(user, date);
    return reply({ days });
  } catch (e) {
    // nieznanych błędów nie pokazujemy, żeby nie wyciekły szczegóły
    return reply({ msg: e.status ? e.message : 'Błąd funkcji Fitatu.' }, e.status ?? 500);
  }
});
