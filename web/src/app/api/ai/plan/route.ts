import { ApiError, json, readJson, withAuth } from "@/lib/api";
import { audit } from "@/lib/audit";
import { generatePlan, pageRangeSchema } from "@/lib/ai/planner";

export const maxDuration = 300;

/**
 * POST /api/ai/plan  { lessonId, fileId, fromPage, toPage, pages: [{ page, image }], notes? }
 * The teacher's browser sends JPEGs of the chosen pages; the AI drafts a lesson plan from them.
 */
export const POST = withAuth(["TEACHER"], async (req, session) => {
  const body = pageRangeSchema.safeParse(await readJson(req, 13_000_000));
  if (!body.success) throw new ApiError(400, body.error.issues[0]?.message ?? "Invalid request");
  const plan = await generatePlan(session, body.data);
  await audit(session, { action: "ai.plan.create", targetType: "AiLessonPlan", targetId: plan.id, summary: `AI lesson plan "${plan.title}" from pages ${plan.fromPage}-${plan.toPage}` });
  return json({ id: plan.id, href: `/teacher/plans/${plan.id}` });
});
