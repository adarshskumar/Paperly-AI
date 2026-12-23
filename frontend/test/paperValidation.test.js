import test from 'node:test';
import assert from 'node:assert/strict';
import { paperErrors, questionPayload } from '../src/paperValidation.js';

const mcq = {
  question: 'Pick one', type: 'MCQ', difficulty: 'EASY',
  marks: '2', answer: 'A', options: ['A', 'B', 'C', 'D']
};

test('converts form marks and checks totals and options', () => {
  const payload = questionPayload([mcq]);
  assert.equal(payload[0].marks, 2);
  assert.deepEqual(paperErrors(payload, 2), []);
  assert.ok(paperErrors(payload, 3).length);
  assert.ok(paperErrors([{ ...payload[0], options: ['A', 'A', 'C', 'D'] }], 2).length);
  assert.ok(paperErrors([{ ...payload[0], answer: 'E' }], 2).length);
});
