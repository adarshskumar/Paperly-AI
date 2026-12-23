import { prisma } from './prisma.js';

// This file contains database operations

export function createDraft({ subject, grade, topic, marks }) { // Creates a database record -- save it through prisma
  return prisma.assessmentDraft.create({ data: { subject, grade, topic, marks } });
}

export function listDrafts() { // Returns drafts with the most recently updated first
  return prisma.assessmentDraft.findMany({ orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }] });
}

export function getDraft(id) {
  return prisma.assessmentDraft.findUnique({
    where: { id },
    include: { paper: { include: { questions: { orderBy: { position: 'asc' } } } } }
  });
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
