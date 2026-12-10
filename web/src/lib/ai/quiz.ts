import "server-only";
import { z } from "zod";
import type { Session } from "../auth";
import { db } from "../db";
import { ApiError } from "../api";
import { askAi } from "./client";
import { bookHeader, bookPages, pagesAsText, pageRangeSchema } from "./planner";
import { markAnswers, quizSchema, tidyQuestions, type Question, type QuizContent } from "./schemas";

export const quizRequestSchema = pageRangeSchema.and(z.object({ kind: z.enum(["QUIZ", "WORKSHEET"]) }));

/** What a child's device is given before answering: never the answer index. */
export type PublicQuestion = Pick<Question, "id" | "type" | "prompt" | "options" | "page" | "hint">;
export const stripAnswers = (qs: Question[]): PublicQuestion[] => qs.map(({ id, type, prompt, options, page, hint }) => ({ id, type, prompt, options, page, hint }));

/** Answers a child sent: option index per question id. Unknown ids are dropped when marking. */
export const answersSchema = z.record(z.string().max(20), z.number().int().min(-1).max(10));

/** After submitting, the child may see which were right. */
export function feedback(qs: Question[], answers: Record<string, number>) {
  return qs.filter((q) => q.type !== "open").map((q) => ({ id: q.id, chosen: answers[q.id] ?? null, correct: q.answer }));
}

export const QUESTION_RULES = `Every question must be answerable from the words or pictures on the given pages.
Write for children aged 3-6: prompts of at most about 12 simple words, in the book's language (Arabic if the book is in Arabic).
"choice" questions have 2 or 3 short options with exactly one clearly correct; vary which position is correct.
"truefalse" questions have the options ["Yes", "No"] (or ["نعم", "لا"] for an Arabic book).
Give each question the page it is about, and a gentle hint an adult could read out without giving the answer away.
Use ids q1, q2, ... in order.`;

const QUIZ_SYSTEM = `You write short quizzes for kindergarten children about pages of a picture book they have just read with their teacher. The quiz is taken on a tablet and marked automatically, so use only "choice" and "truefalse" questions.
${QUESTION_RULES}`;

const WORKSHEET_SYSTEM = `You write printable worksheets for kindergarten children about pages of a picture book they have just read with their teacher.
Mix "choice" and "truefalse" questions (the child circles the answer) with "open" tasks done with a pencil: draw something from the story, trace or copy a key word, circle or count things, draw a line to match. Open tasks have no options and answer -1.
${QUESTION_RULES}`;

type Staff = Pick<Session, "userId" | "role" | "schoolId" | "name"> & { schoolId: string };

export async function generateQuiz(session: Staff, body: z.infer<typeof quizRequestSchema>) {
  const pages = await bookPages(session, body);
  const worksheet = body.kind === "WORKSHEET";
  const count = Math.min(8, Math.max(5, pages.readings.length + 3));
  const result = await askAi({
    schoolId: session.schoolId,
    userId: session.userId,
    feature: worksheet ? "worksheet" : "quiz",
    system: worksheet ? WORKSHEET_SYSTEM : QUIZ_SYSTEM,
    images: pages.images,
    prompt: `${bookHeader(pages)}\nThe page images are attached in order. What is on each page:\n\n${pagesAsText(pages)}${body.notes ? `\n\nTeacher's notes: ${body.notes}` : ""}\n\nWrite a ${worksheet ? "worksheet" : "quiz"} with ${count} questions and a short friendly title.`,
    schema: quizSchema,
    effort: "medium",
    fake: (): QuizContent => ({
      title: `${pages.file.lessonTitle}: ${worksheet ? "worksheet" : "quiz"}`,
      questions: [
        { id: "q1", type: "choice", prompt: "Who is in the story?", options: ["A cat", "A fish", "A bird"], answer: 0, page: pages.from, hint: "Look at the picture. It says meow!" },
        { id: "q2", type: "choice", prompt: "What colour is the ball?", options: ["Blue", "Red"], answer: 1, page: pages.from, hint: "It is the colour of a strawberry." },
        { id: "q3", type: "truefalse", prompt: "Is the ball big?", options: ["Yes", "No"], answer: 0, page: pages.from, hint: "Look how large it is next to the cat." },
        { id: "q4", type: "choice", prompt: "Where is the cat?", options: ["On the grass", "In the sea", "In a car"], answer: 0, page: pages.to, hint: "It is green under the cat." },
        { id: "q5", type: "truefalse", prompt: "Is the cat sad?", options: ["Yes", "No"], answer: 1, page: pages.to, hint: "Look at its happy face." },
        ...(worksheet ? [{ id: "q6", type: "open" as const, prompt: "Draw the cat and its red ball.", options: [], answer: -1, page: pages.to, hint: "Use a red crayon for the ball." }] : []),
      ],
    }),
  });
  const questions = tidyQuestions(result.questions, { allowOpen: worksheet, fromPage: pages.from, toPage: pages.to, max: 8 });
  if (questions.length === 0) throw new ApiError(502, "The AI did not write any usable questions. Try again.");
  return db.quiz.create({
    data: { schoolId: session.schoolId, lessonId: pages.file.lessonId, classId: pages.file.classId, fileId: pages.file.id, fromPage: pages.from, toPage: pages.to, teacherId: session.userId, kind: body.kind, title: result.title.slice(0, 200) || pages.file.lessonTitle, questions },
  });
}

