CREATE TYPE "GenerationStatus" AS ENUM ('QUEUED', 'RUNNING', 'RETRYING', 'COMPLETED', 'FAILED');
CREATE TABLE "generation_jobs" (
  "id" UUID NOT NULL,
  "assessment_id" UUID NOT NULL,
  "status" "GenerationStatus" NOT NULL DEFAULT 'QUEUED',
  "stage" TEXT NOT NULL DEFAULT 'waiting',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "source" JSONB NOT NULL,
  "draft_updated_at" TIMESTAMPTZ(6) NOT NULL,
  "expected_paper_id" UUID,
  "expected_revision" INTEGER,
  "result_paper_id" UUID,
  "attempt_token" UUID,
  "message" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "generation_jobs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "generation_jobs_assessment_id_fkey" FOREIGN KEY ("assessment_id") REFERENCES "assessment_drafts"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "generation_jobs_assessment_id_created_at_idx" ON "generation_jobs"("assessment_id", "created_at");
CREATE UNIQUE INDEX "generation_jobs_one_active" ON "generation_jobs"("assessment_id")
  WHERE "status" IN ('QUEUED', 'RUNNING', 'RETRYING');
