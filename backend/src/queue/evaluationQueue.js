import { Queue } from 'bullmq';
import { redisConnection, activeStatuses, enqueueGeneration } from './generationQueue.js';
import { prisma } from '../db/prisma.js';
import { notifyGenerationChanged, notifySubmissionChanged } from '../realtime/generationEvents.js';

export const evaluationQueueName = process.env.EVALUATION_QUEUE_NAME || 'paperly-evaluations';
let producer;
export function evaluationProducer() {
  if (!producer) {
    const connection = redisConnection();
    connection.on('error', () => {});
    const queue = new Queue(evaluationQueueName, { connection });
    queue.on('error', error => console.error('Evaluation queue:', error.message));
    producer = { queue, async close() { await queue.close(); await connection.quit().catch(() => connection.disconnect()); } };
  }
  return producer;
}
export const enqueueEvaluation = enqueueGeneration;
export async function closeEvaluationProducer() { if (producer) await producer.close(); }
export async function reconcileEvaluations(queue) {
  const jobs = await prisma.evaluationJob.findMany({ where: { status: { in: activeStatuses } },
    select: { id: true, submission: { select: { assessmentId: true } } } });
  for (const { id, submission } of jobs) {
    const queued = await queue.getJob(id);
    if (!queued) await enqueueEvaluation(queue, id);
    else if (['failed', 'completed'].includes(await queued.getState())) {
      const changed = await prisma.evaluationJob.updateMany({ where: { id, status: { in: activeStatuses } },
        data: { status: 'FAILED', stage: 'failed', attemptToken: null, message: 'The queue stopped before saving the evaluation. Try again.' } });
      if (changed.count) {
        void notifyGenerationChanged(id, submission.assessmentId);
        void notifySubmissionChanged(submission.assessmentId);
      }
    }
  }
}
