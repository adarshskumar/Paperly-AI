import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';

test('live progress reconnects, falls back to polling and stops when complete', async () => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost' });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const originalFetch = globalThis.fetch;
  const timers = new Map();
  let nextTimer = 0;
  dom.window.setTimeout = (callback, delay) => { timers.set(++nextTimer, { callback, delay }); return nextTimer; };
  dom.window.clearTimeout = id => timers.delete(id);
  const socket = new EventEmitter();
  socket.connected = false;
  socket.connect = () => {};
  socket.disconnect = () => { socket.connected = false; };
  socket.timeout = () => ({
    emit: (event, id, ack) => { assert.equal(event, 'generation:subscribe'); assert.equal(id, 'job'); ack(null, { ok: true }); }
  });
  const factory = () => socket;
  let status = 'RUNNING';
  let reads = 0;
  globalThis.fetch = async path => {
    let data;
    if (path === '/api/generation-jobs/job') {
      reads++;
      data = { job: { id: 'job', assessmentId: 'draft', status, stage: status === 'COMPLETED' ? 'completed' : 'generating' } };
    } else if (path === '/api/assessments/draft') data = { draft: { paper: { id: 'paper' } } };
    else throw new Error('Unexpected request');
    return { ok: true, json: async () => data };
  };
  const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
  try {
    const { renderHook, act, cleanup } = await import('@testing-library/react');
    const { useGenerationProgress } = await vite.ssrLoadModule('/src/hooks/useGenerationProgress.js');
    const jobs = [], papers = [];
    const view = renderHook(({ jobId }) => useGenerationProgress({
      jobId, socketFactory: factory, onJob: job => jobs.push(job),
      onPaper: paper => papers.push(paper), onError() {}
    }), { initialProps: { jobId: 'job' } });
    try {
      assert.equal([...timers.values()][0].delay, 2000);
      await act(async () => { socket.connected = true; socket.emit('connect'); });
      assert.equal(view.result.current, true);
      assert.equal([...timers.values()][0].delay, 15000);
      const before = reads;
      await act(async () => { socket.emit('generation:changed', { id: 'job' }); });
      assert.ok(reads > before);
      await act(async () => { socket.connected = false; socket.emit('disconnect'); });
      assert.equal(view.result.current, false);
      assert.equal([...timers.values()][0].delay, 2000);
      await act(async () => { socket.connected = true; socket.emit('connect'); });
      assert.equal(view.result.current, true);
      status = 'COMPLETED';
      await act(async () => { socket.emit('generation:changed', { id: 'job' }); });
      assert.equal(jobs.at(-1).status, 'COMPLETED');
      assert.equal(papers.at(-1).id, 'paper');
      assert.equal(timers.size, 0);
      view.rerender({ jobId: null });
      assert.equal(socket.listenerCount('generation:changed'), 0);
    } finally { cleanup(); }
  } finally {
    globalThis.fetch = originalFetch;
    await vite.close();
    dom.window.close();
  }
});
