import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';

test('workspace navigation preserves question edits across sections', async () => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/?assessment=draft-1' });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const previousFetch = globalThis.fetch;
  const source = { subject: 'Math', grade: 'Grade 5', topic: 'Fractions', marks: 2 };
  const paper = { id: 'paper-1', revision: 1, source, questions: [
    { id: 'q1', position: 1, question: 'What is half?', type: 'SHORT_ANSWER',
      difficulty: 'EASY', marks: 2, answer: 'One half', options: [] }
  ] };
  globalThis.fetch = async path => {
    const data = path === '/api/assessments' ? { drafts: [{ id: 'draft-1', ...source }] }
      : path === '/api/assessments/draft-1' ? { draft: { id: 'draft-1', ...source, paper } }
      : { job: null };
    return { ok: true, json: async () => data };
  };
  const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
  try {
    const React = await import('react');
    const { render, fireEvent, waitFor, cleanup } = await import('@testing-library/react');
    const { default: App } = await vite.ssrLoadModule('/src/App.jsx');
    const view = render(React.createElement(App));
    try {
      await waitFor(() => assert.ok(view.getByLabelText('Question text')));
      fireEvent.change(view.getByLabelText('Question text'), { target: { value: 'Edited question?' } });
      fireEvent.click(view.getByRole('button', { name: 'Rubrics' }));
      assert.ok(view.getByRole('region', { name: 'Marking rubrics' }));
      fireEvent.click(view.getByRole('button', { name: 'PDF exports' }));
      assert.equal(view.getByRole('button', { name: 'Download Student PDF' }).disabled, true);
      fireEvent.click(view.getByRole('button', { name: /Questions/ }));
      assert.equal(view.getByLabelText('Question text').value, 'Edited question?');
      fireEvent.click(view.getByRole('button', { name: 'Discard changes' }));
      assert.equal(view.getByLabelText('Question text').value, 'What is half?');
    } finally { cleanup(); }
  } finally {
    globalThis.fetch = previousFetch;
    await vite.close();
    dom.window.close();
  }
});
