import test from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/db/prisma.js';
import { savePaper, updatePaper } from '../src/db/papers.js';
import { requestRubrics, saveRubrics } from '../src/db/rubrics.js';
import { validateRubrics } from '../src/services/rubrics.js';
import { processRubrics } from '../src/jobs/processRubrics.js';
import { exportQuestions, renderPaperPdf } from '../src/services/paperPdf.js';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import app from '../src/app.js';
import { closeGenerationPublisher } from '../src/realtime/generationEvents.js';

const written = (question, marks) => ({
  question, marks, type: 'SHORT_ANSWER', difficulty: 'EASY', answer: 'Model answer', options: []
});
const mcq = { question: 'Pick one?', marks: 1, type: 'MCQ', difficulty: 'EASY',
  answer: 'A', options: ['A', 'B', 'C', 'D'] };
const criterion = (maxMarks = 2) => ({ description: 'Explains the concept', maxMarks, partialCredit: 'Award one for a relevant idea.' });
const payload = q => {
  const { id, question, marks, type, difficulty, answer, options } = q;
  return { id, question, marks, type, difficulty, answer, options };
};

test('rubric validation requires eligible questions and exact approval totals', () => {
  const questions = [{ ...written('Explain?', 2), id: 'a' }, { ...mcq, id: 'b' }];
  assert.deepEqual(validateRubrics([{ questionId: 'a', criteria: [criterion()] }], questions)[0].criteria, [criterion()]);
  assert.throws(() => validateRubrics([{ questionId: 'b', criteria: [criterion(1)] }], questions));
  assert.throws(() => validateRubrics([{ questionId: 'a', criteria: [criterion(1)] }], questions));
  assert.throws(() => validateRubrics([{ questionId: 'a', criteria: [{ ...criterion(), maxMarks: 1.5 }] }], questions));
  assert.deepEqual(validateRubrics([{ questionId: 'a', criteria: [] }], questions, false)[0].criteria, []);
});

test('only approved teacher PDFs contain rubric guidance', async () => {
  const paper = {
    source: { subject: 'Science', grade: '5', topic: 'Plants', marks: 2 },
    rubricApprovedAt: new Date(),
    questions: [{ ...written('Explain roots?', 2), rubricCriteria: [criterion()] }]
  };
  async function text(version) {
    const buffer = await renderPaperPdf(paper, version);
    const loading = getDocument({ data: new Uint8Array(buffer) });
    const pdf = await loading.promise;
    try {
      const page = await pdf.getPage(1);
      return (await page.getTextContent()).items.map(i => i.str).join(' ');
    } finally { await loading.destroy(); }
  }
  assert.match(await text('teacher'), /Award one for a relevant idea/);
  assert.doesNotMatch(await text('student'), /Explains the concept|Partial credit/);
  paper.rubricApprovedAt = null;
  assert.doesNotMatch(await text('teacher'), /Award one for a relevant idea/);
});

