import test from 'node:test';
import assert from 'node:assert/strict';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { prisma } from '../src/db/prisma.js';
import { savePaper } from '../src/db/papers.js';
import { saveRubrics } from '../src/db/rubrics.js';
import { createSubmission, updateSubmission, requestEvaluation, saveReview, getSubmission } from '../src/db/submissions.js';
import { evaluateSubmission, normalizeAnswers, validateReview } from '../src/services/evaluation.js';
import { processEvaluation } from '../src/jobs/processEvaluation.js';
import { renderFeedbackPdf } from '../src/services/feedbackPdf.js';
import { closeGenerationPublisher } from '../src/realtime/generationEvents.js';

const criteria = [{ description: 'Explains water absorption', maxMarks: 2, partialCredit: 'One mark for water.' }];
const rawReview = (paper, marks = 1) => ({
  feedback: 'Good effort.',
  questions: paper.questions.map(q => q.type === 'MCQ'
    ? { questionId: q.id, feedback: 'Correct.', criteria: [{ index: 0, marks: 1, feedback: 'Correct option.' }] }
    : { questionId: q.id, feedback: 'Develop the explanation.', criteria: [{ index: 0, marks, feedback: 'Some detail.' }] })
});

test('evaluation lifecycle preserves snapshots and requires teacher finalization', async () => {
  let draft;
  try {
    draft = await prisma.assessmentDraft.create({ data: { subject: 'Science', grade: '5', topic: 'Plants', marks: 3 } });
    let paper = await savePaper(draft, [
      { question: 'Pick one?', type: 'MCQ', difficulty: 'EASY', marks: 1, answer: 'A', options: ['A', 'B', 'C', 'D'] },
      { question: 'Explain roots?', type: 'SHORT_ANSWER', difficulty: 'EASY', marks: 2, answer: 'Water absorption', options: [] }
    ], 'fixture');
    const [mcq, written] = paper.questions;
    await assert.rejects(createSubmission(draft.id, paper.id, 1, 'Student', []), e => e.status === 400);
    paper = await saveRubrics(draft.id, paper.id, 1, [{ questionId: written.id, criteria }], true);
    assert.throws(() => normalizeAnswers([{ questionId: mcq.id, answer: 'X' }], paper.questions));
    let sub = await createSubmission(draft.id, paper.id, 2, 'Student One', [
      { questionId: mcq.id, answer: 'A' }, { questionId: written.id, answer: 'Roots absorb water.' }
    ]);
    await assert.rejects(renderFeedbackPdf(sub), e => e.status === 409);
    const job = await requestEvaluation(sub.id, sub.revision);
    assert.equal((await requestEvaluation(sub.id, sub.revision)).id, job.id);
    const review = rawReview(paper);
    assert.throws(() => validateReview(rawReview(paper, 3), sub.snapshot, sub.answers));
    await processEvaluation(job.id, async (snapshot, answers) => validateReview(review, snapshot, answers));
    sub = await getSubmission(sub.id);
    assert.equal(sub.status, 'REVIEW');
    assert.equal(sub.suggestion.earnedMarks, 2);
    assert.equal(sub.revision, 2);
    await assert.rejects(saveReview(sub.id, 1, review, true), e => e.status === 409);
    sub = await saveReview(sub.id, 2, rawReview(paper, 2), false);
    assert.equal(sub.review.earnedMarks, 3);
    sub = await saveReview(sub.id, 3, rawReview(paper, 2), true);
    assert.equal(sub.status, 'FINALIZED');
    await assert.rejects(updateSubmission(sub.id, 4, 'Student One', []), e => e.status === 409);
    await assert.rejects(requestEvaluation(sub.id, 4), e => e.status === 409);
    const loading = getDocument({ data: new Uint8Array(await renderFeedbackPdf(sub)) });
    const pdf = await loading.promise;
    try {
      const text = (await (await pdf.getPage(1)).getTextContent()).items.map(i => i.str).join(' ');
      assert.match(text, /Student One/);
      assert.match(text, /Score: 3 \/ 3/);
      assert.match(text, /Good effort/);
    } finally { await loading.destroy(); }

    const stale = await createSubmission(draft.id, paper.id, 2, 'Student Two', []);
    const staleJob = await requestEvaluation(stale.id, 1);
    await updateSubmission(stale.id, 1, 'Student Two', [{ questionId: written.id, answer: 'Changed' }]);
    await assert.rejects(processEvaluation(staleJob.id, async () => { throw new Error('should not run'); }));
    assert.equal((await getSubmission(stale.id)).status, 'DRAFT');
  } finally {
    if (draft) await prisma.assessmentDraft.delete({ where: { id: draft.id } });
    await closeGenerationPublisher();
    await prisma.$disconnect();
  }
});

test('MCQ and blank answers are scored without calling Gemini', async () => {
  const snapshot = { source: { marks: 3 }, questions: [
    { id: 'a', type: 'MCQ', marks: 1, answer: 'A' },
    { id: 'b', type: 'SHORT_ANSWER', marks: 2, rubricCriteria: criteria }
  ] };
  const result = await evaluateSubmission(snapshot, [{ questionId: 'a', answer: 'A' }, { questionId: 'b', answer: '' }]);
  assert.equal(result.earnedMarks, 1);
  assert.equal(result.questions[1].earnedMarks, 0);
});
