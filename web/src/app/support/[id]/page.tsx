import { notFound } from "next/navigation";
import { requireSchoolRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { Badge, Card, Field, PageHeader, Textarea } from "@/components/ui";
import { ActionForm, InlineAction } from "@/components/forms";
import { SupportThread } from "@/components/support-thread";
import { responseTarget, statusLabel } from "@/lib/support-rules";
import { closeTicket, replyToTicket } from "../actions";

export default async function SupportTicketPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireSchoolRole("SCHOOL_ADMIN", "TEACHER");
  const { id } = await params;
  const t = await db.supportTicket.findFirst({ where: { id, schoolId: session.schoolId }, include: { replies: { orderBy: { createdAt: "asc" } } } });
  if (!t) notFound();
  return (
    <>
      <PageHeader
        crumbs={[{ href: "/support", label: "Support" }, { label: t.subject }]}
        title={t.subject}
        subtitle={t.status === "CLOSED" ? "This request is closed. Reply to open it again." : t.status === "OPEN" ? `Waiting for support. ${responseTarget(t.priority)}` : "Support has replied. Reply below if you need more help, or close the request."}
        actions={
          <>
            {t.priority && <Badge tone="indigo">Priority</Badge>}
            <Badge tone={t.status === "ANSWERED" ? "green" : t.status === "OPEN" ? "amber" : "slate"}>{statusLabel[t.status] ?? t.status}</Badge>
            {t.status !== "CLOSED" && <InlineAction action={closeTicket} hidden={{ ticketId: t.id }} label="Close request" variant="secondary" />}
          </>
        }
      />
      <div className="max-w-3xl space-y-6">
        <SupportThread replies={t.replies} />
        <Card title="Reply">
          <ActionForm action={replyToTicket} submitLabel="Send reply">
            <input type="hidden" name="ticketId" value={t.id} />
            <Field label="Message">
              <Textarea name="body" rows={4} required />
            </Field>
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
