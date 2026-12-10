import Link from "next/link";
import { openQuizzesFor } from "@/lib/ai/quiz";
import { practiceStatus } from "@/lib/ai/practice";

/** Quizzes the teacher sent that this child has not done yet; on the home page, or for one lesson. */
export async function QuizzesForYou({ studentId, lessonId }: { studentId: string; lessonId?: string }) {
  const quizzes = await openQuizzesFor(studentId, lessonId);
  if (quizzes.length === 0) return null;
  return (
    <section className="mt-6 rounded-[26px] border-2 border-[#f7b733]/60 bg-[#fff8e6] px-5 py-4" aria-label="Quizzes for you">
      <h2 className="font-display text-[22px] font-extrabold text-ink-950">Quizzes for you</h2>
      <ul className="mt-3 grid gap-3 sm:grid-cols-2">
        {quizzes.map((q) => (
          <li key={q.id}>
            <Link href={`/student/quizzes/${q.id}`} className="flex items-center gap-4 rounded-[20px] bg-white px-4 py-3 shadow-card transition hover:-translate-y-0.5 hover:shadow-lift">
              <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-[#f7b733] text-2xl" aria-hidden>
                ✏️
              </span>
              <span className="min-w-0">
                <span className="block truncate font-display text-[19px] font-extrabold text-ink-950" dir="auto">
                  {q.title}
                </span>
                <span className="block text-sm font-semibold text-ink-600">
                  {lessonId ? "" : `${q.lessonTitle} · `}
                  {q.count} question{q.count === 1 ? "" : "s"}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** "Practice" link on a book, shown once the AI has read some of its pages. */
export async function PracticeLink({ studentId, lessonId }: { studentId: string; lessonId: string }) {
  const status = await practiceStatus(studentId, lessonId);
  if (!status.ready) return null;
  return (
    <Link href={`/student/lessons/${lessonId}/practice`} className="inline-flex items-center gap-2 rounded-full bg-[#8a4b9c] px-5 py-2.5 text-[15px] font-extrabold text-white shadow-md hover:brightness-110">
      <span aria-hidden>🧩</span> Practice
    </Link>
  );
}
