import express from 'express';
import { generateQuestions, GenerationError } from './services/gemini.js';
import { savePaper } from './db/papers.js';
import { validateAssessment } from './validation.js';
import { createDraft, listDrafts, getDraft, updateDraft } from './db/drafts.js';

const app = express();
app.use(express.json({ limit: '16kb' }));

function validAssessment(req, res, next) {
  const errors = validateAssessment(req.body);
  if (errors.length) return res.status(400).json({ errors });
  next();
}

function validId(req, res, next) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.params.id)) {
    return res.status(400).json({ message: 'Invalid draft ID.' });
  }
  next();
}

app.post('/api/assessments/preview', validAssessment, (req, res) => {
  res.json({ assessment: req.body });
});

app.post('/api/assessments', validAssessment, async (req, res) => {
  const draft = await createDraft(req.body);
  res.status(201).json({ draft });
});

app.get('/api/assessments', async (req, res) => {
  res.json({ drafts: await listDrafts() });
});

app.get('/api/assessments/:id', validId, async (req, res) => {
  const draft = await getDraft(req.params.id);
  if (!draft) return res.status(404).json({ message: 'Draft not found.' });
  res.json({ draft });
});

app.put('/api/assessments/:id', validId, validAssessment, async (req, res) => {
  const draft = await updateDraft(req.params.id, req.body);
  if (!draft) return res.status(404).json({ message: 'Draft not found.' });
  res.json({ draft });
});

app.post('/api/assessments/:id/generate', validId, async (req, res) => {
  const draft = await getDraft(req.params.id);
  if (!draft) return res.status(404).json({ message: 'Draft not found.' });
  const replacePaperId = req.body?.replacePaperId;
  if (draft.paper && replacePaperId !== draft.paper.id) {
    return res.status(409).json({ message: 'A paper already exists. Reopen it before replacing it.' });
  }
  const assessment = { subject: draft.subject, grade: draft.grade, topic: draft.topic, marks: draft.marks };
  const { questions, model } = await generateQuestions(assessment);
  const paper = await savePaper(draft, questions, model, replacePaperId);
  res.status(201).json({ paper });
});

app.use((error, req, res, next) => {
  if (error instanceof GenerationError) return res.status(error.status).json({ message: error.message });
  if (error.type === 'entity.parse.failed') return res.status(400).json({ message: 'Invalid JSON.' });
  if (error.type === 'entity.too.large') return res.status(413).json({ message: 'Request is too large.' });
  console.error(error);
  res.status(500).json({ message: 'The server could not complete the request.' });
});

export default app;
