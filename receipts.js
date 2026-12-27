// Paragony: Biedronka (plik JSON) i Lidl (skopiowany tekst). Podział na kategorie z zapamiętywaniem produktów.
// Odczyt odbywa się w przeglądarce; do bazy trafiają tylko sklep, data, produkty i kwoty.
let budgetProducts, receipt = null;

const persistBudgetProducts = () => save('wsz.budgetProducts', budgetProducts);
const productKey = name => name.toLowerCase().replace(/\s+/g, ' ').trim();
// wszystkie kwoty liczymy w groszach
const grosze = s => Math.round(Number(String(s).replace(',', '.')) * 100);
const DEPOSIT = 'Kaucja za opakowania';

function parseBiedronka(text) {
  const data = JSON.parse(text);
  if (!Array.isArray(data.body)) throw new Error('To nie jest paragon z Biedronki.');
  const part = key => data.body.find(x => x[key])?.[key];
  const items = [];
  for (const { sellLine: s, discountLine: d } of data.body) {
    if (s) items.push({ name: s.name.replace(/\s+[A-G]$/, '').replace(/\s+/g, ' ').trim(), amount: s.isStorno ? -s.total : s.total });
    // rabat dotyczy produktu z poprzedniej linii
    else if (d && items.length) items.at(-1).amount += (d.isDiscount ? -1 : 1) * (d.isStorno ? -1 : 1) * d.value;
  }
  const sum = part('sumInCurrency'), footer = part('fiscalFooter');
  const head = data.header?.find(x => x.headerData)?.headerData;
  const date = (head?.date ?? footer?.date)?.slice(0, 10);
  if (!sum || !date) throw new Error('W pliku brakuje sumy albo daty.');
  const total = sum.totalWithPacks ?? sum.fiscalTotal;
  return { shop: 'Biedronka', key: `biedronka-${footer?.uniqueNumber ?? ''}-${head?.docNumber ?? `${date}-${total}`}`, date, total, deposit: total - sum.fiscalTotal, items };
}

function parseLidl(text) {
  const items = [];
  let name = '', date = null, sum = null, total = null, number = null;
  for (const line of text.split(/\r?\n/).map(l => l.trim())) {
    if (!line) continue;
    if (!date) { date = line.match(/^\d{4}-\d{2}-\d{2}$/)?.[0] ?? null; continue; }
    if (sum === null) {
      const item = line.match(/^(.*?)\s*\d+(?:[.,]\d+)?\s*(?:kg)?\s*[x*]\s*\d+[.,]\d+\s+(-?\d+[.,]\d+)\s+[A-G]$/);
      const discount = line.match(/^.*\S\s+-(\d+[.,]\d{2})$/);
      const paid = line.match(/^Suma PLN\s+(\d+[.,]\d{2})$/);
      if (item) { items.push({ name: item[1] || name || 'bez nazwy', amount: grosze(item[2]) }); name = ''; }
      else if (discount && items.length) items.at(-1).amount -= grosze(discount[1]);
      else if (paid) sum = total = grosze(paid[1]);
      else name = line.replace(/\s+/g, ' ');
    } else {
      // „Suma” pod opakowaniami zwrotnymi zawiera już kaucję
      const all = line.match(/^Suma\s+(\d+[.,]\d{2})$/);
      if (all) total = grosze(all[1]);
      number ??= line.match(/\bnr:\s*(\d+)/)?.[1] ?? null;
    }
  }
  if (!date || sum === null || !items.length) throw new Error('Nie rozpoznaję paragonu. Skopiuj całą treść, od nazwy sklepu do płatności.');
  return { shop: 'Lidl', key: `lidl-${date}-${number ?? total}`, date, total, deposit: total - sum, items };
}

function parseReceipt(text) {
  const r = text.trim().startsWith('{') ? parseBiedronka(text) : parseLidl(text);
  if (r.deposit) r.items.push({ name: DEPOSIT, amount: r.deposit });
  r.difference = r.total - r.items.reduce((a, i) => a + i.amount, 0);
  // ten sam produkt w kilku liniach pokazujemy raz
  const merged = new Map();
  for (const i of r.items) {
    const k = productKey(i.name);
    if (merged.has(k)) merged.get(k).amount += i.amount; else merged.set(k, { ...i });
  }
  r.items = [...merged.values()];
  return r;
}

function knownCategory(name) {
  const k = productKey(name);
  const p = budgetProducts.filter(x => !x.deleted && productKey(x.name) === k).sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
  return p && budgetCategories.some(c => c.id === p.category_id && !c.deleted) ? p.category_id : '';
}

