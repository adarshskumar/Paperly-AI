import { prisma } from './prisma.js';

export class PaperError extends Error {
  // Attach the HTTP status used when reporting a paper error.
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const withQuestions = { questions: { orderBy: { position: 'asc' } } };
// Create a conflict error when a paper revision is out of date.
const conflict = () => new PaperError(409, 'This paper changed. Reopen the assessment to load the latest version.');

// Read the paper and its questions from one consistent database snapshot.
export async function getPaperForExport(assessmentId, paperId, revision) {
  return prisma.$transaction(async tx => {
    const paper = await tx.questionPaper.findFirst({
      where: { assessmentId },
      include: withQuestions
    });
    if (!paper) throw new PaperError(404, 'Paper not found for this assessment.');
    if (paper.id !== paperId || paper.revision !== revision) throw conflict();
    return paper;
  }, { isolationLevel: 'RepeatableRead' });
}

// Save a generated paper within a database transaction.
export async function savePaper(draft, questions, model, replacePaperId, replaceRevision) {
  return prisma.$transaction(tx => savePaperInTransaction(tx, draft, questions, model, replacePaperId, replaceRevision));
}

// Replace a paper only if the draft and paper revisions still match.
export async function savePaperInTransaction(tx, draft, questions, model, replacePaperId, replaceRevision) {
    const locked = await tx.assessmentDraft.updateMany({
      where: { id: draft.id, updatedAt: draft.updatedAt },
      data: { updatedAt: draft.updatedAt }
    });
    if (!locked.count) throw conflict();

    const existing = await tx.questionPaper.findUnique({ where: { assessmentId: draft.id } });
    if (existing) {
      if (existing.id !== replacePaperId || existing.revision !== replaceRevision) throw conflict();
      // The conditional delete also detects an edit committed after the read.
      const deleted = await tx.questionPaper.deleteMany({
        where: { id: existing.id, revision: replaceRevision }
      });
      if (!deleted.count) throw conflict();
    } else if (replacePaperId) {
      throw conflict();
    }

    return tx.questionPaper.create({
      data: {
        assessmentId: draft.id,
        source: { subject: draft.subject, grade: draft.grade, topic: draft.topic, marks: draft.marks },
        model,
        questions: { create: questions.map((question, index) => ({ ...question, position: index + 1 })) }
      },
      include: withQuestions
    });
}

// Save edited questions atomically and increment the paper revision.
export async function updatePaper(assessmentId, paperId, revision, questions) {
  return prisma.$transaction(async tx => {
    const draft = await tx.assessmentDraft.findUnique({ where: { id: assessmentId } });
    if (!draft) throw new PaperError(404, 'Assessment not found.');
    const paper = await tx.questionPaper.findFirst({ where: { id: paperId, assessmentId } });
    if (!paper) throw new PaperError(404, 'Paper not found for this assessment.');

    const updated = await tx.questionPaper.updateMany({
      where: { id: paperId, assessmentId, revision },
      data: { revision: { increment: 1 } }
    });
    if (!updated.count) throw conflict();

    await tx.question.deleteMany({ where: { paperId } });
    await tx.question.createMany({
      data: questions.map((question, index) => ({ ...question, paperId, position: index + 1 }))
    });
    return tx.questionPaper.findUnique({ where: { id: paperId }, include: withQuestions });
  });
}
