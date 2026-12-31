CREATE TABLE "csv_imports" (
  "id" UUID NOT NULL, "assessment_id" UUID NOT NULL, "paper_id" UUID NOT NULL,
  "revision" INTEGER NOT NULL, "fingerprint" TEXT NOT NULL, "row_count" INTEGER NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"), FOREIGN KEY ("assessment_id") REFERENCES "assessment_drafts"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "csv_imports_assessment_id_created_at_idx" ON "csv_imports"("assessment_id", "created_at");
ALTER TABLE "student_submissions" ADD COLUMN "csv_import_id" UUID;
ALTER TABLE "student_submissions" ADD CONSTRAINT "student_submissions_csv_import_id_fkey"
  FOREIGN KEY ("csv_import_id") REFERENCES "csv_imports"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "student_submissions_csv_import_id_idx" ON "student_submissions"("csv_import_id");
