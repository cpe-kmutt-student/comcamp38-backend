-- CreateEnum
CREATE TYPE "HelpStatus" AS ENUM ('open', 'answered');

-- AlterEnum
ALTER TYPE "EmailType" ADD VALUE 'help_replied';

-- DropIndex
DROP INDEX "email_job_userId_type_key";

-- CreateTable
CREATE TABLE "help_request" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "HelpStatus" NOT NULL DEFAULT 'open',
    "message" TEXT NOT NULL,
    "reply" TEXT,
    "repliedById" TEXT,
    "repliedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "help_request_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "camp_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "openAt" TIMESTAMP(3),
    "closeAt" TIMESTAMP(3),
    "announceAt" TIMESTAMP(3),
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "camp_settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "help_request_status_createdAt_idx" ON "help_request"("status", "createdAt");

-- CreateIndex
CREATE INDEX "help_request_userId_idx" ON "help_request"("userId");

-- CreateIndex
CREATE INDEX "email_job_userId_idx" ON "email_job"("userId");

-- AddForeignKey
ALTER TABLE "help_request" ADD CONSTRAINT "help_request_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "help_request" ADD CONSTRAINT "help_request_repliedById_fkey" FOREIGN KEY ("repliedById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "camp_settings" ADD CONSTRAINT "camp_settings_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

