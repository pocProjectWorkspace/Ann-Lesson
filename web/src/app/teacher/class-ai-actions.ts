"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireSchoolRole } from "@/lib/auth";
import { audit } from "@/lib/audit";
import type { ActionState } from "@/lib/utils";
import { AiError, aiAllowance } from "@/lib/ai/client";
import { buildWeeklySummary } from "@/lib/ai/weekly-summary";
import { draftParentReport, sendReports } from "@/lib/ai/parent-reports";
import { enqueueClassReports } from "@/lib/ai/jobs";
import { isMonthKey, monthLabel } from "@/lib/ai/periods";

/** Weekly summaries and monthly parent reports, for the teacher's class pages. */

async function teaches(teacherId: string, classId: string) {
  return !!(await db.teacherAssignment.findFirst({ where: { teacherId, classId }, select: { id: true } }));
}

const aiMessage = (e: unknown) => {
  if (e instanceof AiError) return e.message;
  throw e;
};

export async function refreshWeeklySummary(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const session = await requireSchoolRole("TEACHER");
  const classId = String(formData.get("classId") ?? "");
  if (!(await teaches(session.userId, classId))) return { error: "You do not teach this class" };
  try {
    const s = await buildWeeklySummary(classId, { userId: session.userId });
    if (!s) return { error: "There are no children in this class yet" };
  } catch (e) {
    return { error: aiMessage(e) };
  }
  revalidatePath(`/teacher/classes/${classId}`);
  return { success: "Summary updated" };
}

const monthForm = z.object({ classId: z.string().uuid(), month: z.string().refine(isMonthKey, "Pick a month"), regenerate: z.string().optional() });

export async function draftReports(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const session = await requireSchoolRole("TEACHER");
  const parsed = monthForm.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Pick a month" };
  const { classId, month } = parsed.data;
  if (!(await teaches(session.userId, classId))) return { error: "You do not teach this class" };
  if (!(await aiAllowance(session.schoolId)).left) return { error: "Your school has no AI requests left this month." };
  const queued = await enqueueClassReports(classId, month, { createdBy: session.userId, regenerate: parsed.data.regenerate === "on" });
  if (!queued) return { success: "Every child already has a report for this month." };
  await audit(session, { action: "report.draft", targetType: "Class", targetId: classId, summary: `Asked the AI to draft ${queued} parent report${queued === 1 ? "" : "s"} for ${monthLabel(month)}` });
  revalidatePath(`/teacher/classes/${classId}/reports`);
  return { success: `Drafting ${queued} note${queued === 1 ? "" : "s"} in the background. They appear here as they are ready, and you will get a notification when all are done.` };
}

async function reportOfMyClass(teacherId: string, reportId: string) {
  const r = await db.parentReport.findUnique({ where: { id: reportId }, include: { student: { select: { name: true, classId: true } } } });
  if (!r?.student.classId || !(await teaches(teacherId, r.student.classId))) return null;
  return r;
}

export async function saveReport(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const session = await requireSchoolRole("TEACHER");
  const parsed = z.object({ reportId: z.string().uuid(), body: z.string().trim().min(10, "The note is too short").max(4000), bodyAr: z.string().trim().max(4000).optional().default("") }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid note" };
  const r = await reportOfMyClass(session.userId, parsed.data.reportId);
  if (!r) return { error: "Report not found" };
  if (r.status === "SENT") return { error: "This report has already been sent" };
  await db.parentReport.update({ where: { id: r.id }, data: { body: parsed.data.body, bodyAr: parsed.data.bodyAr || null, editedById: session.userId } });
  revalidatePath(`/teacher/classes/${r.student.classId}/reports`);
  return { success: "Saved" };
}

export async function redraftReport(formData: FormData) {
  const session = await requireSchoolRole("TEACHER");
  const r = await reportOfMyClass(session.userId, String(formData.get("reportId") ?? ""));
  if (!r || r.status === "SENT") return;
  try {
    await draftParentReport(r.studentId, r.month, { userId: session.userId, regenerate: true });
  } catch (e) {
    aiMessage(e);
  }
  revalidatePath(`/teacher/classes/${r.student.classId}/reports`);
}

export async function sendReport(formData: FormData) {
  const session = await requireSchoolRole("TEACHER");
  const r = await reportOfMyClass(session.userId, String(formData.get("reportId") ?? ""));
  if (!r || r.status === "SENT") return;
  // The Send button lives in the edit form, so whatever is in the boxes is what goes out.
  const body = String(formData.get("body") ?? "").trim();
  if (body.length >= 10) await db.parentReport.update({ where: { id: r.id }, data: { body: body.slice(0, 4000), bodyAr: String(formData.get("bodyAr") ?? "").trim().slice(0, 4000) || null, editedById: session.userId } });
  const n = await sendReports([r.id]);
  if (n) await audit(session, { action: "report.send", targetType: "User", targetId: r.studentId, summary: `Sent ${r.student.name}'s progress note for ${monthLabel(r.month)}` });
  revalidatePath(`/teacher/classes/${r.student.classId}/reports`);
}

export async function sendAllReports(formData: FormData) {
  const session = await requireSchoolRole("TEACHER");
  const parsed = monthForm.safeParse(Object.fromEntries(formData));
  if (!parsed.success || !(await teaches(session.userId, parsed.data.classId))) return;
  const drafts = await db.parentReport.findMany({ where: { month: parsed.data.month, status: "DRAFT", student: { classId: parsed.data.classId } }, select: { id: true } });
  const n = await sendReports(drafts.map((d) => d.id));
  if (n) await audit(session, { action: "report.send", targetType: "Class", targetId: parsed.data.classId, summary: `Sent ${n} progress note${n === 1 ? "" : "s"} for ${monthLabel(parsed.data.month)}` });
  revalidatePath(`/teacher/classes/${parsed.data.classId}/reports`);
}
