import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

if (!process.env.DATABASE_URL) { // DATABASE_URL contains the connection information for PostgreSQL.
  throw new Error('Set DATABASE_URL in backend/.env.');
}

// This creates the shared Prisma Client.
const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL }); // The PostgreSQL adapter lets Prisma communicate with the database.
export const prisma = new PrismaClient({ adapter });
