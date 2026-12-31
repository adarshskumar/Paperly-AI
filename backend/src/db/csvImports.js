import { createHash, randomUUID } from 'node:crypto';
import { prisma } from './prisma.js';
import { getPaperForExport, PaperError } from './papers.js';
import { paperSnapshot } from './submissions.js';
import { csvTemplate, validateCsv } from '../services/csvImport.js';

function ready(paper) {
  if (paper.questions.some(q => q.type !== 'MCQ') && !paper.rubricApprovedAt) {
    throw new PaperError(400, 'Approve written-question rubrics before importing.');
  }
}
function validate(text, paper) {
  try { return validateCsv(text, paper.questions); }
  catch (error) { throw new PaperError(400, error.message); }
}
export async function previewImport(assessmentId, paperId, revision, csv) {
  const paper = await getPaperForExport(assessmentId, paperId, revision);
  ready(paper);
  const preview = validate(csv, paper);
  return { ...preview, importId: randomUUID(), template: csvTemplate(paper.questions) };
}
export async function importCsv(assessmentId, paperId, revision, importId, csv) {
  if (typeof csv !== 'string' || Buffer.byteLength(csv, 'utf8') > 512 * 1024) {
    throw new PaperError(400, 'CSV must be UTF-8 text of at most 512 KB.');
  }
  const fingerprint = createHash('sha256').update(JSON.stringify([assessmentId, paperId, revision, csv])).digest('hex');
  function existingResult(existing) {
    if (existing.assessmentId !== assessmentId || existing.fingerprint !== fingerprint) {
      throw new PaperError(409, 'This import reference was already used for different data. Preview again.');
    }
    return { importId: existing.id, count: existing.rowCount };
  }
  return prisma.$transaction(async tx => {
    let existing = await tx.csvImport.findUnique({ where: { id: importId } });
    if (existing) return existingResult(existing);
    const locked = await tx.questionPaper.updateMany({
      where: { id: paperId, assessmentId, revision }, data: { revision: { increment: 0 } }
    });
    // A concurrent retry may have committed while this transaction waited for the paper.
    existing = await tx.csvImport.findUnique({ where: { id: importId } });
    if (existing) return existingResult(existing);
    if (!locked.count) throw new PaperError(409, 'The paper changed. Preview the CSV again.');
    const paper = await tx.questionPaper.findUniqueOrThrow({ where: { id: paperId },
      include: { questions: { orderBy: { position: 'asc' } } } });
    ready(paper);
    const preview = validate(csv, paper);
    if (!preview.valid) throw new PaperError(400, 'Fix all CSV errors before importing.');
    const snapshot = paperSnapshot(paper);
    await tx.csvImport.create({ data: { id: importId, assessmentId, paperId, revision, fingerprint, rowCount: preview.rows.length } });
    await tx.studentSubmission.createMany({ data: preview.rows.map(row => ({
      assessmentId, csvImportId: importId, studentName: row.studentName, answers: row.answers, snapshot
    })) });
    return { importId, count: preview.rows.length };
  }, { timeout: 30000 });
}
