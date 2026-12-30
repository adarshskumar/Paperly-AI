import { Prisma } from '@prisma/client';
import { prisma } from './prisma.js';
import { PaperError } from './papers.js';
import { eligibleQuestions, validateRubrics } from '../services/rubrics.js';

const conflict = () => new PaperError(409, 'The paper changed. Reopen the assessment before reviewing rubrics.');
const include = { questions: { orderBy: { position: 'asc' } } };

// Lock the paper revision before reading or writing its rubric set.
async function lockPaper(tx, assessmentId, paperId, revision, increment = 0) {
  const found = await tx.questionPaper.findUnique({ where: { assessmentId } });
  if (!found) throw new PaperError(404, 'Paper not found for this assessment.');
  const locked = await tx.questionPaper.updateMany({
    where: { id: paperId, assessmentId, revision }, data: { revision: { increment } }
  });
  if (!locked.count) throw conflict();
  return tx.questionPaper.findUniqueOrThrow({ where: { id: paperId }, include });
}

export async function requestRubrics(assessmentId, paperId, revision) {
  try {
    return await prisma.$transaction(async tx => {
      const paper = await lockPaper(tx, assessmentId, paperId, revision);
      const questions = eligibleQuestions(paper.questions).map(({ id, question, answer, marks, type }) =>
        ({ id, question, answer, marks, type }));
      if (!questions.length) throw new PaperError(400, 'This paper has no written questions.');
      return tx.rubricJob.create({ data: {
        assessmentId, paperId, expectedRevision: revision, source: { context: paper.source, questions }
      } });
    });
  } catch (error) {
    if (error.code !== 'P2002') throw error;
    const active = await prisma.rubricJob.findFirst({
      where: { paperId, status: { in: ['QUEUED', 'RUNNING', 'RETRYING'] } }
    });
    if (!active || active.expectedRevision !== revision) throw conflict();
    return active;
  }
}

export async function saveRubrics(assessmentId, paperId, revision, rubrics, approve) {
  return prisma.$transaction(async tx => {
    const paper = await lockPaper(tx, assessmentId, paperId, revision, 1);
    let validated;
    try { validated = validateRubrics(rubrics, paper.questions, approve); }
    catch (error) { throw new PaperError(400, error.message); }
    const byId = new Map(validated.map(r => [r.questionId, r.criteria]));
    for (const question of eligibleQuestions(paper.questions)) {
      await tx.question.update({ where: { id: question.id }, data: {
        rubricCriteria: byId.has(question.id) ? byId.get(question.id) : Prisma.DbNull
      } });
    }
    await tx.questionPaper.update({ where: { id: paperId }, data: { rubricApprovedAt: approve ? new Date() : null } });
    return tx.questionPaper.findUniqueOrThrow({ where: { id: paperId }, include });
  });
}

export function publicRubricJob(job) {
  if (!job) return null;
  const { id, assessmentId, paperId, expectedRevision, status, stage, attempts, message, result } = job;
  return { id, assessmentId, paperId, expectedRevision, status, stage, attempts, message, result };
}
