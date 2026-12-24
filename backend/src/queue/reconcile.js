import { prisma } from '../db/prisma.js';
import { notifyGenerationChanged } from '../realtime/generationEvents.js';
import { activeStatuses, enqueueGeneration } from './generationQueue.js';

// Restore missing queue jobs from active database records and resolve inconsistent states.
export async function reconcileGenerations(queue) {
  const jobs = await prisma.generationJob.findMany({
    where: { queueName: queue.name, status: { in: activeStatuses } }, select: { id: true, assessmentId: true }
  });
  for (const { id, assessmentId } of jobs) {
    const queued = await queue.getJob(id);
    if (!queued) {
      await enqueueGeneration(queue, id);
      continue;
    }
    const state = await queued.getState();
    if (state === 'failed' || state === 'completed') {
      const changed = await prisma.generationJob.updateMany({
        where: { id, status: { in: activeStatuses } },
        data: { status: 'FAILED', stage: 'failed', attemptToken: null, message: 'The queue stopped before saving the paper. Please try again.' }
      });
      if (changed.count) void notifyGenerationChanged(id, assessmentId);
    }
  }
}
