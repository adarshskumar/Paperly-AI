# PaperlyAI

React and Vite frontend, Express API, Prisma ORM and PostgreSQL storage.

## Local setup

Use Node.js 22.12 or later. Create a PostgreSQL database named paperlyai, or use your own database name. Set DATABASE_URL in backend/.env to your local connection string. The example file shows the format.

From the backend directory, install dependencies and prepare the database.

~~~sh
npm install
npm run db:generate
npm run db:migrate
npm run db:seed
npm run dev
~~~

The seed creates the example assessment once. Running it again keeps the existing example record.

In a second terminal, from the frontend directory, run

~~~sh
npm install
npm run dev
~~~

Open the URL printed by Vite. Express listens on port 3001 by default. Vite forwards /api requests to Express.

## Code map

- frontend/src/App.jsx manages the form and draft list.
- frontend/src/api.js sends API requests.
- frontend/src/validation.js validates form data using the shared JSON Schema.
- backend/src/schemas/assessment.schema.json defines the assessment input rules.
- backend/src/app.js defines Express routes and validates requests.
- backend/src/db/prisma.js connects Prisma Client to PostgreSQL.
- backend/src/db/drafts.js creates, reads and updates drafts through Prisma.
- backend/prisma/schema.prisma defines the database model.
- backend/prisma/migrations contains the SQL migration history.
- backend/prisma/seed.js creates the example assessment.

## API

- POST /api/assessments creates a draft.
- GET /api/assessments lists drafts.
- GET /api/assessments/:id opens a draft.
- PUT /api/assessments/:id updates a draft.
- POST /api/assessments/preview validates input without saving it.

Drafts require subject, grade, topic and integer marks from 1 to 1000. All users currently share the same draft list.

## Browse the database

From backend, run npm run db:studio to open Prisma Studio.

## Generate a question paper

Add your Gemini API key as GEMINI_API_KEY in backend/.env. GEMINI_MODEL can override the default model. Create a key in Google AI Studio, then restart the backend.

Save an assessment in the frontend and select Generate questions. The API sends the saved subject, grade, topic and marks to Gemini, validates the returned questions, and saves the paper in PostgreSQL. Open a saved draft to see its paper and toggle answers. Regenerating replaces the previous paper after confirmation.

Generation runs in a BullMQ worker. The API returns a job immediately and the frontend polls for its status. The worker checks format, duplicate question text, multiple choice options and total marks. Teachers should review the accuracy and suitability of generated questions.

## Generation code

- backend/src/services/gemini.js calls Gemini with a JSON response schema.
- backend/src/schemas/questions.schema.json describes the generated format.
- backend/src/services/questionValidation.js checks the output before saving.
- backend/src/db/papers.js saves the paper and questions in a transaction.
- backend/prisma/schema.prisma defines the paper and question models.
- frontend/src/components/QuestionPaper.jsx displays questions and answers.

## Edit a question paper

Open a saved assessment with a generated paper. Edit questions, options, answers and marks, or add, remove and reorder questions. Save changes when the marks match the original paper total. Discard changes restores the last saved version.

The editor sends PUT /api/assessments/:id/paper with paperId, revision and the ordered questions. A conflicting revision returns HTTP 409. Reopen the assessment to load the latest version after preserving any local edits you want to keep.

Apply the revision migration and regenerate Prisma Client after updating the project.

~~~sh
npm run db:migrate
npm run db:generate
~~~

## Run background generation locally

Start your local Redis service and PostgreSQL. On macOS with Homebrew, run `brew services start redis`, or run `redis-server` in a separate terminal. Check Redis with `redis-cli ping`, which should return PONG.

The backend reads REDIS_URL from .env and defaults to redis://localhost:6379. Configure GEMINI_API_KEY for live generation.

After installing backend dependencies, run the migrations and generate Prisma Client from the backend directory.

~~~sh
npm run db:migrate
npm run db:generate
~~~

Run these commands in separate terminals from their respective directories.

~~~sh
# backend
npm run dev
~~~

~~~sh
# backend
npm run worker:dev
~~~

~~~sh
# frontend
npm run dev
~~~

Use npm run worker for a worker without file watching. The worker reconciles pending database jobs every ten seconds and retries temporary failures up to three attempts. Generation status remains in PostgreSQL across page refreshes. Select an assessment to resume its status view.

The API returns HTTP 202 from POST /api/assessments/:id/generate. GET /api/generation-jobs/:id returns status and progress. GET /api/assessments/:id/generation-jobs/latest retrieves the latest job.

Run npm test in each directory to run the tests. Backend integration tests require local PostgreSQL and Redis and use a separate temporary queue and assessment records.

To exercise an isolated Redis restart, run `RUN_REDIS_RECOVERY_TEST=1 npm test` from backend. This optional test requires the redis-server executable.

## Live generation progress

The API serves Socket.IO on the same origin as the HTTP API. Vite forwards /socket.io during development. The worker publishes progress changes through Redis, and the browser retrieves the latest persisted job status when notified.

