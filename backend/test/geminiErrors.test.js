import test from 'node:test';
import assert from 'node:assert/strict';
import { geminiRequestError } from '../src/services/gemini.js';

test('Gemini errors distinguish permanent and retryable failures', () => {
  for (const status of [400, 401, 403, 404]) {
    const error = geminiRequestError({ status });
    assert.equal(error.retryable, false);
    assert.ok(error.message.startsWith('Gemini'));
  }
  for (const status of [429, 500, 503]) {
    assert.equal(geminiRequestError({ status }).retryable, true);
  }
  assert.match(geminiRequestError({ status: 404 }).message, /GEMINI_MODEL/);
  assert.match(geminiRequestError({ status: 429 }).message, /quota|rate limit/);
  assert.match(geminiRequestError({ name: 'TimeoutError' }).message, /too long/);
  assert.equal(geminiRequestError(new Error('provider failure')).retryable, true);
});
