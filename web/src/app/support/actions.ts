"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireRole, requireSchoolRole } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { notifyUsers } from "@/lib/notify";
import type { ActionState } from "@/lib/utils";

/**
 * Support tickets. School admins and teachers open them; the platform owner answers from
 * /admin/support. Schools on a plan with priority support get their tickets flagged and
 * listed first, and the owner is told with a "Priority:" title.
 */

const owners = async () => (await db.user.findMany({ where: { role: "SUPER_ADMIN", isActive: true }, select: { id: true } })).map((u) => u.id);
const firstIssue = (e: z.ZodError) => e.issues[0]?.message ?? "Invalid input";
const bodySchema = z.string().trim().min(5, "Write a few words about the problem").max(5000);

export async function openTicket(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const session = await requireSchoolRole("SCHOOL_ADMIN", "TEACHER");
  const parsed = z.object({ subject: z.string().trim().min(3, "Add a short subject").max(140), body: bodySchema }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const school = await db.school.findUniqueOrThrow({ where: { id: session.schoolId }, select: { name: true, prioritySupport: true } });
  const ticket = await db.supportTicket.create({
    data: { schoolId: session.schoolId, createdById: session.userId, createdBy: session.name, subject: parsed.data.subject, priority: school.prioritySupport, replies: { create: { authorId: session.userId, author: session.name, body: parsed.data.body } } },
  });
  await audit(session, { action: "support.open", targetType: "SupportTicket", targetId: ticket.id, summary: `Opened support request "${ticket.subject}"` });
  await notifyUsers(await owners(), { title: `${ticket.priority ? "Priority: " : ""}New support request from ${school.name}`, body: ticket.subject, href: `/admin/support/${ticket.id}` });
  redirect(`/support/${ticket.id}`);
}

async function myTicket(schoolId: string, id: string) {
  return db.supportTicket.findFirst({ where: { id, schoolId }, include: { school: { select: { name: true } } } });
}

export async function replyToTicket(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const session = await requireSchoolRole("SCHOOL_ADMIN", "TEACHER");
  const parsed = z.object({ ticketId: z.string().uuid(), body: bodySchema }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const t = await myTicket(session.schoolId, parsed.data.ticketId);
  if (!t) return { error: "Request not found" };
  await db.supportReply.create({ data: { ticketId: t.id, authorId: session.userId, author: session.name, body: parsed.data.body } });
  await db.supportTicket.update({ where: { id: t.id }, data: { status: "OPEN" } });
  await notifyUsers(await owners(), { title: `${t.priority ? "Priority: " : ""}${t.school.name} replied`, body: t.subject, href: `/admin/support/${t.id}` });
  revalidatePath(`/support/${t.id}`);
  return { success: "Sent" };
}

export async function closeTicket(formData: FormData) {
  const session = await requireSchoolRole("SCHOOL_ADMIN", "TEACHER");
  const t = await myTicket(session.schoolId, String(formData.get("ticketId") ?? ""));
  if (!t) return;
  await db.supportTicket.update({ where: { id: t.id }, data: { status: "CLOSED" } });
  revalidatePath(`/support/${t.id}`);
  revalidatePath("/support");
}

/* ---------------- Platform owner ---------------- */

export async function ownerReply(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const session = await requireRole("SUPER_ADMIN");
  const parsed = z.object({ ticketId: z.string().uuid(), body: bodySchema, close: z.string().optional() }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const t = await db.supportTicket.findUnique({ where: { id: parsed.data.ticketId } });
  if (!t) return { error: "Request not found" };
  await db.supportReply.create({ data: { ticketId: t.id, authorId: session.userId, author: "Lesson Plan support", fromOwner: true, body: parsed.data.body } });
  await db.supportTicket.update({ where: { id: t.id }, data: { status: parsed.data.close === "on" ? "CLOSED" : "ANSWERED" } });
  if (t.createdById) await notifyUsers([t.createdById], { title: "Support replied to your request", body: t.subject, href: `/support/${t.id}` });
  await audit(session, { schoolId: t.schoolId, action: "support.reply", targetType: "SupportTicket", targetId: t.id, summary: `Replied to support request "${t.subject}"` });
  revalidatePath(`/admin/support/${t.id}`);
  revalidatePath("/admin/support");
  return { success: "Reply sent" };
}

export async function ownerSetStatus(formData: FormData) {
  await requireRole("SUPER_ADMIN");
  const parsed = z.object({ ticketId: z.string().uuid(), status: z.enum(["OPEN", "CLOSED"]) }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return;
  await db.supportTicket.update({ where: { id: parsed.data.ticketId }, data: { status: parsed.data.status } });
  revalidatePath(`/admin/support/${parsed.data.ticketId}`);
  revalidatePath("/admin/support");
}
