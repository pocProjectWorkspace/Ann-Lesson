import { notFound } from "next/navigation";
import { requireSchoolRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { questionsOf, teacherQuiz } from "@/lib/ai/quiz";
import { formatDate } from "@/lib/utils";
import { Badge, Card, Empty, Field, Input, LinkButton, PageHeader, Table, Td } from "@/components/ui";
import { ActionForm, InlineAction } from "@/components/forms";
import { closeQuiz, deleteQuiz, saveQuiz, sendQuiz } from "../../ai-actions";

const LETTERS = ["A", "B", "C", "D"];

/** An AI-drafted quiz or worksheet: edit until sent, print, send to tablets, see results. */
export default async function QuizPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireSchoolRole("TEACHER");
  const { id } = await params;
  const quiz = await teacherQuiz(session.userId, id);
  if (!quiz) notFound();
  const qs = questionsOf(quiz);
  const worksheet = quiz.kind === "WORKSHEET";
  const editable = !quiz.sentAt;
  const students = worksheet ? [] : await db.user.findMany({ where: { classId: quiz.classId, role: "STUDENT" }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const attempts = new Map(quiz.attempts.filter((a) => a.finishedAt).map((a) => [a.studentId, a]));
  const done = [...attempts.values()];
  const average = done.length ? Math.round((done.reduce((s, a) => s + (a.total ? a.score / a.total : 0), 0) / done.length) * 100) : null;
  const status = worksheet ? <Badge>Worksheet</Badge> : quiz.closedAt ? <Badge>Closed</Badge> : quiz.sentAt ? <Badge tone="green">On the tablets</Badge> : <Badge tone="amber">Not sent yet</Badge>;

  return (
    <>
      <PageHeader
        crumbs={[{ href: "/teacher", label: "My classes" }, { href: `/teacher/lessons/${quiz.lesson.id}`, label: quiz.lesson.title }, { href: `/teacher/lessons/${quiz.lesson.id}/ai`, label: "AI studio" }, { label: worksheet ? "Worksheet" : "Quiz" }]}
        title={quiz.title}
        subtitle={`${qs.length} questions from pages ${quiz.fromPage}–${quiz.toPage} · drafted by AI on ${formatDate(quiz.createdAt)}. Check the questions before using them.`}
        actions={
          <>
            {status}
            <LinkButton href={`/teacher/quizzes/${quiz.id}/print`}>🖨️ Print {worksheet ? "worksheet" : "on paper"}</LinkButton>
            <LinkButton href={`/teacher/quizzes/${quiz.id}/print?key=1`}>Answer key</LinkButton>
            {!worksheet && !quiz.sentAt && (quiz.lesson.publishedAt ? <InlineAction action={sendQuiz} hidden={{ quizId: quiz.id }} label="Send to tablets" variant="primary" confirm="Send this quiz to every child in the class? You cannot change the questions afterwards." /> : <Badge tone="amber">Publish the lesson to send</Badge>)}
            {!worksheet && quiz.sentAt && <InlineAction action={closeQuiz} hidden={{ quizId: quiz.id, reopen: quiz.closedAt ? "yes" : "no" }} label={quiz.closedAt ? "Reopen" : "Close quiz"} variant="secondary" />}
            <InlineAction action={deleteQuiz} hidden={{ quizId: quiz.id }} label="Delete" variant="danger" confirm={`Delete this ${worksheet ? "worksheet" : "quiz"}${done.length ? " and the children's answers" : ""}?`} />
          </>
        }
      />

      {!worksheet && quiz.sentAt && (
        <Card title="Results" description={`${done.length} of ${students.length} done${average !== null ? ` · class average ${average}%` : ""}`} className="mb-6">
          {students.length === 0 ? (
            <Empty>No students in this class.</Empty>
          ) : (
            <Table head={["Student", "Score", "Finished"]} caption="Quiz results">
              {students.map((s) => {
                const a = attempts.get(s.id);
                return (
                  <tr key={s.id}>
                    <Td className="font-semibold text-ink-900">{s.name}</Td>
                    <Td>{a ? <Badge tone={a.total && a.score / a.total >= 0.8 ? "green" : a.total && a.score / a.total < 0.5 ? "amber" : "slate"}>{`${a.score} of ${a.total}`}</Badge> : <span className="text-ink-400">Not yet</span>}</Td>
                    <Td className="text-ink-500">{a?.finishedAt ? formatDate(a.finishedAt) : "—"}</Td>
                  </tr>
                );
              })}
            </Table>
          )}
        </Card>
      )}

      {editable ? (
        <ActionForm action={saveQuiz} submitLabel="Save questions" resetOnSuccess={false} className="space-y-4">
          <input type="hidden" name="quizId" value={quiz.id} />
          <Card>
            <Field label="Title">
              <Input name="title" defaultValue={quiz.title} maxLength={200} required dir="auto" />
            </Field>
          </Card>
          {qs.map((q, i) => (
            <Card key={q.id} title={`Question ${i + 1}`} description={`${q.type === "open" ? "On paper: draw, trace or write" : q.type === "truefalse" ? "Yes or no" : "Choose the answer"} · page ${q.page}`} actions={
              <label className="flex items-center gap-1.5 text-sm text-ink-500">
                <input type="checkbox" name={`q${i}.remove`} /> Remove
              </label>
            }>
              <div className="space-y-3">
                <Field label="Question">
                  <Input name={`q${i}.prompt`} defaultValue={q.prompt} maxLength={300} dir="auto" />
                </Field>
                {q.type !== "open" && (
                  <fieldset>
                    <legend className="mb-1.5 text-sm font-semibold text-ink-700">Answers (tick the correct one)</legend>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {[0, 1, 2, 3].map((k) => (
                        <div key={k} className="flex items-center gap-2">
                          <input type="radio" name={`q${i}.answer`} value={k} defaultChecked={q.answer === k} aria-label={`Option ${LETTERS[k]} is correct`} className="h-4 w-4 accent-[var(--accent)]" />
                          <Input name={`q${i}.opt${k}`} defaultValue={q.options[k] ?? ""} maxLength={120} placeholder={k >= 2 ? "Optional" : undefined} aria-label={`Option ${LETTERS[k]}`} dir="auto" />
                        </div>
                      ))}
                    </div>
                  </fieldset>
                )}
                <Field label="Hint">
                  <Input name={`q${i}.hint`} defaultValue={q.hint} maxLength={300} dir="auto" />
                </Field>
              </div>
            </Card>
          ))}
        </ActionForm>
      ) : (
        <Card title="Questions" description="Sent quizzes cannot be changed, so every child answers the same questions.">
          <ol className="space-y-3">
            {qs.map((q, i) => (
              <li key={q.id}>
                <p className="font-semibold text-ink-900" dir="auto">
                  {i + 1}. {q.prompt}
                </p>
                <p className="text-sm text-ink-600" dir="auto">
                  {q.options.map((o, k) => (k === q.answer ? `✓ ${o}` : o)).join(" · ")}
                </p>
              </li>
            ))}
          </ol>
        </Card>
      )}
    </>
  );
}
