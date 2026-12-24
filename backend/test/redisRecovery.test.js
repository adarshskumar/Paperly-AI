import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer, connect } from 'node:net';
import { randomUUID } from 'node:crypto';

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check) {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    try { if (await check()) return; } catch {}
    await wait(100);
  }
  throw new Error('Timed out waiting for Redis recovery.');
}
async function freePort() {
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}
function reachable(port) {
  return new Promise(resolve => {
    const socket = connect(port, '127.0.0.1');
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('error', () => resolve(false));
  });
}
async function stop(processHandle) {
  if (!processHandle || processHandle.exitCode !== null) return;
  await new Promise(resolve => { processHandle.once('exit', resolve); processHandle.kill('SIGTERM'); });
}

test('recovers a queued job after an isolated Redis restart', {
  skip: process.env.RUN_REDIS_RECOVERY_TEST !== '1'
}, async () => {
  const port = await freePort();
  process.env.REDIS_URL = 'redis://127.0.0.1:' + port;
  process.env.GENERATION_QUEUE_NAME = 'paperly-recovery-' + randomUUID();
  const { prisma } = await import('../src/db/prisma.js');
  const { generationProducer, closeGenerationProducer, queueName, redisConnection } = await import('../src/queue/generationQueue.js');
  const { requestGeneration } = await import('../src/jobs/generationJobs.js');
  const { reconcileGenerations } = await import('../src/queue/reconcile.js');
  const { processGeneration } = await import('../src/jobs/processGeneration.js');
  const { closeGenerationPublisher } = await import('../src/realtime/generationEvents.js');
  const { Worker } = await import('bullmq');
  let redis, worker, connection, draft;
  async function startRedis() {
    redis = spawn('redis-server', ['--port', String(port), '--save', '', '--appendonly', 'no'], { stdio: 'ignore' });
    await until(() => reachable(port));
  }
  try {
    await startRedis();
    draft = await prisma.assessmentDraft.create({ data: { subject: 'Math', grade: 'Grade 5', topic: 'Fractions', marks: 4 } });
    const job = await requestGeneration({ ...draft, paper: null });
    const queue = generationProducer().queue;
    await queue.waitUntilReady();
    await reconcileGenerations(queue);
    assert.ok(await queue.getJob(job.id));
    await stop(redis);
    await startRedis();
    await until(async () => !(await queue.getJob(job.id)));
    await reconcileGenerations(queue);
    connection = redisConnection(true);
    connection.on('error', () => {});
    worker = new Worker(queueName, current => processGeneration(current.data.id, async () => ({
      model: 'stub', questions: [{ question: 'One half plus one half?', type: 'SHORT_ANSWER',
        difficulty: 'EASY', marks: 4, answer: 'One', options: [] }]
    })), { connection });
    worker.on('error', () => {});
    await until(async () => (await prisma.generationJob.findUnique({ where: { id: job.id } })).status === 'COMPLETED');
    assert.ok(await prisma.questionPaper.findUnique({ where: { assessmentId: draft.id } }));
  } finally {
    if (worker) await worker.close();
    if (connection) await connection.quit();
    await closeGenerationProducer();
    await closeGenerationPublisher();
    if (draft) await prisma.assessmentDraft.delete({ where: { id: draft.id } });
    await prisma.$disconnect();
    await stop(redis);
  }
});
