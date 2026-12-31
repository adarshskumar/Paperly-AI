CREATE TABLE "teaching_documents" (
  "id" UUID NOT NULL,
  "title" TEXT NOT NULL,
  "subject" TEXT NOT NULL,
  "grade" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "file_name" TEXT NOT NULL,
  "media_type" TEXT NOT NULL,
  "size_bytes" INTEGER NOT NULL,
  "content" BYTEA NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "teaching_documents_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "teaching_documents_created_at_idx" ON "teaching_documents"("created_at");
