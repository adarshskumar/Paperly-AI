import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { io as connect } from 'socket.io-client';
import { prisma } from '../src/db/prisma.js';
import { requestGeneration } from '../src/jobs/generationJobs.js';
import { attachGenerationSockets } from '../src/realtime/generationSockets.js';
import { notifyGenerationChanged, closeGenerationPublisher } from '../src/realtime/generationEvents.js';

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check) {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    if (check()) return;
    await wait(20);
  }
  throw new Error('Timed out waiting for a socket event.');
}
async function subscribe(socket, id) {
  const result = await socket.timeout(5000).emitWithAck('generation:subscribe', id);
  assert.equal(result.ok, true);
}

test('generation notifications reach subscribed tabs and recover after reconnect', async () => {
  const server = createServer();
  const realtime = attachGenerationSockets(server);
  const drafts = [];
  const clients = [];
  try {
    await realtime.ready;
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const url = 'http://127.0.0.1:' + server.address().port;
    for (let i = 0; i < 2; i++) {
      drafts.push(await prisma.assessmentDraft.create({
        data: { subject: 'Math', grade: 'Grade 5', topic: 'Fractions', marks: 4 }
      }));
    }
    const jobs = await Promise.all(drafts.map(draft => requestGeneration({ ...draft, paper: null })));
    const received = [[], [], []];
    for (let i = 0; i < 3; i++) {
      const socket = connect(url, { autoConnect: false, forceNew: true, transports: ['websocket'] });
      socket.on('generation:changed', event => received[i].push(event));
      clients.push(socket);
      socket.connect();
      await until(() => socket.connected);
      await subscribe(socket, jobs[i === 2 ? 1 : 0].id);
    }
    await notifyGenerationChanged(jobs[0].id, drafts[0].id);
    await until(() => received[0].length === 1 && received[1].length === 1);
    assert.equal(received[2].length, 0);
    assert.deepEqual(received[0][0], { id: jobs[0].id, assessmentId: drafts[0].id });

    clients[0].disconnect();
    clients[0].connect();
    await until(() => clients[0].connected);
    await subscribe(clients[0], jobs[0].id);
    await notifyGenerationChanged(jobs[0].id, drafts[0].id);
    await until(() => received[0].length === 2 && received[1].length === 2);
    clients[0].emit('generation:unsubscribe');
    await wait(50);
    await notifyGenerationChanged(jobs[0].id, drafts[0].id);
    await until(() => received[1].length === 3);
    assert.equal(received[0].length, 2);
    assert.equal(received[2].length, 0);
  } finally {
    clients.forEach(socket => socket.disconnect());
    await realtime.close();
    await closeGenerationPublisher();
    for (const draft of drafts) await prisma.assessmentDraft.delete({ where: { id: draft.id } });
    await prisma.$disconnect();
  }
});
