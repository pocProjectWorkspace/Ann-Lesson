import Link from "next/link";
import { requireSchoolRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { Badge, Card, Empty, Field, Input, PageHeader, Textarea } from "@/components/ui";
import { ActionForm } from "@/components/forms";
import { responseTarget, statusLabel } from "@/lib/support-rules";
import { formatDate } from "@/lib/utils";
import { openTicket } from "./actions";

/** Help from the platform: the school's support requests and a form to open one. */
export default async function SupportPage() {
  const session = await requireSchoolRole("SCHOOL_ADMIN", "TEACHER");
  const [school, tickets] = await Promise.all([
    db.school.findUniqueOrThrow({ where: { id: session.schoolId }, select: { prioritySupport: true } }),
    db.supportTicket.findMany({ where: { schoolId: session.schoolId }, orderBy: { updatedAt: "desc" }, take: 100, include: { _count: { select: { replies: true } } } }),
  ]);
  return (
    <>
      <PageHeader title="Support" subtitle={`Ask us anything about Lesson Plan. ${responseTarget(school.prioritySupport)}${school.prioritySupport ? " Your school has priority support." : ""}`} />
      <div className="grid gap-6 lg:grid-cols-[1fr_24rem]">
        <Card title="Your school's requests" description="Everyone on staff can see these." padded={false}>
          {tickets.length === 0 ? (
            <div className="px-5 pb-5">
              <Empty>No requests yet.</Empty>
            </div>
          ) : (
            <ul className="border-t border-ink-100">
              {tickets.map((t) => (
                <li key={t.id} className="border-t border-ink-100 first:border-t-0">
                  <Link href={`/support/${t.id}`} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 transition hover:bg-paper/70">
                    <span className="min-w-0">
                      <span className="block truncate font-semibold text-ink-900">{t.subject}</span>
                      <span className="block text-xs text-ink-500">
                        {t.createdBy} · opened {formatDate(t.createdAt)} · {t._count.replies} message{t._count.replies === 1 ? "" : "s"}
                      </span>
                    </span>
                    <span className="flex gap-1.5">
                      {t.priority && <Badge tone="indigo">Priority</Badge>}
                      <Badge tone={t.status === "ANSWERED" ? "green" : t.status === "OPEN" ? "amber" : "slate"}>{statusLabel[t.status] ?? t.status}</Badge>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="New request">
          <ActionForm action={openTicket} submitLabel="Send to support">
            <Field label="Subject">
              <Input name="subject" required maxLength={140} placeholder="For example: a book will not open on the smart board" />
            </Field>
            <Field label="What happened?" hint="Which page, class or book, and what you expected. Do not include passwords.">
              <Textarea name="body" rows={6} required />
            </Field>
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
