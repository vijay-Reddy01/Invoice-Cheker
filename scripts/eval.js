// Scores extraction + checks against test/truth.json.
//   npm run eval                      live models (needs GEMINI_API_KEY)
//   npm run eval -- --recorded        the recorded reads in public/samples
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { handleExtract } from '../server/extract.js';
import { runChecks, compareReads, toRegisterEntry } from '../public/lib/checks.js';

try { process.loadEnvFile(); } catch { /* no .env */ }
const recorded = process.argv.includes('--recorded');
if (!recorded && !process.env.GEMINI_API_KEY) {
  console.error('Set GEMINI_API_KEY, or use --recorded.');
  process.exit(1);
}
const url = (p) => new URL(`../${p}`, import.meta.url);
const truth = JSON.parse(await readFile(url('test/truth.json')));
const today = '2026-12-23'; // fixed so date rules give the same result on any day

const lines = [];
let register = [];
let passed = 0;
for (const sample of truth) {
  const file = await readFile(url(`public/samples/${sample.file}`));
  let result;
  if (recorded) result = JSON.parse(await readFile(url(`public/samples/${sample.id}.json`)));
  else {
    const response = await handleExtract({ data: file.toString('base64'), accessCode: process.env.ACCESS_CODE }, process.env);
    if (response.status !== 200) {
      lines.push(`| ${sample.label} | FAILED: ${response.body.error} | | | |`);
      continue;
    }
    result = response.body;
    await new Promise((r) => setTimeout(r, 7000)); // stay inside free-tier rate limits
  }
  const errors = (read) => (read ? compareReads(sample.truth, read).map((d) => `${d.field}: got "${d.second}", truth "${d.first}"`).join('; ') || 'none' : 'no read');
  const checks = runChecks(result.extraction, { register, secondRead: result.secondRead, fileHash: createHash('sha256').update(file).digest('hex'), today });
  const ids = checks.flags.map((f) => f.id);
  const missing = sample.expectFlags.filter((id) => !ids.includes(id));
  const ok = checks.status === sample.expectStatus && !missing.length;
  if (ok) passed++;
  const shown = checks.flags.filter((f) => f.severity !== 'info').map((f) => f.id).join(', ') || 'none';
  lines.push(`| ${sample.label} | ${errors(result.extraction)} | ${errors(result.secondRead)} | ${checks.status}: ${shown} | ${ok ? 'yes' : `NO (wanted ${sample.expectStatus}${missing.length ? `, missing ${missing}` : ''})`} |`);
  if (sample.id === '01') register = [toRegisterEntry(sample.truth, { fileHash: createHash('sha256').update(file).digest('hex') })];
}

const report = `# Evaluation: ${recorded ? 'recorded reads' : 'live models'}

Run ${new Date().toISOString().slice(0, 10)}. Outcome as expected on ${passed} of ${truth.length} documents. Sample 1 is in the register for samples 2 onward.
"Read errors" compares identity, date, money and bank fields plus line amounts. It does not compare descriptions, quantities, unit prices, addresses or VAT and PO numbers.

| Document | First read errors | Second read errors | Tool said | As expected |
|---|---|---|---|---|
${lines.join('\n')}
`;
const name = recorded ? 'test/results-recorded.md' : 'test/results-live.md';
await writeFile(url(name), report);
console.log(report);
