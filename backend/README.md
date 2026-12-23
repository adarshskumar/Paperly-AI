# PaperlyAI backend

Set DATABASE_URL, REDIS_URL and GEMINI_API_KEY in .env. See .env.example for the format.

Run npm install, npm run db:generate and npm run db:migrate. Start the API with npm run dev and the worker with npm run worker:dev in another terminal. Use npm run worker for the non-watching process.

PostgreSQL stores assessment papers and generation history. Redis schedules BullMQ jobs. The worker reconciles pending jobs after interruptions.

See the root README for frontend setup and API routes.
