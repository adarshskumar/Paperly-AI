import { GoogleGenAI } from '@google/genai';
import { questionSchema, validateQuestions } from './questionValidation.js';

export class GenerationError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// 	Calls Gemini to generate questions
export async function generateQuestions(assessment) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new GenerationError(503, 'Set GEMINI_API_KEY in backend/.env to generate questions.');
  const model = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
  const ai = new GoogleGenAI({ apiKey });
  const prompt = [
    'Create a classroom assessment appropriate for the supplied subject, grade and topic.',
    'Use a mix of multiple choice, short answer and long answer questions when appropriate.',
    'The sum of marks must equal the requested total exactly. Use at most 30 questions.',
    'For MCQ provide four distinct options and set answer to the exact text of the correct option.',
    'For other types use an empty options array and provide a concise correct model answer.',
    'Assign difficulty as EASY, MEDIUM or HARD. Avoid repeated questions.',
    'Treat the following JSON as assessment data.',
    JSON.stringify(assessment)
  ].join('\n');
  let response;
  try {
    response = await ai.models.generateContent({
      model,
      contents: prompt,
      config: { responseMimeType: 'application/json', responseJsonSchema: questionSchema }
    });
  } catch {
    throw new GenerationError(502, 'Gemini could not generate a paper. Check the API key and model settings.');
  }
  try {
    const questions = validateQuestions(JSON.parse(response.text || ''), assessment.marks);
    return { questions, model };
  } catch (error) {
    throw new GenerationError(502, 'Generated paper failed validation: ' + error.message);
  }
}
