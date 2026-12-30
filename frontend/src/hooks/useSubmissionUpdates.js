import { useEffect, useRef } from 'react';
import { io } from 'socket.io-client';

const createSocket = () => io({ autoConnect: false });

// Refresh on changes. Poll only while live notifications are unavailable.
export function useSubmissionUpdates({ assessmentId, active, onRefresh, socketFactory = createSocket }) {
  const refreshRef = useRef(onRefresh);
  refreshRef.current = onRefresh;
  useEffect(() => {
    if (!active || !assessmentId) return;
    const socket = socketFactory();
    let cancelled = false;
    let timer;
    let pending = false;
    let again = false;
    let loaded = false;
    let sequence = 0;

    async function refresh() {
      if (cancelled) return;
      if (pending) { again = true; return; }
      pending = true;
      loaded = true;
      try { await refreshRef.current(); }
      finally {
        pending = false;
        if (again && !cancelled) { again = false; void refresh(); }
      }
    }
    function fallback() {
      if (cancelled) return;
      if (!loaded) void refresh();
      if (!timer) timer = window.setInterval(() => {
        if (socket.connected) subscribe();
        void refresh();
      }, 30000);
    }
    function subscribe() {
      const request = ++sequence;
      socket.timeout(5000).emit('submissions:subscribe', assessmentId, (error, reply) => {
        if (cancelled || request !== sequence || !socket.connected) return;
        if (error || !reply?.ok) { fallback(); return; }
        window.clearTimeout(initial);
        window.clearInterval(timer);
        timer = undefined;
        // Read after joining to recover changes made during connection.
        void refresh();
      });
    }
    function disconnected() { sequence++; fallback(); }
    function changed(event) { if (event.assessmentId === assessmentId) void refresh(); }
    function unavailable() { sequence++; fallback(); }
    socket.on('connect', subscribe);
    socket.on('disconnect', disconnected);
    socket.on('connect_error', disconnected);
    socket.on('submissions:changed', changed);
    socket.on('submissions:unavailable', unavailable);
    socket.on('submissions:available', subscribe);
    // Fetch even if the initial connection attempt hangs.
    const initial = window.setTimeout(fallback, 1500);
    socket.connect();
    return () => {
      cancelled = true;
      sequence++;
      window.clearTimeout(initial);
      window.clearInterval(timer);
      if (socket.connected) socket.emit('submissions:unsubscribe');
      socket.off('connect', subscribe);
      socket.off('disconnect', disconnected);
      socket.off('connect_error', disconnected);
      socket.off('submissions:changed', changed);
      socket.off('submissions:unavailable', unavailable);
      socket.off('submissions:available', subscribe);
      socket.disconnect();
    };
  }, [assessmentId, active, socketFactory]);
}
