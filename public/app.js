import { runChecks, toRegisterEntry, csvCell } from './lib/checks.js';
import { pence, parseDate, bankKey } from './lib/parse.js';

const $ = (id) => document.getElementById(id);
const FIELDS = [
  ['vendor_name', 'Vendor'], ['invoice_number', 'Invoice number'], ['invoice_date_printed', 'Invoice date'], ['due_date_printed', 'Due date'],
  ['po_number', 'Purchase order'], ['vendor_vat_number', 'VAT number'], ['currency', 'Currency'], ['subtotal', 'Subtotal'], ['discount', 'Discount'],
  ['shipping', 'Carriage'], ['tax_total', 'VAT'], ['total', 'Total'], ['amount_paid', 'Amount paid'], ['amount_due', 'Amount due'],
  ['bank_sort_code', 'Sort code'], ['bank_account', 'Account number'], ['iban', 'IBAN'],
];
const COLUMNS = [['description', 'Description'], ['quantity', 'Qty'], ['unit_price', 'Unit price'], ['amount', 'Amount']];
const KEY = 'invoice-register-v1';

let current = null; // { data, original, secondRead, fileHash, ticked:Set, done }
let requestNumber = 0;
let objectUrl = null;

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props); // textContent only, never innerHTML
  node.append(...children);
  return node;
}

function loadRegister() {
  try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; }
}
function saveRegister(register) {
  try { localStorage.setItem(KEY, JSON.stringify(register)); return true; }
  catch { $('message').textContent = 'This browser will not save the register, so duplicate checks cannot work. Do not approve.'; return false; }
}

