import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { apiRequest, getGenerationJob } from '../api.js';

// Create a socket that the hook connects after registering its listeners.
const createSocket = () => io({ autoConnect: false });

// Keep the UI updated through socket notifications, with polling as a fallback.
export function useGenerationProgress({ jobId, onJob, onPaper, onError, kind = 'paper', socketFactory = createSocket }) {
  const callbacks = useRef({ onJob, onPaper, onError });
  callbacks.current = { onJob, onPaper, onError };
  const [live, setLive] = useState(false);

  useEffect(() => {
    if (!jobId) return;
    let cancelled = false;
    let subscribed = false;
    let pending = false;
    let again = false;
    let finished = false;
    let timer;
    let delay = 2000;
    const socket = socketFactory();

    // Schedule the next status check, polling less often while connected live.
    function schedule() {
      window.clearTimeout(timer);
      if (!cancelled && !finished) timer = window.setTimeout(tick, subscribed ? 15000 : delay);
    }

    // Fetch the authoritative job status and load the saved paper on completion.
    async function refresh() {
      if (cancelled || finished) return;
      if (pending) { again = true; return; }
      pending = true;
      window.clearTimeout(timer);
      try {
        const { job } = await (kind === 'rubric' ? apiRequest('/rubric-jobs/' + jobId) :
          kind === 'evaluation' ? apiRequest('/evaluation-jobs/' + jobId) : getGenerationJob(jobId));
        if (cancelled) return;
        if (job.status === 'COMPLETED' && kind === 'paper') {
          const { draft } = await apiRequest('/assessments/' + job.assessmentId);
          if (cancelled) return;
          callbacks.current.onPaper(draft.paper);
        }
        callbacks.current.onJob(job);
        callbacks.current.onError('');
        delay = 2000;
        finished = job.status === 'COMPLETED' || job.status === 'FAILED';
      } catch {
        if (cancelled) return;
        callbacks.current.onError('Connection interrupted. Checking generation status again.');
        delay = Math.min(delay * 2, 15000);
      } finally {
        pending = false;
        if (!cancelled && !finished) {
          if (again) { again = false; void refresh(); }
          else schedule();
        }
      }
    }

    // Retry subscription if needed and check the current status.
    function tick() {
      if (socket.connected && !subscribed) subscribe();
      void refresh();
    }

    // Subscribe to this job and refresh once the server acknowledges it.
    function subscribe() {
      socket.timeout(5000).emit('generation:subscribe', jobId, (error, reply) => {
        if (cancelled || !socket.connected) return;
        subscribed = !error && Boolean(reply?.ok);
        setLive(subscribed);
        // Read after joining so changes during the connection are recovered.
        void refresh();
      });
    }
    // Subscribe again after a socket connection or reconnection.
    function connected() {
      subscribe();
    }
    // Switch back to polling when the live connection drops.
    function disconnected() {
      subscribed = false;
      setLive(false);
      void refresh();
    }
    // Refresh only when the notification belongs to the selected job.
    function changed(event) {
      if (event.id === jobId) void refresh();
    }

    setLive(false);
    socket.on('connect', connected);
    socket.on('disconnect', disconnected);
    socket.on('generation:changed', changed);
    schedule();
    socket.connect();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (socket.connected) socket.emit('generation:unsubscribe');
      socket.off('connect', connected);
      socket.off('disconnect', disconnected);
      socket.off('generation:changed', changed);
      socket.disconnect();
    };
  }, [jobId, kind, socketFactory]);

  return live;
}
