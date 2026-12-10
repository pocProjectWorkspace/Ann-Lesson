import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSchoolRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { lessonForUser } from "@/lib/data";
import { aiAllowance } from "@/lib/ai/client";
import { questionsOf } from "@/lib/ai/quiz";
import { formatDate } from "@/lib/utils";
import { Alert, Badge, Card, Empty, PageHeader } from "@/components/ui";
import { AiStudio } from "@/components/ai/ai-studio";
import { BookPrep } from "@/components/ai/book-prep";
import { preparedPages } from "@/lib/ai/pages";
import { forgetPageText } from "../../../ai-actions";

/** The teacher's AI helpers for one lesson: lesson plans, quizzes and worksheets from the book's pages. */
export default async function LessonAiStudio({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireSchoolRole("TEACHER");
  const { id } = await params;
  const lesson = await lessonForUser({ id: session.userId, role: "TEACHER", schoolId: session.schoolId }, id);
  if (!lesson) notFound();
  const [allowance, plans, quizzes, prepared] = await Promise.all([
    aiAllowance(session.schoolId),
    db.aiLessonPlan.findMany({ where: { lessonId: lesson.id }, orderBy: { createdAt: "desc" }, select: { id: true, title: true, fromPage: true, toPage: true, createdAt: true } }),
    db.quiz.findMany({ where: { lessonId: lesson.id }, orderBy: { createdAt: "desc" }, select: { id: true, title: true, kind: true, fromPage: true, toPage: true, sentAt: true, closedAt: true, createdAt: true, questions: true, _count: { select: { attempts: true } } } }),
    Promise.all(lesson.files.map(async (f) => ({ id: f.id, fileName: f.fileName, prepared: await preparedPages(f.id) }))),
  ]);
  const off = !allowance.configured ? "AI assistants are not set up on this server yet. The platform owner needs to add an AI key." : !allowance.enabled ? "AI assistants are switched off for your school. Ask your school admin or the platform owner." : allowance.left <= 0 ? `Your school has used all ${allowance.limit} AI requests for this month. The allowance resets on the 1st.` : null;

  return (
    <>
      <PageHeader
        crumbs={[{ href: "/teacher", label: "My classes" }, { href: `/teacher/classes/${lesson.class.id}`, label: lesson.class.name }, { href: `/teacher/lessons/${lesson.id}`, label: lesson.title }, { label: "AI studio" }]}
        title="AI studio"
        subtitle="Turn pages of this book into a lesson plan, a quiz for the tablets, or a printable worksheet. You can check and change everything before children see it."
      />
      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <Card title="Make something new" description={allowance.configured && allowance.enabled ? `${allowance.left} of ${allowance.limit} AI requests left for your school this month` : undefined}>
          {off && (
            <div className="mb-4">
              <Alert kind="error">{off}</Alert>
            </div>
          )}
          {lesson.files.length === 0 ? <Empty>Upload the book&apos;s PDF to this lesson first.</Empty> : <AiStudio lessonId={lesson.id} files={lesson.files.map((f) => ({ id: f.id, fileName: f.fileName }))} disabled={!!off} />}
        </Card>
        <div className="space-y-6">
          {lesson.files.length > 0 && (
            <Card title="Read-aloud and Reading Buddy" description="Children hear only pages you have prepared. Prepare each book once; it is read two pages at a time.">
              <BookPrep books={prepared} disabled={!!off} forget={forgetPageText} />
            </Card>
          )}
          <Card title="Lesson plans">
            {plans.length === 0 ? (
              <p className="text-sm text-ink-500">None yet.</p>
            ) : (
              <ul className="divide-y divide-ink-100">
                {plans.map((p) => (
                  <li key={p.id} className="py-2.5">
                    <Link href={`/teacher/plans/${p.id}`} className="font-semibold text-ink-900 hover:text-accent">
                      {p.title}
                    </Link>
                    <div className="text-xs text-ink-500">
                      Pages {p.fromPage}–{p.toPage} · {formatDate(p.createdAt)}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="Quizzes and worksheets">
            {quizzes.length === 0 ? (
              <p className="text-sm text-ink-500">None yet.</p>
            ) : (
              <ul className="divide-y divide-ink-100">
                {quizzes.map((q) => (
                  <li key={q.id} className="py-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <Link href={`/teacher/quizzes/${q.id}`} className="font-semibold text-ink-900 hover:text-accent" dir="auto">
                        {q.title}
                      </Link>
                      {q.kind === "WORKSHEET" ? <Badge>Worksheet</Badge> : q.closedAt ? <Badge>Closed</Badge> : q.sentAt ? <Badge tone="green">Sent</Badge> : <Badge tone="amber">Not sent</Badge>}
                    </div>
                    <div className="text-xs text-ink-500">
                      {questionsOf(q).length} questions · pages {q.fromPage}–{q.toPage}
                      {q.kind === "QUIZ" && q.sentAt ? ` · ${q._count.attempts} done` : ""}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
