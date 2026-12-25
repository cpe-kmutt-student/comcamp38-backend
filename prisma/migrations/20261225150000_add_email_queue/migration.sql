-- CreateEnum
CREATE TYPE "EmailType" AS ENUM ('application_received');

-- CreateEnum
CREATE TYPE "EmailStatus" AS ENUM ('pending', 'sent', 'failed');

-- CreateTable
CREATE TABLE "email_job" (
    "id" TEXT NOT NULL,
    "type" "EmailType" NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "EmailStatus" NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastError" TEXT,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "email_job_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "email_job_status_nextAttemptAt_idx" ON "email_job"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "email_job_sentAt_idx" ON "email_job"("sentAt");

-- CreateIndex
CREATE UNIQUE INDEX "email_job_userId_type_key" ON "email_job"("userId", "type");

-- AddForeignKey
ALTER TABLE "email_job" ADD CONSTRAINT "email_job_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

