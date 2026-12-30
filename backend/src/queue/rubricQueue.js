import { Queue } from 'bullmq';
import { redisConnection, activeStatuses, enqueueGeneration } from './generationQueue.js';
import { prisma } from '../db/prisma.js';
import { notifyGenerationChanged } from '../realtime/generationEvents.js';

export const rubricQueueName = process.env.RUBRIC_QUEUE_NAME || 'paperly-rubrics';
let producer;
export function rubricProducer() {
  if (!producer) {
    const connection = redisConnection();
    connection.on('error', () => {});
    const queue = new Queue(rubricQueueName, { connection });
    queue.on('error', error => console.error('Rubric queue:', error.message));
    producer = { queue, async close() { await queue.close(); await connection.quit().catch(() => connection.disconnect()); } };
  }
  return producer;
}
export const enqueueRubrics = enqueueGeneration;
export async function closeRubricProducer() { if (producer) await producer.close(); }

export async function reconcileRubrics(queue) {
  const jobs = await prisma.rubricJob.findMany({
    where: { status: { in: activeStatuses } }, select: { id: true, assessmentId: true }
  });
  for (const { id, assessmentId } of jobs) {
    const queued = await queue.getJob(id);
    if (!queued) {
      await enqueueRubrics(queue, id);
    } else if (['failed', 'completed'].includes(await queued.getState())) {
      const changed = await prisma.rubricJob.updateMany({
        where: { id, status: { in: activeStatuses } },
        data: { status: 'FAILED', stage: 'failed', attemptToken: null, message: 'The queue stopped before saving rubrics. Try again.' }
      });
      if (changed.count) void notifyGenerationChanged(id, assessmentId);
    }
  }
}
