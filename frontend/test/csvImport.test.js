import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';

test('CSV preview blocks invalid rows and imports only after confirmation', async () => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost' });
  globalThis.window = dom.window; globalThis.document = dom.window.document;
  Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
  globalThis.HTMLElement = dom.window.HTMLElement; globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (path, options) => {
    const body = JSON.parse(options.body); calls.push([path, body]);
    const valid = body.csv.includes('Alex,A');
    const data = path.endsWith('/preview') ? { preview: { importId: 'batch', valid, warnings: [],
      rows: [{ line: 2, studentName: 'Alex', answers: [{ questionId: 'q', answer: 'A' }],
        errors: valid ? [] : ['Invalid option'] }] } } : { count: 1 };
    return { ok: true, json: async () => data };
  };
  const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
  try {
    const React = await import('react');
    const { render, fireEvent, waitFor, cleanup } = await import('@testing-library/react');
    const { default: Panel } = await vite.ssrLoadModule('/src/components/CsvImportPanel.jsx');
    let refreshed = false;
    const view = render(React.createElement(Panel, { assessmentId: 'a', paper: {
      id: 'p', revision: 1, questions: [{ id: 'q', type: 'MCQ', options: ['A', 'B'] }]
    }, onImported: async () => { refreshed = true; } }));
    try {
      fireEvent.change(view.getByLabelText('CSV contents'), { target: { value: 'student_name,Q1\nAlex,Z' } });
      fireEvent.click(view.getByText('Validate and preview'));
      await waitFor(() => assert.ok(view.getByText('Invalid option')));
      assert.equal(view.getByText('Import 1 submission(s)').disabled, true);
      fireEvent.change(view.getByLabelText('CSV contents'), { target: { value: 'student_name,Q1\nAlex,A' } });
      fireEvent.click(view.getByText('Validate and preview'));
      await waitFor(() => assert.equal(view.getByText('Import 1 submission(s)').disabled, false));
      assert.equal(calls.length, 2);
      fireEvent.click(view.getByText('Import 1 submission(s)'));
      await waitFor(() => assert.ok(view.getByText('1 submission(s) imported.')));
      assert.equal(refreshed, true);
      assert.equal(calls[2][1].importId, 'batch');
    } finally { cleanup(); }
  } finally { globalThis.fetch = originalFetch; await vite.close(); dom.window.close(); }
});
