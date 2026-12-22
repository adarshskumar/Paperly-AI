import { prisma } from './prisma.js';

export function createDraft({ subject, grade, topic, marks }) {
  return prisma.assessmentDraft.create({ data: { subject, grade, topic, marks } });
}

export function listDrafts() {
  return prisma.assessmentDraft.findMany({ orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }] });
}

export function getDraft(id) {
  return prisma.assessmentDraft.findUnique({ where: { id } });
}

export async function updateDraft(id, { subject, grade, topic, marks }) {
  try {
    return await prisma.assessmentDraft.update({
      where: { id },
      data: { subject, grade, topic, marks }
    });
  } catch (error) {
    if (error.code === 'P2025') return null;
    throw error;
  }
}