export const questionsOf = (q: { questions: unknown }) => (q.questions as Question[]) ?? [];

/* ---------------- Students ---------------- */

/** A sent quiz in this student's class, with their attempt if they made one. */
export async function quizForStudent(studentId: string, quizId: string) {
  const me = await db.user.findUnique({ where: { id: studentId }, select: { classId: true } });
  const quiz = await db.quiz.findFirst({ where: { id: quizId, classId: me?.classId ?? "", kind: "QUIZ", sentAt: { not: null }, lesson: { publishedAt: { not: null } } }, include: { lesson: { select: { id: true, title: true } } } });
  if (!quiz) return null;
  const attempt = await db.quizAttempt.findUnique({ where: { quizId_studentId: { quizId, studentId } } });
  return { quiz, attempt };
}

export async function submitQuiz(studentId: string, quizId: string, answers: Record<string, number>) {
  const found = await quizForStudent(studentId, quizId);
  if (!found) throw new ApiError(404, "Quiz not found");
  if (found.attempt?.finishedAt) throw new ApiError(409, "You have already done this quiz");
  if (found.quiz.closedAt) throw new ApiError(409, "This quiz is closed");
  const qs = questionsOf(found.quiz);
  const { score, total } = markAnswers(qs, answers);
  await db.quizAttempt.upsert({
    where: { quizId_studentId: { quizId, studentId } },
    create: { quizId, studentId, answers, score, total, finishedAt: new Date() },
    update: { answers, score, total, finishedAt: new Date() },
  });
  return { score, total, feedback: feedback(qs, answers) };
}

/** Sent, open quizzes this student has not done yet, optionally for one lesson. */
export async function openQuizzesFor(studentId: string, lessonId?: string) {
  const me = await db.user.findUnique({ where: { id: studentId }, select: { classId: true } });
  if (!me?.classId) return [];
  const rows = await db.quiz.findMany({
    where: { classId: me.classId, kind: "QUIZ", sentAt: { not: null }, closedAt: null, lesson: { publishedAt: { not: null } }, ...(lessonId ? { lessonId } : {}), attempts: { none: { studentId, finishedAt: { not: null } } } },
    orderBy: { sentAt: "desc" },
    take: 10,
    select: { id: true, title: true, questions: true, lesson: { select: { id: true, title: true } } },
  });
  return rows.map((r) => ({ id: r.id, title: r.title, count: questionsOf(r).length, lessonId: r.lesson.id, lessonTitle: r.lesson.title }));
}

/* ---------------- Teachers ---------------- */

/** The quiz, if this teacher teaches its class. */
export async function teacherQuiz(teacherId: string, quizId: string) {
  return db.quiz.findFirst({
    where: { id: quizId, lesson: { subject: { class: { teachers: { some: { teacherId } } } } } },
    include: { lesson: { select: { id: true, title: true, publishedAt: true, subject: { select: { classId: true, name: true } } } }, attempts: { include: { student: { select: { id: true, name: true } } } } },
  });
}

/**
 * Rebuild the questions from the quiz edit form. Fields per question index i:
 * q{i}.prompt, q{i}.opt0..3, q{i}.answer, q{i}.hint, q{i}.remove.
 */
export function questionsFromForm(form: FormData, before: Question[], allowOpen: boolean): Question[] {
  const out: Question[] = [];
  before.forEach((q, i) => {
    if (form.get(`q${i}.remove`)) return;
    const prompt = String(form.get(`q${i}.prompt`) ?? q.prompt).trim().slice(0, 300);
    const hint = String(form.get(`q${i}.hint`) ?? q.hint).trim().slice(0, 300);
    if (!prompt) return;
    if (q.type === "open") {
      if (allowOpen) out.push({ ...q, prompt, hint });
      return;
    }
    const options = [0, 1, 2, 3].map((k) => String(form.get(`q${i}.opt${k}`) ?? q.options[k] ?? "").trim().slice(0, 120));
    const answer = Number(form.get(`q${i}.answer`) ?? q.answer);
    // Drop empty options, keeping the chosen answer pointing at the same text.
    const kept = options.map((text, k) => ({ text, k })).filter((o) => o.text);
    const newAnswer = kept.findIndex((o) => o.k === answer);
    out.push({ ...q, prompt, hint, options: kept.map((o) => o.text), answer: newAnswer });
  });
  return tidyQuestions(out, { allowOpen, fromPage: 1, toPage: 5000, max: 12 });
}
