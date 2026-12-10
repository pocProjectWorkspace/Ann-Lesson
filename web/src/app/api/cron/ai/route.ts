import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";
import { aiConfigured } from "@/lib/ai/client";
import { enqueueClassReports, enqueueWeeklySummary } from "@/lib/ai/jobs";
import { monthKey, previousMonth, weekStart } from "@/lib/ai/periods";

/**
 * POST /api/cron/ai?job=weekly   → queue this week's summary for every class (teachers are notified as each is ready).
 * POST /api/cron/ai?job=monthly  → queue last month's parent report drafts for every child; teachers are told when
 *                                  their class's drafts are ready. Nothing is sent to parents.
 * Called by .github/workflows/ai-schedule.yml with the CRON_TOKEN in x-cron-token. It only
 * queues work and answers at once (202); the background worker (lib/ai/jobs.ts) does the AI
 * calls one child or class at a time, so the run survives restarts and no request times out.
 * Schools with AI switched off are left out; ones that run out of allowance are skipped job by job.
 */
function allowed(req: NextRequest) {
  const token = process.env.CRON_TOKEN;
  const given = req.headers.get("x-cron-token");
  return !!token && !!given && token.length === given.length && timingSafeEqual(Buffer.from(token), Buffer.from(given));
}

export async function POST(req: NextRequest) {
  if (!allowed(req)) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const job = req.nextUrl.searchParams.get("job");
  if (job !== "weekly" && job !== "monthly") return NextResponse.json({ error: "job must be weekly or monthly" }, { status: 400 });
  if (!aiConfigured()) return NextResponse.json({ error: "AI is not configured (ANTHROPIC_API_KEY)" }, { status: 503 });

  const month = previousMonth(monthKey(new Date()));
  const week = weekStart(new Date());
  const schools = await db.school.findMany({ where: { isActive: true, aiEnabled: true }, select: { id: true, classes: { select: { id: true, _count: { select: { students: true } } } } } });
  const result = { job, classes: 0, queued: 0 };
  for (const school of schools) {
    for (const cls of school.classes) {
      if (!cls._count.students) continue;
      result.classes++;
      result.queued += job === "weekly" ? await enqueueWeeklySummary(cls.id, school.id, week) : await enqueueClassReports(cls.id, month);
    }
  }
  await db.auditLog.create({ data: { schoolId: null, actorId: null, actorName: "Scheduled AI", action: `ai.cron.${job}`, summary: `AI ${job} run queued ${result.queued} job${result.queued === 1 ? "" : "s"} for ${result.classes} classes` } }).catch(() => {});
  return NextResponse.json({ ok: true, ...result }, { status: 202 });
}
