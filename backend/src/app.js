import express from 'express';
import teachingDocumentRoutes from './routes/teachingDocuments.js';
import submissionRoutes from './routes/submissions.js';
import publicationRoutes from './routes/publications.js';
import csvImportRoutes from './routes/csvImports.js';
import { notifyGenerationChanged } from './realtime/generationEvents.js';
import { GenerationError } from './services/gemini.js';
import { requestGeneration, getJob, latestJob, publicJob } from './jobs/generationJobs.js';
import { generationProducer, enqueueGeneration } from './queue/generationQueue.js';
import { updatePaper, getPaperForExport, PaperError } from './db/papers.js';
import { renderPaperPdf, exportFilename } from './services/paperPdf.js';
import { validateQuestions } from './services/questionValidation.js';
import { validateAssessment } from './validation.js';
import { createDraft, listDrafts, getDraft, updateDraft } from './db/drafts.js';
import { requestRubrics, saveRubrics, publicRubricJob } from './db/rubrics.js';
import { rubricProducer, enqueueRubrics } from './queue/rubricQueue.js';
import { prisma } from './db/prisma.js';

const app = express();
app.use('/api', teachingDocumentRoutes);
app.use(express.json({ limit: '2mb' }));
app.use('/api', submissionRoutes);
app.use('/api', publicationRoutes);
app.use('/api', csvImportRoutes);

// Reject invalid assessment inputs before the route handler runs.
function validAssessment(req, res, next) {
  const errors = validateAssessment(req.body);
  if (errors.length) return res.status(400).json({ errors });
  next();
}

// Check that the requested record ID has the expected UUID format.
function validId(req, res, next) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.params.id)) {
    return res.status(400).json({ message: 'Invalid draft ID.' });
  }
  next();
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function validPaperVersion(req, res, next) {
  const { paperId, revision } = req.body ?? {};
  if (typeof paperId !== 'string' || !uuid.test(paperId) || !Number.isSafeInteger(revision) || revision < 1) {
    return res.status(400).json({ message: 'A paper ID and valid revision are required.' });
  }
  next();
}

// Return validated assessment inputs for preview.
app.post('/api/assessments/preview', validAssessment, (req, res) => {
  res.json({ assessment: req.body });
});

// Create or list assessment drafts, depending on the HTTP method.
app.post('/api/assessments', validAssessment, async (req, res) => {
  const draft = await createDraft(req.body);
  res.status(201).json({ draft });
});

// Create or list assessment drafts, depending on the HTTP method.
app.get('/api/assessments', async (req, res) => {
  res.json({ drafts: await listDrafts() });
});

// Load or update an assessment draft.
app.get('/api/assessments/:id', validId, async (req, res) => {
  const draft = await getDraft(req.params.id);
  if (!draft) return res.status(404).json({ message: 'Draft not found.' });
  res.json({ draft });
});

// Load or update an assessment draft.
app.put('/api/assessments/:id', validId, validAssessment, async (req, res) => {
  const draft = await updateDraft(req.params.id, req.body);
  if (!draft) return res.status(404).json({ message: 'Draft not found.' });
  res.json({ draft });
});

// Create a generation record, enqueue it and return immediately.
app.post('/api/assessments/:id/generate', validId, async (req, res) => {
  const draft = await getDraft(req.params.id);
  if (!draft) return res.status(404).json({ message: 'Draft not found.' });
  const { replacePaperId, replaceRevision } = req.body ?? {};
  const job = await requestGeneration(draft, replacePaperId, replaceRevision);
  void notifyGenerationChanged(job.id, job.assessmentId);
  // The database record is durable. The worker also dispatches pending records.
  void enqueueGeneration(generationProducer().queue, job.id).catch(error => {
    console.error('Generation enqueue deferred:', error.message);
  });
  res.status(202).json({ job: publicJob(job) });
});

// Return the current generation status.
app.get('/api/generation-jobs/:id', validId, async (req, res) => {
  const job = await getJob(req.params.id);
  if (!job) return res.status(404).json({ message: 'Generation job not found.' });
  res.json({ job: publicJob(job) });
});

