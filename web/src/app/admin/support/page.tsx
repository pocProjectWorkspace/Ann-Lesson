import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { sortQueue, statusLabel } from "@/lib/support-rules";
import { formatDate } from "@/lib/utils";

/** The owner's support queue: open requests first, priority schools first, oldest waiting first. */
export default async function SupportQueue({ searchParams }: { searchParams: Promise<{ all?: string }> }) {
  await requireRole("SUPER_ADMIN");
  const all = (await searchParams).all === "1";
  const rows = await db.supportTicket.findMany({ where: all ? {} : { status: { not: "CLOSED" } }, take: 300, orderBy: { updatedAt: "desc" }, include: { school: { select: { name: true, code: true } }, _count: { select: { replies: true } } } });
  const tickets = sortQueue(rows);
  const open = rows.filter((t) => t.status === "OPEN");
  const urgent = open.filter((t) => t.priority).length;
  return (
    <>
      <PageHeader
        title="Support queue"
        subtitle={`${open.length} waiting for a reply${urgent ? `, ${urgent} priority (target 4 working hours)` : ""}. Standard target: 2 working days.`}
        actions={
          <Link href={all ? "/admin/support" : "/admin/support?all=1"} className="text-sm font-semibold text-ink-700 underline-offset-2 hover:underline">
            {all ? "Hide closed" : "Show closed too"}
          </Link>
        }
      />
      <Card padded={false} title={all ? "All requests" : "Open and answered"}>
        {tickets.length === 0 ? (
          <div className="px-5 pb-5">
            <Empty>Nothing in the queue.</Empty>
          </div>
        ) : (
          <ul className="border-t border-ink-100">
            {tickets.map((t) => (
              <li key={t.id} className="border-t border-ink-100 first:border-t-0">
                <Link href={`/admin/support/${t.id}`} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 transition hover:bg-paper/70">
                  <span className="min-w-0">
                    <span className="block truncate font-semibold text-ink-900">{t.subject}</span>
                    <span className="block text-xs text-ink-500">
                      {t.school.name} ({t.school.code}) · {t.createdBy} · last activity {formatDate(t.updatedAt)} · {t._count.replies} message{t._count.replies === 1 ? "" : "s"}
                    </span>
                  </span>
                  <span className="flex gap-1.5">
                    {t.priority && <Badge tone="indigo">Priority</Badge>}
                    <Badge tone={t.status === "OPEN" ? "amber" : t.status === "ANSWERED" ? "green" : "slate"}>{t.status === "OPEN" ? "Needs reply" : (statusLabel[t.status] ?? t.status)}</Badge>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
