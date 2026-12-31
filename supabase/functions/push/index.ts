// Funkcja Supabase „push”: codzienne powiadomienie o 9:00 o tym, co wymaga uwagi.
// W ustawieniach funkcji wyłącz „Verify JWT” (harmonogram wywołuje ją bez logowania).
// Sekret: tylko OWNER_EMAIL. Klucze do powiadomień funkcja tworzy sama i trzyma w tabeli push_config.
// Wywołanie bez logowania może najwyżej wysłać należne dziś powiadomienie właściciela; nie zwraca danych.
const SEND_HOUR = 9;
const ZONE = 'Europe/Warsaw';
const SUBJECT = 'https://michalpiorkowski.github.io/Wszechogarniacz/';
const CORS = {
  'Access-Control-Allow-Origin': '*',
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
  return user.id;
}

// dostęp do bazy kluczem serwerowym (tylko wewnątrz funkcji)
async function db(path, options = {}) {
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const res = await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/${path}`, {
    ...options,
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...options.headers }
  });
  const text = await res.text();
  if (!res.ok) throw fail(500, `Baza: ${res.status} ${text.slice(0, 150)}`);
  return text ? JSON.parse(text) : null;
}

// --- klucze i szyfrowanie Web Push (RFC 8291 i 8292) ---
const bytes = text => new TextEncoder().encode(text);
const join = (...parts) => {
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.length; }
  return all;
};
const b64 = data => btoa(String.fromCharCode(...new Uint8Array(data))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = text => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

async function hkdf(salt, ikm, info, length) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

async function encrypt(subscription, text) {
  const theirs = unb64(subscription.p256dh), auth = unb64(subscription.auth);
  const mine = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const myPublic = new Uint8Array(await crypto.subtle.exportKey('raw', mine.publicKey));
  const theirKey = await crypto.subtle.importKey('raw', theirs, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: theirKey }, mine.privateKey, 256));
  const ikm = await hkdf(auth, shared, join(bytes('WebPush: info\0'), theirs, myPublic), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, bytes('Content-Encoding: aes128gcm\0'), 16);
  const iv = await hkdf(salt, ikm, bytes('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, join(bytes(text), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, myPublic.length]), myPublic, sealed);
}

async function vapidHeader(config, endpoint) {
  const key = await crypto.subtle.importKey('jwk', config.private_jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const part = o => b64(bytes(JSON.stringify(o)));
  const body = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: SUBJECT })}`;
  const sign = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, bytes(body));
  return `vapid t=${body}.${b64(sign)}, k=${config.public_key}`;
}

async function getConfig() {
  const read = async () => (await db('push_config?id=eq.1&select=public_key,private_jwk,last_sent'))[0];
  const saved = await read();
  if (saved) return saved;
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  await db('push_config?on_conflict=id', {
    method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
    body: JSON.stringify({ id: 1, public_key: b64(await crypto.subtle.exportKey('raw', pair.publicKey)), private_jwk: await crypto.subtle.exportKey('jwk', pair.privateKey) })
  });
  return read();
}

async function send(config, subscription, message) {
  const res = await fetch(subscription.endpoint, {
    method: 'POST',
    headers: { Authorization: await vapidHeader(config, subscription.endpoint), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '43200', Urgency: 'high' },
    body: await encrypt(subscription, JSON.stringify(message))
  });
  // telefon wyrejestrował się: usuwamy, żeby nie próbować w nieskończoność
  if (res.status === 404 || res.status === 410) await db(`push_subscriptions?endpoint=eq.${encodeURIComponent(subscription.endpoint)}`, { method: 'DELETE' });
  return res.ok;
}

// --- co wymaga uwagi (te same zasady co karta „Dziś” w aplikacji) ---
const now = () => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return { today: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
};
const utc = d => new Date(`${d}T00:00:00Z`);
const iso = d => d.toISOString().slice(0, 10);
const plus = (date, days) => { const d = utc(date); d.setUTCDate(d.getUTCDate() + days); return iso(d); };
const lastDay = (year, month) => new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
const PERIODS = { week: { days: 7 }, month: { months: 1 }, quarter: { months: 3 }, year: { months: 12 } };

function addPeriod(date, frequency) {
  const { days, months } = PERIODS[frequency];
  if (days) return plus(date, days);
  const d = utc(date), y = d.getUTCFullYear(), m = d.getUTCMonth() + months;
  return iso(new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), lastDay(y, m)))));
}
const onWeekday = (date, day) => plus(date, (day - (utc(date).getUTCDay() || 7) + 7) % 7);

function isDue(g, today) {
  const last = g.checks?.at(-1)?.date;
  if (last && last >= g.date_to) return false;
  const from = last ?? g.date_from;
  const next = !g.check_day ? addPeriod(from, g.frequency)
    : g.frequency === 'week' ? onWeekday(plus(from, 1), g.check_day) : onWeekday(addPeriod(from, g.frequency), g.check_day);
  return (next < g.date_to ? next : g.date_to) <= today;
}

