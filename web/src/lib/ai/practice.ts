import "server-only";
import { z } from "zod";
import { db } from "../db";
import { ApiError } from "../api";
import { askAi } from "./client";
import { lessonPageTexts } from "./pages";
import { markAnswers, quizSchema, tidyQuestions, type Question, type QuizContent } from "./schemas";
import { QUESTION_RULES, feedback, stripAnswers } from "./quiz";

export const PRACTICE_PER_DAY = 5;
export const LEVEL_LABELS: Record<number, string> = { 1: "Starting", 2: "Growing", 3: "Confident" };

/**
 * A child's practice level: 1 starting, 2 growing, 3 confident. Blends recent quiz and
 * practice scores in the subject (percentages, most recent first) with the teacher's 1-5
 * rating for the subject. With no information at all the child starts in the middle.
 */
export function practiceLevel(input: { scores: number[]; rating: number | null | undefined }): 1 | 2 | 3 {
  const recent = input.scores.filter((s) => Number.isFinite(s)).slice(0, 5);
  const quiz = recent.length ? recent.reduce((a, b) => a + b, 0) / recent.length / 100 : null;
  const rating = input.rating && input.rating >= 1 && input.rating <= 5 ? (input.rating - 1) / 4 : null;
  let x: number;
  if (quiz !== null && rating !== null) x = quiz * 0.6 + rating * 0.4;
  else if (quiz !== null) x = quiz;
  else if (rating !== null) x = rating;
  else return 2;
  if (x < 0.45) return 1;
  if (x >= 0.8) return 3;
  return 2;
}

/** The lesson, if this student may read it (their class, published). */
async function studentLesson(studentId: string, lessonId: string) {
  const me = await db.user.findUnique({ where: { id: studentId }, select: { classId: true, schoolId: true } });
  const lesson = await db.lesson.findFirst({ where: { id: lessonId, publishedAt: { not: null }, subject: { classId: me?.classId ?? "" } }, select: { id: true, title: true, subjectId: true, schoolId: true } });
  return lesson;
}

export async function studentLevel(studentId: string, subjectId: string) {
  const [attempts, sets, grade] = await Promise.all([
    db.quizAttempt.findMany({ where: { studentId, finishedAt: { not: null }, total: { gt: 0 }, quiz: { lesson: { subjectId } } }, orderBy: { finishedAt: "desc" }, take: 5, select: { score: true, total: true, finishedAt: true } }),
    db.practiceSet.findMany({ where: { studentId, finishedAt: { not: null }, total: { gt: 0 }, lesson: { subjectId } }, orderBy: { finishedAt: "desc" }, take: 5, select: { score: true, total: true, finishedAt: true } }),
    db.subjectGrade.findUnique({ where: { subjectId_studentId: { subjectId, studentId } }, select: { rating: true } }),
  ]);
  const scores = [...attempts, ...sets]
    .sort((a, b) => b.finishedAt!.getTime() - a.finishedAt!.getTime())
    .map((r) => ((r.score ?? 0) / r.total) * 100);
  return practiceLevel({ scores, rating: grade?.rating });
}

/** Whether practice can be made for this lesson (some of its pages have been read by the AI), and how many sets are left today. */
export async function practiceStatus(studentId: string, lessonId: string) {
  const [pages, today] = await Promise.all([db.pageText.count({ where: { file: { lessonId }, text: { not: "" } } }), practiceToday(studentId)]);
  return { ready: pages > 0, left: Math.max(0, PRACTICE_PER_DAY - today) };
}

const practiceToday = (studentId: string) => {
  const d = new Date();
  return db.practiceSet.count({ where: { studentId, createdAt: { gte: new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())) } } });
};

const LEVEL_GUIDE: Record<number, string> = {
  1: "Level 1 (starting): very easy recall of what is plainly in the words or pictures; 2 options; very short prompts.",
  2: "Level 2 (growing): simple recall and story vocabulary; 3 options.",
  3: "Level 3 (confident): 3 options; include what-happens-next, why, order of events and simple word meaning.",
};