The editor shows a stage timeline. When the socket disconnects, the browser checks the status every two seconds. After reconnection it subscribes again and refreshes the status. A 15 second check while connected also recovers missed notifications.

Run npm test in backend and frontend to check the socket, polling and editor flows. The backend tests require local Redis and PostgreSQL.

## Export a saved paper as PDF

Open a saved assessment and choose **Download Student PDF** or **Download Teacher PDF** in the question editor. Save or discard question edits first. The student copy includes questions, options and marks with space for written answers. The teacher copy includes questions and answer keys. Both use A4 pages and the saved paper's assessment details.

The API generates PDFs on demand using PDFKit. No export files or database migrations are needed. The bundled Noto Sans font is provided under the SIL Open Font License in `backend/src/assets/fonts/LICENSE.txt`. It supports Latin, Greek and Cyrillic text. Other scripts may require additional fonts.

The endpoint is `GET /api/assessments/:id/paper/export` with query parameters `version=student|teacher`, `paperId` and `revision`. It returns a PDF download. If the saved paper changed, the API returns 409 and the teacher should reopen the assessment.

## AI marking rubrics

Apply the migration and regenerate Prisma Client from `backend`.

~~~sh
npm run db:migrate
npm run db:generate
~~~

Start or restart the API and worker with `npm run dev` and `npm run worker:dev` in separate backend terminals. Redis, PostgreSQL and `GEMINI_API_KEY` are required for generation.

Open a saved paper and select **Generate Rubrics**. After generation, select **Review generated rubrics** to edit criterion descriptions, marks and partial-credit guidance. Save an incomplete draft or select **Approve All Rubrics** when each written question’s criteria total its marks. Only approved rubrics appear in the teacher PDF. MCQs retain their existing answer keys.

Question reordering preserves rubrics. Changing a written question’s grading content clears its rubric and paper approval. Generated candidates never replace saved rubrics until a teacher saves or approves them.

## Student answer evaluation

Apply the migration and regenerate Prisma Client from `backend`, then restart the API and worker.

~~~sh
npm run db:migrate
npm run db:generate
npm run dev
# In a separate backend terminal
npm run worker:dev
~~~

Open a saved assessment, approve its written-question rubrics, and select **Submissions**. Add a student name and answers, save, then select **Evaluate answers**. Review and adjust criterion marks and feedback before selecting **Finalize marks**. Finalized submissions are read-only and offer a feedback PDF.

MCQs are scored against the saved answer key. Written answers are sent to Gemini for suggestions, so configure `GEMINI_API_KEY` and review your school's student-data policies first. The app does not send the student-name field to Gemini. Each submission retains a snapshot of its assessment and approved rubrics.

This local workspace has no user authentication or access controls. Add appropriate teacher access controls and data-retention procedures before using real student records in a shared deployment.

## Publish assessments and review a class

Apply the latest Prisma migration and regenerate the client from `backend` with `npm run db:migrate` and `npm run db:generate`. Restart the API, worker and frontend.

1. Save a paper and approve any written-question rubrics.
2. Open **Submissions** and select **Publish assessment**.
3. Share the student link. Students enter their name and answers directly.
4. Use **Evaluate all ready** or select individual rows. Review and finalize marks for each student from the dashboard.

Published links use an immutable paper snapshot. Publishing a newer revision closes the previous link; existing submissions remain available. The dashboard refreshes incoming submissions and job statuses periodically. For classroom access, the frontend URL must be reachable by student devices.

This is a local prototype without teacher or student accounts. Use fictional data until appropriate access controls and student-data policies are in place. Student names are self-reported.

## CSV student import

From **Submissions**, select **Import CSV**. Download the template or paste a UTF-8 CSV. The header must contain `student_name` and one column per question (`Q1`, `Q2`, etc.). Columns can be reordered. MCQs accept A–D or exact option text. Blank answers are allowed, but each row needs a student name and at least one answer.

Select **Validate and preview** to inspect row errors and repeated-name warnings. Fix all errors before importing. The import is atomic and retries of the same preview do not create duplicate submissions. Each file supports up to 500 student rows and 512 KB. Imported submissions appear as ready to evaluate.

Apply the CSV migration with `npm run db:migrate` and regenerate the Prisma client with `npm run db:generate` from `backend` when updating another environment.

### Milestone 10A — Teaching library

The sidebar's **Teaching library** lets teachers upload, search, download, edit details and delete teaching documents. Supported formats are PDF, DOCX, TXT and Markdown, up to 50 MB per file. Title, subject and grade are required.

After pulling the changes, run from `backend`:

```sh
npm run db:generate
npm run db:migrate
```

Uploads use multipart/form-data. Files and metadata are stored in PostgreSQL. The library is currently shared across the workspace. Document extraction, embeddings and retrieval are planned for later milestones. Use non-sensitive teaching materials until account-level access is available.
