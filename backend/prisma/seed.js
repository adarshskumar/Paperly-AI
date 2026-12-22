import { prisma } from '../src/db/prisma.js';

try {
  const draft = await prisma.assessmentDraft.upsert({
    where: { id: '00000000-0000-4000-8000-000000000001' },
    update: {},
    create: {
      id: '00000000-0000-4000-8000-000000000001',
      subject: 'Science',
      grade: 'Grade 8',
      topic: 'Photosynthesis',
      marks: 40
    }
  });
  console.log('First assessment:', JSON.stringify(draft, null, 2));
} finally {
  await prisma.$disconnect();
}
