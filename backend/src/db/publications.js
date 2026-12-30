import { prisma } from './prisma.js';
import { PaperError } from './papers.js';
import { paperSnapshot, requestEvaluation } from './submissions.js';
import { normalizeAnswers } from '../services/evaluation.js';

const conflict = () => new PaperError(409, 'The assessment changed. Reopen it before publishing.');

export function studentPaper(snapshot) {
  return { source: snapshot.source, questions: snapshot.questions.map(({ id, position, question, type, marks, options }) =>
    ({ id, position, question, type, marks, options: type === 'MCQ' ? options : [] })) };
}
export function publicationSummary(pub) {
  if (!pub) return null;
  const { id, assessmentId, closedAt, createdAt, snapshot } = pub;
  return { id, assessmentId, closedAt, createdAt, paperId: snapshot.paperId, revision: snapshot.revision };
}
export async function currentPublication(assessmentId) {
  if (!await prisma.assessmentDraft.findUnique({ where: { id: assessmentId }, select: { id: true } })) {
    throw new PaperError(404, 'Assessment not found.');
  }
  return publicationSummary(await prisma.assessmentPublication.findFirst({
    where: { assessmentId, closedAt: null }
  }));
}

export async function publishAssessment(assessmentId, paperId, revision) {
  return prisma.$transaction(async tx => {
    const locked = await tx.questionPaper.updateMany({
      where: { id: paperId, assessmentId, revision }, data: { revision: { increment: 0 } }
    });
    if (!locked.count) throw conflict();
    const paper = await tx.questionPaper.findUniqueOrThrow({ where: { id: paperId },
      include: { questions: { orderBy: { position: 'asc' } } } });
    if (paper.questions.some(q => q.type !== 'MCQ') && !paper.rubricApprovedAt) {
      throw new PaperError(400, 'Approve written-question rubrics before publishing.');
    }
    const existing = await tx.assessmentPublication.findFirst({ where: { assessmentId, closedAt: null } });
    if (existing?.snapshot.paperId === paperId && existing.snapshot.revision === revision) return publicationSummary(existing);
    if (existing) await tx.assessmentPublication.update({ where: { id: existing.id }, data: { closedAt: new Date() } });
    const pub = await tx.assessmentPublication.create({ data: { assessmentId, snapshot: paperSnapshot(paper) } });
    return publicationSummary(pub);
  });
}

export async function closePublication(assessmentId, id) {
  const changed = await prisma.assessmentPublication.updateMany({
    where: { id, assessmentId, closedAt: null }, data: { closedAt: new Date() }
  });
  if (!changed.count) throw new PaperError(404, 'Open publication not found.');
}

export async function getStudentPaper(id) {
  const pub = await prisma.assessmentPublication.findUnique({ where: { id } });
  if (!pub || pub.closedAt) throw new PaperError(404, 'This assessment is unavailable or closed.');
  return studentPaper(pub.snapshot);
}

export async function submitPublished(id, submissionKey, studentName, answers) {
  if (typeof studentName !== 'string' || !studentName.trim() || studentName.trim().length > 120) {
    throw new PaperError(400, 'Enter a student name of at most 120 characters.');
  }
  return prisma.$transaction(async tx => {
    // Serialize submissions with closing the publication.
    const locked = await tx.assessmentPublication.updateMany({ where: { id, closedAt: null }, data: { closedAt: null } });
    const existing = await tx.studentSubmission.findFirst({ where: { publicationId: id, submissionKey } });
    if (existing) return { received: true };
    if (!locked.count) throw new PaperError(404, 'This assessment is unavailable or closed.');
    const pub = await tx.assessmentPublication.findUniqueOrThrow({ where: { id } });
    let normalized;
    try { normalized = normalizeAnswers(answers, pub.snapshot.questions); }
    catch (error) { throw new PaperError(400, error.message); }
    await tx.studentSubmission.create({ data: { assessmentId: pub.assessmentId, publicationId: id, submissionKey,
      studentName: studentName.trim(), snapshot: pub.snapshot, answers: normalized } });
    return { received: true };
  });
}

export async function requestBulkEvaluations(assessmentId, items) {
  if (!Array.isArray(items) || !items.length || items.length > 100 ||
      items.some(i => typeof i?.id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(i.id) ||
        !Number.isSafeInteger(i.revision) || i.revision < 1) || new Set(items.map(i => i.id)).size !== items.length) {
    throw new PaperError(400, 'Select up to 100 unique submissions with valid revisions.');
  }
  const results = [];
  for (const item of items) {
    const sub = await prisma.studentSubmission.findFirst({ where: { id: item.id, assessmentId } });
    if (!sub || sub.status !== 'DRAFT' || sub.revision !== item.revision) {
      results.push({ id: item.id, error: 'Submission unavailable or changed.' });
      continue;
    }
    try {
      const job = await requestEvaluation(item.id, item.revision);
      results.push({ id: item.id, jobId: job.id });
    } catch (error) {
      if (!(error instanceof PaperError)) throw error;
      results.push({ id: item.id, error: error.message });
    }
  }
  return results;
}
