CREATE TABLE "assessment_publications" (
  "id" UUID NOT NULL, "assessment_id" UUID NOT NULL, "snapshot" JSONB NOT NULL,
  "closed_at" TIMESTAMPTZ(6), "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"), FOREIGN KEY ("assessment_id") REFERENCES "assessment_drafts"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "assessment_publications_assessment_id_created_at_idx" ON "assessment_publications"("assessment_id", "created_at");
CREATE UNIQUE INDEX "assessment_publications_one_open" ON "assessment_publications"("assessment_id") WHERE "closed_at" IS NULL;
ALTER TABLE "student_submissions" ADD COLUMN "publication_id" UUID, ADD COLUMN "submission_key" UUID;
ALTER TABLE "student_submissions" ADD CONSTRAINT "student_submissions_publication_id_fkey"
  FOREIGN KEY ("publication_id") REFERENCES "assessment_publications"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE UNIQUE INDEX "student_submissions_publication_id_submission_key_key" ON "student_submissions"("publication_id", "submission_key");
