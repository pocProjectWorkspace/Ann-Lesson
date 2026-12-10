-- AlterTable
ALTER TABLE "AiUsage" ADD COLUMN     "audience" TEXT NOT NULL DEFAULT 'staff';

-- AlterTable
ALTER TABLE "LessonFile" ADD COLUMN     "pageCount" INTEGER;

-- CreateTable
CREATE TABLE "AiJob" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "param" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "createdBy" TEXT,
    "runAfter" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiJob_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AiJob_status_runAfter_idx" ON "AiJob"("status", "runAfter");

-- CreateIndex
CREATE INDEX "AiJob_schoolId_kind_param_idx" ON "AiJob"("schoolId", "kind", "param");

-- CreateIndex
CREATE UNIQUE INDEX "AiJob_kind_targetId_param_key" ON "AiJob"("kind", "targetId", "param");
