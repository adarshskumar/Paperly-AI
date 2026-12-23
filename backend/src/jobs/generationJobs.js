import { prisma } from '../db/prisma.js';
import { activeStatuses, queueName } from '../queue/generationQueue.js';
import { PaperError } from '../db/papers.js';

// This manages generation job records in PostgreSQL. Redis manages the queue. PostgreSQL keeps the application's durable record of the generation request.

// Return only the job fields needed by the frontend.
export function publicJob(job) { // Returns the fields the frontend needs
  if (!job) return null;
  const { id, assessmentId, status, stage, attempts, resultPaperId, message, createdAt, updatedAt } = job;
  return { id, assessmentId, status, stage, attempts, resultPaperId, message, createdAt, updatedAt };
}

// Find a generation record by its ID.
export function getJob(id) { // Finds a job by ID
  return prisma.generationJob.findUnique({ where: { id } });
}

// Find the most recent generation record for an assessment.
export function latestJob(assessmentId) { // Finds the latest job for an assessment
  return prisma.generationJob.findFirst({ where: { assessmentId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
}

// Create or reuse an active generation record for the current draft version.
export async function requestGeneration(draft, replacePaperId, replaceRevision) {
  if (draft.paper && (draft.paper.id !== replacePaperId || draft.paper.revision !== replaceRevision)) {
    throw new PaperError(409, 'The paper changed. Reopen the assessment before replacing it.');
  }
  if (!draft.paper && replacePaperId) throw new PaperError(409, 'The paper changed. Reopen the assessment.');
  const source = { subject: draft.subject, grade: draft.grade, topic: draft.topic, marks: draft.marks };
  try {
    return await prisma.generationJob.create({
      data: {
        assessmentId: draft.id, queueName, source, draftUpdatedAt: draft.updatedAt,
        expectedPaperId: replacePaperId || null, expectedRevision: replaceRevision ?? null
      }
    });
  } catch (error) {
    if (error.code !== 'P2002') throw error;
    const active = await prisma.generationJob.findFirst({
      where: { assessmentId: draft.id, status: { in: activeStatuses } }
    });
    if (!active) throw error;
    if (active.expectedPaperId !== (replacePaperId || null) || active.expectedRevision !== (replaceRevision ?? null) ||
        active.draftUpdatedAt.getTime() !== draft.updatedAt.getTime()) {
      throw new PaperError(409, 'Generation is already active for an earlier version.');
    }
    return active;
  }
}
