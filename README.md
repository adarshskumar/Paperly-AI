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

Generation runs during the HTTP request. The current checks cover format, duplicate question text, multiple choice options and total marks. Teachers should review the accuracy and suitability of generated questions.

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
