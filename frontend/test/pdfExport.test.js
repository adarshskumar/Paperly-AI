import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';

test('PDF downloads respect unsaved edits and preserve the editor on errors', async () => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost' });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const originalFetch = globalThis.fetch;
  const createUrl = URL.createObjectURL;
  const revokeUrl = URL.revokeObjectURL;
  const downloads = [];
  const requests = [];
  URL.createObjectURL = () => 'blob:fixture';
  URL.revokeObjectURL = () => {};
  dom.window.HTMLAnchorElement.prototype.click = function () { downloads.push(this.download); };
  globalThis.fetch = async path => {
    requests.push(path);
    if (path.includes('version=teacher')) return new Response(JSON.stringify({ message: 'Changed' }), { status: 409 });
    return new Response('%PDF-fixture', {
      headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="Fractions-student.pdf"' }
    });
  };
  const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
  try {
    const React = await import('react');
    const { render, fireEvent, waitFor, cleanup } = await import('@testing-library/react');
    const { default: QuestionPaper } = await vite.ssrLoadModule('/src/components/QuestionPaper.jsx');
    const paper = {
      id: 'paper-id', revision: 2,
      source: { subject: 'Math', grade: 'Grade 5', topic: 'Fractions', marks: 2 },
      questions: [{ question: 'First?', type: 'SHORT_ANSWER', difficulty: 'EASY', marks: 2, answer: 'Half', options: [] }]
    };
    const view = render(React.createElement(QuestionPaper, {
      assessmentId: 'draft-id', paper, draft: paper.source, busy: false, onDirtyChange: () => {}, onSave: async () => {}
    }));
    try {
      fireEvent.click(view.getByText('Download Student PDF'));
      await waitFor(() => assert.deepEqual(downloads, ['Fractions-student.pdf']));
      assert.match(requests[0], /paperId=paper-id&revision=2&version=student/);
      await waitFor(() => assert.equal(view.getByText('Download Teacher PDF').disabled, false));
      fireEvent.click(view.getByText('Download Teacher PDF'));
      await waitFor(() => assert.match(view.getByRole('alert').textContent, /Reopen the assessment/));
      fireEvent.change(view.getByLabelText('Question text'), { target: { value: 'Edited?' } });
      assert.equal(view.getByText('Download Student PDF').disabled, true);
      assert.equal(view.getByText('Download Teacher PDF').disabled, true);
      assert.equal(view.getByLabelText('Question text').value, 'Edited?');
      fireEvent.click(view.getByText('Discard changes'));
      assert.equal(view.getByText('Download Student PDF').disabled, false);
    } finally {
      cleanup();
    }
  } finally {
    globalThis.fetch = originalFetch;
    URL.createObjectURL = createUrl;
    URL.revokeObjectURL = revokeUrl;
    await vite.close();
    dom.window.close();
  }
});
