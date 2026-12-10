import { ApiError, json, readJson, withAuth } from "@/lib/api";
import { audit } from "@/lib/audit";
import { generateQuiz, quizRequestSchema } from "@/lib/ai/quiz";

export const maxDuration = 300;

/**
 * POST /api/ai/quiz  { kind: "QUIZ" | "WORKSHEET", lessonId, fileId, fromPage, toPage, pages, notes? }
 * Drafts a quiz (for tablets) or worksheet (for printing) from the chosen pages. Saved unsent.
 */
export const POST = withAuth(["TEACHER"], async (req, session) => {
  const body = quizRequestSchema.safeParse(await readJson(req, 13_000_000));
  if (!body.success) throw new ApiError(400, body.error.issues[0]?.message ?? "Invalid request");
  const quiz = await generateQuiz(session, body.data);
  await audit(session, { action: `ai.${quiz.kind.toLowerCase()}.create`, targetType: "Quiz", targetId: quiz.id, summary: `AI ${quiz.kind === "QUIZ" ? "quiz" : "worksheet"} "${quiz.title}" from pages ${quiz.fromPage}-${quiz.toPage}` });
  return json({ id: quiz.id, href: `/teacher/quizzes/${quiz.id}` });
});
