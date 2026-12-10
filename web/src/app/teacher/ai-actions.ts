"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireSchoolRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { notifyUsers } from "@/lib/notify";
import type { ActionState } from "@/lib/utils";
import { planFromForm } from "@/lib/ai/planner";
import { questionsFromForm, questionsOf, teacherQuiz } from "@/lib/ai/quiz";
import type { LessonPlanContent } from "@/lib/ai/schemas";
import { fileForSession, forgetPages } from "@/lib/ai/pages";

async function teacherPlan(teacherId: string, planId: string) {
  return db.aiLessonPlan.findFirst({ where: { id: planId, lesson: { subject: { class: { teachers: { some: { teacherId } } } } } } });
}

export async function savePlan(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const session = await requireSchoolRole("TEACHER");
  const plan = await teacherPlan(session.userId, String(formData.get("planId") ?? ""));
  if (!plan) return { error: "Plan not found" };
  let content: LessonPlanContent;
  try {
    content = planFromForm(formData, plan.content as LessonPlanContent);
  } catch {
    return { error: "Some parts of the plan could not be saved. Check the minutes are numbers." };
  }
  await db.aiLessonPlan.update({ where: { id: plan.id }, data: { content, title: content.title } });
  revalidatePath(`/teacher/plans/${plan.id}`);
  redirect(`/teacher/plans/${plan.id}`);
}

export async function deletePlan(formData: FormData) {
  const session = await requireSchoolRole("TEACHER");
  const plan = await teacherPlan(session.userId, String(formData.get("planId") ?? ""));
  if (!plan) return;
  await db.aiLessonPlan.delete({ where: { id: plan.id } });
  await audit(session, { action: "ai.plan.delete", targetType: "AiLessonPlan", targetId: plan.id, summary: `Deleted lesson plan "${plan.title}"` });
  redirect(`/teacher/lessons/${plan.lessonId}/ai`);
}

export async function saveQuiz(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const session = await requireSchoolRole("TEACHER");
  const quiz = await teacherQuiz(session.userId, String(formData.get("quizId") ?? ""));
  if (!quiz) return { error: "Quiz not found" };
  if (quiz.sentAt) return { error: "This quiz has been sent to the class, so it can no longer be changed." };
  const questions = questionsFromForm(formData, questionsOf(quiz), quiz.kind === "WORKSHEET");
  if (questions.length === 0) return { error: "Keep at least one question with two answers and a correct one ticked." };
  const title = String(formData.get("title") ?? "").trim().slice(0, 200) || quiz.title;
  await db.quiz.update({ where: { id: quiz.id }, data: { title, questions } });
  revalidatePath(`/teacher/quizzes/${quiz.id}`);
  return { success: `Saved ${questions.length} question${questions.length === 1 ? "" : "s"}.` };
}

export async function sendQuiz(formData: FormData) {
  const session = await requireSchoolRole("TEACHER");
  const quiz = await teacherQuiz(session.userId, String(formData.get("quizId") ?? ""));
  if (!quiz || quiz.kind !== "QUIZ" || quiz.sentAt) return;
  if (!quiz.lesson.publishedAt) return;
  await db.quiz.update({ where: { id: quiz.id }, data: { sentAt: new Date(), closedAt: null } });
  const students = await db.user.findMany({ where: { classId: quiz.classId, role: "STUDENT", isActive: true }, select: { id: true } });
  await notifyUsers(students.map((s) => s.id), { title: `New quiz: ${quiz.title}`, body: `About "${quiz.lesson.title}"`, href: `/student/quizzes/${quiz.id}` });
  await audit(session, { action: "ai.quiz.send", targetType: "Quiz", targetId: quiz.id, summary: `Sent quiz "${quiz.title}" to ${students.length} students` });
  revalidatePath(`/teacher/quizzes/${quiz.id}`);
}

export async function closeQuiz(formData: FormData) {
  const session = await requireSchoolRole("TEACHER");
  const quiz = await teacherQuiz(session.userId, String(formData.get("quizId") ?? ""));
  if (!quiz || !quiz.sentAt) return;
  const reopen = formData.get("reopen") === "yes";
  await db.quiz.update({ where: { id: quiz.id }, data: { closedAt: reopen ? null : new Date() } });
  revalidatePath(`/teacher/quizzes/${quiz.id}`);
}

export async function deleteQuiz(formData: FormData) {
  const session = await requireSchoolRole("TEACHER");
  const quiz = await teacherQuiz(session.userId, String(formData.get("quizId") ?? ""));
  if (!quiz) return;
  await db.quiz.delete({ where: { id: quiz.id } });
  await audit(session, { action: "ai.quiz.delete", targetType: "Quiz", targetId: quiz.id, summary: `Deleted ${quiz.kind === "QUIZ" ? "quiz" : "worksheet"} "${quiz.title}"` });
  redirect(`/teacher/lessons/${quiz.lessonId}/ai`);
}

/** Forget what the AI read on one page of a book, so the teacher can have it read again. */
export async function forgetPageText(formData: FormData) {
  const session = await requireSchoolRole("TEACHER");
  const page = Number(formData.get("page"));
  if (!Number.isInteger(page) || page < 1) return;
  let file;
  try {
    file = await fileForSession(session, String(formData.get("fileId") ?? ""));
  } catch {
    return;
  }
  if (await forgetPages(file.id, [page])) await audit(session, { action: "ai.page.forget", targetType: "LessonFile", targetId: file.id, summary: `Cleared the AI reading of page ${page} of ${file.fileName}` });
  revalidatePath(`/teacher/lessons/${file.lessonId}/ai`);
}
