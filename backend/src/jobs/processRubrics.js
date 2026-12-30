import { randomUUID } from 'node:crypto';
import { UnrecoverableError } from 'bullmq';
import { prisma } from '../db/prisma.js';
import { PaperError } from '../db/papers.js';
import { generateRubrics, validateRubrics } from '../services/rubrics.js';
import { GenerationError } from '../services/gemini.js';
import { activeStatuses } from '../queue/generationQueue.js';
import { notifyGenerationChanged } from '../realtime/generationEvents.js';

export async function processRubrics(id, generate = generateRubrics) {
  const token = randomUUID();
  const claimed = await prisma.rubricJob.updateMany({
    where: { id, status: { in: activeStatuses }, attempts: { lt: 3 } },
    data: { status: 'RUNNING', stage: 'generating', attemptToken: token, attempts: { increment: 1 }, message: null }
  });
  if (!claimed.count) {
    const failed = await prisma.rubricJob.updateMany({
      where: { id, status: { in: activeStatuses }, attempts: { gte: 3 } },
      data: { status: 'FAILED', stage: 'failed', attemptToken: null, message: 'Rubric generation exceeded the attempt limit.' }
    });
    if (failed.count) {
      const job = await prisma.rubricJob.findUnique({ where: { id } });
      if (job) void notifyGenerationChanged(id, job.assessmentId);
    }
    return;
  }
  const job = await prisma.rubricJob.findUniqueOrThrow({ where: { id } });
  const owned = { id, status: 'RUNNING', attemptToken: token };
  void notifyGenerationChanged(id, job.assessmentId);
  try {
    const result = await generate(job.source);
    try { validateRubrics(result, job.source.questions); }
    catch (error) { throw new GenerationError(502, 'Generated rubrics failed validation: ' + error.message, true); }
    await prisma.$transaction(async tx => {
      const paper = await tx.questionPaper.findUnique({ where: { id: job.paperId } });
      if (!paper || paper.revision !== job.expectedRevision) {
        throw new PaperError(409, 'The paper changed during generation. Generate rubrics again.');
      }
      await tx.rubricJob.updateMany({
        where: owned, data: { status: 'COMPLETED', stage: 'completed', result, attemptToken: null }
      });
    });
    void notifyGenerationChanged(id, job.assessmentId);
  } catch (error) {
    const permanent = error instanceof PaperError || (error instanceof GenerationError && !error.retryable);
    const retry = !permanent && job.attempts < 3;
    const message = error instanceof PaperError || error instanceof GenerationError ? error.message : 'Rubric generation failed.';
    const changed = await prisma.rubricJob.updateMany({
      where: owned, data: {
        status: retry ? 'RETRYING' : 'FAILED', stage: retry ? 'waiting' : 'failed', attemptToken: null, message
      }
    });
    if (changed.count) void notifyGenerationChanged(id, job.assessmentId);
    if (!retry) throw new UnrecoverableError(message);
    throw new Error(message);
  }
}
