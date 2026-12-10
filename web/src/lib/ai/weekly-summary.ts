import "server-only";
import { db } from "../db";
import { className } from "../data";
import { classGradebook } from "../grades";
import { openAlerts } from "../insights";
import { notifyUsers } from "../notify";
import { addDays, dayString } from "../streaks";
import { askAi } from "./client";
import { classAliases, hideNamesDeep, showNames } from "./privacy";
import { weeklySummarySchema, type WeeklySummary } from "./schemas";
import { filterNeedsHelp, weekStart } from "./periods";

/**
 * The AI's weekly note to a class's teachers: how the class did over the last seven days,
 * who needs a hand and with what, wins to celebrate and ideas for next week. Built from
 * facts the app already records; stored per class and week (the Monday).
 */

async function classFacts(classId: string) {
  const since = new Date(Date.now() - 7 * 86_400_000);
  const sinceDay = addDays(dayString(new Date()), -7);
  const cls = await db.class.findUnique({
    where: { id: classId },
    select: {
      id: true,
      name: true,
      section: true,
      schoolId: true,
      teachers: { select: { teacherId: true } },
      students: {
        where: { isActive: true, role: "STUDENT" },
        orderBy: { name: "asc" },
        select: {
          id: true,
          name: true,
          readingDays: { where: { day: { gt: sinceDay } }, select: { pages: true } },
          progress: { where: { lastViewedAt: { gte: since } }, select: { maxPage: true, pageCount: true, finishedAt: true, lesson: { select: { title: true } } } },
          pageDwell: { where: { updatedAt: { gte: since } }, select: { ms: true } },
          quizAttempts: { where: { finishedAt: { gte: since } }, select: { score: true, total: true, quiz: { select: { title: true } } } },
          practiceSets: { where: { finishedAt: { gte: since } }, select: { score: true, total: true, level: true } },
          buddyQuestions: { where: { createdAt: { gte: since } }, select: { question: true } },
        },
      },
    },
  });
  if (!cls) return null;
  const [alerts, book] = await Promise.all([openAlerts(classId), classGradebook(classId)]);
  const students = cls.students.map((s) => {
    const grades = book?.students.find((b) => b.id === s.id);
    return {
      studentId: s.id,
      name: s.name,
      daysRead: s.readingDays.length,
      pagesRead: s.readingDays.reduce((a, d) => a + d.pages, 0),
      minutesOnPages: Math.round(s.pageDwell.reduce((a, d) => a + d.ms, 0) / 60_000),
      booksOpened: s.progress.map((p) => `${p.lesson.title}${p.pageCount ? ` (${Math.min(100, Math.round((p.maxPage / p.pageCount) * 100))}%)` : ""}${p.finishedAt ? " finished" : ""}`),
      quizzes: s.quizAttempts.map((q) => `${q.quiz.title}: ${q.score}/${q.total}`),
      practice: s.practiceSets.map((p) => `level ${p.level}: ${p.score ?? 0}/${p.total}`),
      readingBuddyQuestions: s.buddyQuestions.length,
      sampleQuestions: s.buddyQuestions.slice(0, 2).map((q) => q.question),
      openAlerts: alerts.filter((a) => a.studentId === s.id).map((a) => `${a.detail}${a.lessonTitle ? ` (${a.lessonTitle})` : ""}`),
      teacherStarsOverall: grades?.overall ?? null,
    };
  });
  return { cls, students };
}

const SYSTEM = `You help a kindergarten teacher plan their week. From the facts about each child over the last seven days, write a short, practical summary.
needsHelp: only children whose facts show a real need (no reading, a stuck or slow book, low quiz or practice scores, open alerts). Use the exact studentId given. Name the specific book, page or skill, and give one concrete thing the teacher can do in class.
wins: two to four specific things to celebrate. nextWeek: two or three practical suggestions for the whole class.
Use only the facts. Do not invent. Do not rank children. Keep every item to one sentence.
Children are named "Child 1", "Child 2" and so on; use exactly those labels (as studentId and name in needsHelp, and in any sentence that mentions a child).`;

export type SummaryView = { weekStart: string; content: WeeklySummary; updatedAt: string };

/** The stored summary for this week, if any. */
export async function currentSummary(classId: string): Promise<SummaryView | null> {
  const row = await db.classSummary.findFirst({ where: { classId }, orderBy: { weekStart: "desc" } });
  return row ? { weekStart: row.weekStart, content: row.content as WeeklySummary, updatedAt: row.updatedAt.toISOString() } : null;
}

/** Write (or rewrite) this week's summary for a class. `notify` tells the class's teachers it is ready. */
export async function buildWeeklySummary(classId: string, opts: { userId?: string | null; notify?: boolean } = {}): Promise<SummaryView | null> {
  const facts = await classFacts(classId);
  if (!facts || facts.students.length === 0) return null;
  const { cls, students } = facts;
  // The AI sees "Child 1", "Child 2"… instead of names and ids; both go back in afterwards.
  const people = classAliases(students.map((s) => s.name));
  const idOf = new Map(people.map((p, i) => [p.alias, students[i].studentId]));
  const forAi = hideNamesDeep(
    students.map((s, i) => {
      const { studentId, name, ...rest } = s;
      void studentId;
      void name;
      return { child: people[i].alias, ...rest };
    }),
    people,
  );
  const named = (text: string) => showNames(text, people);
  const raw = await askAi({
    schoolId: cls.schoolId,
    userId: opts.userId ?? null,
    feature: "weekly-summary",
    system: SYSTEM,
    prompt: `Class ${className(cls)}, last seven days, ${students.length} children:\n${JSON.stringify(forAi, null, 2)}`,
    schema: weeklySummarySchema,
    effort: "medium",
    maxTokens: 8000,
    fake: () => {
      const quiet = students.filter((s) => s.daysRead === 0).slice(0, 3);
      return {
        headline: `${students.filter((s) => s.daysRead > 0).length} of ${students.length} children read this week.`,
        needsHelp: quiet.map((s) => ({ studentId: people[students.indexOf(s)].alias, name: people[students.indexOf(s)].alias, what: "Did not open a book this week.", suggestion: "Read one page together at the start of the day." })),
        wins: ["Several children kept their reading streak going."],
        nextWeek: ["Start each day with five minutes of shared reading.", "Try a quick quiz on the newest book."],
      };
    },
  });
  const out: WeeklySummary = {
    headline: named(raw.headline),
    wins: raw.wins.map(named),
    nextWeek: raw.nextWeek.map(named),
    needsHelp: raw.needsHelp.map((n) => ({ ...n, studentId: idOf.get(n.studentId.trim()) ?? idOf.get(n.name.trim()) ?? "", what: named(n.what), suggestion: named(n.suggestion) })),
  };
  const content: WeeklySummary = { ...out, needsHelp: filterNeedsHelp(out.needsHelp, students.map((s) => ({ id: s.studentId, name: s.name }))) };
  const week = weekStart(new Date());
  const row = await db.classSummary.upsert({ where: { classId_weekStart: { classId, weekStart: week } }, create: { schoolId: cls.schoolId, classId, weekStart: week, content }, update: { content } });
  if (opts.notify) {
    const n = content.needsHelp.length;
    await notifyUsers(
      cls.teachers.map((t) => t.teacherId),
      { title: `Your week in ${className(cls)}${n ? `: ${n} ${n === 1 ? "child needs" : "children need"} a hand` : ""}`, body: content.headline, href: `/teacher/classes/${classId}` },
    );
  }
  return { weekStart: row.weekStart, content, updatedAt: row.updatedAt.toISOString() };
}
