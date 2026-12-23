import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';

test('editor keeps changes after a failed save and toggles answers', async () => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost' });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
  try {
    const React = await import('react');
    const { render, fireEvent, waitFor, cleanup } = await import('@testing-library/react');
    const { default: QuestionPaper } = await vite.ssrLoadModule('/src/components/QuestionPaper.jsx');
    const question = (id, text) => ({
      id, question: text, type: 'SHORT_ANSWER', difficulty: 'EASY', marks: 2,
      answer: 'Model answer', options: []
    });
    const paper = {
      id: 'paper', revision: 1,
      source: { subject: 'Math', grade: 'Grade 5', topic: 'Fractions', marks: 4 },
      questions: [question('a', 'First?'), question('b', 'Second?')]
    };
    let dirty = false;
    const view = render(React.createElement(QuestionPaper, {
      paper, draft: paper.source, busy: false,
      onDirtyChange: value => { dirty = value; },
      onSave: async () => { throw new Error('This paper changed.'); }
    }));
    try {
      assert.equal(view.getAllByLabelText('Answer key').length, 2);
      fireEvent.click(view.getByLabelText('Show answers'));
      assert.equal(view.queryByLabelText('Answer key'), null);
      fireEvent.click(view.getByLabelText('Show answers'));
      fireEvent.click(view.getAllByText('Move up')[1]);
      assert.equal(view.getAllByLabelText('Question text')[0].value, 'Second?');
      fireEvent.click(view.getByText('Add question'));
      assert.equal(view.getAllByLabelText('Question text').length, 3);
      fireEvent.click(view.getAllByText('Remove')[2]);
      fireEvent.change(view.getAllByLabelText('Question text')[0], { target: { value: 'Edited question?' } });
      assert.equal(dirty, true);
      fireEvent.click(view.getByText('Save changes'));
      await waitFor(() => assert.ok(view.getByRole('alert').textContent.includes('This paper changed.')));
      assert.equal(view.getAllByLabelText('Question text')[0].value, 'Edited question?');
      fireEvent.click(view.getByText('Discard changes'));
      assert.equal(view.getAllByLabelText('Question text')[0].value, 'First?');
      assert.equal(dirty, false);
    } finally {
      cleanup();
    }
  } finally {
    await vite.close();
    dom.window.close();
  }
});
