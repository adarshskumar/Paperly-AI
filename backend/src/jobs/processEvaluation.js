import { randomUUID } from 'node:crypto';
import { UnrecoverableError } from 'bullmq';
import { prisma } from '../db/prisma.js';
import { PaperError } from '../db/papers.js';
import { evaluateSubmission, validateReview } from '../services/evaluation.js';
import { GenerationError } from '../services/gemini.js';
import { activeStatuses } from '../queue/generationQueue.js';
import { notifyGenerationChanged, notifySubmissionChanged } from '../realtime/generationEvents.js';

export async function processEvaluation(id, evaluate = evaluateSubmission) {
  const token = randomUUID();
  const claim = await prisma.evaluationJob.updateMany({
    where: { id, status: { in: activeStatuses }, attempts: { lt: 3 } },
    data: { status: 'RUNNING', stage: 'evaluating', attemptToken: token, attempts: { increment: 1 }, message: null }
  });
  if (!claim.count) {
    const failed = await prisma.evaluationJob.updateMany({
      where: { id, status: { in: activeStatuses }, attempts: { gte: 3 } },
      data: { status: 'FAILED', stage: 'failed', attemptToken: null, message: 'Evaluation exceeded the attempt limit.' }
    });
    if (failed.count) {
      const job = await prisma.evaluationJob.findUnique({ where: { id }, include: { submission: true } });
      if (job) {
        void notifyGenerationChanged(id, job.submission.assessmentId);
        void notifySubmissionChanged(job.submission.assessmentId);
      }
    }
    return;
  }
  const job = await prisma.evaluationJob.findUniqueOrThrow({ where: { id }, include: { submission: true } });
  const sub = job.submission;
  const owned = { id, status: 'RUNNING', attemptToken: token };
  void notifyGenerationChanged(id, sub.assessmentId);
  void notifySubmissionChanged(sub.assessmentId);
  try {
    if (sub.revision !== job.expectedRevision || sub.status === 'FINALIZED') {
      throw new PaperError(409, 'The submission changed. Evaluate the latest version.');
    }
    const result = await evaluate(sub.snapshot, sub.answers);
    // Revalidate even injected or cached evaluator output before saving.
    const clean = validateReview({
      questions: result.questions.map(({ questionId, criteria, feedback }) => ({ questionId, criteria, feedback })),
      feedback: result.feedback
    }, sub.snapshot, sub.answers);
    await prisma.$transaction(async tx => {
      const locked = await tx.evaluationJob.updateMany({
        where: owned, data: { status: 'COMPLETED', stage: 'completed', attemptToken: null }
      });
      if (!locked.count) return;
      const saved = await tx.studentSubmission.updateMany({
        where: { id: sub.id, revision: job.expectedRevision, status: { not: 'FINALIZED' } },
        data: { suggestion: clean, review: clean, status: 'REVIEW', revision: { increment: 1 } }
      });
      if (!saved.count) throw new PaperError(409, 'The submission changed. Evaluate the latest version.');
    });
    void notifyGenerationChanged(id, sub.assessmentId);
    void notifySubmissionChanged(sub.assessmentId);
  } catch (error) {
    const permanent = error instanceof PaperError || (error instanceof GenerationError && !error.retryable);
    const retry = !permanent && job.attempts < 3;
    const message = error instanceof PaperError || error instanceof GenerationError ? error.message : 'Evaluation could not be completed.';
    const changed = await prisma.evaluationJob.updateMany({ where: owned, data: {
      status: retry ? 'RETRYING' : 'FAILED', stage: retry ? 'waiting' : 'failed', attemptToken: null, message
    } });
    if (changed.count) {
      void notifyGenerationChanged(id, sub.assessmentId);
      void notifySubmissionChanged(sub.assessmentId);
    }
    if (!retry) throw new UnrecoverableError(message);
    throw new Error(message);
  }
}
