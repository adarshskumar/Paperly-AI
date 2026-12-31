import test from 'node:test';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { parseCsv, validateCsv, csvTemplate } from '../src/services/csvImport.js';
import { previewImport, importCsv } from '../src/db/csvImports.js';
import { prisma } from '../src/db/prisma.js';
import { savePaper, updatePaper } from '../src/db/papers.js';
import { saveRubrics } from '../src/db/rubrics.js';

const questions = [
  { id: 'q1', type: 'MCQ', options: ['Half', 'Two', 'Three', 'Four'] },
  { id: 'q2', type: 'SHORT_ANSWER', options: [] }
];

test('CSV parses BOM, CRLF, quotes and multiline fields with source lines', () => {
  const csv = '\uFEFFstudent_name,Q1,Q2\r\n"Lee, Ana",B,"Water, then ""light""\r\nnext line"\r\nSam,A,Roots\r\n';
  const rows = parseCsv(csv);
  assert.equal(rows[1].line, 2);
  assert.equal(rows[2].line, 4);
  assert.equal(rows[1].fields[2], 'Water, then "light"\nnext line');
  const result = validateCsv(csv, questions);
  assert.equal(result.valid, true);
  assert.equal(result.rows[0].answers[0].answer, 'Two');
  assert.equal(csvTemplate(questions), 'student_name,Q1,Q2\r\n');
  assert.throws(() => parseCsv('name,Q1\n"unclosed'), /Unclosed/);
  assert.throws(() => parseCsv('name,Q1\n"bad"x,A'), /Unexpected/);
});

test('CSV reports row errors and duplicate names without guessing', () => {
  const result = validateCsv('Q2,student_name,Q1\nWater,Alex,Z\n,Alex,B\n, ,\n', questions);
  assert.equal(result.valid, false);
  assert.match(result.rows[0].errors.join(), /Q1/);
  assert.equal(result.rows[1].answers[0].answer, 'Two');
  assert.match(result.warnings[0], /Repeated student name/);
  assert.throws(() => validateCsv('student_name,Q1,Q1\nAlex,A,B', questions), /Headers/);
  assert.throws(() => validateCsv('student_name,Q1,Q2\n' + 'A,A,B\n'.repeat(501), questions), /500/);
});

test('preview does not write and import is atomic, repeatable and revision checked', async () => {
  let draft;
  try {
    draft = await prisma.assessmentDraft.create({ data: { subject: 'Math', grade: '5', topic: 'Fractions', marks: 3 } });
    let paper = await savePaper(draft, [
      { question: 'Choose?', type: 'MCQ', difficulty: 'EASY', marks: 1, options: ['Half', 'Two', 'Three', 'Four'], answer: 'Half' },
      { question: 'Explain?', type: 'SHORT_ANSWER', difficulty: 'EASY', marks: 2, options: [], answer: 'A fraction' }
    ], 'fixture');
    paper = await saveRubrics(draft.id, paper.id, 1, [{ questionId: paper.questions[1].id,
      criteria: [{ description: 'Explains', maxMarks: 2, partialCredit: 'One mark for a relevant idea.' }] }], true);
    const csv = 'student_name,Q1,Q2\nAlex,A,First answer\nPriya,B,Second answer\n';
    const preview = await previewImport(draft.id, paper.id, paper.revision, csv);
    assert.equal(await prisma.studentSubmission.count({ where: { assessmentId: draft.id } }), 0);
    const result = await importCsv(draft.id, paper.id, paper.revision, preview.importId, csv);
    assert.equal(result.count, 2);
    assert.deepEqual(await importCsv(draft.id, paper.id, paper.revision, preview.importId, csv), result);
    assert.equal(await prisma.studentSubmission.count({ where: { assessmentId: draft.id } }), 2);
    await assert.rejects(importCsv(draft.id, paper.id, paper.revision, preview.importId, csv + '\n'), e => e.status === 409);
    const bad = 'student_name,Q1,Q2\nValid,A,Text\nInvalid,Z,Text\n';
    const badPreview = await previewImport(draft.id, paper.id, paper.revision, bad);
    assert.equal(badPreview.valid, false);
    await assert.rejects(importCsv(draft.id, paper.id, paper.revision, badPreview.importId, bad), e => e.status === 400);
    assert.equal(await prisma.studentSubmission.count({ where: { assessmentId: draft.id } }), 2);
    const edited = paper.questions.map(({ id, question, type, difficulty, marks, options, answer }) =>
      ({ id, question, type, difficulty, marks, options, answer }));
    await updatePaper(draft.id, paper.id, paper.revision, edited);
    await assert.rejects(importCsv(draft.id, paper.id, paper.revision, randomUUID(), csv), e => e.status === 409);
  } finally {
    if (draft) await prisma.assessmentDraft.delete({ where: { id: draft.id } });
    await prisma.$disconnect();
  }
});
