import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseNumber, parseDate, invoiceKey, vendorKey } from '../public/lib/parse.js';
import { runChecks, toRegisterEntry, csvCell } from '../public/lib/checks.js';

const truth = JSON.parse(readFileSync(new URL('./truth.json', import.meta.url)));
const byId = (id) => structuredClone(truth.find((s) => s.id === id).truth);
const today = '2026-12-23';
const run = (data, extra = {}) => runChecks(data, { today, secondRead: structuredClone(data), ...extra });
const ids = (r) => r.flags.filter((f) => f.severity !== 'info').map((f) => f.id);
const register = [toRegisterEntry(byId('01'), { fileHash: 'abc' })];

test('numbers as printed', () => {
  assert.equal(parseNumber('£1,234.50').value, 1234.5);
  assert.equal(parseNumber('1.234,50').value, 1234.5);
  assert.equal(parseNumber('(50.00)').value, -50);
  assert.equal(parseNumber('50.00 CR').value, -50);
  assert.equal(parseNumber('2,074').value, 2074);
  assert.equal(parseNumber('0.125').value, 0.125);
  assert.equal(parseNumber('1.500').ambiguous, true);
  assert.equal(parseNumber('twelve'), null);
  assert.equal(parseNumber(''), null);
});

test('dates are read day-first and impossible ones rejected', () => {
  assert.deepEqual(parseDate('05/11/2026'), { iso: '2026-11-05', ambiguous: true });
  assert.equal(parseDate('28.11.26').iso, '2026-11-28');
  assert.equal(parseDate('2nd December 2026').iso, '2026-12-02');
  assert.equal(parseDate('December 2, 2026').iso, '2026-12-02');
  assert.equal(parseDate('31/02/2026'), null);
});

test('duplicate keys ignore formatting', () => {
  assert.equal(invoiceKey('INV-00417'), invoiceKey('inv 417'));
  assert.equal(invoiceKey('INVOICE NO 417'), invoiceKey('417'));
  assert.notEqual(invoiceKey('INV-417'), invoiceKey('INV-4170'));
  assert.equal(vendorKey('Brightway Office Supplies Ltd'), vendorKey('BRIGHTWAY OFFICE SUPPLIES LIMITED'));
});

for (const sample of truth.filter((s) => s.id !== '09')) {
  test(`perfect read of ${sample.label}`, () => {
    const result = run(byId(sample.id), { register: sample.id === '01' ? [] : register });
    assert.equal(result.status, sample.expectStatus, ids(result).join());
    for (const id of sample.expectFlags) assert.ok(ids(result).includes(id), `missing ${id}: ${ids(result)}`);
  });
}

test('the same file twice is blocked even if read differently', () => {
  const data = { ...byId('01'), invoice_number: 'ZZZ' };
  assert.ok(ids(run(data, { register, fileHash: 'abc' })).includes('same-file'));
});

test('disagreement between reads is flagged', () => {
  const second = { ...byId('01'), total: '885.20' };
  const result = run(byId('01'), { secondRead: second });
  assert.equal(result.status, 'review');
  assert.ok(ids(result).includes('disagree-total'));
});

test('a missing second read never passes', () => {
  assert.equal(run(byId('01'), { secondRead: null }).status, 'review');
});

test('empty extraction never passes', () => {
  assert.notEqual(run({ document_type: 'invoice', line_items: [] }).status, 'passed');
});

test('subtotal printed before discount is accepted', () => {
  const data = { ...byId('01'), discount: '-96.00', tax_total: '120.00', total: '720.00' };
  assert.equal(run(data).status, 'passed');
});

test('CSV cells cannot become spreadsheet formulas', () => {
  assert.equal(csvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
  assert.equal(csvCell('-84.00'), '"-84.00"');
});

test('a warning seen only by the second reader is still raised', () => {
  const second = { ...byId('01'), observations: [{ type: 'handwriting', note: 'x' }] };
  assert.equal(run(byId('01'), { secondRead: second }).status, 'review');
});

test('the recorded reads of the poor scan are blocked and their wrong bank account is flagged', () => {
  const sample = JSON.parse(readFileSync(new URL('../public/samples/09.json', import.meta.url)));
  const result = runChecks(sample.extraction, { today, secondRead: sample.secondRead });
  assert.equal(result.status, 'blocked');
  assert.ok(ids(result).includes('disagree-bank_account'));
});

test('a re-issue with a new number and date is queried', () => {
  const data = { ...byId('01'), invoice_number: 'INV-00999', invoice_date_printed: '15/11/2026' };
  assert.ok(ids(run(data, { register })).includes('twin'));
});

test('a known bank account under a new vendor name is queried', () => {
  const data = { ...byId('01'), vendor_name: 'Brightway Stationery', invoice_number: 'X1' };
  assert.ok(ids(run(data, { register })).includes('shared-bank'));
});
