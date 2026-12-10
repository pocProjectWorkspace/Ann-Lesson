import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSchoolRole } from "@/lib/auth";
import { lessonForUser } from "@/lib/data";
import { LEVEL_LABELS, practiceStatus, studentLevel } from "@/lib/ai/practice";
import { PracticeStarter } from "@/components/ai/practice-starter";

/** Extra practice on a book, at the child's own level. */
export default async function StudentPractice({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireSchoolRole("STUDENT");
  const { id } = await params;
  const lesson = await lessonForUser({ id: session.userId, role: "STUDENT", schoolId: session.schoolId }, id);
  if (!lesson) notFound();
  const [status, level] = await Promise.all([practiceStatus(session.userId, lesson.id), studentLevel(session.userId, lesson.subject.id)]);

  return (
    <div className="mx-auto max-w-3xl">
      <Link href={`/student/lessons/${lesson.id}`} className="text-[15px] font-extrabold text-ink-500 hover:text-ink-900">
        ← {lesson.title}
      </Link>
      <h1 className="mt-1 mb-6 font-display text-[34px] leading-tight font-extrabold text-ink-950">Practice</h1>
      {status.ready ? (
        <PracticeStarter lessonId={lesson.id} levelLabel={LEVEL_LABELS[level]} left={status.left} />
      ) : (
        <p className="rounded-[22px] bg-white px-6 py-5 text-lg font-bold text-ink-700 shadow-card">Practice for this book is not ready yet. It will be soon!</p>
      )}
    </div>
  );
}
