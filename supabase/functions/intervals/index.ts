// Funkcja Supabase „intervals”: zaplanowane treningi z kalendarza Intervals.icu (tam wysyła je RestOrTrain).
// Tylko odczyt, tylko dla właściciela.
// Sekrety (Supabase → Edge Functions → Secrets): INTERVALS_API_KEY, OWNER_EMAIL,
// opcjonalnie INTERVALS_ATHLETE_ID (np. i12345, widoczny obok klucza w Developer Settings).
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

async function readPlan(dates) {
  const key = Deno.env.get('INTERVALS_API_KEY')?.trim();
  if (!key) throw fail(500, 'Brak sekretu INTERVALS_API_KEY.');
  const sorted = [...dates].sort();
  // zawodnik 0 oznacza właściciela klucza, ale można też podać identyfikator wprost
  const athlete = Deno.env.get('INTERVALS_ATHLETE_ID')?.trim() || '0';
  const res = await fetch(`https://intervals.icu/api/v1/athlete/${encodeURIComponent(athlete)}/events?oldest=${sorted[0]}&newest=${sorted[sorted.length - 1]}`, {
    headers: { Authorization: `Basic ${btoa(`API_KEY:${key}`)}`, Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 (compatible; Wszechogarniacz)' }
  });
  if (!res.ok) {
    const why = (await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 150);
    throw fail(502, `Intervals.icu odmówił (${res.status}, zawodnik ${athlete}): ${why}`);
  }
  const events = await res.json();
  if (!Array.isArray(events)) throw fail(502, `Nieznany format (plan): ${Object.keys(events ?? {}).join(', ')}`);
  const days = Object.fromEntries(dates.map(d => [d, []]));
  for (const e of events) {
    if (e?.category !== 'WORKOUT') continue; // pomijamy notatki, zawody docelowe itp.
    const date = String(e.start_date_local ?? '').slice(0, 10);
    if (!date || !e.type) throw fail(502, `Nieznany format (plan): ${Object.keys(e).join(', ')}`);
    days[date]?.push({ type: String(e.type), name: String(e.name ?? '').slice(0, 100) });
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
    return reply({ days: await readPlan(dates) });
  } catch (e) {
    // nieznanych błędów nie pokazujemy, żeby nie wyciekły szczegóły
    return reply({ msg: e.status ? e.message : 'Błąd funkcji Intervals.' }, e.status ?? 500);
  }
});
