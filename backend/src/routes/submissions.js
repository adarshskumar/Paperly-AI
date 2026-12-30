import { Router } from 'express';
import { PaperError } from '../db/papers.js';
import { prisma } from '../db/prisma.js';
import { listSubmissions, getSubmission, createSubmission, updateSubmission, saveReview,
  requestEvaluation, publicEvaluationJob } from '../db/submissions.js';
import { evaluationProducer, enqueueEvaluation } from '../queue/evaluationQueue.js';
import { notifyGenerationChanged, notifySubmissionChanged } from '../realtime/generationEvents.js';
import { renderFeedbackPdf } from '../services/feedbackPdf.js';

const router = Router();
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function validId(req, res, next) {
  if (!uuid.test(req.params.id)) return res.status(400).json({ message: 'Invalid ID.' });
  next();
}
function version(req, res, next) {
  if (!Number.isSafeInteger(req.body?.revision) || req.body.revision < 1) {
    return res.status(400).json({ message: 'A valid revision is required.' });
  }
  next();
}

router.get('/assessments/:id/submissions', validId, async (req, res) => {
  if (!await prisma.assessmentDraft.findUnique({ where: { id: req.params.id }, select: { id: true } })) {
    throw new PaperError(404, 'Assessment not found.');
  }
  res.json({ submissions: await listSubmissions(req.params.id) });
});
router.post('/assessments/:id/submissions', validId, version, async (req, res) => {
  const { paperId, revision, studentName, answers } = req.body;
  if (typeof paperId !== 'string' || !uuid.test(paperId)) throw new PaperError(400, 'A valid paper ID is required.');
  const submission = await createSubmission(req.params.id, paperId, revision, studentName, answers);
  void notifySubmissionChanged(req.params.id);
  res.status(201).json({ submission });
});
router.get('/submissions/:id', validId, async (req, res) => {
  res.json({ submission: await getSubmission(req.params.id) });
});
router.put('/submissions/:id', validId, version, async (req, res) => {
  const { revision, studentName, answers } = req.body;
  const submission = await updateSubmission(req.params.id, revision, studentName, answers);
  void notifySubmissionChanged(submission.assessmentId);
  res.json({ submission });
});
router.post('/submissions/:id/evaluate', validId, version, async (req, res) => {
  const job = await requestEvaluation(req.params.id, req.body.revision);
  const sub = await getSubmission(req.params.id);
  void notifyGenerationChanged(job.id, sub.assessmentId);
  void notifySubmissionChanged(sub.assessmentId);
  void enqueueEvaluation(evaluationProducer().queue, job.id).catch(error => console.error('Evaluation enqueue deferred:', error.message));
  res.status(202).json({ job: publicEvaluationJob(job) });
});
router.get('/evaluation-jobs/:id', validId, async (req, res) => {
  const job = await prisma.evaluationJob.findUnique({ where: { id: req.params.id } });
  if (!job) throw new PaperError(404, 'Evaluation job not found.');
  res.json({ job: publicEvaluationJob(job) });
});
router.put('/submissions/:id/review', validId, version, async (req, res) => {
  const { revision, review, finalize } = req.body;
  if (typeof finalize !== 'boolean') throw new PaperError(400, 'A finalize flag is required.');
  const submission = await saveReview(req.params.id, revision, review, finalize);
  void notifySubmissionChanged(submission.assessmentId);
  res.json({ submission });
});
router.get('/submissions/:id/feedback.pdf', validId, async (req, res) => {
  const sub = await getSubmission(req.params.id);
  const pdf = await renderFeedbackPdf(sub);
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="student-feedback.pdf"',
    'Cache-Control': 'no-store' }).send(pdf);
});
export default router;
