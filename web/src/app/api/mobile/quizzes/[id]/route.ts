import { ApiError, json, readJson, withAuth } from "@/lib/api";
import { z } from "zod";
import { answersSchema, feedback, questionsOf, quizForStudent, stripAnswers, submitQuiz } from "@/lib/ai/quiz";

/**
 * A quiz the teacher sent to the class's tablets.
 * GET  /api/mobile/quizzes/:id → questions without answers, or the result if already done.
 * POST /api/mobile/quizzes/:id  { answers: { [questionId]: optionIndex } } → marked on the server.
 */
export const GET = withAuth<{ id: string }>(["STUDENT"], async (_req, session, { id }) => {
  const found = await quizForStudent(session.userId, id);
  if (!found) throw new ApiError(404, "Quiz not found");
  const { quiz, attempt } = found;
  const qs = questionsOf(quiz);
  const done = attempt?.finishedAt ? { score: attempt.score, total: attempt.total, feedback: feedback(qs, attempt.answers as Record<string, number>) } : null;
  return json({ id: quiz.id, title: quiz.title, lesson: quiz.lesson, closed: !!quiz.closedAt, questions: stripAnswers(qs), result: done });
});

export const POST = withAuth<{ id: string }>(["STUDENT"], async (req, session, { id }) => {
  const body = z.object({ answers: answersSchema }).safeParse(await readJson(req));
  if (!body.success) throw new ApiError(400, "Body must be { answers }");
  return json(await submitQuiz(session.userId, id, body.data.answers));
});
