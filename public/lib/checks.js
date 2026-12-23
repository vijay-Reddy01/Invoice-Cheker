// Every rule that decides whether an invoice needs a human. No AI in this file:
// text printed on a document cannot switch a rule off.
import { parseNumber, pence, parseDate, vendorKey, invoiceKey, bankKey } from './parse.js';

export const DEFAULTS = { highValuePence: 1_000_000, tolerancePence: 1, maxAgeDays: 365 };

const money = (p, currency) => `${currency || ''} ${(p / 100).toFixed(2)}`.trim();
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

export function compareReads(a, b) {
  const differences = [];
  const add = (field, label, x, y) => differences.push({ field, label, first: x ?? '', second: y ?? '' });
  const same = (field, label, key) => {
    if (key(a) !== key(b)) add(field, label, a[field], b[field]);
  };
  same('document_type', 'Document type', (r) => r.document_type);
  same('vendor_name', 'Vendor', (r) => vendorKey(r.vendor_name));
  same('currency', 'Currency', (r) => String(r.currency ?? '').toUpperCase());
  same('invoice_number', 'Invoice number', (r) => String(r.invoice_number ?? '').replace(/\s/g, '').toUpperCase());
  same('invoice_date_printed', 'Invoice date', (r) => parseDate(r.invoice_date_printed)?.iso ?? r.invoice_date_printed ?? '');
  same('due_date_printed', 'Due date', (r) => parseDate(r.due_date_printed)?.iso ?? r.due_date_printed ?? '');
  for (const [field, label] of [['subtotal', 'Subtotal'], ['tax_total', 'VAT'], ['total', 'Total'], ['amount_due', 'Amount due']]) {
    same(field, label, (r) => pence(r[field]));
  }
  if (bankKey(a) !== bankKey(b)) add('bank_account', 'Bank details', bankKey(a), bankKey(b));
  const lines = (r) => (r.line_items || []).map((l) => pence(l.amount)).join(',');
  if (lines(a) !== lines(b)) add('line_items', 'Line amounts', lines(a), lines(b));
  return differences;
}

/**
 * @param data      extraction (strings as printed), possibly corrected by the clerk
 * @param context   { register, fileHash, secondRead, today, config }
 * @returns         { status: 'blocked'|'review'|'passed', flags, fields }
 */
