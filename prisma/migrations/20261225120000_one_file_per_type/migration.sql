-- DropIndex
DROP INDEX "application_file_applicationId_idx";

-- CreateIndex
CREATE UNIQUE INDEX "application_file_applicationId_type_key" ON "application_file"("applicationId", "type");
