import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSchoolRole } from "@/lib/auth";
import { feedback, questionsOf, quizForStudent, stripAnswers } from "@/lib/ai/quiz";
import { QuizPlayer } from "@/components/ai/quiz-player";

/** A quiz the teacher sent to the class's tablets. */
export default async function StudentQuiz({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireSchoolRole("STUDENT");
  const { id } = await params;
  const found = await quizForStudent(session.userId, id);
  if (!found) notFound();
  const { quiz, attempt } = found;
  const qs = questionsOf(quiz);
  const result = attempt?.finishedAt ? { score: attempt.score, total: attempt.total, feedback: feedback(qs, attempt.answers as Record<string, number>) } : null;

  return (
    <div className="mx-auto max-w-3xl">
      <Link href={`/student/lessons/${quiz.lesson.id}`} className="text-[15px] font-extrabold text-ink-500 hover:text-ink-900">
        ← {quiz.lesson.title}
      </Link>
      <h1 className="mt-1 mb-6 font-display text-[34px] leading-tight font-extrabold text-ink-950" dir="auto">
        {quiz.title}
      </h1>
      {quiz.closedAt && !result ? (
        <p className="rounded-[22px] bg-white px-6 py-5 text-lg font-bold text-ink-700 shadow-card">Your teacher has closed this quiz.</p>
      ) : (
        <QuizPlayer title={quiz.title} questions={stripAnswers(qs)} submitUrl={`/api/mobile/quizzes/${quiz.id}`} backHref="/student" backLabel="Back to my books" initialResult={result} />
      )}
    </div>
  );
}
