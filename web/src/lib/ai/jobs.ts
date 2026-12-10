import "server-only";
import type { AiJob } from "@prisma/client";
import { db } from "../db";
import { className } from "../data";
import { notifyUsers } from "../notify";
import { reportError } from "../report-error";
import { AiError } from "./client";
import { draftParentReport } from "./parent-reports";
import { buildWeeklySummary } from "./weekly-summary";
import { monthLabel } from "./periods";
import { jobOutcome, reportParam, type JobKind } from "./job-rules";

/**
 * Background AI work. Whoever wants something done (the scheduler, a teacher pressing
 * "Draft reports") only adds rows to AiJob; this worker claims a few at a time with
 * FOR UPDATE SKIP LOCKED, runs them, and records the outcome. A row whose worker died
 * (redeploy, crash) is picked up again after STALE_MINUTES. Each job is one AI call, so
 * no request ever waits on a whole class, and one child's failure never stops the rest.
 *
 * The loop runs inside the web server (see src/instrumentation.ts). It is safe to run in
 * several processes at once; set AI_WORKER=off where it should not run.
 */
const BATCH = 3;
const TICK_MS = 15_000;
const STALE_MINUTES = 15;

/* ---------------- Enqueueing ---------------- */

async function enqueue(rows: { schoolId: string; kind: JobKind; targetId: string; param: string; createdBy?: string | null; runAfter?: Date }[]) {
  for (const r of rows) {
    const data = { status: "QUEUED", attempts: 0, error: null, lockedAt: null, runAfter: r.runAfter ?? new Date(), createdBy: r.createdBy ?? null };
    // Re-queue a finished job of the same kind, target and period; leave one already waiting or running alone.
    await db.aiJob.upsert({
      where: { kind_targetId_param: { kind: r.kind, targetId: r.targetId, param: r.param } },
      create: { schoolId: r.schoolId, kind: r.kind, targetId: r.targetId, param: r.param, ...data },
      update: {},
    });
    await db.aiJob.updateMany({ where: { kind: r.kind, targetId: r.targetId, param: r.param, status: { in: ["DONE", "FAILED", "SKIPPED"] } }, data });
  }
  kickWorker();
  return rows.length;
}

/** One draft note per child of the class (all children with regenerate), then one "drafts are ready" notice to the teachers. */
export async function enqueueClassReports(classId: string, month: string, opts: { createdBy?: string | null; regenerate?: boolean } = {}) {
  const cls = await db.class.findUnique({ where: { id: classId }, select: { schoolId: true, students: { where: { role: "STUDENT", isActive: true }, select: { id: true } } } });
  if (!cls) return 0;
  const existing = await db.parentReport.findMany({ where: { month, studentId: { in: cls.students.map((s) => s.id) } }, select: { studentId: true, status: true } });
  const skip = new Set(existing.filter((r) => r.status === "SENT" || !opts.regenerate).map((r) => r.studentId));
  const todo = cls.students.filter((s) => !skip.has(s.id));
  if (!todo.length) return 0;
  const param = reportParam(month, !!opts.regenerate);
  const n = await enqueue(todo.map((s) => ({ schoolId: cls.schoolId, kind: "parent-report" as const, targetId: s.id, param, createdBy: opts.createdBy })));
  await enqueue([{ schoolId: cls.schoolId, kind: "notify-reports", targetId: classId, param: month, runAfter: new Date(Date.now() + 30_000) }]);
  return n;
}

export async function enqueueWeeklySummary(classId: string, schoolId: string, week: string) {
  return enqueue([{ schoolId, kind: "weekly-summary", targetId: classId, param: week }]);
}

/** Notes for this class and month still waiting or being written, and ones that failed. */
export async function reportJobsFor(classId: string, month: string) {
  const students = await db.user.findMany({ where: { classId, role: "STUDENT" }, select: { id: true } });
  const where = { kind: "parent-report", targetId: { in: students.map((s) => s.id) }, param: { in: [reportParam(month, false), reportParam(month, true)] } };
  const [pending, failed] = await Promise.all([db.aiJob.count({ where: { ...where, status: { in: ["QUEUED", "RUNNING"] } } }), db.aiJob.findMany({ where: { ...where, status: { in: ["FAILED", "SKIPPED"] } }, select: { targetId: true, error: true } })]);
  return { pending, failed };
}

/* ---------------- Running ---------------- */

