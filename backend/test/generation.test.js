import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

// A unique queue keeps these jobs separate from a running development worker.
process.env.GENERATION_QUEUE_NAME = 'paperly-test-' + randomUUID();
const { default: app } = await import('../src/app.js');
const { prisma } = await import('../src/db/prisma.js');
const { Worker } = await import('bullmq');
const { queueName, redisConnection, generationProducer, closeGenerationProducer } = await import('../src/queue/generationQueue.js');
const { reconcileGenerations } = await import('../src/queue/reconcile.js');
const { processGeneration } = await import('../src/jobs/processGeneration.js');
const { closeGenerationPublisher } = await import('../src/realtime/generationEvents.js');
const { GenerationError } = await import('../src/services/gemini.js');

const questions = [{
  question: 'What is one half plus one half?', type: 'SHORT_ANSWER',
  difficulty: 'EASY', marks: 4, answer: 'One', options: []
}];

async function until(check, timeout = 15000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Timed out waiting for generation.');
}

test('queued generation, recovery, retries and failure', async () => {
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const queue = generationProducer().queue;
  const connection = redisConnection(true);
  connection.on('error', () => {});
  let worker;
  let draft;
  let attempts = 0;
  let mode = 'retry';
  async function startWorker() {
    worker = new Worker(queueName, job => processGeneration(job.data.id, async () => {
      attempts++;
      if (mode === 'permanent') throw new GenerationError(503, 'Missing key.');
      if (mode === 'retry' && attempts === 1) throw new GenerationError(502, 'Temporary failure.', true);
      return { questions, model: 'stub' };
    }), { connection, concurrency: 1 });
    worker.on('error', () => {});
    await worker.waitUntilReady();
  }
  async function request(path, method = 'GET', body) {
    const response = await fetch(base + path, {
      method, headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: response.status, body: await response.json() };
  }
  try {
    draft = await prisma.assessmentDraft.create({
      data: { subject: 'Math', grade: 'Grade 5', topic: 'Fractions', marks: 4 }
    });
    const path = '/api/assessments/' + draft.id;
    const [first, duplicate] = await Promise.all([
      request(path + '/generate', 'POST', {}),
      request(path + '/generate', 'POST', {})
    ]);
    assert.equal(first.status, 202);
    assert.equal(duplicate.status, 202);
    assert.equal(first.body.job.id, duplicate.body.job.id);
    const id = first.body.job.id;
    assert.equal((await request(path + '/generation-jobs/latest')).body.job.id, id);

    // Simulate a lost Redis submission while no worker is running.
    await until(async () => await queue.getJob(id));
    await (await queue.getJob(id)).remove();
    await reconcileGenerations(queue);
    assert.ok(await queue.getJob(id));
    await startWorker();
    const completed = await until(async () => {
      const { body } = await request('/api/generation-jobs/' + id);
      return body.job.status === 'COMPLETED' && body.job;
    });
    assert.equal(completed.attempts, 2);
    assert.equal(attempts, 2);
    const paper = (await request(path)).body.draft.paper;
    assert.equal(paper.questions[0].question, questions[0].question);

    // Stop the worker, enqueue another job, then restart it.
    await worker.close();
    worker = null;
    mode = 'permanent';
    const next = await request(path + '/generate', 'POST', {
      replacePaperId: paper.id, replaceRevision: paper.revision
    });
    assert.equal(next.status, 202);
    await startWorker();
    const failed = await until(async () => {
      const { body } = await request('/api/generation-jobs/' + next.body.job.id);
      return body.job.status === 'FAILED' && body.job;
    });
    assert.equal(failed.attempts, 1);
    assert.equal((await request(path)).body.draft.paper.id, paper.id);
    assert.equal((await request(path + '/generate', 'POST', {
      replacePaperId: paper.id, replaceRevision: 999
    })).status, 409);
  } finally {
    if (worker) await worker.close();
    await queue.obliterate({ force: true });
    await closeGenerationProducer();
    await closeGenerationPublisher();
    await connection.quit();
    if (draft) await prisma.assessmentDraft.delete({ where: { id: draft.id } });
    await new Promise(resolve => server.close(resolve));
    await prisma.$disconnect();
  }
});