const PRACTICE_SYSTEM = `You make a short extra practice round for one kindergarten child about a picture book from their class, matched to the child's level. It is done on a tablet and marked automatically, so use only "choice" and "truefalse" questions. Make it encouraging, never tricky.
${QUESTION_RULES}`;

export async function createPractice(student: { userId: string; schoolId: string }, lessonId: string) {
  const lesson = await studentLesson(student.userId, lessonId);
  if (!lesson) throw new ApiError(404, "Book not found");
  if ((await practiceToday(student.userId)) >= PRACTICE_PER_DAY) throw new ApiError(429, "That's lots of practice for today! Come back tomorrow.");
  const pages = (await lessonPageTexts(lessonId)).filter((p) => p.text.trim() || p.picture);
  if (pages.length === 0) throw new ApiError(409, "Practice is not ready for this book yet.");
  const level = await studentLevel(student.userId, lesson.subjectId);
  const previous = await db.practiceSet.findMany({ where: { studentId: student.userId, lessonId }, orderBy: { createdAt: "desc" }, take: 3, select: { questions: true } });
  const asked = previous.flatMap((p) => (p.questions as Question[]).map((q) => q.prompt)).slice(0, 20);
  const text = pages
    .slice(0, 60)
    .map((p) => `Page ${p.page}\nWords: ${p.text.trim() || "(no words)"}\nPicture: ${p.picture || "(not described)"}`)
    .join("\n\n");
  const result = await askAi({
    schoolId: student.schoolId,
    userId: student.userId,
    role: "STUDENT",
    feature: "practice",
    tier: "fast",
    system: PRACTICE_SYSTEM,
    prompt: `Book: "${lesson.title}".\n\n${text}\n\n${LEVEL_GUIDE[level]}\nWrite 5 questions and a short title.${asked.length ? `\nDo not repeat these recent questions:\n- ${asked.join("\n- ")}` : ""}`,
    schema: quizSchema,
    effort: "low",
    maxTokens: 6000,
    fake: (): QuizContent => ({
      title: "Practice time",
      questions: [
        { id: "q1", type: "choice", prompt: "Who is in the story?", options: level === 1 ? ["A cat", "A fish"] : ["A cat", "A fish", "A bird"], answer: 0, page: pages[0].page, hint: "It says meow!" },
        { id: "q2", type: "truefalse", prompt: "Is the ball red?", options: ["Yes", "No"], answer: 0, page: pages[0].page, hint: "Look at the colour." },
        { id: "q3", type: "choice", prompt: "Is the ball big or small?", options: ["Big", "Small"], answer: 0, page: pages[0].page, hint: "Compare it with the cat." },
        { id: "q4", type: "truefalse", prompt: "Is the cat in the sea?", options: ["Yes", "No"], answer: 1, page: pages[0].page, hint: "Look at the grass." },
        { id: "q5", type: "choice", prompt: "What did the cat see?", options: ["A ball", "A car", "A tree"], answer: 0, page: pages[0].page, hint: "It is round." },
      ],
    }),
  });
  const pageNums = pages.map((p) => p.page);
  const questions = tidyQuestions(result.questions, { allowOpen: false, fromPage: Math.min(...pageNums), toPage: Math.max(...pageNums), max: 6 });
  if (questions.length === 0) throw new ApiError(502, "Practice could not be made just now. Try again.");
  const set = await db.practiceSet.create({ data: { schoolId: lesson.schoolId, studentId: student.userId, lessonId, level, questions, total: questions.length } });
  return { id: set.id, level, title: result.title, questions: stripAnswers(questions) };
}

export const practiceAnswersSchema = z.object({ answers: z.record(z.string().max(20), z.number().int().min(-1).max(10)) });

export async function submitPractice(studentId: string, setId: string, answers: Record<string, number>) {
  const set = await db.practiceSet.findFirst({ where: { id: setId, studentId } });
  if (!set) throw new ApiError(404, "Practice not found");
  if (set.finishedAt) throw new ApiError(409, "You already finished this practice");
  const qs = set.questions as Question[];
  const { score, total } = markAnswers(qs, answers);
  await db.practiceSet.update({ where: { id: set.id }, data: { answers, score, total, finishedAt: new Date() } });
  return { score, total, feedback: feedback(qs, answers) };
}