export function runChecks(data, context = {}) {
  const { register = [], fileHash = '', secondRead = null, config = {} } = context;
  const today = context.today || new Date().toISOString().slice(0, 10);
  const cfg = { ...DEFAULTS, ...config };
  const flags = [];
  const fields = {}; // field -> short note on how it was corroborated
  const flag = (severity, field, id, title, detail) => flags.push({ severity, field, id, title, detail });
  const amount = {};
  const currency = data.currency || '';

  // 1. Is this something we pay at all?
  if (data.document_type !== 'invoice') {
    const type = String(data.document_type || 'unknown').replace(/_/g, ' ');
    flag('block', 'document_type', 'not-invoice', `This looks like a ${type}, not an invoice`, 'Do not pay from this document.');
  }
  if (Math.max(Number(data.invoice_count) || 0, Number(secondRead?.invoice_count) || 0) > 1) {
    flag('review', 'document_type', 'multi', 'More than one invoice in this file', 'Split the file and upload each invoice separately.');
  }

  // 2. Required fields
  for (const [field, label] of [['vendor_name', 'Vendor'], ['invoice_number', 'Invoice number'], ['invoice_date_printed', 'Invoice date'], ['total', 'Total'], ['currency', 'Currency']]) {
    if (!String(data[field] ?? '').trim()) flag('review', field, `missing-${field}`, `${label} is missing`, 'Read it from the document and type it in.');
  }

  // 3. Numbers
  for (const field of ['subtotal', 'discount', 'shipping', 'tax_total', 'total', 'amount_paid', 'amount_due']) {
    const raw = String(data[field] ?? '').trim();
    if (!raw) continue;
    const n = parseNumber(raw);
    if (!n) flag('review', field, `bad-${field}`, `Cannot read "${raw}" as a number`, 'Correct it from the document.');
    else {
      amount[field] = Math.round(n.value * 100);
      if (n.ambiguous) flag('review', field, `ambiguous-${field}`, `"${raw}" could mean two different amounts`, 'Check the decimal point against the document.');
    }
  }

  // 4. Arithmetic
  const lines = data.line_items || [];
  let lineSum = 0;
  let allLines = lines.length > 0;
  lines.forEach((line, i) => {
    const amt = pence(line.amount);
    if (amt === null) { allLines = false; flag('review', `line_${i}`, `line-unread-${i}`, `Line ${i + 1} has no readable amount`, line.description || ''); return; }
    lineSum += amt;
    const q = parseNumber(line.quantity);
    const u = parseNumber(line.unit_price);
    if (q && u && Math.abs(Math.round(q.value * u.value * 100) - amt) > cfg.tolerancePence) {
      flag('review', `line_${i}`, `line-math-${i}`, `Line ${i + 1} does not multiply out`, `${line.quantity} × ${line.unit_price} is not ${line.amount}.`);
    }
  });
  const discount = Math.abs(amount.discount || 0);
  const shipping = amount.shipping || 0;
  const tax = amount.tax_total || 0;
  if (!lines.length) flag('review', 'line_items', 'no-lines', 'No line items found', 'The total cannot be checked against the lines.');

  const base = amount.subtotal ?? (allLines ? lineSum : null);
  if (allLines && amount.subtotal !== undefined) {
    // Some suppliers show the subtotal before discount/carriage, some after.
    const options = [lineSum, lineSum - discount, lineSum + shipping, lineSum - discount + shipping];
    if (options.some((o) => Math.abs(o - amount.subtotal) <= cfg.tolerancePence)) fields.subtotal = 'matches the lines';
    else flag('review', 'subtotal', 'subtotal-mismatch', 'Lines do not add up to the subtotal', `Lines come to ${money(lineSum, currency)}; subtotal says ${money(amount.subtotal, currency)}.`);
  }
  if (amount.total !== undefined && base !== null) {
    const options = [base + tax, base + tax - discount, base + tax + shipping, base + tax + shipping - discount];
    if (options.some((o) => Math.abs(o - amount.total) <= cfg.tolerancePence)) fields.total = 'adds up';
    else flag('review', 'total', 'total-mismatch', 'Total does not add up', `${money(base, currency)} plus VAT ${money(tax, currency)} is ${money(base + tax, currency)}; document says ${money(amount.total, currency)}.`);
  }
  if (amount.total <= 0) flag('block', 'total', 'not-positive', 'Total is zero or negative', 'There is nothing to pay; this may be a credit.');
  if (amount.total >= cfg.highValuePence) flag('review', 'total', 'high-value', 'High value invoice', `${money(amount.total, currency)} is at or above the second-look limit.`);
  if (amount.amount_due !== undefined && amount.total !== undefined && amount.amount_due !== amount.total) {
    flag('review', 'amount_due', 'due-differs', 'Amount due is not the same as the total', `Pay ${money(amount.amount_due, currency)} only if the difference is explained.`);
  }
  if (amount.amount_paid > 0) flag('review', 'amount_paid', 'part-paid', 'Document shows money already paid', 'Check it has not been settled.');
  if (tax > 0 && !String(data.vendor_vat_number ?? '').trim()) flag('review', 'vendor_vat_number', 'no-vat-number', 'VAT charged but no VAT number', 'Ask the supplier for a valid VAT invoice.');
  if (currency && currency !== 'GBP') flag('review', 'currency', 'foreign', `Not in pounds (${currency})`, 'Check the currency and exchange handling.');

  // 5. Dates
  const printed = parseDate(data.invoice_date_printed);
  const due = parseDate(data.due_date_printed);
  if (data.invoice_date_printed && !printed) flag('review', 'invoice_date_printed', 'bad-date', 'Cannot read the invoice date', data.invoice_date_printed);
  if (printed) {
    fields.invoice_date_printed = `read as ${printed.iso}`;
    if (printed.iso > today) flag('review', 'invoice_date_printed', 'future', 'Invoice is dated in the future', printed.iso);
    else if (daysBetween(printed.iso, today) > cfg.maxAgeDays) flag('review', 'invoice_date_printed', 'old', 'Invoice is over a year old', printed.iso);
    if (printed.ambiguous && currency !== 'GBP') flag('review', 'invoice_date_printed', 'ambiguous-date', 'Day and month could be swapped', `${data.invoice_date_printed} was read day-first as ${printed.iso}.`);
    if (due && due.iso < printed.iso) flag('review', 'due_date_printed', 'due-before', 'Due date is before the invoice date', due.iso);
  }

  // 6. Duplicates and changed bank details, against what has been approved before
  const vKey = vendorKey(data.vendor_name);
  const nKey = invoiceKey(data.invoice_number);
  const bank = bankKey(data);
  if (fileHash && register.some((r) => r.fileHash === fileHash)) {
    flag('block', 'invoice_number', 'same-file', 'This exact file has already been approved', 'Do not pay it again.');
  }
  const fromVendor = register.filter((r) => vKey && vendorKey(r.vendor) === vKey);
  const sameNumber = register.find((r) => nKey && invoiceKey(r.invoiceNumber) === nKey && vendorKey(r.vendor) === vKey);
  if (sameNumber) {
    flag('block', 'invoice_number', 'duplicate', 'Probable duplicate payment', `${sameNumber.vendor} invoice ${sameNumber.invoiceNumber} for ${money(sameNumber.totalPence, sameNumber.currency)} is already in the register.`);
  } else {
    // A re-issued invoice often gets a new number and date. Genuine monthly charges will also trip this.
    const twin = fromVendor.find((r) => r.totalPence === amount.total && printed && r.date && Math.abs(daysBetween(r.date, printed.iso)) <= 31);
    if (twin) flag('review', 'invoice_number', 'twin', 'Same vendor and amount within a month', `Compare with ${twin.invoiceNumber} dated ${twin.date}. Is this a re-issue?`);
    const elsewhere = register.find((r) => nKey && invoiceKey(r.invoiceNumber) === nKey && r.totalPence === amount.total && vendorKey(r.vendor) !== vKey);
    if (elsewhere) flag('review', 'vendor_name', 'other-vendor', 'Same number and amount under a different vendor name', `Compare with ${elsewhere.vendor}.`);
  }
  const knownBanks = fromVendor.map((r) => r.bank).filter(Boolean);
  if (bank && knownBanks.length && !knownBanks.includes(bank)) {
    flag('block', 'bank_account', 'bank-changed', 'Bank details differ from earlier invoices', 'Possible fraud. Phone the supplier on a number you already hold, not one on this invoice.');
  }
  const sharedBank = bank && register.find((r) => r.bank === bank && vendorKey(r.vendor) !== vKey);
  if (sharedBank) flag('review', 'bank_account', 'shared-bank', 'Bank details belong to another vendor name', `Also used by ${sharedBank.vendor}. It may be the same supplier under a different name.`);
  if (vKey && !fromVendor.length) flag('info', 'vendor_name', 'new-vendor', 'First invoice from this vendor in the register', 'No history to compare bank details with.');

  // 7. Things the reader noticed. These can add a flag but never remove one.
  // Warnings from either reading count: one reader may miss what the other saw.
  const unreadable = new Set([...(data.unreadable_fields || []), ...(secondRead?.unreadable_fields || [])]);
  const seen = data.observations || [];
  const extra = (secondRead?.observations || []).filter((o) => !seen.some((s) => s.type === o.type));
  for (const field of unreadable) {
    const line = field.match(/^line_items\[(\d+)\]\.(\w+)$/);
    const name = line ? `line ${+line[1] + 1} ${line[2].replace(/_/g, ' ')}` : field.replace(/_/g, ' ');
    flag('review', line ? `line_${line[1]}` : field, `unreadable-${field}`, `Hard to read: ${name}`, 'Check this against the document.');
  }
  [...seen, ...extra].forEach((o, i) => {
    const titles = { handwriting: 'Handwriting on the document', correction: 'Something has been altered', paid_stamp: 'Marked as paid', instruction_text: 'Document contains instructions aimed at software' };
    flag(titles[o.type] ? 'review' : 'info', 'observations', `obs-${i}`, titles[o.type] || 'Note', o.note || '');
  });

  // 8. Second independent read
  if (secondRead) {
    const differences = compareReads(data, secondRead);
    for (const d of differences) flag('review', d.field, `disagree-${d.field}`, `Two readings disagree: ${d.label}`, `Shown: "${d.first}". Second reading: "${d.second}".`);
    const compared = ['vendor_name', 'invoice_number', 'invoice_date_printed', 'due_date_printed', 'currency', 'subtotal', 'tax_total', 'total', 'amount_due', 'bank_sort_code', 'bank_account', 'iban'];
    for (const f of compared) {
      const bankDiffers = ['bank_sort_code', 'iban'].includes(f) && differences.some((d) => d.field === 'bank_account');
      if (bankDiffers) continue;
      if (data[f] && !differences.some((d) => d.field === f)) fields[f] = [fields[f], 'two readings agree'].filter(Boolean).join(', ');
    }
  } else {
    flag('review', 'observations', 'single-read', 'Only one reading of this document', 'The cross-check did not run. Compare every field yourself.');
  }

  // Ticking dozens of boxes is not checking. A scan this poor should be replaced.
  if (unreadable.size >= 5 || flags.filter((f) => f.id.startsWith('disagree-')).length >= 3) {
    flag('block', 'document_type', 'poor-scan', 'Too hard to read reliably', 'Ask the supplier for a clearer copy, or key it in from the paper original.');
  }

  const status = flags.some((f) => f.severity === 'block') ? 'blocked' : flags.some((f) => f.severity === 'review') ? 'review' : 'passed';
  return { status, flags, fields };
}

export function toRegisterEntry(data, extra = {}) {
  return {
    vendor: data.vendor_name,
    invoiceNumber: data.invoice_number,
    date: parseDate(data.invoice_date_printed)?.iso || '',
    totalPence: pence(data.total),
    currency: data.currency,
    bank: bankKey(data),
    ...extra,
  };
}

/** CSV cell that a spreadsheet will not run as a formula. */
export function csvCell(value) {
  let s = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}
