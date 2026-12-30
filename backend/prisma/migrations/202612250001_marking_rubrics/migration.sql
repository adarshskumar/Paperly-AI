ALTER TABLE "question_papers" ADD COLUMN "rubric_approved_at" TIMESTAMPTZ(6);
ALTER TABLE "questions" ADD COLUMN "rubric_criteria" JSONB;

CREATE TABLE "rubric_jobs" (
  "id" UUID NOT NULL,
  "assessment_id" UUID NOT NULL,
  "paper_id" UUID NOT NULL,
  "expected_revision" INTEGER NOT NULL,
  "source" JSONB NOT NULL,
  "result" JSONB,
  "status" "GenerationStatus" NOT NULL DEFAULT 'QUEUED',
  "stage" TEXT NOT NULL DEFAULT 'waiting',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "attempt_token" UUID,
  "message" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "rubric_jobs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "rubric_jobs_assessment_id_fkey" FOREIGN KEY ("assessment_id")
    REFERENCES "assessment_drafts"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "rubric_jobs_assessment_id_created_at_idx" ON "rubric_jobs"("assessment_id", "created_at");
CREATE UNIQUE INDEX "rubric_jobs_one_active" ON "rubric_jobs"("paper_id")
  WHERE "status" IN ('QUEUED', 'RUNNING', 'RETRYING');