async function todayLines(user, today) {
  const month = today.slice(0, 7), [y, m] = month.split('-').map(Number), last = lastDay(y, m - 1);
  const own = `user_id=eq.${user}&deleted=is.false`;
  const [visits, tasks, categories, entries, specials, coupons, goals] = await Promise.all([
    db(`health?${own}&kind=eq.visit&date=gte.${today}&date=lte.${plus(today, 1)}&select=title,date,at_time&order=date,at_time`),
    db(`tasks?${own}&done=is.false&bucket=neq.backlog&due=lte.${today}&select=title&order=due`),
    db(`budget_categories?${own}&kind=eq.expense&due_day=not.is.null&select=id,name,plan,due_day&order=due_day`),
    db(`budget_entries?${own}&date=gte.${month}-01&date=lte.${month}-${last}&select=category_id`),
    db(`specials?${own}&done=is.false&due=lte.${plus(today, 30)}&select=title,amount,saved,due&order=due`),
    db(`coupons?${own}&used=is.false&valid_until=gte.${today}&valid_until=lte.${plus(today, 7)}&select=title&order=valid_until`),
    db(`resolutions?${own}&select=title,frequency,check_day,date_from,date_to,checks`)
  ]);
  const paid = new Set(entries.map(e => e.category_id));
  const payments = categories.filter(c => Number(c.plan?.[month] ?? 0) > 0 && !paid.has(c.id)
      && `${month}-${String(Math.min(c.due_day, last)).padStart(2, '0')}` <= plus(today, 3)).map(c => c.name)
    .concat(specials.filter(s => Number(s.amount) > Number(s.saved) || s.due <= plus(today, 7)).map(s => s.title));
  return [
    ...visits.map(v => `🩺 ${v.title} (${v.date === today ? 'dziś' : 'jutro'}${v.at_time ? ` ${v.at_time}` : ''})`),
    ...tasks.map(t => `✅ ${t.title}`),
    ...payments.map(name => `💰 ${name}`),
    ...coupons.map(c => `🎟️ ${c.title}`),
    ...goals.filter(g => isDue(g, today)).map(g => `🎯 ${g.title}`)
  ];
}

// celowo bez kwot: powiadomienie widać na zablokowanym ekranie
function message(lines) {
  const shown = lines.slice(0, 5);
  if (lines.length > shown.length) shown.push(`+ jeszcze ${lines.length - shown.length}`);
  return { title: `Dziś do ogarnięcia: ${lines.length}`, body: shown.join('\n') };
}

async function sendToAll(config, subscriptions, today, test) {
  let sent = 0;
  for (const user of new Set(subscriptions.map(s => s.user_id))) {
    const lines = await todayLines(user, today);
    if (!lines.length && !test) continue;
    const note = lines.length ? message(lines) : { title: 'Wszechogarniacz', body: 'Powiadomienia działają. Dziś nic pilnego ✓' };
    for (const s of subscriptions.filter(x => x.user_id === user)) {
      if (await send(config, s, note).catch(() => false)) sent++;
    }
  }
  return sent;
}

async function daily() {
  const { today, hour } = now();
  if (hour !== SEND_HOUR) return;
  const config = await getConfig();
  // „zajmujemy” dzisiejszy dzień jedną operacją, więc powtórne wywołanie nic nie wyśle
  const claimed = await db(`push_config?id=eq.1&or=(last_sent.is.null,last_sent.neq.${today})`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ last_sent: today })
  });
  if (!claimed.length) return;
  await sendToAll(config, await db('push_subscriptions?select=user_id,endpoint,p256dh,auth'), today, false);
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    if (req.method !== 'POST') throw fail(405, 'Tylko POST.');
    const { action, subscription } = await req.json().catch(() => ({}));
    if (action === 'daily') { await daily(); return reply({ ok: true }); }
    const user = await checkOwner(req);
    const config = await getConfig();
    if (action === 'key') return reply({ publicKey: config.public_key });
    if (action !== 'subscribe') throw fail(400, 'Nieznane polecenie.');
    const { endpoint, keys } = subscription ?? {};
    if (!/^https:\/\//.test(endpoint ?? '') || !keys?.p256dh || !keys?.auth) throw fail(400, 'Nieprawidłowe dane telefonu.');
    const row = { user_id: user, endpoint, p256dh: keys.p256dh, auth: keys.auth };
    await db('push_subscriptions?on_conflict=endpoint', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(row) });
    const sent = await sendToAll(config, [row], now().today, true);
    if (!sent) throw fail(502, 'Telefon zapisany, ale powiadomienie testowe nie zostało wysłane.');
    return reply({ ok: true });
  } catch (e) {
    // nieznanych błędów nie pokazujemy, żeby nie wyciekły szczegóły
    return reply({ msg: e.status ? e.message : 'Błąd funkcji powiadomień.' }, e.status ?? 500);
  }
});