async function sha256(buffer) {
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function showDocument(url, type) {
  $('document').replaceChildren(type === 'application/pdf'
    ? el('iframe', { src: url, title: 'Uploaded invoice' })
    : el('img', { src: url, alt: 'Uploaded invoice' }));
}

function start({ extraction, secondRead, fileHash, source }) {
  current = { data: structuredClone(extraction), original: extraction, secondRead, fileHash, ticked: new Set(), done: false };
  $('message').textContent = source;
  $('compared').checked = false;
  $('reason').value = '';
  buildForm();
  $('review').hidden = false;
  update();
}

function reset(message) {
  current = null;
  $('review').hidden = true;
  $('message').textContent = message;
}

function edited() {
  current.ticked.clear(); // a changed value needs re-confirming
  $('compared').checked = false;
  update();
}

function buildForm() {
  $('fields').replaceChildren(...FIELDS.map(([key, label]) => {
    const input = el('input', { id: `f_${key}`, value: current.data[key] ?? '' });
    input.addEventListener('change', () => { current.data[key] = input.value.trim(); edited(); });
    return el('label', {}, label, input, el('small', { id: `n_${key}` }));
  }));
  const rows = (current.data.line_items || []).map((line, i) => el('tr', { id: `line_${i}` }, ...COLUMNS.map(([key, label]) => {
    const input = el('input', { value: line[key] ?? '', ariaLabel: `${label}, line ${i + 1}` });
    input.addEventListener('change', () => { line[key] = input.value.trim(); edited(); });
    return el('td', {}, input);
  })));
  $('lines').replaceChildren(el('tr', {}, ...COLUMNS.map(([, label]) => el('th', { textContent: label }))), ...rows);
}

function check() {
  return runChecks(current.data, { register: loadRegister(), fileHash: current.fileHash, secondRead: current.secondRead });
}

function update() {
  const result = check();
  current.result = result;
  const count = (s) => result.flags.filter((f) => f.severity === s).length;
  $('banner').className = result.status;
  $('banner').textContent = {
    blocked: 'STOP — do not pay without resolving this',
    review: `NEEDS A LOOK — ${count('review')} item(s) to check`,
    passed: 'CHECKS PASSED — still compare with the document before approving',
  }[result.status];

  const order = { block: 0, review: 1, info: 2 };
  $('flags').replaceChildren(...[...result.flags].sort((a, b) => order[a.severity] - order[b.severity]).map((f) => {
    const item = el('li', { className: f.severity }, el('strong', { textContent: f.title }), el('div', { textContent: f.detail }));
    if (f.severity === 'review') {
      const box = el('input', { type: 'checkbox', checked: current.ticked.has(f.id) });
      box.addEventListener('change', () => { box.checked ? current.ticked.add(f.id) : current.ticked.delete(f.id); updateButton(); });
      item.append(el('label', {}, box, 'Checked, and it is acceptable'));
    }
    return item;
  }));

  const worst = (field) => ['block', 'review'].find((s) => result.flags.some((f) => f.severity === s && f.field === field)) || '';
  for (const [key] of FIELDS) {
    const flagged = worst(key);
    $(`f_${key}`).className = flagged;
    const changed = (current.data[key] ?? '') !== (current.original[key] ?? '');
    $(`n_${key}`).textContent = changed ? `Changed by you (was "${current.original[key] ?? ''}")`
      : flagged ? 'See the flags above' : result.fields[key] || (current.data[key] ? 'not cross-checked' : '');
  }
  (current.data.line_items || []).forEach((_, i) => { $(`line_${i}`).className = worst(`line_${i}`); });
  updateButton();
}

function updateButton() {
  const { flags, status } = current.result;
  const outstanding = flags.filter((f) => f.severity === 'review' && !current.ticked.has(f.id)).length;
  const needsReason = status === 'blocked';
  $('reasonBox').hidden = !needsReason;
  const reasons = [];
  if (current.done) reasons.push('Recorded.');
  else {
    if (outstanding) reasons.push(`${outstanding} item(s) not ticked.`);
    if (needsReason && $('reason').value.trim().length < 15) reasons.push('Blocked: give a reason of at least 15 characters to override.');
    if (!$('compared').checked) reasons.push('Confirm you compared with the document.');
  }
  $('approve').disabled = reasons.length > 0;
  $('why').textContent = reasons.join(' ');
}

function approve() {
  // Re-check against the register as it is now (another tab may have approved it).
  const fresh = check();
  const known = new Set(current.result.flags.map((f) => f.id));
  if (fresh.flags.some((f) => f.severity !== 'info' && !known.has(f.id))) { update(); return; }
  const register = loadRegister();
  register.push(toRegisterEntry(current.data, {
    fileHash: current.fileHash,
    approvedAt: new Date().toISOString(),
    flags: current.result.flags.filter((f) => f.severity !== 'info').map((f) => f.id).join(' '),
    overrideReason: current.result.status === 'blocked' ? $('reason').value.trim() : '',
    edits: FIELDS.filter(([k]) => (current.data[k] ?? '') !== (current.original[k] ?? '')).map(([k]) => `${k}: ${current.original[k]} -> ${current.data[k]}`).join('; '),
  }));
  if (!saveRegister(register)) return;
  current.done = true;
  updateButton();
  drawRegister();
}

function drawRegister() {
  const register = loadRegister();
  const head = el('tr', {}, ...['Vendor', 'Invoice', 'Date', 'Total', 'Approved'].map((t) => el('th', { textContent: t })));
  $('register').replaceChildren(head, ...register.map((r) => el('tr', {}, ...[
    r.vendor, r.invoiceNumber, r.date, r.totalPence == null ? '' : `${r.currency} ${(r.totalPence / 100).toFixed(2)}`, r.approvedAt?.slice(0, 10) || 'imported',
  ].map((t) => el('td', { textContent: t ?? '' })))));
}

function exportCsv() {
  const columns = ['vendor', 'invoiceNumber', 'date', 'total', 'currency', 'bank', 'approvedAt', 'flags', 'overrideReason', 'edits'];
  const rows = loadRegister().map((r) => columns.map((c) => csvCell(c === 'total' ? (r.totalPence / 100).toFixed(2) : r[c])).join(','));
  const url = URL.createObjectURL(new Blob([[columns.join(','), ...rows].join('\r\n')], { type: 'text/csv' }));
  el('a', { href: url, download: 'approved-invoices.csv' }).click();
  URL.revokeObjectURL(url);
}

function parseCsv(text) {
  const rows = [[]];
  let cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n') { rows.at(-1).push(cell); cell = ''; rows.push([]); }
    else if (c !== '\r') cell += c;
  }
  rows.at(-1).push(cell);
  return rows.filter((r) => r.some((v) => v.trim()));
}

