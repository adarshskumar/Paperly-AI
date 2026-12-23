CREATE TYPE "QuestionType" AS ENUM ('MCQ', 'SHORT_ANSWER', 'LONG_ANSWER');
CREATE TYPE "Difficulty" AS ENUM ('EASY', 'MEDIUM', 'HARD');

CREATE TABLE "question_papers" (
  "id" UUID NOT NULL,
  "assessment_id" UUID NOT NULL,
  "source" JSONB NOT NULL,
  "model" TEXT NOT NULL,
  "generated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "question_papers_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "question_papers_assessment_id_fkey" FOREIGN KEY ("assessment_id") REFERENCES "assessment_drafts"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "question_papers_assessment_id_key" ON "question_papers"("assessment_id");

CREATE TABLE "questions" (
  "id" UUID NOT NULL,
  "paper_id" UUID NOT NULL,
  "position" INTEGER NOT NULL,
  "question" TEXT NOT NULL,
  "type" "QuestionType" NOT NULL,
  "difficulty" "Difficulty" NOT NULL,
  "marks" INTEGER NOT NULL CHECK ("marks" > 0),
  "answer" TEXT NOT NULL,
  "options" TEXT[] NOT NULL,
  CONSTRAINT "questions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "questions_paper_id_fkey" FOREIGN KEY ("paper_id") REFERENCES "question_papers"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "questions_paper_id_position_key" ON "questions"("paper_id", "position");
