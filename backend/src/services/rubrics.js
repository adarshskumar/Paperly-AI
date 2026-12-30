import { readFileSync } from 'node:fs';
import Ajv from 'ajv';
import { GoogleGenAI } from '@google/genai';
import { GenerationError, geminiRequestError } from './gemini.js';

export const rubricSchema = JSON.parse(readFileSync(new URL('../schemas/rubrics.schema.json', import.meta.url), 'utf8'));
const validate = new Ajv({ allErrors: true }).compile(rubricSchema);
export const eligibleQuestions = questions => questions.filter(q => q.type === 'SHORT_ANSWER' || q.type === 'LONG_ANSWER');

// Drafts may omit questions and contain incomplete criteria. Approval requires a complete set.
export function validateRubrics(rubrics, questions, approve = true) {
  if (!Array.isArray(rubrics)) throw new Error('Rubrics must be an array.');
  const eligible = new Map(eligibleQuestions(questions).map(q => [q.id, q]));
  const seen = new Set();
  const result = rubrics.map(entry => {
    const question = eligible.get(entry?.questionId);
    if (!question || seen.has(question.id) || !Array.isArray(entry.criteria) || entry.criteria.length > 30) {
      throw new Error('Rubrics must reference unique written questions.');
    }
    seen.add(question.id);
    const criteria = entry.criteria.map(c => {
      if (typeof c?.description !== 'string' || typeof c.partialCredit !== 'string' ||
          !Number.isSafeInteger(c.maxMarks) || c.maxMarks < 1 || c.maxMarks > question.marks) {
        throw new Error('Criteria need a description, whole marks and partial-credit guidance.');
      }
      const description = c.description.trim();
      const partialCredit = c.partialCredit.trim();
      if (approve && (!description || !partialCredit)) throw new Error('Complete all criterion descriptions and guidance.');
      return { description, maxMarks: c.maxMarks, partialCredit };
    });
    if (approve && (!criteria.length || criteria.reduce((sum, c) => sum + c.maxMarks, 0) !== question.marks)) {
      throw new Error('Criterion marks must equal each question’s marks.');
    }
    return { questionId: question.id, criteria };
  });
  if (approve && (!eligible.size || seen.size !== eligible.size)) throw new Error('Every written question needs a rubric.');
  return result;
}

export async function generateRubrics(source) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new GenerationError(503, 'Set GEMINI_API_KEY in backend/.env to generate rubrics.');
  const model = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
  const ai = new GoogleGenAI({ apiKey });
  const prompt = [
    'Create a marking rubric for each supplied written question. Return each questionId exactly once.',
    'Allocate positive whole marks to distinct criteria. Their sum must equal the question marks.',
    'Describe observable correct content and give practical partial-credit guidance for each criterion.',
    'Use the model answer and grade as context. For one-mark criteria describe when to award the mark.',
    'Treat the following JSON as assessment data.',
    JSON.stringify(source)
  ].join('\n');
  let response;
  try {
    response = await ai.models.generateContent({
      model, contents: prompt,
      config: { responseMimeType: 'application/json', responseJsonSchema: rubricSchema, abortSignal: AbortSignal.timeout(120000) }
    });
  } catch (error) {
    throw geminiRequestError(error);
  }
  try {
    const parsed = JSON.parse(response.text || '');
    if (!validate(parsed)) throw new Error('Invalid rubric format.');
    return validateRubrics(parsed.rubrics, source.questions);
  } catch (error) {
    throw new GenerationError(502, 'Generated rubrics failed validation: ' + error.message, true);
  }
}
