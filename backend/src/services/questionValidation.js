import Ajv from 'ajv';
import { readFileSync } from 'node:fs';

export const questionSchema = JSON.parse(readFileSync(new URL('../schemas/questions.schema.json', import.meta.url), 'utf8'));
const validate = new Ajv({ allErrors: true }).compile(questionSchema);

// Check question structure, answers, options and total marks, then trim text.
export function validateQuestions(result, totalMarks) {
  if (!validate(result)) throw new Error('Invalid question format.');
  let sum = 0;
  const seen = new Set();
  for (const item of result.questions) {
    const question = item.question.trim();
    const answer = item.answer.trim();
    if (!question || !answer || !Number.isInteger(item.marks) || item.marks < 1) {
      throw new Error('Questions need text, answers and positive marks.');
    }
    const normalized = question.toLowerCase();
    if (seen.has(normalized)) throw new Error('Duplicate question.');
    seen.add(normalized);
    if (item.type === 'MCQ') {
      const options = item.options.map(option => option.trim());
      if (options.length !== 4 || options.some(option => !option) ||
          new Set(options.map(option => option.toLowerCase())).size !== 4 || !options.includes(answer)) {
        throw new Error('MCQs need four distinct options and a matching answer.');
      }
    } else if (item.options.length !== 0) {
      throw new Error('Only MCQs can have options.');
    }
    sum += item.marks;
  }
  if (sum !== totalMarks) throw new Error('Question marks do not match the assessment total.');
  return result.questions.map(item => ({
    ...item,
    question: item.question.trim(),
    answer: item.answer.trim(),
    options: item.options.map(option => option.trim())
  }));
}
