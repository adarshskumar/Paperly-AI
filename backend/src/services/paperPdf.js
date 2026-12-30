import PDFDocument from 'pdfkit';
import { fileURLToPath } from 'node:url';

const fontPath = fileURLToPath(new URL('../assets/fonts/NotoSans-Regular.ttf', import.meta.url));
const margin = 52;
const bottomMargin = 60;

// Construct an explicit student projection so answer fields cannot reach the student layout.
export function exportQuestions(questions, version, rubricsApproved = false) {
  return questions.map((item, index) => {
    const question = {
      number: index + 1, question: item.question, type: item.type,
      marks: item.marks, options: item.type === 'MCQ' ? [...item.options] : []
    };
    if (version === 'teacher') {
      question.answer = item.answer;
      question.optionIndex = item.type === 'MCQ' ? item.options.indexOf(item.answer) : -1;
      if (rubricsApproved && item.type !== 'MCQ' && Array.isArray(item.rubricCriteria)) {
        question.rubricCriteria = item.rubricCriteria;
      }
    }
    return question;
  });
}

export function exportFilename(paper, version) {
  const slug = String(paper.source.topic || 'assessment').normalize('NFKD')
    .replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'assessment';
  return `${slug}-${version}.pdf`;
}

// Render a saved paper into a buffer before the HTTP response is sent.
export async function renderPaperPdf(paper, version) {
  if (!['student', 'teacher'].includes(version)) throw new Error('Invalid PDF version.');
  const doc = new PDFDocument({
    size: 'A4', margin, bufferPages: true,
    info: { Title: version === 'student' ? 'Student question paper' : 'Teacher answer key' }
  });
  const chunks = [];
  const completed = new Promise((resolve, reject) => {
    doc.on('data', chunk => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  try {
    doc.font(fontPath);
    const width = doc.page.width - margin * 2;
    let y = margin;
    const pageBottom = () => doc.page.height - bottomMargin;
    function newPage() {
      doc.addPage();
      y = margin;
    }

    // Wrap even long unbroken strings so content stays within the print margins.
    function wrap(value, size, indent = 0) {
      doc.fontSize(size);
      const maxWidth = width - indent;
      const lines = [];
      for (const paragraph of String(value).split(/\r?\n/)) {
        let line = '';
        for (const word of paragraph.trim().split(/\s+/).filter(Boolean)) {
          const candidate = line ? line + ' ' + word : word;
          if (doc.widthOfString(candidate) <= maxWidth) {
            line = candidate;
            continue;
          }
          if (line) lines.push(line);
          line = '';
          for (const char of word) {
            if (line && doc.widthOfString(line + char) > maxWidth) {
              lines.push(line);
              line = '';
            }
            line += char;
          }
        }
        lines.push(line);
      }
      return lines.map(text => ({ text, size, indent, height: size * 1.45 }));
    }
    function gap(height) { return [{ height }]; }
    function draw(lines, keepTogether = false) {
      const height = lines.reduce((sum, line) => sum + line.height, 0);
      if (keepTogether && height <= pageBottom() - margin && y + height > pageBottom()) newPage();
      for (const line of lines) {
        if (y + line.height > pageBottom()) newPage();
        if (line.text) {
          doc.fontSize(line.size).fillColor('#172322').text(line.text, margin + line.indent, y, {
            lineBreak: false
          });
        }
        y += line.height;
      }
    }

    draw(wrap(version === 'student' ? 'Student Question Paper' : 'Teacher Answer Key', 22));
    draw(gap(8));
    draw(wrap(`Subject: ${paper.source.subject}    Grade: ${paper.source.grade}`, 11));
    draw(wrap(`Topic: ${paper.source.topic}`, 11));
    draw(wrap(`Total marks: ${paper.source.marks}`, 11));
    if (version === 'student') {
      draw(gap(8));
      draw(wrap('Name: _______________________    Date: ______________', 11));
      draw(wrap('Score: __________', 11));
    }
    draw(gap(18));

    for (const item of exportQuestions(paper.questions, version, Boolean(paper.rubricApprovedAt))) {
      const lines = [
        ...wrap(`Question ${item.number}  ·  ${item.marks} ${item.marks === 1 ? 'mark' : 'marks'}`, 12),
        ...wrap(item.question, 11), ...gap(4)
      ];
      if (item.type === 'MCQ') {
        for (const [index, option] of item.options.entries()) {
          lines.push(...wrap(`${String.fromCharCode(65 + index)}. ${option}`, 11, 12));
        }
      }
      if (version === 'teacher') {
        const answer = item.type === 'MCQ' && item.optionIndex >= 0
          ? `${String.fromCharCode(65 + item.optionIndex)}. ${item.answer}` : item.answer;
        lines.push(...gap(4), ...wrap('Answer: ' + answer, 11, 12));
        if (item.rubricCriteria?.length) {
          lines.push(...gap(5), ...wrap('Marking rubric', 11, 12));
          for (const criterion of item.rubricCriteria) {
            lines.push(...wrap(`${criterion.description} (${criterion.maxMarks} marks)`, 11, 20),
              ...wrap('Partial credit: ' + criterion.partialCredit, 10, 20));
          }
        }
      } else if (item.type !== 'MCQ') {
        const count = item.type === 'LONG_ANSWER' ? 6 : 3;
        for (let i = 0; i < count; i++) {
          lines.push(...gap(12), ...wrap('_'.repeat(65), 9));
        }
      }
      lines.push(...gap(14));
      draw(lines, true);
    }

    const { count } = doc.bufferedPageRange();
    for (let i = 0; i < count; i++) {
      doc.switchToPage(i);
      const label = `Page ${i + 1} of ${count}`;
      doc.fontSize(9).fillColor('#52605e');
      const x = (doc.page.width - doc.widthOfString(label)) / 2;
      doc.text(label, x, doc.page.height - 36, { lineBreak: false });
    }
    doc.end();
  } catch (error) {
    doc.destroy(error);
  }
  return completed;
}
