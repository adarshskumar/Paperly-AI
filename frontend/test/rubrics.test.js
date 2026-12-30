import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';

test('review generated rubrics, validate marks and approve', async () => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost' });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const originalFetch = globalThis.fetch;
  const paper = {
    id: 'paper', revision: 1, questions: [
      { id: 'q1', position: 1, type: 'SHORT_ANSWER', question: 'Explain roots?', marks: 2 },
      { id: 'q2', position: 2, type: 'MCQ', question: 'Pick one?', marks: 1 }
    ]
  };
  const criteria = [{ description: 'Explains absorption', maxMarks: 2, partialCredit: 'One mark for water.' }];
  globalThis.fetch = async () => new Response(JSON.stringify({ job: {
    id: 'job', paperId: 'paper', expectedRevision: 1, status: 'COMPLETED',
    result: [{ questionId: 'q1', criteria }]
  } }), { headers: { 'Content-Type': 'application/json' } });
  const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
  try {
    const React = await import('react');
    const { render, fireEvent, waitFor, cleanup } = await import('@testing-library/react');
    const { default: RubricEditor } = await vite.ssrLoadModule('/src/components/RubricEditor.jsx');
    let dirty = false;
    let saved;
    const view = render(React.createElement(RubricEditor, {
      assessmentId: 'draft', paper, disabled: false, get dirty() { return dirty; },
      onDirtyChange: value => { dirty = value; },
      onSave: async (...args) => { saved = args; }
    }));
    try {
      await waitFor(() => assert.ok(view.getByText('Review generated rubrics')));
      assert.equal(view.getByText('Approve All Rubrics').disabled, true);
      fireEvent.click(view.getByText('Review generated rubrics'));
      assert.equal(dirty, true);
      assert.equal(view.getByLabelText('Criterion description').value, 'Explains absorption');
      assert.equal(view.getByText('Approve All Rubrics').disabled, false);
      fireEvent.change(view.getByLabelText('Maximum marks'), { target: { value: '1' } });
      assert.equal(view.getByText('Approve All Rubrics').disabled, true);
      assert.ok(view.getByText('Allocated 1 · Remaining 1'));
      fireEvent.change(view.getByLabelText('Maximum marks'), { target: { value: '2' } });
      fireEvent.click(view.getByText('Approve All Rubrics'));
      await waitFor(() => assert.ok(saved));
      assert.deepEqual(saved, ['paper', 1, [{ questionId: 'q1', criteria }], true]);
    } finally { cleanup(); }
  } finally {
    globalThis.fetch = originalFetch;
    await vite.close();
    dom.window.close();
  }
});
