import { prisma } from './prisma.js';
import { GenerationError } from '../services/gemini.js';

// 	Saves papers and questions
export async function savePaper(draft, questions, model, replacePaperId) {
  return prisma.$transaction(async tx => {
    // Lock the draft while checking that its details still match the request.
    const locked = await tx.assessmentDraft.updateMany({
      where: { id: draft.id, updatedAt: draft.updatedAt },
      data: { updatedAt: draft.updatedAt }
    });
    if (!locked.count) throw new GenerationError(409, 'The assessment changed. Reopen it and generate again.');

    const existing = await tx.questionPaper.findUnique({ where: { assessmentId: draft.id } });
    if (existing && existing.id !== replacePaperId) {
      throw new GenerationError(409, 'A paper already exists. Reopen the assessment before replacing it.');
    }
    if (replacePaperId && existing?.id !== replacePaperId) {
      throw new GenerationError(409, 'The paper changed. Reopen the assessment.');
    }
    if (existing) await tx.questionPaper.delete({ where: { id: existing.id } });

    return tx.questionPaper.create({
      data: {
        assessmentId: draft.id,
        source: { subject: draft.subject, grade: draft.grade, topic: draft.topic, marks: draft.marks },
        model,
        questions: { create: questions.map((question, index) => ({ ...question, position: index + 1 })) }
      },
      include: { questions: { orderBy: { position: 'asc' } } }
    });
  });
}
