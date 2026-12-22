# PaperlyAI backend

Set DATABASE_URL in .env to your local PostgreSQL connection string. See .env.example for the format.

Run npm install, npm run db:generate, npm run db:migrate and npm run db:seed. Start the API with npm run dev.

Prisma Client handles database queries through the PostgreSQL adapter. The schema and migrations live in prisma/. Express validates input with the JSON Schema in src/schemas/.
