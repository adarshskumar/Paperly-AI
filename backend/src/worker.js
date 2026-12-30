import { Worker } from 'bullmq';
import { evaluationQueueName, evaluationProducer, closeEvaluationProducer, reconcileEvaluations } from './queue/evaluationQueue.js';
import { processEvaluation } from './jobs/processEvaluation.js';
import { prisma } from './db/prisma.js';
import { closeGenerationPublisher } from './realtime/generationEvents.js';
import { processGeneration } from './jobs/processGeneration.js';
import { queueName, redisConnection, generationProducer, closeGenerationProducer } from './queue/generationQueue.js';
import { reconcileGenerations } from './queue/reconcile.js';
import { rubricQueueName, rubricProducer, closeRubricProducer, reconcileRubrics } from './queue/rubricQueue.js';
import { processRubrics } from './jobs/processRubrics.js';

// This is the background worker entry point.
const connection = redisConnection(true);
connection.on('error', error => console.error('Worker Redis:', error.message));

// The worker listens for jobs in Redis. When a job arrives, it calls. Concurrency: 1 --> Only one job is processed at a time by this worker.
const worker = new Worker(queueName, job => processGeneration(job.data.id), { connection, concurrency: 1 });
const evaluationWorker = new Worker(evaluationQueueName, job => processEvaluation(job.data.id), { connection, concurrency: 1 });
evaluationWorker.on('error', error => console.error('Evaluation worker:', error.message));
const rubricWorker = new Worker(rubricQueueName, job => processRubrics(job.data.id), { connection, concurrency: 1 });
rubricWorker.on('error', error => console.error('Rubric worker:', error.message));
worker.on('error', error => console.error('Generation worker:', error.message));
worker.on('failed', (job, error) => console.error('Generation failed:', job?.id, error.message));

let reconciling = false;
let stopping = false;
// Check PostgreSQL for generation jobs that need to be restored to the queue.
async function reconcile() {
  if (reconciling || stopping) return;
  reconciling = true;
  try {
    await reconcileGenerations(generationProducer().queue);
    await reconcileRubrics(rubricProducer().queue);
    await reconcileEvaluations(evaluationProducer().queue);
  } catch (error) {
    console.error('Generation reconciliation deferred:', error.message);
  } finally {
    reconciling = false;
  }
}
const timer = setInterval(reconcile, 10000);
await reconcile();
console.log('PaperlyAI generation worker started.');

// Stop reconciliation and the worker, then close Redis and PostgreSQL connections.
async function shutdown() {
  if (stopping) return;
  stopping = true;
  clearInterval(timer);
  await worker.close();
  await rubricWorker.close();
  await evaluationWorker.close();
  await closeGenerationProducer();
  await closeRubricProducer();
  await closeEvaluationProducer();
  await closeGenerationPublisher();
  await connection.quit();
  await prisma.$disconnect();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
