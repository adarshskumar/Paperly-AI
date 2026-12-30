import test from 'node:test';
import assert from 'node:assert/strict';
import { geminiFailureDetails } from '../src/services/gemini.js';

test('Gemini diagnostics retain known provider messages and omit free text', () => {
  const wrapped = new Error('got status: 503 Service Unavailable. ' + JSON.stringify({
    error: { code: 503, status: 'UNAVAILABLE', message: 'The model is overloaded. Please try again later.' }
  }));
  wrapped.status = 503;
  assert.deepEqual(geminiFailureDetails(wrapped), {
    status: 503, providerStatus: 'UNAVAILABLE', message: 'The model is overloaded. Please try again later.'
  });
  const privateError = { status: 500, message: 'Student Jane answered secret; key=secret' };
  const details = geminiFailureDetails(privateError);
  assert.equal(details.status, 500);
  assert.equal(details.message, '[provider message omitted]');
  assert.doesNotMatch(JSON.stringify(details), /Jane|secret/);
});
