import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import app from '../src/app.js';
import { prisma } from '../src/db/prisma.js';
import { savePaper, updatePaper } from '../src/db/papers.js';
import { publishAssessment, currentPublication, getStudentPaper, submitPublished, closePublication,
  requestBulkEvaluations } from '../src/db/publications.js';
import { getSubmission } from '../src/db/submissions.js';

test('published papers are immutable, submissions deduplicate and bulk evaluation selects matching drafts', async () => {
  let draft, other;
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    draft = await prisma.assessmentDraft.create({ data: { subject: 'Math', grade: '5', topic: 'Fractions', marks: 1 } });
    other = await prisma.assessmentDraft.create({ data: { subject: 'Math', grade: '6', topic: 'Decimals', marks: 1 } });
    const q = { question: 'Choose a fraction.', type: 'MCQ', difficulty: 'EASY', marks: 1,
      options: ['1/2', '2', '3', '4'], answer: '1/2' };
    let paper = await savePaper(draft, [q], 'fixture');
    const pub = await publishAssessment(draft.id, paper.id, 1);
    assert.equal((await currentPublication(draft.id)).id, pub.id);
    assert.equal((await publishAssessment(draft.id, paper.id, 1)).id, pub.id);
    const response = await fetch(base + '/api/publications/' + pub.id);
    const data = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.paper.questions[0].answer, undefined);
    assert.equal(data.paper.questions[0].rubricCriteria, undefined);
    assert.ok(data.submissionKey);
    const answer = [{ questionId: paper.questions[0].id, answer: '1/2' }];
    await submitPublished(pub.id, data.submissionKey, 'Alex', answer);
    await submitPublished(pub.id, data.submissionKey, 'Alex', answer);
    const rows = await prisma.studentSubmission.findMany({ where: { publicationId: pub.id } });
    assert.equal(rows.length, 1);
    paper = await updatePaper(draft.id, paper.id, 1, [{ ...q, id: paper.questions[0].id, question: 'Updated question.' }]);
    assert.equal((await getStudentPaper(pub.id)).questions[0].question, q.question);
    assert.equal((await getSubmission(rows[0].id)).snapshot.questions[0].question, q.question);
    const replacement = await publishAssessment(draft.id, paper.id, 2);
    await assert.rejects(getStudentPaper(pub.id), e => e.status === 404);
    assert.equal((await getStudentPaper(replacement.id)).questions[0].question, 'Updated question.');
    const results = await requestBulkEvaluations(draft.id, [
      { id: rows[0].id, revision: 1 }, { id: randomUUID(), revision: 1 }
    ]);
    assert.ok(results[0].jobId);
    assert.ok(results[1].error);
    assert.ok((await requestBulkEvaluations(other.id, [{ id: rows[0].id, revision: 1 }]))[0].error);
    await closePublication(draft.id, replacement.id);
    await assert.rejects(getStudentPaper(replacement.id), e => e.status === 404);
  } finally {
    if (draft) await prisma.assessmentDraft.delete({ where: { id: draft.id } });
    if (other) await prisma.assessmentDraft.delete({ where: { id: other.id } });
    await new Promise(resolve => server.close(resolve));
    await prisma.$disconnect();
  }
});
