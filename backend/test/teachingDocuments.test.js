import test from 'node:test';
import assert from 'node:assert/strict';
import { validateDocumentFile, documentMetadata, MAX_DOCUMENT_BYTES } from '../src/services/teachingDocuments.js';

test('normalizes teaching document metadata', () => {
  assert.deepEqual(documentMetadata({ title: ' Cells ', subject: ' Biology ', grade: ' 8 ' }),
    { title: 'Cells', subject: 'Biology', grade: '8', description: '' });
  assert.throws(() => documentMetadata({ title: '', subject: 'Biology', grade: '8' }));
});

test('accepts a multipart file buffer and derives its metadata', () => {
  const doc = validateDocumentFile({ originalname: 'notes.TXT', buffer: Buffer.from('hello') });
  assert.equal(doc.mediaType, 'text/plain');
  assert.equal(doc.sizeBytes, 5);
  assert.equal(doc.content.toString(), 'hello');
});

test('rejects missing, unsupported, empty and oversized files', () => {
  assert.equal(MAX_DOCUMENT_BYTES, 50 * 1024 * 1024);
  assert.throws(() => validateDocumentFile());
  assert.throws(() => validateDocumentFile({ originalname: 'notes.exe', buffer: Buffer.from('a') }));
  assert.throws(() => validateDocumentFile({ originalname: 'notes.txt', buffer: Buffer.alloc(0) }));
  assert.throws(() => validateDocumentFile({ originalname: 'notes.txt', buffer: Buffer.alloc(MAX_DOCUMENT_BYTES + 1) }));
});
