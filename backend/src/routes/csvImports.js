import { Router } from 'express';
import { PaperError } from '../db/papers.js';
import { previewImport, importCsv } from '../db/csvImports.js';
import { notifySubmissionChanged } from '../realtime/generationEvents.js';

const router = Router();
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function validateRequest(req, res, next) {
  const { paperId, revision, csv } = req.body ?? {};
  if (!uuid.test(req.params.id) || typeof paperId !== 'string' || !uuid.test(paperId) ||
      !Number.isSafeInteger(revision) || revision < 1 || typeof csv !== 'string') {
    throw new PaperError(400, 'A valid assessment, paper revision and CSV are required.');
  }
  next();
}
router.post('/assessments/:id/csv-import/preview', validateRequest, async (req, res) => {
  const { paperId, revision, csv } = req.body;
  res.json({ preview: await previewImport(req.params.id, paperId, revision, csv) });
});
router.post('/assessments/:id/csv-import', validateRequest, async (req, res) => {
  const { paperId, revision, csv, importId } = req.body;
  if (typeof importId !== 'string' || !uuid.test(importId)) throw new PaperError(400, 'Preview the CSV before importing.');
  const result = await importCsv(req.params.id, paperId, revision, importId, csv);
  void notifySubmissionChanged(req.params.id);
  res.status(201).json(result);
});
export default router;
