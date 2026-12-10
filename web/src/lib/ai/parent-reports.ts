import "server-only";
import { db } from "../db";
import { className } from "../data";
import { studentGrades } from "../grades";
import { stickerKind, streakOf } from "../stickers";
import { notifyGuardians } from "../family";
import { askAi } from "./client";
import { parentReportSchema } from "./schemas";
import { monthLabel, monthRange } from "./periods";
import { CHILD_TOKEN, hideNamesDeep, showNames } from "./privacy";

/**
 * Monthly parent reports. For each child we gather facts about that child only (no
 * classmates, no ranking), the AI writes a short warm note in English and Arabic, and it
 * is stored as a DRAFT. A teacher reads and edits it before it is sent to the parents.
 */

export async function childFacts(studentId: string, month: string) {
  const { from, to, fromDay, toDay } = monthRange(month);
  const child = await db.user.findUnique({
    where: { id: studentId },
    select: { id: true, name: true, schoolId: true, class: { select: { name: true, section: true } } },
  });
  if (!child?.schoolId) return null;
  const [days, progress, stickers, grades, quizzes, practice, alerts, streak] = await Promise.all([
    db.readingDay.findMany({ where: { studentId, day: { gte: fromDay, lt: toDay } }, select: { day: true, pages: true } }),
    db.lessonProgress.findMany({
      where: { studentId, OR: [{ lastViewedAt: { gte: from, lt: to } }, { finishedAt: { gte: from, lt: to } }, { learntAt: { gte: from, lt: to } }, { confirmedAt: { gte: from, lt: to } }] },
      select: { finishedAt: true, learntAt: true, confirmedAt: true, maxPage: true, pageCount: true, lesson: { select: { title: true, subject: { select: { name: true } } } } },
    }),
    db.sticker.findMany({ where: { studentId, createdAt: { gte: from, lt: to } }, select: { kind: true, note: true, givenBy: { select: { name: true } } } }),
    studentGrades(studentId),
    db.quizAttempt.findMany({ where: { studentId, finishedAt: { gte: from, lt: to } }, select: { score: true, total: true, quiz: { select: { title: true } } } }),
    db.practiceSet.findMany({ where: { studentId, finishedAt: { gte: from, lt: to } }, select: { score: true, total: true, level: true, lesson: { select: { title: true } } } }),
    db.supportAlert.findMany({ where: { studentId, createdAt: { gte: from, lt: to } }, select: { kind: true, detail: true, resolvedAt: true } }),
    streakOf(studentId),
  ]);
  const inMonth = (d: Date | null) => !!d && d >= from && d < to;
  return {
    schoolId: child.schoolId,
    firstName: child.name.split(" ")[0],
    name: child.name,
    className: className(child.class),
    month: monthLabel(month),
    readingDays: days.length,
    pagesRead: days.reduce((a, d) => a + d.pages, 0),
    bestStreakEver: streak.best,
    booksOpened: progress.map((p) => `${p.lesson.title} (${p.lesson.subject.name})`),
    booksFinished: progress.filter((p) => inMonth(p.finishedAt)).map((p) => p.lesson.title),
    lessonsLearnt: progress.filter((p) => inMonth(p.learntAt)).map((p) => p.lesson.title),
    lessonsConfirmedByTeacher: progress.filter((p) => inMonth(p.confirmedAt)).map((p) => p.lesson.title),
    stickers: stickers.map((s) => `${stickerKind(s.kind).label}${s.note ? ` ("${s.note}")` : ""}${s.givenBy ? " from a teacher" : ""}`),
    teacherStars: grades?.subjects.filter((s) => s.rating).map((s) => ({ subject: s.name, stars: s.rating, label: s.label, comment: s.comment })) ?? [],
    quizzes: quizzes.map((q) => `${q.quiz.title}: ${q.score}/${q.total}`),
    practice: practice.map((p) => `${p.lesson.title} (level ${p.level}): ${p.score ?? 0}/${p.total}`),
    thingsTheTeacherWatched: alerts.map((a) => `${a.detail}${a.resolvedAt ? " (now fine)" : " (still working on it)"}`),
  };
}

