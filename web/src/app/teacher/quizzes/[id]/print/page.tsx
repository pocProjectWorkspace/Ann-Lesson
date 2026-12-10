import { notFound } from "next/navigation";
import { requireSchoolRole } from "@/lib/auth";
import { questionsOf, teacherQuiz } from "@/lib/ai/quiz";
import { LinkButton } from "@/components/ui";
import { PrintButton, PrintStyles } from "@/components/ai/print";

const LETTERS = ["A", "B", "C", "D"];

/** Paper version of a quiz or worksheet (name line, big answer circles, space to draw), or its answer key (?key=1). */
export default async function QuizPrint({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ key?: string }> }) {
  const session = await requireSchoolRole("TEACHER");
  const { id } = await params;
  const { key } = await searchParams;
  const quiz = await teacherQuiz(session.userId, id);
  if (!quiz) notFound();
  const qs = questionsOf(quiz);
  const answerKey = !!key;

  return (
    <>
      <PrintStyles />
      <div className="no-print mb-6 flex flex-wrap items-center gap-2">
        <LinkButton href={`/teacher/quizzes/${quiz.id}`}>← Back</LinkButton>
        <PrintButton label={answerKey ? "Print answer key" : "Print"} />
        <LinkButton href={`/teacher/quizzes/${quiz.id}/print${answerKey ? "" : "?key=1"}`}>{answerKey ? "Show worksheet" : "Show answer key"}</LinkButton>
      </div>
      <article className="mx-auto max-w-[780px] bg-white p-8 text-ink-950 shadow-card print:p-0 print:shadow-none">
        <header className="border-b-2 border-ink-900 pb-4">
          <h1 className="font-display text-[30px] leading-tight font-extrabold" dir="auto">
            {quiz.title}
            {answerKey ? " · answer key" : ""}
          </h1>
          <p className="mt-1 text-sm text-ink-600">
            {quiz.lesson.subject.name} · {quiz.lesson.title}, pages {quiz.fromPage}–{quiz.toPage}
          </p>
          {!answerKey && (
            <div className="mt-5 grid grid-cols-[1fr_12rem] gap-6 text-lg">
              <p>
                Name: <span className="inline-block w-[70%] border-b-2 border-dotted border-ink-500">&nbsp;</span>
              </p>
              <p>
                Date: <span className="inline-block w-[60%] border-b-2 border-dotted border-ink-500">&nbsp;</span>
              </p>
            </div>
          )}
        </header>
        <ol className="mt-6 space-y-7">
          {qs.map((q, i) => (
            <li key={q.id} className="print-block">
              <p className="text-[22px] font-bold" dir="auto">
                {i + 1}. {q.prompt}
              </p>
              {q.type === "open" ? (
                answerKey ? (
                  <p className="mt-1 text-ink-600" dir="auto">
                    Open task. Look for: {q.hint}
                  </p>
                ) : (
                  <div className="mt-3 h-48 rounded-2xl border-2 border-dashed border-ink-400" aria-label="Space to draw or write" />
                )
              ) : (
                <div className="mt-3 flex flex-wrap gap-4">
                  {q.options.map((o, k) => (
                    <span key={k} className={`flex items-center gap-3 rounded-2xl border-2 px-4 py-2 text-[20px] ${answerKey && k === q.answer ? "border-leaf-600 bg-leaf-100 font-extrabold" : "border-ink-300"}`} dir="auto">
                      <span className="grid h-8 w-8 place-items-center rounded-full border-2 border-ink-500 text-sm font-bold">{answerKey && k === q.answer ? "✓" : LETTERS[k]}</span>
                      {o}
                    </span>
                  ))}
                </div>
              )}
              {answerKey && q.type !== "open" && (
                <p className="mt-1 text-sm text-ink-500" dir="auto">
                  Page {q.page} · hint: {q.hint}
                </p>
              )}
            </li>
          ))}
        </ol>
        {!answerKey && <p className="mt-10 text-center text-2xl" aria-hidden>⭐ ⭐ ⭐</p>}
      </article>
    </>
  );
}