function openReceipt() {
  receipt = null;
  document.querySelector('#receipt-text').value = '';
  document.querySelector('#receipt-info').textContent = '';
  document.querySelector('#receipt-input').hidden = false;
  document.querySelector('#receipt-form').hidden = true;
  document.querySelector('#receipt').showModal();
}

function readReceipt(text) {
  const info = document.querySelector('#receipt-info');
  try {
    receipt = parseReceipt(text);
  } catch (e) {
    info.textContent = e instanceof SyntaxError ? 'Ten plik nie jest poprawnym paragonem JSON.' : e.message;
    return;
  }
  if (budgetEntries.some(e => !e.deleted && e.receipt === receipt.key)) {
    info.textContent = `Ten paragon (${receipt.shop}, ${shortDate(receipt.date)}, ${money(receipt.total / 100)}) jest już dodany.`;
    receipt = null;
    return;
  }
  info.textContent = '';
  document.querySelector('#receipt-input').hidden = true;
  document.querySelector('#receipt-form').hidden = false;
  document.querySelector('#receipt-title').textContent = `${receipt.shop} · ${shortDate(receipt.date)} · ${money(receipt.total / 100)}`;
  const warning = document.querySelector('#receipt-warning');
  warning.hidden = !receipt.difference;
  warning.textContent = `Suma produktów różni się od paragonu o ${money(receipt.difference / 100)}. Sprawdź kwoty przed zapisaniem.`;

  const line = item => {
    const label = el('label', { className: 'product-line' }), text = el('span', { textContent: item.name });
    text.append(el('small', { textContent: money(item.amount / 100) }));
    item.select = el('select', { required: true });
    fillCategorySelect(item.select, 'expense');
    item.select.value = knownCategory(item.name);
    label.append(text, item.select);
    return label;
  };
  const isKnown = i => Boolean(knownCategory(i.name));
  const fresh = receipt.items.filter(i => !isKnown(i)), known = receipt.items.filter(isKnown);
  document.querySelector('#receipt-new').replaceChildren(...fresh.map(line));
  document.querySelector('#receipt-known').replaceChildren(...known.map(line));
  document.querySelector('#receipt-new-title').textContent = `Nowe produkty (${fresh.length})`;
  document.querySelector('#receipt-fresh').hidden = !fresh.length;
  document.querySelector('#receipt-known-box').hidden = !known.length;
  document.querySelector('#receipt-known-box').open = !fresh.length;
  document.querySelector('#receipt-known-title').textContent = `Rozpoznane (${known.length})`;
  const bulk = document.querySelector('#receipt-bulk');
  fillCategorySelect(bulk, 'expense');
  let previous = '';
  // ustawia tylko produkty, których nie zmieniono ręcznie
  bulk.onchange = () => {
    for (const i of fresh) if (i.select.value === previous || !i.select.value) i.select.value = bulk.value;
    previous = bulk.value;
  };
}

function saveReceipt() {
  const groups = new Map();
  for (const { name, amount, select } of receipt.items) {
    const id = select.value;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push({ name, amount: amount / 100 });
    if (knownCategory(name) !== id) {
      const same = budgetProducts.filter(p => !p.deleted && productKey(p.name) === productKey(name));
      if (same.length) same.forEach(p => touchBudget(p, { category_id: id }));
      else budgetProducts.push(touchBudget(newBudgetItem(), { name: name.slice(0, 200), category_id: id }));
    }
  }
  for (const [category_id, items] of groups) {
    budgetEntries.push(touchBudget(newBudgetItem(), { category_id, items, amount: total(items.map(i => i.amount)), date: receipt.date, note: receipt.shop, receipt: receipt.key }));
  }
  budgetMonth = receipt.date.slice(0, 7);
  document.querySelector('#budget-note').textContent = `Dodano paragon: ${receipt.shop}, ${money(receipt.total / 100)}, wpisów: ${groups.size}.`;
  commitBudget();
}

function initReceipts() {
  const q = s => document.querySelector(s);
  q('#new-receipt').onclick = openReceipt;
  q('#receipt-pick').onclick = () => q('#receipt-file').click();
  q('#receipt-file').onchange = async e => {
    const file = e.target.files[0];
    if (file) readReceipt(await file.text());
    e.target.value = '';
  };
  q('#receipt-read').onclick = () => readReceipt(q('#receipt-text').value);
  q('#receipt-form').onsubmit = saveReceipt;
  // zwinięte pole bez kategorii zablokowałoby zapis bez komunikatu
  q('#receipt-form').addEventListener('invalid', () => { q('#receipt-known-box').open = true; }, true);
  document.querySelectorAll('.receipt-cancel').forEach(b => { b.onclick = () => q('#receipt').close(); });
}
