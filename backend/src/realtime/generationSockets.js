import { Server } from 'socket.io';
import { getJob } from '../jobs/generationJobs.js';
import { redisConnection } from '../queue/generationQueue.js';
import { generationChannel, submissionChannel } from './generationEvents.js';
import { prisma } from '../db/prisma.js';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Use a separate Socket.IO room for each generation job.
const room = id => 'generation:' + id;

// Connect Redis notifications to Socket.IO clients and return a cleanup handle.
export function attachGenerationSockets(server) {
  const io = new Server(server);
  const subscriber = redisConnection(true);
  subscriber.on('error', error => console.error('Generation events Redis:', error.message));
  // Forward change notices to clients watching the corresponding job.
  subscriber.on('message', (channel, message) => {
    if (channel === submissionChannel) {
      try {
        const { assessmentId } = JSON.parse(message);
        if (typeof assessmentId === 'string' && uuid.test(assessmentId)) {
          io.to('submissions:' + assessmentId).emit('submissions:changed', { assessmentId });
        }
      } catch {
        console.error('Could not read submission notification.');
      }
      return;
    }
    if (channel !== generationChannel) return;
    try {
      const { id, assessmentId } = JSON.parse(message);
      if (uuid.test(id) && uuid.test(assessmentId)) {
        io.to(room(id)).emit('generation:changed', { id, assessmentId });
      }
    } catch {
      console.error('Could not read generation notification.');
    }
  });
  const ready = subscriber.subscribe(generationChannel, submissionChannel);
  subscriber.on('close', () => io.emit('submissions:unavailable'));
  subscriber.on('ready', () => {
    void subscriber.subscribe(generationChannel, submissionChannel)
      .then(() => io.emit('submissions:available'))
      .catch(error => console.error('Submission subscription:', error.message));
  });
  void ready.catch(error => console.error('Generation subscription:', error.message));

  // Manage each browser connection and its current job subscription.
  io.on('connection', socket => {
    let joined;
    let sequence = 0;
    let submissionSequence = 0;
    let submissionRoom;

    socket.on('submissions:subscribe', async (assessmentId, acknowledge) => {
      const reply = typeof acknowledge === 'function' ? acknowledge : () => {};
      const request = ++submissionSequence;
      if (typeof assessmentId !== 'string' || !uuid.test(assessmentId)) return reply({ ok: false });
      try {
        const assessment = await prisma.assessmentDraft.findUnique({
          where: { id: assessmentId }, select: { id: true }
        });
        if (!assessment || !socket.connected || request !== submissionSequence || subscriber.status !== 'ready') {
          return reply({ ok: false });
        }
        if (submissionRoom) await socket.leave(submissionRoom);
        submissionRoom = 'submissions:' + assessmentId;
        await socket.join(submissionRoom);
        reply({ ok: true });
      } catch {
        reply({ ok: false });
      }
    });
    socket.on('submissions:unsubscribe', () => {
      submissionSequence++;
      if (submissionRoom) void socket.leave(submissionRoom);
      submissionRoom = undefined;
    });

    // Join the requested job room if the job exists and the request is still current.
    socket.on('generation:subscribe', async (id, acknowledge) => {
      const reply = typeof acknowledge === 'function' ? acknowledge : () => {};
      const request = ++sequence;
      if (typeof id !== 'string' || !uuid.test(id)) return reply({ ok: false });
      try {
        const job = await getJob(id) || await prisma.rubricJob.findUnique({ where: { id } }) ||
          await prisma.evaluationJob.findUnique({ where: { id } });
        if (!job || !socket.connected || request !== sequence) return reply({ ok: false });
        if (joined) await socket.leave(room(joined));
        await socket.join(room(id));
        joined = id;
        reply({ ok: true });
      } catch {
        reply({ ok: false });
      }
    });

    // Leave the room and invalidate any pending subscription request.
    socket.on('generation:unsubscribe', () => {
      sequence++;
      if (joined) void socket.leave(room(joined));
      joined = undefined;
    });
    // Invalidate pending subscriptions when the browser disconnects.
    socket.on('disconnect', () => { sequence++; submissionSequence++; });
  });

  return {
    io,
    ready,
    // Close Socket.IO and its Redis subscriber.
    async close() {
      await new Promise(resolve => io.close(resolve));
      await subscriber.quit().catch(() => subscriber.disconnect());
    }
  };
}
