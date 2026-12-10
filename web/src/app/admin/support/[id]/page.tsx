import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { Badge, Card, Field, PageHeader, Textarea } from "@/components/ui";
import { ActionForm, InlineAction } from "@/components/forms";
import { SupportThread } from "@/components/support-thread";
import { statusLabel } from "@/lib/support-rules";
import { ownerReply, ownerSetStatus } from "@/app/support/actions";

export default async function OwnerTicket({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("SUPER_ADMIN");
  const { id } = await params;
  const t = await db.supportTicket.findUnique({ where: { id }, include: { school: { select: { name: true, code: true, plan: true } }, replies: { orderBy: { createdAt: "asc" } } } });
  if (!t) notFound();
  return (
    <>
      <PageHeader
        crumbs={[{ href: "/admin/support", label: "Support queue" }, { label: t.subject }]}
        title={t.subject}
        subtitle={`${t.school.name} (${t.school.code}, ${t.school.plan}) · from ${t.createdBy}`}
        actions={
          <>
            {t.priority && <Badge tone="indigo">Priority</Badge>}
            <Badge tone={t.status === "OPEN" ? "amber" : t.status === "ANSWERED" ? "green" : "slate"}>{statusLabel[t.status] ?? t.status}</Badge>
            <InlineAction action={ownerSetStatus} hidden={{ ticketId: t.id, status: t.status === "CLOSED" ? "OPEN" : "CLOSED" }} label={t.status === "CLOSED" ? "Reopen" : "Close"} variant="secondary" />
          </>
        }
      />
      <div className="max-w-3xl space-y-6">
        <SupportThread replies={t.replies} ownerView />
        <Card title="Reply to the school">
          <ActionForm action={ownerReply} submitLabel="Send reply">
            <input type="hidden" name="ticketId" value={t.id} />
            <Field label="Message">
              <Textarea name="body" rows={5} required />
            </Field>
            <label className="flex items-center gap-2 text-sm text-ink-700">
              <input type="checkbox" name="close" className="h-4 w-4" /> Close the request with this reply
            </label>
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