// Return the latest job so the UI can recover after reopening a draft.
app.get('/api/assessments/:id/generation-jobs/latest', validId, async (req, res) => {
  const draft = await getDraft(req.params.id);
  if (!draft) return res.status(404).json({ message: 'Draft not found.' });
  res.json({ job: publicJob(await latestJob(draft.id)) });
});

app.post('/api/assessments/:id/rubrics/generate', validId, validPaperVersion, async (req, res) => {
  const job = await requestRubrics(req.params.id, req.body.paperId, req.body.revision);
  void notifyGenerationChanged(job.id, job.assessmentId);
  void enqueueRubrics(rubricProducer().queue, job.id).catch(error => {
    console.error('Rubric enqueue deferred:', error.message);
  });
  res.status(202).json({ job: publicRubricJob(job) });
});

app.get('/api/rubric-jobs/:id', validId, async (req, res) => {
  const job = await prisma.rubricJob.findUnique({ where: { id: req.params.id } });
  if (!job) return res.status(404).json({ message: 'Rubric job not found.' });
  res.json({ job: publicRubricJob(job) });
});

app.get('/api/assessments/:id/rubric-jobs/latest', validId, async (req, res) => {
  const draft = await getDraft(req.params.id);
  if (!draft) return res.status(404).json({ message: 'Draft not found.' });
  const job = await prisma.rubricJob.findFirst({
    where: { assessmentId: draft.id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }]
  });
  res.json({ job: publicRubricJob(job) });
});

app.put('/api/assessments/:id/rubrics', validId, validPaperVersion, async (req, res) => {
  const { paperId, revision, rubrics, approve } = req.body;
  if (typeof approve !== 'boolean') return res.status(400).json({ message: 'An approval flag is required.' });
  const paper = await saveRubrics(req.params.id, paperId, revision, rubrics, approve);
  res.json({ paper });
});

// Export only the requested saved revision, with answers restricted to the teacher version.
app.get('/api/assessments/:id/paper/export', validId, async (req, res) => {
  const { version, paperId, revision } = req.query;
  if (!['student', 'teacher'].includes(version) || typeof paperId !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(paperId) ||
      typeof revision !== 'string' || !/^[1-9]\d*$/.test(revision) ||
      !Number.isSafeInteger(Number(revision))) {
    return res.status(400).json({ message: 'A valid version, paper ID and revision are required.' });
  }
  const paper = await getPaperForExport(req.params.id, paperId, Number(revision));
  const pdf = await renderPaperPdf(paper, version);
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename="${exportFilename(paper, version)}"`,
    'Cache-Control': 'no-store'
  });
  res.send(pdf);
});

// Validate and save paper edits against the current revision.
app.put('/api/assessments/:id/paper', validId, async (req, res) => {
  const { paperId, revision, questions } = req.body ?? {};
  if (typeof paperId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(paperId) ||
      !Number.isSafeInteger(revision) || revision < 1) {
    return res.status(400).json({ message: 'A paper ID and valid revision are required.' });
  }
  const draft = await getDraft(req.params.id);
  if (!draft?.paper || draft.paper.id !== paperId) {
    return res.status(404).json({ message: 'Paper not found for this assessment.' });
  }
  let validated;
  try {
    if (!Array.isArray(questions)) throw new Error('Questions are required.');
    const ids = questions.map(q => q?.id);
    if (ids.some(id => id !== undefined && (typeof id !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)))) {
      throw new Error('Invalid question ID.');
    }
    validated = validateQuestions({ questions: questions.map(({ id, ...q }) => q) }, draft.paper.source.marks)
      .map((q, i) => ids[i] ? { ...q, id: ids[i] } : q);
  } catch (error) {
    return res.status(400).json({ message: error.message });
  }
  const paper = await updatePaper(draft.id, paperId, revision, validated);
  res.json({ paper });
});

app.use((error, req, res, next) => {
  if (error instanceof PaperError) return res.status(error.status).json({ message: error.message });
  if (error instanceof GenerationError) return res.status(error.status).json({ message: error.message });
  if (error.type === 'entity.parse.failed') return res.status(400).json({ message: 'Invalid JSON.' });
  if (error.type === 'entity.too.large') return res.status(413).json({ message: 'Request is too large.' });
  console.error(error);
  res.status(500).json({ message: 'The server could not complete the request.' });
});

export default app;
