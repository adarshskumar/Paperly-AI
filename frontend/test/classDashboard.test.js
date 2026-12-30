import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';

test('student submits answers and teacher queues the class', async () => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost' });
  globalThis.window = dom.window; globalThis.document = dom.window.document;
  Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
  globalThis.HTMLElement = dom.window.HTMLElement; globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const originalFetch = globalThis.fetch;
  const calls = [];
  const paper = { id: 'p', revision: 1, source: { subject: 'Math', grade: '5', topic: 'Fractions', marks: 1 },
    questions: [{ id: 'q', type: 'MCQ', question: 'Choose one', marks: 1, options: ['Half', 'Two'] }] };
  globalThis.fetch = async (path, options = {}) => {
    calls.push([path, options.body && JSON.parse(options.body)]);
    const data = path === '/api/publications/pub' ? { paper, submissionKey: 'key' }
      : path.endsWith('/submissions') ? { received: true }
      : path.endsWith('/publication') ? { publication: null }
      : path.endsWith('/evaluations/bulk') ? { results: [{ id: 's', jobId: 'j' }] } : {};
    return { ok: true, json: async () => data };
  };
  const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
  try {
    const React = await import('react');
    const { render, fireEvent, waitFor, cleanup } = await import('@testing-library/react');
    const { default: Portal } = await vite.ssrLoadModule('/src/components/StudentPortal.jsx');
    const { default: Dashboard } = await vite.ssrLoadModule('/src/components/ClassDashboard.jsx');
    let view = render(React.createElement(Portal, { publicationId: 'pub' }));
    try {
      await waitFor(() => assert.ok(view.getByLabelText('Your name')));
      fireEvent.change(view.getByLabelText('Your name'), { target: { value: 'Alex' } });
      fireEvent.click(view.getByLabelText('A. Half'));
      fireEvent.click(view.getByText('Submit answers'));
      await waitFor(() => assert.ok(view.getByText('Submission received')));
      assert.deepEqual(calls.find(([path]) => path.endsWith('/submissions'))[1],
        { submissionKey: 'key', studentName: 'Alex', answers: [{ questionId: 'q', answer: 'Half' }] });
      cleanup();
      view = render(React.createElement(Dashboard, { assessmentId: 'a', paper, active: true,
        list: [{ id: 's', studentName: 'Alex', revision: 1, status: 'DRAFT', maxMarks: 1 }],
        onOpen() {}, onNew() {}, onRefresh: async () => {} }));
      fireEvent.click(view.getByText('Evaluate all ready'));
      await waitFor(() => assert.ok(view.getByText('1 evaluation job(s) queued.')));
      assert.deepEqual(calls.find(([path]) => path.endsWith('/evaluations/bulk'))[1], { submissions: [{ id: 's', revision: 1 }] });
    } finally { cleanup(); }
  } finally {
    globalThis.fetch = originalFetch;
    await vite.close(); dom.window.close();
  }
});
