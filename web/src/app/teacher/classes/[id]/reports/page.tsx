import { notFound } from "next/navigation";
import { requireSchoolRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { teacherClass } from "@/lib/data";
import { Badge, Card, Empty, Field, PageHeader, Textarea } from "@/components/ui";
import { ActionForm, InlineAction, SubmitButton } from "@/components/forms";
import { isMonthKey, monthKey, monthLabel, previousMonth } from "@/lib/ai/periods";
import { aiAllowance } from "@/lib/ai/client";
import { formatDate } from "@/lib/utils";
import { now } from "@/lib/time";
import { reportJobsFor } from "@/lib/ai/jobs";
import { draftReports, redraftReport, saveReport, sendAllReports, sendReport } from "../../../class-ai-actions";

/** Monthly parent reports: the AI drafts a note per child, the teacher reads, edits and sends. */
export default async function ParentReports({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ month?: string }> }) {
  const session = await requireSchoolRole("TEACHER");
  const { id } = await params;
  const cls = await teacherClass(session.userId, id);
  if (!cls) notFound();
  const thisMonth = monthKey(now());
  const q = (await searchParams).month;
  const month = isMonthKey(q) ? q : thisMonth;
  const [students, reports, ai, jobs] = await Promise.all([
    db.user.findMany({ where: { classId: cls.id, role: "STUDENT", isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, _count: { select: { guardians: true } } } }),
    db.parentReport.findMany({ where: { month, student: { classId: cls.id } } }),
    aiAllowance(session.schoolId),
    reportJobsFor(id, month),
  ]);
  const byStudent = new Map(reports.map((r) => [r.studentId, r]));
  const drafts = reports.filter((r) => r.status === "DRAFT").length;
  const sent = reports.filter((r) => r.status === "SENT").length;
  const months = [thisMonth, previousMonth(thisMonth), previousMonth(previousMonth(thisMonth))];
  const aiReady = ai.configured && ai.enabled;

  return (
    <>
      <PageHeader
        crumbs={[{ href: "/teacher", label: "My classes" }, { href: `/teacher/classes/${cls.id}`, label: cls.name }, { label: "Parent reports" }]}
        title="Parent reports"
        subtitle={`A short progress note for each child's parents, drafted by AI from what the app recorded in ${monthLabel(month)}. Read and edit each one; nothing reaches parents until you send it.`}
      />
      <nav aria-label="Month" className="mb-5 flex flex-wrap gap-2">
        {months.map((m) => (
          <a key={m} href={`?month=${m}`} aria-current={m === month ? "true" : undefined} className={`rounded-full px-3.5 py-1.5 text-sm font-semibold ${m === month ? "bg-accent text-accent-fg" : "border border-ink-200 bg-white text-ink-700"}`}>
            {monthLabel(m)}
          </a>
        ))}
      </nav>

      <div className="mb-6 grid gap-4 lg:grid-cols-[1fr_20rem]">
        <Card title={`${monthLabel(month)}: ${sent} sent, ${drafts} draft${drafts === 1 ? "" : "s"}, ${students.length - sent - drafts} not started`}>
          {!aiReady ? (
            <p className="text-sm text-ink-600">{!ai.configured ? "AI assistants are not set up on this server yet." : "AI assistants are switched off for your school."}</p>
          ) : (
            <ActionForm action={draftReports} submitLabel={`Draft reports for ${monthLabel(month)}`} resetOnSuccess={false}>
              <input type="hidden" name="classId" value={cls.id} />
              <input type="hidden" name="month" value={month} />
              <p className="text-sm text-ink-600">Drafts one note for every child who does not have one yet, in the background. {ai.left} AI requests left this month.</p>
              {jobs.pending > 0 && (
                <p role="status" className="text-sm font-semibold text-ink-700">
                  Writing {jobs.pending} note{jobs.pending === 1 ? "" : "s"} now. Refresh this page in a minute or two to see them.
                </p>
              )}
              {jobs.failed.length > 0 && <p className="text-sm text-rose-700">{jobs.failed.length} note{jobs.failed.length === 1 ? "" : "s"} could not be drafted ({jobs.failed[0].error ?? "AI error"}). Press the button again to retry.</p>}
              <label className="flex items-center gap-2 text-sm text-ink-700">
                <input type="checkbox" name="regenerate" className="h-4 w-4" /> Also rewrite drafts that already exist (sent reports are never changed)
              </label>
            </ActionForm>
          )}
        </Card>
        <Card title="Send">
          <p className="mb-3 text-sm text-ink-600">Parents get a notification and see the note on their family page, in English and Arabic.</p>
          {drafts > 0 ? <InlineAction action={sendAllReports} hidden={{ classId: cls.id, month }} label={`Send all ${drafts} drafts`} variant="primary" confirm={`Send ${drafts} progress notes to parents now? Make sure you have read them.`} /> : <p className="text-sm text-ink-500">No drafts waiting.</p>}
        </Card>
      </div>

      {students.length === 0 ? (
        <Empty>No children in this class.</Empty>
      ) : (
        <div className="space-y-4">
          {students.map((s) => {
            const r = byStudent.get(s.id);
            return (
              <Card
                key={s.id}
                title={s.name}
                description={s._count.guardians ? `${s._count.guardians} parent account${s._count.guardians === 1 ? "" : "s"} linked` : "No parent account linked yet: the note is kept but nobody is notified"}
                actions={r ? r.status === "SENT" ? <Badge tone="green">Sent {formatDate(r.sentAt)}</Badge> : <Badge tone="amber">Draft{r.editedById ? ", edited" : ""}</Badge> : <Badge>Not started</Badge>}
              >
                {!r ? (
                  <p className="text-sm text-ink-500">No note yet for {monthLabel(month)}.</p>
                ) : r.status === "SENT" ? (
                  <div className="grid gap-4 md:grid-cols-2">
                    <p className="whitespace-pre-line text-sm text-ink-800">{r.body}</p>
                    {r.bodyAr && (
                      <p dir="rtl" lang="ar" className="whitespace-pre-line text-sm text-ink-800">
                        {r.bodyAr}
                      </p>
                    )}
                  </div>
                ) : (
                  <>
                    <ActionForm action={saveReport} submitLabel="Save changes" resetOnSuccess={false} className="grid gap-4 md:grid-cols-2">
                      <input type="hidden" name="reportId" value={r.id} />
                      <Field label="English">
                        <Textarea name="body" rows={8} defaultValue={r.body} required />
                      </Field>
                      <Field label="Arabic">
                        <Textarea name="bodyAr" rows={8} defaultValue={r.bodyAr ?? ""} dir="rtl" lang="ar" />
                      </Field>
                      <div className="md:col-span-2 flex justify-end">
                        <SubmitButton variant="primary" formAction={sendReport} className="px-3 py-1 text-xs">Send to parents</SubmitButton>
                      </div>
                    </ActionForm>
                    <div className="mt-3 flex flex-wrap justify-end gap-2">
                      {aiReady && <InlineAction action={redraftReport} hidden={{ reportId: r.id }} label="Rewrite with AI" variant="ghost" confirm="Replace this draft with a new one? Your edits will be lost." />}
                    </div>
                  </>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
