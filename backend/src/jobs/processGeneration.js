import { randomUUID } from 'node:crypto';
import { UnrecoverableError } from 'bullmq';
import { prisma } from '../db/prisma.js';
import { PaperError, savePaperInTransaction } from '../db/papers.js';
import { generateQuestions, GenerationError } from '../services/gemini.js';
import { validateQuestions } from '../services/questionValidation.js';
import { activeStatuses } from '../queue/generationQueue.js';

// Generate, validate and save a paper for a queued job, recording retries or failure.
export async function processGeneration(id, generate = generateQuestions) {
  const token = randomUUID();
  const claimed = await prisma.generationJob.updateMany({
    where: { id, status: { in: activeStatuses }, attempts: { lt: 3 } },
    data: { status: 'RUNNING', stage: 'generating', attemptToken: token, attempts: { increment: 1 }, message: null }
  });
  if (!claimed.count) {
    await prisma.generationJob.updateMany({
      where: { id, status: { in: activeStatuses }, attempts: { gte: 3 } },
      data: { status: 'FAILED', stage: 'failed', attemptToken: null, message: 'Generation exceeded the attempt limit.' }
    });
    return;
  }
  const job = await prisma.generationJob.findUniqueOrThrow({ where: { id } });
  const owned = { id, status: 'RUNNING', attemptToken: token };
  try {
    const result = await generate(job.source);
    const validating = await prisma.generationJob.updateMany({ where: owned, data: { stage: 'validating' } });
    if (!validating.count) return;
    const questions = validateQuestions({ questions: result.questions }, job.source.marks);
    await prisma.generationJob.updateMany({ where: owned, data: { stage: 'saving' } });

    await prisma.$transaction(async tx => {
      // Fence off a worker whose queue lock was lost and whose job was claimed again.
      const locked = await tx.generationJob.updateMany({
        where: owned, data: { status: 'COMPLETED', stage: 'completed', attemptToken: null }
      });
      if (!locked.count) return;
      const draft = { id: job.assessmentId, updatedAt: job.draftUpdatedAt, ...job.source };
      const paper = await savePaperInTransaction(tx, draft, questions, result.model, job.expectedPaperId, job.expectedRevision);
      await tx.generationJob.update({ where: { id }, data: { resultPaperId: paper.id } });
    });
  } catch (error) {
    const permanent = error instanceof PaperError || (error instanceof GenerationError && !error.retryable);
    const retry = !permanent && job.attempts < 3;
    const message = error instanceof PaperError || error instanceof GenerationError
      ? error.message : 'Generation could not be completed.';
    await prisma.generationJob.updateMany({
      where: owned,
      data: { status: retry ? 'RETRYING' : 'FAILED', stage: retry ? 'waiting' : 'failed', attemptToken: null, message }
    });
    if (!retry) throw new UnrecoverableError(message);
    throw new Error(message);
  }
}
