// Turning printed text into values. The model copies text; this code interprets it.

/** "£1,234.50", "1.234,50", "(50.00)", "50.00 CR" -> { value, ambiguous } or null. */
export function parseNumber(input) {
  if (input === null || input === undefined) return null;
  let s = String(input).trim();
  if (!s) return null;
  const negative = /^\(.*\)$/.test(s) || /\bCR\b/i.test(s) || /^[^\d]*-/.test(s) || /-\s*$/.test(s);
  s = s.replace(/\b(GBP|EUR|USD|CR|DR)\b/gi, '').replace(/[£$€()\s'\-+]/g, '');
  if (!/^\d[\d.,]*$|^[.,]\d+$/.test(s)) return null;

  let ambiguous = false;
  const commas = (s.match(/,/g) || []).length;
  const dots = (s.match(/\./g) || []).length;
  let decimal = null;
  if (commas && dots) {
    decimal = s.lastIndexOf(',') > s.lastIndexOf('.') ? ',' : '.';
  } else if (commas + dots === 1) {
    const sep = commas ? ',' : '.';
    const [head, tail] = s.split(sep);
    if (tail.length !== 3 || head === '0' || head === '') decimal = sep;
    else if (sep === '.') { decimal = null; ambiguous = true; } // "1.500": 1500 or 1.5?
  }
  if (decimal) {
    const at = s.lastIndexOf(decimal);
    s = s.slice(0, at).replace(/[.,]/g, '') + '.' + s.slice(at + 1);
  } else {
    s = s.replace(/[.,]/g, '');
  }
  const value = Number(s);
  if (!Number.isFinite(value)) return null;
  return { value: negative ? -value : value, ambiguous };
}

/** Money in pence (integer), or null. */
export function pence(input) {
  const n = parseNumber(input);
  return n ? Math.round(n.value * 100) : null;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function iso(y, m, d) {
  if (y < 100) y += 2000;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

/** UK day-first reading of a printed date -> { iso, ambiguous } or null. */
export function parseDate(input) {
  const s = String(input ?? '').trim().toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g, '$1');
  if (!s) return null;
  let m;
  const out = (y, mo, d, ambiguous = false) => {
    const value = iso(y, mo, d);
    return value ? { iso: value, ambiguous } : null;
  };
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) return out(+m[1], +m[2], +m[3]);
  if ((m = s.match(/^(\d{1,2})[/.\- ](\d{1,2})[/.\- ](\d{2}|\d{4})$/))) {
    const [a, b, y] = [+m[1], +m[2], +m[3]];
    if (b > 12) return out(y, a, b); // can only be month-first
    return out(y, b, a, a <= 12 && a !== b);
  }
  if ((m = s.match(/^(\d{1,2})[ \-]([a-z]{3,})\.?,?[ \-](\d{2}|\d{4})$/))) {
    return out(+m[3], MONTHS.indexOf(m[2].slice(0, 3)) + 1, +m[1]);
  }
  if ((m = s.match(/^([a-z]{3,})\.? (\d{1,2}),? (\d{4})$/))) {
    return out(+m[3], MONTHS.indexOf(m[1].slice(0, 3)) + 1, +m[2]);
  }
  return null;
}

export function vendorKey(name) {
  return String(name ?? '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/\b(ltd|limited|plc|llp|inc|gmbh|the|co)\b/g, ' ')
    .replace(/[^a-z0-9]/g, '');
}

/** "INV-00417", "inv 417" and "INV0O417" all compare equal. Used only to find duplicates. */
export function invoiceKey(number) {
  return String(number ?? '')
    .toUpperCase()
    .replace(/(?<=\d)O|O(?=\d)/g, '0')
    .replace(/[^A-Z0-9]/g, '')
    .replace(/^(INVOICE|INV)(NO)?/, '')
    .replace(/(^|[A-Z])0+(?=\d)/g, '$1');
}

export function bankKey(x) {
  const clean = (v) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const iban = clean(x.iban);
  if (iban) return iban;
  const sort = clean(x.bank_sort_code);
  const account = clean(x.bank_account);
  return sort || account ? `${sort}:${account}` : '';
}