test('generation, approval, edits and revision conflicts preserve rubric integrity', async () => {
  let draft;
  try {
    draft = await prisma.assessmentDraft.create({ data: { subject: 'Science', grade: '5', topic: 'Plants', marks: 5 } });
    let paper = await savePaper(draft, [written('Explain roots?', 2), mcq, written('Explain leaves?', 2)], 'fixture');
    const [first, , last] = paper.questions;
    const candidates = [first, last].map(q => ({ questionId: q.id, criteria: [criterion()] }));
    const job = await requestRubrics(draft.id, paper.id, 1);
    assert.equal((await requestRubrics(draft.id, paper.id, 1)).id, job.id);
    await processRubrics(job.id, async () => candidates);
    const completed = await prisma.rubricJob.findUniqueOrThrow({ where: { id: job.id } });
    assert.equal(completed.status, 'COMPLETED');
    assert.deepEqual(completed.result, candidates);
    assert.equal((await prisma.questionPaper.findUniqueOrThrow({ where: { id: paper.id } })).rubricApprovedAt, null);

    paper = await saveRubrics(draft.id, paper.id, 1, [candidates[0]], false);
    assert.equal(paper.revision, 2);
    await assert.rejects(saveRubrics(draft.id, paper.id, 2, [candidates[0]], true), e => e.status === 400);
    paper = await saveRubrics(draft.id, paper.id, 2, candidates, true);
    assert.ok(paper.rubricApprovedAt);
    await assert.rejects(saveRubrics(draft.id, paper.id, 2, candidates, true), e => e.status === 409);
    assert.equal(exportQuestions(paper.questions, 'student', true)[0].rubricCriteria, undefined);
    assert.equal(exportQuestions(paper.questions, 'teacher', false)[0].rubricCriteria, undefined);
    assert.deepEqual(exportQuestions(paper.questions, 'teacher', true)[0].rubricCriteria, [criterion()]);

    paper = await updatePaper(draft.id, paper.id, paper.revision, [...paper.questions].reverse().map(payload));
    assert.ok(paper.rubricApprovedAt);
    assert.deepEqual(paper.questions.find(q => q.id === first.id).rubricCriteria, [criterion()]);
    const staleJob = await requestRubrics(draft.id, paper.id, paper.revision);
    const edited = paper.questions.map(payload).map(q => q.id === first.id ? { ...q, answer: 'Changed answer' } : q);
    paper = await updatePaper(draft.id, paper.id, paper.revision, edited);
    assert.equal(paper.rubricApprovedAt, null);
    assert.equal(paper.questions.find(q => q.id === first.id).rubricCriteria, null);
    assert.deepEqual(paper.questions.find(q => q.id === last.id).rubricCriteria, [criterion()]);
    await assert.rejects(processRubrics(staleJob.id, async () => candidates));
    assert.equal((await prisma.rubricJob.findUniqueOrThrow({ where: { id: staleJob.id } })).status, 'FAILED');

    const badJob = await requestRubrics(draft.id, paper.id, paper.revision);
    await assert.rejects(processRubrics(badJob.id, async () => []));
    assert.equal((await prisma.rubricJob.findUniqueOrThrow({ where: { id: badJob.id } })).status, 'RETRYING');
    assert.deepEqual((await prisma.question.findUniqueOrThrow({ where: { id: last.id } })).rubricCriteria, [criterion()]);
    await assert.rejects(updatePaper(draft.id, paper.id, paper.revision, [edited[0], edited[0]]), e => e.status === 400);
  } finally {
    if (draft) await prisma.assessmentDraft.delete({ where: { id: draft.id } });
    await closeGenerationPublisher();
    await prisma.$disconnect();
  }
});

test('rubric API validates requests and returns saved revisions', async () => {
  let draft;
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    draft = await prisma.assessmentDraft.create({ data: { subject: 'Science', grade: '5', topic: 'Plants', marks: 2 } });
    const paper = await savePaper(draft, [written('Explain roots?', 2)], 'fixture');
    const path = '/api/assessments/' + draft.id;
    const save = body => fetch(base + path + '/rubrics', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    const body = { paperId: paper.id, revision: 1, approve: true,
      rubrics: [{ questionId: paper.questions[0].id, criteria: [criterion()] }] };
    assert.equal((await save({ ...body, approve: 'yes' })).status, 400);
    assert.equal((await save({ ...body, rubrics: [] })).status, 400);
    const response = await save(body);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).paper.revision, 2);
    assert.equal((await save(body)).status, 409);
    assert.equal((await fetch(base + path + '/rubric-jobs/latest')).status, 200);
    assert.equal((await fetch(base + '/api/rubric-jobs/not-a-uuid')).status, 400);
  } finally {
    if (draft) await prisma.assessmentDraft.delete({ where: { id: draft.id } });
    await new Promise(resolve => server.close(resolve));
    await prisma.$disconnect();
  }
});
