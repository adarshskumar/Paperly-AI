import { Router, json } from 'express';
import multer from 'multer';
import { prisma } from '../db/prisma.js';
import { documentMetadata, validateDocumentFile, MAX_DOCUMENT_BYTES } from '../services/teachingDocuments.js';

const router = Router();
const metadata = {
  id: true, title: true, subject: true, grade: true, description: true,
  fileName: true, mediaType: true, sizeBytes: true, createdAt: true, updatedAt: true
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
router.param('id', (req, res, next, id) => uuid.test(id) ? next() : res.status(400).json({ message: 'Invalid document ID.' }));

// List documents
router.get('/teaching-documents', async (req, res) => {
  const documents = await prisma.teachingDocument.findMany({ select: metadata, orderBy: { createdAt: 'desc' } });
  res.json({ documents });
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_DOCUMENT_BYTES + 1, files: 1, fields: 4, parts: 6, fieldSize: 4096 },
  defParamCharset: 'utf8'
}).single('file');

function receiveDocument(req, res, next) {
  upload(req, res, error => {
    if (!error) return next();
    if (error.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ message: 'File exceeds 50 MB.' });
    return res.status(400).json({ message: 'Could not read the multipart upload.' });
  });
}

// upload document
router.post('/teaching-documents', receiveDocument, async (req, res) => {
  let data;
  try { data = { ...documentMetadata(req.body), ...validateDocumentFile(req.file) }; }
  catch (error) { return res.status(400).json({ message: error.message }); }
  const document = await prisma.teachingDocument.create({ data, select: metadata });
  res.status(201).json({ document });
});

// update the document metadata in postgresql. the existing file stays unchanged.
router.put('/teaching-documents/:id', json({ limit: '8kb' }), async (req, res) => {
  let data;
  try { data = documentMetadata(req.body); }
  catch (error) { return res.status(400).json({ message: error.message }); }
  const updated = await prisma.teachingDocument.updateMany({ where: { id: req.params.id }, data });
  if (!updated.count) return res.status(404).json({ message: 'Document not found.' });
  const document = await prisma.teachingDocument.findUnique({ where: { id: req.params.id }, select: metadata });
  res.json({ document });
});

// Download file
router.get('/teaching-documents/:id/file', async (req, res) => {
  const document = await prisma.teachingDocument.findUnique({ where: { id: req.params.id }, select: { fileName: true, mediaType: true, content: true } });
  if (!document) return res.status(404).json({ message: 'Document not found.' });
  res.attachment(document.fileName);
  res.type(document.mediaType).send(Buffer.from(document.content));
});

router.delete('/teaching-documents/:id', async (req, res) => {
  const deleted = await prisma.teachingDocument.deleteMany({ where: { id: req.params.id } });
  if (!deleted.count) return res.status(404).json({ message: 'Document not found.' });
  res.status(204).end();
});

export default router;
