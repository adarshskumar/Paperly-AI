import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';

test('submission list updates on events and polls only while disconnected', async () => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost' });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const intervals = new Map();
  let next = 0;
  dom.window.setInterval = (fn, delay) => { intervals.set(++next, { fn, delay }); return next; };
  dom.window.clearInterval = id => intervals.delete(id);
  dom.window.setTimeout = () => ++next;
  dom.window.clearTimeout = () => {};
  const socket = new EventEmitter();
  socket.connected = false;
  socket.connect = () => {};
  socket.disconnect = () => { socket.connected = false; };
  socket.timeout = () => ({ emit: (event, id, ack) => {
    assert.equal(event, 'submissions:subscribe');
    assert.equal(id, 'assessment');
    ack(null, { ok: true });
  } });
  const factory = () => socket;
  let reads = 0;
  const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
  try {
    const { renderHook, act, cleanup } = await import('@testing-library/react');
    const { useSubmissionUpdates } = await vite.ssrLoadModule('/src/hooks/useSubmissionUpdates.js');
    const view = renderHook(({ active }) => useSubmissionUpdates({
      assessmentId: 'assessment', active, socketFactory: factory, onRefresh: async () => { reads++; }
    }), { initialProps: { active: true } });
    try {
      await act(async () => { socket.connected = true; socket.emit('connect'); });
      assert.equal(reads, 1);
      assert.equal(intervals.size, 0);
      await act(async () => { socket.emit('submissions:changed', { assessmentId: 'other' }); });
      assert.equal(reads, 1);
      await act(async () => { socket.emit('submissions:changed', { assessmentId: 'assessment' }); });
      assert.equal(reads, 2);
      await act(async () => { socket.connected = false; socket.emit('disconnect'); });
      assert.equal([...intervals.values()][0].delay, 30000);
      await act(async () => { [...intervals.values()][0].fn(); });
      assert.equal(reads, 3);
      await act(async () => { socket.connected = true; socket.emit('connect'); });
      assert.equal(reads, 4);
      assert.equal(intervals.size, 0);
      view.rerender({ active: false });
      assert.equal(socket.listenerCount('submissions:changed'), 0);
    } finally { cleanup(); }
  } finally { await vite.close(); dom.window.close(); }
});
