import PDFDocument from 'pdfkit';
import { fileURLToPath } from 'node:url';
import { PaperError } from '../db/papers.js';

const font = fileURLToPath(new URL('../assets/fonts/NotoSans-Regular.ttf', import.meta.url));

export async function renderFeedbackPdf(sub) {
  if (sub.status !== 'FINALIZED' || !sub.review) throw new PaperError(409, 'Finalize the evaluation before downloading feedback.');
  const doc = new PDFDocument({ size: 'A4', margin: 52, bufferPages: true, info: { Title: 'Student feedback' } });
  const chunks = [];
  const completed = new Promise((resolve, reject) => {
    doc.on('data', chunk => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  try {
    doc.font(font).fillColor('#172322');
    doc.fontSize(22).text('Student Feedback Report').moveDown();
    doc.fontSize(11).text('Student: ' + sub.studentName)
      .text('Subject: ' + sub.snapshot.source.subject)
      .text('Topic: ' + sub.snapshot.source.topic)
      .text('Score: ' + sub.review.earnedMarks + ' / ' + sub.review.maxMarks).moveDown();
    doc.fontSize(13).text('Overall feedback');
    doc.fontSize(11).text(sub.review.feedback || 'No additional feedback.').moveDown();
    const answers = new Map(sub.answers.map(a => [a.questionId, a.answer]));
    for (const [index, q] of sub.snapshot.questions.entries()) {
      const review = sub.review.questions.find(r => r.questionId === q.id);
      doc.fontSize(13).text('Question ' + (index + 1) + ' · ' + review.earnedMarks + ' / ' + q.marks).moveDown(0.3);
      doc.fontSize(11).text(q.question).moveDown(0.3);
      doc.text('Your answer: ' + (answers.get(q.id) || 'No answer submitted.')).moveDown(0.3);
      for (const c of review.criteria) {
        const label = q.type === 'MCQ' ? 'Correct option' : q.rubricCriteria[c.index].description;
        doc.text(label + ' · ' + c.marks + ' marks — ' + c.feedback);
      }
      doc.text('Feedback: ' + review.feedback).moveDown();
    }
    const { count } = doc.bufferedPageRange();
    for (let i = 0; i < count; i++) {
      doc.switchToPage(i);
      const label = 'Page ' + (i + 1) + ' of ' + count;
      doc.fontSize(9);
      doc.text(label, (doc.page.width - doc.widthOfString(label)) / 2, doc.page.height - 34, { lineBreak: false });
    }
    doc.end();
  } catch (error) { doc.destroy(error); }
  return completed;
}
