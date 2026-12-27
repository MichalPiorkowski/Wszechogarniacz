// Wydatki specjalne: większe płatności w przyszłości (np. ubezpieczenie auta), na które trzeba odkładać.
// Korzysta z funkcji z app.js, goals.js (addPeriod) i budget.js (money, total), wywoływanych po ich załadowaniu.
const SPECIAL_REPEATS = { quarter: 'co kwartał', year: 'co rok' };
let specials, editingSpecial = null;

const persistSpecials = () => save('wsz.specials', specials);
const openSpecials = () => specials.filter(s => !s.deleted && !s.done);
const specialLeft = s => Math.max(0, total([s.amount, -s.saved]));
// ile miesięcznych odłożeń zostało do terminu (co najmniej jedno)
const monthsLeft = due => {
  const now = parse(plus(0)), d = parse(due);
  return Math.max(1, (d.getFullYear() - now.getFullYear()) * 12 + d.getMonth() - now.getMonth());
};
// zaokrąglamy w górę do grosza, żeby na termin nie zabrakło
const monthly = s => Math.ceil(Math.round(specialLeft(s) * 100) / monthsLeft(s.due)) / 100;
const specialUrgent = s => specialLeft(s) > 0 && s.due <= plus(30);

function specialsTile() {
  const open = openSpecials();
  const urgent = open.filter(specialUrgent).length;
  if (urgent) return { text: `${urgent} ${plural(urgent, 'wydatek', 'wydatki', 'wydatków')} w ciągu 30 dni`, alert: true };
  const sum = total(open.map(monthly));
  return { text: sum ? `Odkładaj ${money(sum)} / mies.` : open.length ? 'Wszystko odłożone' : 'Brak wydatków' };
}

function changeSpecial(s, patch) {
  s = specials.find(x => x.id === s.id) ?? s; // synchronizacja mogła podmienić obiekt
  Object.assign(s, patch, { updated_at: new Date().toISOString(), dirty: true });
  persistSpecials(); render(); sync();
}

function setAside(s) {
  const answer = prompt(`Ile odkładasz na „${s.title}”? (kwota ujemna cofa)`, String(monthly(s)).replace('.', ','));
  const sum = Number(answer?.replace(/\s/g, '').replace(',', '.'));
  if (!answer || !Number.isFinite(sum)) return;
  changeSpecial(s, { saved: Math.max(0, total([s.saved, sum])) });
}

function paySpecial(s) {
  const next = s.repeat_every && addPeriod(s.due, s.repeat_every);
  if (!confirm(`„${s.title}” zapłacone?` + (next ? ` Następny termin: ${label(next)}.` : ''))) return;
  changeSpecial(s, next ? { due: next, saved: 0 } : { done: true });
}

function renderSpecials() {
  const open = openSpecials().sort((a, b) => a.due.localeCompare(b.due));
  const summary = document.querySelector('#special-summary');
  summary.hidden = !open.length;
  summary.querySelector('b').textContent = `${money(total(open.map(monthly)))} / mies.`;
  summary.querySelector('small').textContent = `Odłożone ${money(total(open.map(s => s.saved)))} z ${money(total(open.map(s => s.amount)))}`;
  document.querySelector('#special-empty').hidden = open.length > 0;
  const done = specials.filter(s => !s.deleted && s.done).sort((a, b) => b.due.localeCompare(a.due));
  const item = s => {
    const li = el('li', { className: s.done ? 'finished' : specialUrgent(s) ? 'soon' : '' });
    const name = el('button', { type: 'button', className: 'name', onclick: () => openSpecial(s) });
    const when = [s.due < plus(0) && !s.done ? `po terminie: ${label(s.due)}` : label(s.due), SPECIAL_REPEATS[s.repeat_every]].filter(Boolean).join(' · ');
    name.append(el('span', { textContent: `${s.title} · ${money(s.amount)}` }), el('small', { textContent: when }));
    li.append(name);
    if (s.done) return li;
    name.append(el('small', { textContent: specialLeft(s) ? `Odłożone ${money(s.saved)} · po ${money(monthly(s))} / mies.` : 'Cała kwota odłożona ✓' }));
    const bar = el('progress', { max: Number(s.amount), value: Math.min(Number(s.saved), Number(s.amount)), ariaLabel: 'Odłożona część' });
    const actions = el('div', { className: 'verify' });
    actions.append(el('button', { type: 'button', textContent: 'Odłóż', onclick: () => setAside(s) }),
      el('button', { type: 'button', textContent: 'Zapłacone', onclick: () => paySpecial(s) }));
    li.append(bar, actions);
    return li;
  };
  document.querySelector('#special-list').replaceChildren(...open.map(item));
  document.querySelector('#special-done').hidden = !done.length;
  document.querySelector('#special-done ul').replaceChildren(...done.map(item));
}

function openSpecial(s) {
  editingSpecial = s;
  const f = document.querySelector('#special-form').elements;
  for (const k of ['title', 'amount', 'due', 'repeat_every']) f[k].value = s?.[k] ?? '';
  f.saved.value = s?.saved ?? 0;
  document.querySelector('#special-delete').hidden = !s;
  document.querySelector('#special').showModal();
}

function initSpecials() {
  const dialog = document.querySelector('#special'), form = document.querySelector('#special-form');
  form.elements.repeat_every.append(el('option', { value: '', textContent: 'jednorazowo' }),
    ...Object.entries(SPECIAL_REPEATS).map(([value, textContent]) => el('option', { value, textContent })));
  document.querySelector('#new-special').onclick = () => openSpecial(null);
  document.querySelector('#special-cancel').onclick = () => dialog.close();
  document.querySelector('#special-delete').onclick = () => {
    if (!confirm(`Usunąć „${editingSpecial.title}”?`)) return;
    dialog.close(); changeSpecial(editingSpecial, { deleted: true });
  };
  form.onsubmit = () => {
    const f = form.elements, title = f.title.value.trim();
    if (!title) return;
    let s = editingSpecial && specials.find(x => x.id === editingSpecial.id);
    if (!s) { s = { id: crypto.randomUUID(), done: false, deleted: false, created_at: new Date().toISOString() }; specials.push(s); }
    changeSpecial(s, { title, amount: Number(f.amount.value), saved: Number(f.saved.value), due: f.due.value, repeat_every: f.repeat_every.value || null, done: false });
  };
}
