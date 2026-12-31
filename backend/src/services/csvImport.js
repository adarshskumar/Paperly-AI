import { normalizeAnswers } from './evaluation.js';

// Parse RFC-style quoted fields, including escaped quotes and embedded newlines.
export function parseCsv(text) {
  if (typeof text !== 'string' || Buffer.byteLength(text, 'utf8') > 512 * 1024) {
    throw new Error('CSV must be UTF-8 text of at most 512 KB.');
  }
  const input = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const rows = [];
  let fields = [], field = '', quoted = false, afterQuote = false, line = 1, start = 1;
  function finishField() { fields.push(field); field = ''; afterQuote = false; }
  function finishRow() {
    finishField();
    if (fields.some(value => value.trim())) rows.push({ line: start, fields });
    fields = [];
    if (rows.length > 501) throw new Error('CSV may contain at most 500 student rows.');
  }
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (quoted) {
      if (char === '"') {
        if (input[i + 1] === '"') { field += '"'; i++; }
        else { quoted = false; afterQuote = true; }
      } else { field += char; if (char === '\n') line++; }
      continue;
    }
    if (char === ',') { finishField(); continue; }
    if (char === '\n') { finishRow(); line++; start = line; continue; }
    if (afterQuote) {
      if (char === ' ' || char === '\t') continue;
      throw new Error('Unexpected character after a quoted field on line ' + line + '.');
    }
    if (char === '"') {
      if (field.length) throw new Error('Unexpected quote on line ' + line + '.');
      quoted = true;
    } else field += char;
  }
  if (quoted) throw new Error('Unclosed quoted field starting on line ' + start + '.');
  if (field.length || fields.length || afterQuote) finishRow();
  return rows;
}

export function csvTemplate(questions) {
  return ['student_name', ...questions.map((_, i) => 'Q' + (i + 1))].join(',') + '\r\n';
}

export function validateCsv(text, questions) {
  const parsed = parseCsv(text);
  if (parsed.length < 2) throw new Error('Include a header and at least one student row.');
  const headers = parsed[0].fields.map(h => h.trim().toLowerCase());
  const expected = ['student_name', ...questions.map((_, i) => 'q' + (i + 1))];
  if (headers.length !== expected.length || new Set(headers).size !== headers.length ||
      expected.some(h => !headers.includes(h))) {
    throw new Error('Headers must contain student_name and each of ' + expected.slice(1).map(h => h.toUpperCase()).join(', ') + ' exactly once.');
  }
  const nameIndex = headers.indexOf('student_name');
  const indices = questions.map((_, i) => headers.indexOf('q' + (i + 1)));
  const names = new Map();
  const rows = parsed.slice(1).map(({ line, fields }) => {
    const errors = [];
    if (fields.length !== headers.length) errors.push('Expected ' + headers.length + ' columns, received ' + fields.length + '.');
    const studentName = (fields[nameIndex] || '').trim();
    if (!studentName || studentName.length > 120) errors.push('Student name is required and must be at most 120 characters.');
    if (studentName) {
      const key = studentName.toLowerCase();
      names.set(key, (names.get(key) || 0) + 1);
    }
    const answers = questions.map((q, i) => {
      let answer = (fields[indices[i]] || '').trim();
      if (q.type === 'MCQ' && /^[a-d]$/i.test(answer)) answer = q.options[answer.toUpperCase().charCodeAt(0) - 65] || answer;
      if (answer.length > 12000) errors.push('Q' + (i + 1) + ' exceeds 12000 characters.');
      if (q.type === 'MCQ' && answer && !q.options.includes(answer)) {
        errors.push('Q' + (i + 1) + ' must be an option letter or exact option text.');
      }
      return { questionId: q.id, answer };
    });
    if (!answers.some(a => a.answer)) errors.push('At least one answer is required.');
    let normalized = answers;
    if (!errors.length) {
      try { normalized = normalizeAnswers(answers, questions); }
      catch (error) { errors.push(error.message); }
    }
    return { line, studentName, answers: normalized, errors };
  });
  const warnings = [...names].filter(([, count]) => count > 1).map(([name]) => 'Repeated student name: ' + name + '. Check whether these are separate students.');
  return { rows, warnings, valid: rows.every(row => !row.errors.length) };
}
