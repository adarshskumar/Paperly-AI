import { Router } from 'express';
import { prisma } from '../db/prisma.js';
import { randomUUID } from 'node:crypto';
import { PaperError } from '../db/papers.js';
import { currentPublication, publishAssessment, closePublication, getStudentPaper,
  submitPublished, requestBulkEvaluations } from '../db/publications.js';
import { evaluationProducer, enqueueEvaluation } from '../queue/evaluationQueue.js';
import { notifyGenerationChanged, notifySubmissionChanged } from '../realtime/generationEvents.js';

const router = Router();
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function ids(req, res, next) {
  if (Object.values(req.params).some(id => !uuid.test(id))) throw new PaperError(400, 'Invalid ID.');
  next();
}
router.get('/assessments/:id/publication', ids, async (req, res) => {
  res.json({ publication: await currentPublication(req.params.id) });
});
router.post('/assessments/:id/publication', ids, async (req, res) => {
  const { paperId, revision } = req.body ?? {};
  if (typeof paperId !== 'string' || !uuid.test(paperId) || !Number.isSafeInteger(revision) || revision < 1) {
    throw new PaperError(400, 'A valid paper ID and revision are required.');
  }
  res.status(201).json({ publication: await publishAssessment(req.params.id, paperId, revision) });
});
router.post('/assessments/:id/publications/:publicationId/close', ids, async (req, res) => {
  await closePublication(req.params.id, req.params.publicationId);
  res.json({ closed: true });
});
router.get('/publications/:id', ids, async (req, res) => {
  res.set('Cache-Control', 'no-store').json({ paper: await getStudentPaper(req.params.id), submissionKey: randomUUID() });
});
router.post('/publications/:id/submissions', ids, async (req, res) => {
  const { submissionKey, studentName, answers } = req.body ?? {};
  if (typeof submissionKey !== 'string' || !uuid.test(submissionKey)) throw new PaperError(400, 'A valid submission reference is required.');
  const result = await submitPublished(req.params.id, submissionKey, studentName, answers);
  void prisma.assessmentPublication.findUnique({ where: { id: req.params.id }, select: { assessmentId: true } })
    .then(pub => pub && notifySubmissionChanged(pub.assessmentId))
    .catch(error => console.error('Submission notification deferred:', error.message));
  res.status(201).json(result);
});
router.post('/assessments/:id/evaluations/bulk', ids, async (req, res) => {
  const results = await requestBulkEvaluations(req.params.id, req.body?.submissions);
  for (const result of results) {
    if (!result.jobId) continue;
    void notifyGenerationChanged(result.jobId, req.params.id);
    void notifySubmissionChanged(req.params.id);
    void enqueueEvaluation(evaluationProducer().queue, result.jobId).catch(error =>
      console.error('Evaluation enqueue deferred:', error.message));
  }
  res.status(202).json({ results });
});
export default router;
