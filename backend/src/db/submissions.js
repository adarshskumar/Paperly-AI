import { Prisma } from '@prisma/client';
import { prisma } from './prisma.js';
import { PaperError } from './papers.js';
import { normalizeAnswers, validateReview } from '../services/evaluation.js';

const conflict = () => new PaperError(409, 'This submission changed or is finalized. Reopen it before continuing.');
const latest = { jobs: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1,
  select: { id: true, submissionId: true, expectedRevision: true, status: true, stage: true, attempts: true, message: true } } };
const fail = error => { throw new PaperError(400, error.message); };
function nameValue(name) {
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 120) {
    throw new PaperError(400, 'Enter a student name of at most 120 characters.');
  }
  return name.trim();
}
async function findSubmission(tx, id) {
  const sub = await tx.studentSubmission.findUnique({ where: { id }, include: latest });
  if (!sub) throw new PaperError(404, 'Submission not found.');
  return sub;
}

export async function listSubmissions(assessmentId) {
  const rows = await prisma.studentSubmission.findMany({ where: { assessmentId },
    select: { id: true, studentName: true, status: true, revision: true, createdAt: true, finalizedAt: true,
      publicationId: true, review: true, suggestion: true, snapshot: true, ...latest },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
  return rows.map(({ review, suggestion, snapshot, jobs, ...row }) => ({
    ...row, earnedMarks: (review || suggestion)?.earnedMarks ?? null, maxMarks: snapshot.source.marks,
    job: jobs[0] ? publicEvaluationJob(jobs[0]) : null
  }));
}
export function getSubmission(id) { return findSubmission(prisma, id); }

export function paperSnapshot(paper) {
  return { paperId: paper.id, revision: paper.revision, source: paper.source, questions: paper.questions.map(q => ({
    id: q.id, position: q.position, question: q.question, type: q.type, marks: q.marks,
    answer: q.answer, options: q.options, rubricCriteria: q.rubricCriteria
  })) };
}

export async function createSubmission(assessmentId, paperId, revision, name, answers) {
  const studentName = nameValue(name);
  return prisma.$transaction(async tx => {
    const paper = await tx.questionPaper.findUnique({ where: { assessmentId },
      include: { questions: { orderBy: { position: 'asc' } } } });
    if (!paper) throw new PaperError(404, 'Save a question paper first.');
    if (paper.id !== paperId || paper.revision !== revision) throw conflict();
    if (paper.questions.some(q => q.type !== 'MCQ') && !paper.rubricApprovedAt) {
      throw new PaperError(400, 'Approve the paper’s written-question rubrics first.');
    }
    const snapshot = paperSnapshot(paper);
    let normalized;
    try { normalized = normalizeAnswers(answers, snapshot.questions); } catch (error) { fail(error); }
    return tx.studentSubmission.create({ data: { assessmentId, studentName, snapshot, answers: normalized }, include: latest });
  }, { isolationLevel: 'RepeatableRead' });
}

export async function updateSubmission(id, revision, name, answers) {
  const studentName = nameValue(name);
  return prisma.$transaction(async tx => {
    const sub = await findSubmission(tx, id);
    let normalized;
    try { normalized = normalizeAnswers(answers, sub.snapshot.questions); } catch (error) { fail(error); }
    const changed = await tx.studentSubmission.updateMany({
      where: { id, revision, status: { not: 'FINALIZED' } },
      data: { studentName, answers: normalized, suggestion: Prisma.DbNull, review: Prisma.DbNull,
        status: 'DRAFT', revision: { increment: 1 } }
    });
    if (!changed.count) throw conflict();
    return findSubmission(tx, id);
  });
}

export async function saveReview(id, revision, review, finalize) {
  return prisma.$transaction(async tx => {
    const sub = await findSubmission(tx, id);
    if (sub.status !== 'REVIEW' || !sub.suggestion || sub.revision !== revision) throw conflict();
    let normalized;
    try { normalized = validateReview(review, sub.snapshot, sub.answers); } catch (error) { fail(error); }
    const changed = await tx.studentSubmission.updateMany({
      where: { id, revision, status: 'REVIEW' },
      data: { review: normalized, status: finalize ? 'FINALIZED' : 'REVIEW',
        finalizedAt: finalize ? new Date() : null, revision: { increment: 1 } }
    });
    if (!changed.count) throw conflict();
    return findSubmission(tx, id);
  });
}

export async function requestEvaluation(id, revision) {
  try {
    return await prisma.$transaction(async tx => {
      const locked = await tx.studentSubmission.updateMany({
        where: { id, revision, status: { not: 'FINALIZED' } }, data: { revision: { increment: 0 } }
      });
      if (!locked.count) {
        await findSubmission(tx, id);
        throw conflict();
      }
      return tx.evaluationJob.create({ data: { submissionId: id, expectedRevision: revision } });
    });
  } catch (error) {
    if (error.code !== 'P2002') throw error;
    const active = await prisma.evaluationJob.findFirst({ where: {
      submissionId: id, status: { in: ['QUEUED', 'RUNNING', 'RETRYING'] }
    } });
    if (!active || active.expectedRevision !== revision) throw conflict();
    return active;
  }
}

export function publicEvaluationJob(job) {
  if (!job) return null;
  const { id, submissionId, expectedRevision, status, stage, attempts, message } = job;
  return { id, submissionId, expectedRevision, status, stage, attempts, message };
}