async function importCsv(file) {
  const [header = [], ...rows] = parseCsv((await file.text()).replace(/^\uFEFF/, ''));
  const names = header.map((h) => h.trim().toLowerCase().replace(/_/g, ''));
  if (!['vendor', 'invoicenumber', 'total'].every((n) => names.includes(n))) {
    $('message').textContent = 'Import failed: the CSV needs vendor, invoice_number and total columns.';
    return;
  }
  const entries = rows.map((row) => {
    const get = (n) => (row[names.indexOf(n)] || '').trim();
    return {
      vendor: get('vendor'), invoiceNumber: get('invoicenumber'),
      date: parseDate(get('invoicedate') || get('date'))?.iso || '',
      totalPence: pence(get('total')), currency: get('currency') || 'GBP',
      bank: get('bank') || bankKey({}), fileHash: '',
    };
  });
  if (saveRegister([...loadRegister(), ...entries])) {
    $('message').textContent = `Imported ${entries.length} paid invoice(s).`;
    drawRegister();
    if (current) update();
  }
}

$('file').addEventListener('change', async () => {
  const file = $('file').files[0];
  $('file').value = '';
  if (!file) return;
  const mine = ++requestNumber; // a slow earlier read must not appear beside a newer document
  if (file.size > 3 * 1024 * 1024) return reset('That file is over 3 MB.');
  reset('Reading the invoice twice, this can take up to a minute…');
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = URL.createObjectURL(file);
  try {
    const buffer = await file.arrayBuffer();
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
    const response = await fetch('api/extract', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ data: dataUrl.split(',')[1], accessCode: $('code').value }),
    });
    const body = await response.json().catch(() => ({ error: `Server error (${response.status})` }));
    if (mine !== requestNumber) return;
    if (!response.ok) return reset(body.error);
    showDocument(objectUrl, file.type);
    start({ ...body, fileHash: await sha256(buffer), source: `Read by ${body.models.join(' and ')}.` });
  } catch {
    if (mine === requestNumber) reset('The invoice could not be read. Check your connection and try again.');
  }
});

$('sample').addEventListener('change', async () => {
  const name = $('sample').value;
  if (!name) return;
  const mine = ++requestNumber;
  try {
    const sample = await (await fetch(`samples/${name}.json`)).json();
    const buffer = await (await fetch(`samples/${sample.file}`)).arrayBuffer();
    if (mine !== requestNumber) return;
    showDocument(`samples/${sample.file}`, sample.file.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg');
    start({ extraction: sample.extraction, secondRead: sample.secondRead, fileHash: await sha256(buffer), source: `SAMPLE: ${sample.source}` });
  } catch {
    reset('That sample could not be loaded.');
  }
});

$('compared').addEventListener('change', updateButton);
$('reason').addEventListener('input', updateButton);
$('approve').addEventListener('click', approve);
$('export').addEventListener('click', exportCsv);
$('import').addEventListener('change', async () => { const f = $('import').files[0]; $('import').value = ''; if (f) await importCsv(f); });
$('clear').addEventListener('click', () => {
  if (confirm('Clear the approved register in this browser?')) { saveRegister([]); drawRegister(); if (current) { current.done = false; edited(); } }
});

fetch('samples/index.json').then((r) => r.json()).then((samples) => {
  $('sample').append(...samples.map((s) => el('option', { value: s.id, textContent: s.label })));
}).catch(() => {});
drawRegister();
