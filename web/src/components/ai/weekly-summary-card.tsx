import { Card } from "@/components/ui";
import { ActionForm } from "@/components/forms";
import type { SummaryView } from "@/lib/ai/weekly-summary";
import type { ActionState } from "@/lib/utils";
import { formatDate } from "@/lib/utils";

/** "This week, by AI" on the teacher's class page: who needs help and with what. */
export function WeeklySummaryCard({ classId, summary, available, refresh }: { classId: string; summary: SummaryView | null; available: boolean; refresh: (prev: ActionState, formData: FormData) => Promise<ActionState> }) {
  if (!summary && !available) return null;
  const c = summary?.content;
  return (
    <Card title="This week, by AI" description={summary ? `Written ${formatDate(summary.updatedAt)} from the last seven days of reading, quizzes and practice. Check it against what you saw in class.` : "A short note on how the class did this week: who needs a hand, and with what."}>
      {c && (
        <div className="space-y-4 text-sm">
          <p className="font-display text-lg text-ink-950">{c.headline}</p>
          <div className="grid gap-4 lg:grid-cols-3">
            <section>
              <h3 className="font-semibold text-ink-900">Needs a hand</h3>
              {c.needsHelp.length === 0 ? (
                <p className="mt-1 text-ink-500">Nobody stands out this week.</p>
              ) : (
                <ul className="mt-1 space-y-2">
                  {c.needsHelp.map((n) => (
                    <li key={n.studentId} className="rounded-lg bg-amber-50 px-3 py-2">
                      <span className="font-semibold text-ink-900">{n.name}</span>: {n.what}
                      <span className="block text-ink-600">Try: {n.suggestion}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section>
              <h3 className="font-semibold text-ink-900">Wins</h3>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-ink-700">
                {c.wins.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </section>
            <section>
              <h3 className="font-semibold text-ink-900">Next week</h3>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-ink-700">
                {c.nextWeek.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </section>
          </div>
        </div>
      )}
      {available && (
        <ActionForm action={refresh} submitLabel={summary ? "Refresh" : "Write this week's summary"} resetOnSuccess={false} className="mt-3 space-y-2">
          <input type="hidden" name="classId" value={classId} />
        </ActionForm>
      )}
    </Card>
  );
}