/** Claim up to `limit` due jobs, including ones whose worker disappeared. */
async function claim(limit: number): Promise<AiJob[]> {
  return db.$queryRaw<AiJob[]>`
    UPDATE "AiJob" SET status = 'RUNNING', "lockedAt" = now(), attempts = attempts + 1, "updatedAt" = now()
    WHERE id IN (
      SELECT id FROM "AiJob"
      WHERE (status = 'QUEUED' AND "runAfter" <= now())
         OR (status = 'RUNNING' AND "lockedAt" < now() - make_interval(mins => ${STALE_MINUTES}::int))
      ORDER BY "runAfter"
      LIMIT ${limit}::int
      FOR UPDATE SKIP LOCKED
    )
    RETURNING *`;
}

class NotYet extends Error {}

async function perform(job: AiJob) {
  if (job.kind === "parent-report") {
    const { month, regenerate } = parseReportParam(job.param);
    await draftParentReport(job.targetId, month, { userId: job.createdBy, regenerate });
  } else if (job.kind === "weekly-summary") {
    await buildWeeklySummary(job.targetId, { notify: true });
  } else if (job.kind === "notify-reports") {
    const cls = await db.class.findUnique({ where: { id: job.targetId }, select: { id: true, name: true, section: true, teachers: { select: { teacherId: true } }, students: { select: { id: true } } } });
    if (!cls) return;
    const { pending } = await reportJobsFor(cls.id, job.param);
    if (pending) throw new NotYet();
    const drafts = await db.parentReport.count({ where: { month: job.param, status: "DRAFT", studentId: { in: cls.students.map((s) => s.id) } } });
    if (drafts)
      await notifyUsers(
        cls.teachers.map((t) => t.teacherId),
        { title: `Parent reports for ${monthLabel(job.param)} are ready to check`, body: `${drafts} draft${drafts === 1 ? "" : "s"} for ${className(cls)}. Read and send them when you are happy.`, href: `/teacher/classes/${cls.id}/reports?month=${job.param}` },
      );
  }
}

const parseReportParam = (param: string) => ({ month: param.slice(0, 7), regenerate: param.endsWith("!redo") });

async function runOne(job: AiJob) {
  try {
    await perform(job);
    await db.aiJob.update({ where: { id: job.id }, data: { status: "DONE", error: null, lockedAt: null } });
  } catch (e) {
    if (e instanceof NotYet) {
      // Waiting for the class's notes; this wait does not count as an attempt.
      await db.aiJob.update({ where: { id: job.id }, data: { status: "QUEUED", attempts: { decrement: 1 }, lockedAt: null, runAfter: new Date(Date.now() + 60_000) } });
      return;
    }
    const out = jobOutcome(e instanceof AiError ? { aiError: true, retryable: e.retryable } : { aiError: false, retryable: true }, job.attempts);
    if (!(e instanceof AiError)) reportError(e, { where: `ai-job:${job.kind}`, schoolId: job.schoolId, extra: { jobId: job.id } });
    await db.aiJob.update({ where: { id: job.id }, data: { status: out.status, error: (e instanceof Error ? e.message : String(e)).slice(0, 300), lockedAt: null, ...(out.retryInMs ? { runAfter: new Date(Date.now() + out.retryInMs) } : {}) } });
  }
}

/** Run due jobs until there are none or `maxMs` has passed. Returns how many ran. */
export async function runDueJobs(maxMs = 4 * 60_000) {
  const started = Date.now();
  let ran = 0;
  while (Date.now() - started < maxMs) {
    const jobs = await claim(BATCH);
    if (!jobs.length) break;
    await Promise.all(jobs.map(runOne));
    ran += jobs.length;
  }
  return ran;
}

/* ---------------- The loop ---------------- */

type WorkerState = { timer: ReturnType<typeof setInterval> | null; busy: boolean };
const g = globalThis as unknown as { __aiWorker?: WorkerState };

async function tick() {
  const w = g.__aiWorker;
  if (!w || w.busy) return;
  w.busy = true;
  try {
    await runDueJobs();
  } catch (e) {
    reportError(e, { where: "ai-worker" });
  } finally {
    w.busy = false;
  }
}

export function startJobWorker() {
  if (process.env.AI_WORKER === "off" || g.__aiWorker) return;
  g.__aiWorker = { timer: setInterval(tick, TICK_MS), busy: false };
  g.__aiWorker.timer?.unref?.();
}

/** Start work now rather than at the next tick (after enqueueing). */
export function kickWorker() {
  if (g.__aiWorker) setTimeout(tick, 0);
}
