import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleExtract } from '../server/extract.js';

const pdf = Buffer.from('%PDF-1.4 test').toString('base64');
const env = { GEMINI_API_KEY: 'k' };
const reply = (extraction) => ({ ok: true, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(extraction) }] } }] }) });
const good = { document_type: 'invoice', line_items: [] };

test('rejects bad input before calling the model', async () => {
  const never = () => assert.fail('model called');
  assert.equal((await handleExtract({ data: pdf }, {}, never)).status, 503);
  assert.equal((await handleExtract({}, env, never)).status, 400);
  assert.equal((await handleExtract({ data: Buffer.from('hello').toString('base64') }, env, never)).status, 415);
  assert.equal((await handleExtract({ data: Buffer.alloc(4 * 1024 * 1024).toString('base64') }, env, never)).status, 413);
  assert.equal((await handleExtract({ data: pdf }, { ...env, ACCESS_CODE: 's' }, never)).status, 401);
});

test('two successful reads are both returned', async () => {
  const result = await handleExtract({ data: pdf }, env, async () => reply(good));
  assert.equal(result.status, 200);
  assert.ok(result.body.secondRead);
});

test('one failed read still returns, marked as a single read', async () => {
  let calls = 0;
  const result = await handleExtract({ data: pdf }, env, async () => (calls++ ? reply(good) : { ok: false, status: 429, text: async () => 'quota' }));
  assert.equal(result.status, 200);
  assert.equal(result.body.secondRead, null);
  assert.equal(result.body.models.length, 1);
});

test('rate limit and garbage replies give clear errors', async () => {
  assert.equal((await handleExtract({ data: pdf }, env, async () => ({ ok: false, status: 429, text: async () => '' }))).status, 429);
  assert.equal((await handleExtract({ data: pdf }, env, async () => reply({ hello: 1 }))).status, 502);
});
