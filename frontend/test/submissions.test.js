import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';

test('teacher enters answers, reviews suggestions and finalizes', async () => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost' });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  dom.window.confirm = () => true;
  const originalFetch = globalThis.fetch;
  const paper = { id: 'p', revision: 1, rubricApprovedAt: 'today', source: { marks: 2 }, questions: [
    { id: 'q', type: 'SHORT_ANSWER', question: 'Explain roots?', marks: 2,
      rubricCriteria: [{ description: 'Water absorption', maxMarks: 2 }] }
  ] };
  let sub;
  const review = { feedback: 'Good effort', earnedMarks: 1, maxMarks: 2, questions: [
    { questionId: 'q', feedback: 'Add detail', earnedMarks: 1, maxMarks: 2,
      criteria: [{ index: 0, marks: 1, feedback: 'Water mentioned' }] }
  ] };
  globalThis.fetch = async (path, options = {}) => {
    const body = options.body && JSON.parse(options.body);
    let response;
    if (path === '/api/assessments/a/submissions' && options.method === 'POST') {
      sub = { id: 's', studentName: body.studentName, answers: body.answers, snapshot: paper,
        status: 'DRAFT', revision: 1, jobs: [] };
      response = { submission: sub };
    } else if (path === '/api/assessments/a/publication') response = { publication: null };
    else if (path === '/api/assessments/a/submissions') response = { submissions: sub ? [sub] : [] };
    else if (path === '/api/submissions/s/evaluate') {
      sub = { ...sub, status: 'REVIEW', revision: 2, suggestion: review, review };
      response = { job: { id: 'j', status: 'COMPLETED', expectedRevision: 1 } };
    } else if (path === '/api/submissions/s/review') {
      sub = { ...sub, status: body.finalize ? 'FINALIZED' : 'REVIEW', revision: 3 };
      response = { submission: sub };
    } else if (path === '/api/submissions/s') response = { submission: sub };
    else throw new Error('Unexpected request ' + path);
    return { ok: true, json: async () => response };
  };
  const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
  try {
    const React = await import('react');
    const { render, fireEvent, waitFor, cleanup } = await import('@testing-library/react');
    const { default: Workspace } = await vite.ssrLoadModule('/src/components/SubmissionsWorkspace.jsx');
    const view = render(React.createElement(Workspace, { assessmentId: 'a', paper, activeView: true, onDirtyChange() {} }));
    try {
      fireEvent.click(view.getByText('Enter submission manually'));
      fireEvent.change(view.getByLabelText('Student name'), { target: { value: 'Student A' } });
      fireEvent.change(view.getByLabelText('Student answer'), { target: { value: 'Roots absorb water.' } });
      fireEvent.click(view.getByText('Save answers'));
      await waitFor(() => assert.ok(view.getByText('Evaluate answers')));
      fireEvent.click(view.getByText('Evaluate answers'));
      await waitFor(() => assert.ok(view.getByText('Finalize marks')));
      fireEvent.change(view.getByLabelText('Marks out of 2'), { target: { value: '2' } });
      fireEvent.click(view.getByText('Finalize marks'));
      await waitFor(() => assert.ok(view.getByText('Download feedback PDF')));
      assert.equal(sub.status, 'FINALIZED');
    } finally { cleanup(); }
  } finally {
    globalThis.fetch = originalFetch;
    await vite.close();
    dom.window.close();
  }
});
