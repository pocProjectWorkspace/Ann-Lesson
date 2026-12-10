import { formatDate } from "@/lib/utils";

type Reply = { id: string; author: string; fromOwner: boolean; body: string; createdAt: Date };

/** The messages of a support request, oldest first; replies from support are tinted. */
export function SupportThread({ replies, ownerView = false }: { replies: Reply[]; ownerView?: boolean }) {
  return (
    <ol className="space-y-3" aria-label="Messages">
      {replies.map((r) => (
        <li key={r.id} className={`rounded-[var(--radius-card)] border px-4 py-3 ${r.fromOwner ? "border-accent/30 bg-accent-soft/50" : "border-ink-200/80 bg-white"}`}>
          <div className="flex flex-wrap justify-between gap-2 text-xs text-ink-500">
            <span className="font-semibold text-ink-800">{r.fromOwner ? (ownerView ? "You (support)" : "Lesson Plan support") : r.author}</span>
            <time dateTime={r.createdAt.toISOString()}>
              {formatDate(r.createdAt)} {r.createdAt.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}
            </time>
          </div>
          <p className="mt-1.5 whitespace-pre-line text-sm text-ink-900">{r.body}</p>
        </li>
      ))}
    </ol>
  );
}