const SYSTEM = `You write the monthly progress note a kindergarten teacher sends to a child's parents.
Write warmly and plainly, as the class teacher would, to parents who may read English as a second language.
Use only the facts given. Never invent books, scores, behaviour or events. Never compare the child with classmates or mention rankings.
Mention one or two specific things the child did, one thing they are working on (gently, only if the facts show one), and one small idea for home.
If there are few facts (for example a quiet month), say so kindly and suggest reading together; do not pad.
English: 90-140 words, three short paragraphs, no greeting line or signature. Arabic: the same note in natural Modern Standard Arabic.
The child's name is not given. Wherever the name belongs, write exactly ${CHILD_TOKEN} (in both languages); it is filled in afterwards.`;

/** Draft (or redraft) the note for one child and month. Returns the stored row, or null if the child has no school. */
export async function draftParentReport(studentId: string, month: string, opts: { userId?: string | null; regenerate?: boolean } = {}) {
  const existing = await db.parentReport.findUnique({ where: { studentId_month: { studentId, month } } });
  if (existing && (existing.status === "SENT" || !opts.regenerate)) return existing;
  const facts = await childFacts(studentId, month);
  if (!facts) return null;
  // The AI sees the facts, never the child's name: it writes {{CHILD}} and the name goes back in here.
  const { schoolId, name, firstName, ...rest } = facts;
  const people = [{ real: name, alias: CHILD_TOKEN }];
  const forAi = hideNamesDeep(rest, people);
  const named = (text: string) => showNames(text, [{ real: firstName, alias: CHILD_TOKEN }]).trim();
  const out = await askAi({
    schoolId,
    userId: opts.userId ?? null,
    feature: "parent-report",
    system: SYSTEM,
    prompt: `Facts for ${CHILD_TOKEN}, ${facts.month}:\n${JSON.stringify(forAi, null, 2)}`,
    schema: parentReportSchema,
    effort: "medium",
    maxTokens: 6000,
    fake: () => ({
      body: `${facts.firstName} had a lovely month in ${facts.className || "class"}. ${facts.firstName} read on ${facts.readingDays} day${facts.readingDays === 1 ? "" : "s"} and turned ${facts.pagesRead} pages${facts.booksFinished.length ? `, finishing ${facts.booksFinished.slice(0, 2).join(" and ")}` : ""}.\n\nWe are working on reading a little every day so the stories stay fresh.\n\nAt home, ask ${facts.firstName} to tell you about a favourite picture from this month's books.`,
      bodyAr: `قضى ${facts.firstName} شهرًا جميلًا في الصف. قرأ في ${facts.readingDays} أيام وقلب ${facts.pagesRead} صفحة.\n\nنعمل على القراءة قليلًا كل يوم.\n\nفي البيت، اطلبوا من ${facts.firstName} أن يحدثكم عن صورته المفضلة.`,
    }),
  });
  const data = { body: named(out.body), bodyAr: named(out.bodyAr) || null };
  return db.parentReport.upsert({
    where: { studentId_month: { studentId, month } },
    create: { schoolId, studentId, month, ...data },
    update: { ...data, editedById: null },
  });
}

/** Mark the reports sent and tell each child's parents. */
export async function sendReports(reportIds: string[]) {
  const rows = await db.parentReport.findMany({ where: { id: { in: reportIds }, status: "DRAFT" }, select: { id: true, studentId: true, month: true } });
  if (!rows.length) return 0;
  await db.parentReport.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { status: "SENT", sentAt: new Date() } });
  for (const r of rows) await notifyGuardians([r.studentId], (child) => ({ title: `${child}'s progress note for ${monthLabel(r.month)}`, body: "A short note from the teacher about this month." }));
  return rows.length;
}
