import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';

test('reopening an active assessment resumes polling and loads the completed paper', async () => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    url: 'http://localhost/?assessment=draft-1'
  });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const previousFetch = globalThis.fetch;
  const timers = new Map();
  let timerId = 0;
  dom.window.setTimeout = callback => { timers.set(++timerId, callback); return timerId; };
  dom.window.clearTimeout = id => timers.delete(id);
  let completed = false;
  const source = { subject: 'Math', grade: 'Grade 5', topic: 'Fractions', marks: 4 };
  const paper = {
    id: 'paper-1', revision: 1, source,
    questions: [{ id: 'q1', question: 'What is one half?', type: 'SHORT_ANSWER',
      difficulty: 'EASY', marks: 4, answer: 'A fraction', options: [] }]
  };
  const job = { id: 'job-1', assessmentId: 'draft-1', status: 'RUNNING', stage: 'generating' };
  globalThis.fetch = async path => {
    let data;
    if (path === '/api/assessments') data = { drafts: [] };
    else if (path === '/api/assessments/draft-1') data = { draft: { id: 'draft-1', ...source, paper: completed ? paper : null } };
    else if (path === '/api/assessments/draft-1/generation-jobs/latest') data = { job };
    else if (path === '/api/generation-jobs/job-1') {
      completed = true;
      data = { job: { ...job, status: 'COMPLETED', stage: 'completed' } };
    } else throw new Error('Unexpected request ' + path);
    return { ok: true, json: async () => data };
  };
  const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
  try {
    const React = await import('react');
    const { render, waitFor, act, cleanup } = await import('@testing-library/react');
    const { default: App } = await vite.ssrLoadModule('/src/App.jsx');
    const socketFactory = () => ({
      connected: false, on() {}, off() {}, connect() {}, disconnect() {}, emit() {}
    });
    const view = render(React.createElement(App, { socketFactory }));
    try {
      await waitFor(() => assert.ok(view.getByText('Generating questions')));
      assert.equal(view.getByRole('button', { name: 'Generate questions' }).disabled, true);
      await waitFor(() => assert.equal(timers.size, 1));
      const [id, poll] = timers.entries().next().value;
      timers.delete(id);
      await act(async () => { await poll(); });
      await waitFor(() => assert.ok(view.getByText('Generation completed.')));
      assert.ok(view.getByLabelText('Question text'));
      assert.equal(timers.size, 0);
    } finally { cleanup(); }
  } finally {
    globalThis.fetch = previousFetch;
    await vite.close();
    dom.window.close();
  }
});
