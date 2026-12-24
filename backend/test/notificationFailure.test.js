import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';

test('generation completes when Redis notifications are unavailable', async () => {
  const listener = createServer();
  await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve));
  const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  process.env.REDIS_URL = 'redis://127.0.0.1:' + port;
  const { prisma } = await import('../src/db/prisma.js');
  const { requestGeneration } = await import('../src/jobs/generationJobs.js');
  const { processGeneration } = await import('../src/jobs/processGeneration.js');
  const { closeGenerationPublisher } = await import('../src/realtime/generationEvents.js');
  let draft;
  try {
    draft = await prisma.assessmentDraft.create({ data: { subject: 'Math', grade: 'Grade 5', topic: 'Fractions', marks: 4 } });
    const job = await requestGeneration({ ...draft, paper: null });
    await processGeneration(job.id, async () => ({
      model: 'stub',
      questions: [{ question: 'One half plus one half?', type: 'SHORT_ANSWER',
        difficulty: 'EASY', marks: 4, answer: 'One', options: [] }]
    }));
    assert.equal((await prisma.generationJob.findUnique({ where: { id: job.id } })).status, 'COMPLETED');
    assert.ok(await prisma.questionPaper.findUnique({ where: { assessmentId: draft.id } }));
  } finally {
    await closeGenerationPublisher();
    if (draft) await prisma.assessmentDraft.delete({ where: { id: draft.id } });
    await prisma.$disconnect();
  }
});
