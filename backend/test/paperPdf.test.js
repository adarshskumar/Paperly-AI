import test from 'node:test';
import assert from 'node:assert/strict';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { renderPaperPdf, exportQuestions, exportFilename } from '../src/services/paperPdf.js';
import app from '../src/app.js';
import { prisma } from '../src/db/prisma.js';
import { savePaper, updatePaper } from '../src/db/papers.js';

const source = { subject: 'Math', grade: 'Grade 5', topic: 'Fractions', marks: 4 };
const questions = [
  { question: 'Choose a fraction.', type: 'MCQ', difficulty: 'EASY', marks: 1,
    options: ['One half', 'One third', 'One fourth', 'One fifth'], answer: 'One half' },
  { question: 'Explain café and Ελληνικά.', type: 'LONG_ANSWER', difficulty: 'MEDIUM',
    marks: 3, options: [], answer: 'PRIVATE MODEL ANSWER' }
];

async function readPdf(buffer) {
  assert.equal(buffer.subarray(0, 5).toString(), '%PDF-');
  const loading = getDocument({ data: new Uint8Array(buffer), useSystemFonts: false });
  const pdf = await loading.promise;
  try {
    const pages = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      pages.push(content.items.map(item => item.str || '').join(' '));
    }
    return pages;
  } finally {
    await loading.destroy();
  }
}

test('student and teacher PDFs preserve order and separate answers', async () => {
  const paper = { source, questions };
  assert.equal(exportQuestions(questions, 'student')[0].answer, undefined);
  assert.equal(exportFilename({ source: { topic: '../Fractions\r\n' } }, 'student'), 'Fractions-student.pdf');
  const student = (await readPdf(await renderPaperPdf(paper, 'student'))).join(' ');
  const teacher = (await readPdf(await renderPaperPdf(paper, 'teacher'))).join(' ');
  for (const text of [student, teacher]) {
    assert.ok(text.indexOf('Question 1') < text.indexOf('Question 2'));
    assert.match(text, /One half/);
    assert.match(text, /café/);
    assert.match(text, /Ελληνικά/);
    assert.match(text, /Total marks: 4/);
  }
  assert.doesNotMatch(student, /PRIVATE MODEL ANSWER|Answer:/);
  assert.match(teacher, /Answer: A\. One half/);
  assert.match(teacher, /PRIVATE MODEL ANSWER/);
});

test('long papers flow across numbered pages', async () => {
  const pages = await readPdf(await renderPaperPdf({
    source, questions: [{ ...questions[1], question: 'A long question. '.repeat(800) + 'END QUESTION' }]
  }, 'teacher'));
  assert.ok(pages.length > 1);
  pages.forEach((page, index) => assert.ok(page.includes(`Page ${index + 1} of ${pages.length}`)));
  assert.match(pages.join(' '), /END QUESTION/);
});

test('export endpoint checks saved revisions and returns downloadable PDFs', async () => {
  let draft;
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    draft = await prisma.assessmentDraft.create({ data: source });
    const paper = await savePaper(draft, questions, 'fixture');
    const path = '/api/assessments/' + draft.id + '/paper/export';
    const query = new URLSearchParams({ version: 'student', paperId: paper.id, revision: '1' });
    const request = () => fetch(base + path + '?' + query);
    let response = await request();
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /application\/pdf/);
    assert.match(response.headers.get('content-disposition'), /Fractions-student.pdf/);
    assert.doesNotMatch((await readPdf(Buffer.from(await response.arrayBuffer()))).join(' '), /PRIVATE MODEL ANSWER/);
    query.set('version', 'teacher');
    response = await request();
    assert.match((await readPdf(Buffer.from(await response.arrayBuffer()))).join(' '), /PRIVATE MODEL ANSWER/);
    query.set('version', 'unknown');
    assert.equal((await request()).status, 400);
    query.set('version', 'student');
    query.set('revision', '0');
    assert.equal((await request()).status, 400);
    query.set('revision', '1');
    await updatePaper(draft.id, paper.id, 1, questions);
    assert.equal((await request()).status, 409);
    const empty = await prisma.assessmentDraft.create({ data: source });
    try {
      assert.equal((await fetch(base + '/api/assessments/' + empty.id + '/paper/export?' + query)).status, 404);
    } finally {
      await prisma.assessmentDraft.delete({ where: { id: empty.id } });
    }
  } finally {
    if (draft) await prisma.assessmentDraft.delete({ where: { id: draft.id } });
    await new Promise(resolve => server.close(resolve));
    await prisma.$disconnect();
  }
});
