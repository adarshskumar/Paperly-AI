import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import { prisma } from '../src/db/prisma.js';
import { savePaper } from '../src/db/papers.js';

const short = (question, marks) => ({
  question, marks, type: 'SHORT_ANSWER', difficulty: 'EASY', answer: 'A model answer', options: []
});

test('paper editing and revision handling', async () => {
  let draft;
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  async function request(path, method = 'GET', body) {
    const response = await fetch(base + path, {
      method, headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: response.status, body: await response.json() };
  }
  const previousKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    draft = await prisma.assessmentDraft.create({
      data: { subject: 'Math', grade: 'Grade 5', topic: 'Fractions', marks: 4 }
    });
    const original = await savePaper(draft, [short('First?', 2), short('Second?', 2)], 'fixture');
    const path = '/api/assessments/' + draft.id;
    const paperPath = path + '/paper';
    const edited = [short('Second revised?', 1), short('New question?', 1), short('First?', 2)];
    const save = (questions, revision = original.revision) => request(paperPath, 'PUT', {
      paperId: original.id, revision, questions
    });

    const saved = await save(edited);
    assert.equal(saved.status, 200);
    assert.equal(saved.body.paper.revision, 2);
    const reopened = await request(path);
    assert.deepEqual(reopened.body.draft.paper.questions.map(q => q.question), edited.map(q => q.question));
    assert.deepEqual(reopened.body.draft.paper.questions.map(q => q.position), [1, 2, 3]);

    assert.equal((await save([short('Wrong total?', 3)], 2)).status, 400);
    const invalidMcq = { ...short('Pick one?', 4), type: 'MCQ', options: ['A', 'A', 'C', 'D'], answer: 'A' };
    assert.equal((await save([invalidMcq], 2)).status, 400);
    assert.equal((await save([{ ...invalidMcq, options: ['A', 'B', 'C', 'D'], answer: 'E' }], 2)).status, 400);
    assert.equal((await save([{ ...short('No answer?', 4), answer: '' }], 2)).status, 400);

    const concurrent = await Promise.all([
      save([short('Edit A?', 4)], 2),
      save([short('Edit B?', 4)], 2)
    ]);
    assert.deepEqual(concurrent.map(r => r.status).sort(), [200, 409]);
    const latest = (await request(path)).body.draft.paper;
    assert.equal(latest.revision, 3);
    const regeneration = await request(path + '/generate', 'POST', {
      replacePaperId: original.id, replaceRevision: latest.revision
    });
    assert.equal(regeneration.status, 503);
    assert.equal((await request(path)).body.draft.paper.revision, 3);
    await assert.rejects(
      savePaper(draft, [short('Replacement?', 4)], 'fixture', original.id, 2),
      error => error.status === 409
    );
    assert.equal((await request(path)).body.draft.paper.revision, 3);

    const removed = await save([short('Only question?', 4)], 3);
    assert.equal(removed.status, 200);
    assert.equal(removed.body.paper.questions.length, 1);
  } finally {
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
    if (draft) await prisma.assessmentDraft.delete({ where: { id: draft.id } });
    await new Promise(resolve => server.close(resolve));
    await prisma.$disconnect();
  }
});
