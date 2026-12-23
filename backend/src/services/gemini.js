import { GoogleGenAI } from '@google/genai';
import { questionSchema, validateQuestions } from './questionValidation.js';

export class GenerationError extends Error {
  // Keep the retry decision alongside the generation error message.
  constructor(status, message, retryable = false) {
    super(message);
    this.status = status;
    this.retryable = retryable;
  }
}

// Translate Gemini failures into messages and indicate whether to retry.
export function geminiRequestError(error) {
  const status = Number(error?.status ?? error?.code);
  if (status === 400) return new GenerationError(502, 'Gemini rejected the request. Check the model and generation settings.');
  if (status === 401 || status === 403) return new GenerationError(502, 'Gemini denied the request. Check the API key and project access.');
  if (status === 404) return new GenerationError(502, 'Gemini model was not found. Check GEMINI_MODEL.');
  if (status === 429) return new GenerationError(503, 'Gemini quota or rate limit exceeded. Try again later.', true);
  if (status >= 500 && status <= 599) return new GenerationError(503, 'Gemini is temporarily unavailable. Try again later.', true);
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
    return new GenerationError(504, 'Gemini took too long to respond. Try again.', true);
  }
  if (!status) return new GenerationError(503, 'Could not reach Gemini. Check the connection and try again.', true);
  return new GenerationError(502, 'Gemini could not generate a paper. Check the model settings.');
}

// Ask Gemini for structured questions and validate the returned paper.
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
      config: { responseMimeType: 'application/json', responseJsonSchema: questionSchema, abortSignal: AbortSignal.timeout(120000) }
    });
  } catch (error) {
    throw geminiRequestError(error);
  }
  try {
    const questions = validateQuestions(JSON.parse(response.text || ''), assessment.marks);
    return { questions, model };
  } catch (error) {
    throw new GenerationError(502, 'Generated paper failed validation: ' + error.message, true);
  }
}
