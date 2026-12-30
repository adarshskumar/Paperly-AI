CREATE TYPE "SubmissionStatus" AS ENUM ('DRAFT', 'REVIEW', 'FINALIZED');
CREATE TABLE "student_submissions" (
  "id" UUID NOT NULL, "assessment_id" UUID NOT NULL, "student_name" TEXT NOT NULL,
  "snapshot" JSONB NOT NULL, "answers" JSONB NOT NULL, "suggestion" JSONB, "review" JSONB,
  "status" "SubmissionStatus" NOT NULL DEFAULT 'DRAFT', "revision" INTEGER NOT NULL DEFAULT 1,
  "finalized_at" TIMESTAMPTZ(6), "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL, PRIMARY KEY ("id"),
  FOREIGN KEY ("assessment_id") REFERENCES "assessment_drafts"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "student_submissions_assessment_id_created_at_idx" ON "student_submissions"("assessment_id", "created_at");
CREATE TABLE "evaluation_jobs" (
  "id" UUID NOT NULL, "submission_id" UUID NOT NULL, "expected_revision" INTEGER NOT NULL,
  "status" "GenerationStatus" NOT NULL DEFAULT 'QUEUED', "stage" TEXT NOT NULL DEFAULT 'waiting',
  "attempts" INTEGER NOT NULL DEFAULT 0, "attempt_token" UUID, "message" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updated_at" TIMESTAMPTZ(6) NOT NULL,
  PRIMARY KEY ("id"),
  FOREIGN KEY ("submission_id") REFERENCES "student_submissions"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "evaluation_jobs_submission_id_created_at_idx" ON "evaluation_jobs"("submission_id", "created_at");
CREATE UNIQUE INDEX "evaluation_jobs_one_active" ON "evaluation_jobs"("submission_id")
  WHERE "status" IN ('QUEUED', 'RUNNING', 'RETRYING');
